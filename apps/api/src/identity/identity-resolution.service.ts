import { ConflictException, Injectable, UnauthorizedException } from '@nestjs/common';
import {
  type AuthIdentity,
  ContactOwnershipEventType,
  ContactType,
  type Person,
  Prisma,
} from '@prisma/client';
import { ErrorCode } from '@gitpronet/shared';
import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../prisma/prisma.service';

export interface VerifiedOidcIdentityClaims {
  issuer: string;
  subject: string;
  email?: string;
  emailVerified?: boolean;
  phoneNumber?: string;
  phoneNumberVerified?: boolean;
  name?: string;
  givenName?: string;
  familyName?: string;
}

export interface IdentityResolutionResult {
  person: Person;
  authIdentity: AuthIdentity;
  isNewPerson: boolean;
  linkedViaVerifiedContact: boolean;
}

@Injectable()
export class IdentityResolutionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
  ) {}

  async resolveFromOidcClaims(
    claims: VerifiedOidcIdentityClaims,
    meta?: { requestId?: string; ipHash?: string },
  ): Promise<IdentityResolutionResult> {
    if (!claims.issuer || !claims.subject) {
      throw new UnauthorizedException({
        errorCode: ErrorCode.UNAUTHORIZED,
        message: 'OIDC claims must contain trusted issuer and subject',
      });
    }

    const existingIdentity = await this.prisma.authIdentity.findUnique({
      where: {
        issuer_subject: {
          issuer: claims.issuer,
          subject: claims.subject,
        },
      },
      include: { person: true },
    });

    if (existingIdentity) {
      if (existingIdentity.revokedAt !== null || existingIdentity.person.status !== 'ACTIVE') {
        await this.auditService.recordEvent({
          actorPersonId: existingIdentity.personId,
          action: 'AUTH_IDENTITY_REVOKED_REJECTED',
          objectType: 'AuthIdentity',
          objectId: existingIdentity.id,
          reason:
            existingIdentity.revokedAt !== null
              ? 'Revoked identity attempted authentication'
              : 'Inactive person attempted authentication',
          requestId: meta?.requestId,
          ipHash: meta?.ipHash,
        });
        throw new UnauthorizedException({
          errorCode: ErrorCode.IDENTITY_REVOKED,
          message: 'This identity has been revoked or suspended',
        });
      }

      const updated = await this.prisma.authIdentity.update({
        where: { id: existingIdentity.id },
        data: { lastVerifiedAt: new Date() },
      });

      return {
        person: existingIdentity.person,
        authIdentity: updated,
        isNewPerson: false,
        linkedViaVerifiedContact: false,
      };
    }

    // Attempt atomic creation or verified-contact resolution, handling concurrent first-time login races
    try {
      return await this.createOrLinkAtomically(claims, meta);
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        const raced = await this.prisma.authIdentity.findUnique({
          where: {
            issuer_subject: {
              issuer: claims.issuer,
              subject: claims.subject,
            },
          },
          include: { person: true },
        });
        if (raced) {
          if (raced.revokedAt !== null) {
            throw new UnauthorizedException({
              errorCode: ErrorCode.IDENTITY_REVOKED,
              message: 'This identity has been revoked',
            });
          }
          return {
            person: raced.person,
            authIdentity: raced,
            isNewPerson: false,
            linkedViaVerifiedContact: false,
          };
        }
      }
      throw error;
    }
  }

  private async createOrLinkAtomically(
    claims: VerifiedOidcIdentityClaims,
    meta?: { requestId?: string; ipHash?: string },
  ): Promise<IdentityResolutionResult> {
    const normalizedEmail =
      claims.email && claims.emailVerified === true ? claims.email.trim().toLowerCase() : undefined;
    const normalizedPhone =
      claims.phoneNumber &&
      claims.phoneNumberVerified === true &&
      /^\+[1-9][0-9]{1,14}$/.test(claims.phoneNumber.trim())
        ? claims.phoneNumber.trim()
        : undefined;

    return this.prisma.$transaction(async (tx) => {
      // Only consider linking to an existing Person if the OIDC provider explicitly verified
      // the contact AND the existing Contact is verified and active AND does not collide with
      // another active AuthIdentity for the same issuer (preventing silent hijacking).
      const verifiedContacts = await tx.contact.findMany({
        where: {
          verifiedAt: { not: null },
          releasedAt: null,
          OR: [
            ...(normalizedEmail
              ? [{ contactType: ContactType.EMAIL, valueNormalized: normalizedEmail }]
              : []),
            ...(normalizedPhone
              ? [{ contactType: ContactType.PHONE, valueNormalized: normalizedPhone }]
              : []),
          ],
        },
        include: {
          person: {
            include: {
              authIdentities: {
                where: { issuer: claims.issuer },
              },
            },
          },
        },
      });

      if (verifiedContacts.length > 0) {
        const distinctPersonIds = new Set(verifiedContacts.map((c) => c.personId));
        if (distinctPersonIds.size > 1) {
          throw new ConflictException({
            errorCode: ErrorCode.CONFLICT,
            message:
              'Verified contact claims match multiple identities; explicit identity linking required',
          });
        }

        const matchedContact = verifiedContacts[0]!;
        if (matchedContact.person.status !== 'ACTIVE') {
          throw new UnauthorizedException({
            errorCode: ErrorCode.IDENTITY_REVOKED,
            message: 'Associated person account is inactive; linking rejected',
          });
        }

        const hasRevokedForIssuer = matchedContact.person.authIdentities.some(
          (ai) => ai.revokedAt !== null,
        );
        if (hasRevokedForIssuer) {
          await tx.$executeRaw`SELECT set_config('app.audit_write_system', 'true', true)`;
          await this.auditService.recordEvent(
            {
              actorPersonId: matchedContact.personId,
              action: 'AUTH_REVOKED_IDENTITY_RELINK_BLOCKED',
              objectType: 'Person',
              objectId: matchedContact.personId,
              reason:
                'Blocked automatic verified-contact relinking after prior revocation on issuer',
              requestId: meta?.requestId,
              ipHash: meta?.ipHash,
              afterState: { issuer: claims.issuer },
            },
            tx,
          );
          throw new UnauthorizedException({
            errorCode: ErrorCode.IDENTITY_REVOKED,
            message:
              'A previous identity for this provider was revoked; automatic relinking is prohibited',
          });
        }

        if (matchedContact.person.authIdentities.length > 0) {
          throw new ConflictException({
            errorCode: ErrorCode.CONFLICT,
            message:
              'Verified contact already linked to another subject for this identity provider; explicit linking required',
          });
        }

        const linkedIdentity = await tx.authIdentity.create({
          data: {
            personId: matchedContact.personId,
            issuer: claims.issuer,
            subject: claims.subject,
            providerType: 'OIDC',
            lastVerifiedAt: new Date(),
          },
        });

        await tx.contactOwnershipHistory.create({
          data: {
            contactId: matchedContact.id,
            personId: matchedContact.personId,
            eventType: ContactOwnershipEventType.VERIFIED,
            reason: 'Linked new OIDC AuthIdentity via provider-verified contact claim',
          },
        });

        await tx.$executeRaw`SELECT set_config('app.audit_write_system', 'true', true)`;
        await this.auditService.recordEvent(
          {
            actorPersonId: matchedContact.personId,
            action: 'IDENTITY_LINKED_VERIFIED_CONTACT',
            objectType: 'AuthIdentity',
            objectId: linkedIdentity.id,
            reason: 'Linked via verified OIDC contact claim',
            requestId: meta?.requestId,
            ipHash: meta?.ipHash,
            afterState: { issuer: claims.issuer, contactType: matchedContact.contactType },
          },
          tx,
        );

        return {
          person: matchedContact.person,
          authIdentity: linkedIdentity,
          isNewPerson: false,
          linkedViaVerifiedContact: true,
        };
      }

      // Create brand new global Person + AuthIdentity (never creates Membership automatically)
      const displayName =
        claims.name?.trim() ||
        [claims.givenName, claims.familyName].filter(Boolean).join(' ').trim() ||
        null;

      const person = await tx.person.create({
        data: {
          legalName: displayName,
          preferredName: claims.givenName?.trim() || displayName,
        },
      });

      const authIdentity = await tx.authIdentity.create({
        data: {
          personId: person.id,
          issuer: claims.issuer,
          subject: claims.subject,
          providerType: 'OIDC',
          lastVerifiedAt: new Date(),
        },
      });

      if (normalizedEmail) {
        const contact = await tx.contact.create({
          data: {
            personId: person.id,
            contactType: ContactType.EMAIL,
            valueNormalized: normalizedEmail,
            isPrimary: true,
            verifiedAt: new Date(),
          },
        });
        await tx.contactOwnershipHistory.create({
          data: {
            contactId: contact.id,
            personId: person.id,
            eventType: ContactOwnershipEventType.VERIFIED,
            reason: 'Initial OIDC verified email claim',
          },
        });
      }

      if (normalizedPhone) {
        const contact = await tx.contact.create({
          data: {
            personId: person.id,
            contactType: ContactType.PHONE,
            valueNormalized: normalizedPhone,
            isPrimary: !normalizedEmail,
            verifiedAt: new Date(),
          },
        });
        await tx.contactOwnershipHistory.create({
          data: {
            contactId: contact.id,
            personId: person.id,
            eventType: ContactOwnershipEventType.VERIFIED,
            reason: 'Initial OIDC verified phone claim',
          },
        });
      }

      await tx.$executeRaw`SELECT set_config('app.audit_write_system', 'true', true)`;
      await this.auditService.recordEvent(
        {
          actorPersonId: person.id,
          action: 'IDENTITY_PERSON_CREATED',
          objectType: 'Person',
          objectId: person.id,
          reason: 'First-time OIDC authentication',
          requestId: meta?.requestId,
          ipHash: meta?.ipHash,
          afterState: { issuer: claims.issuer },
        },
        tx,
      );

      return {
        person,
        authIdentity,
        isNewPerson: true,
        linkedViaVerifiedContact: false,
      };
    });
  }
}
