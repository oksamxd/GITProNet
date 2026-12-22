import * as crypto from 'crypto';
import {
  BadRequestException,
  ConflictException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ContactOwnershipEventType, ContactType, Prisma } from '@prisma/client';
import {
  type RegistrationContactChallengeResponse,
  type RegistrationContactStatusItem,
} from '@gitpronet/types';
import { ErrorCode, StructuredLogger } from '@gitpronet/shared';
import { AuditService } from '../audit/audit.service';
import { CryptoTokenService } from '../auth/crypto-token.service';
import { loadApiEnv } from '../config/env.loader';
import { PrismaService } from '../prisma/prisma.service';

export interface OtpDispatchPayload {
  contactType: 'EMAIL' | 'PHONE';
  destination: string;
  otpCode: string;
  expiresAt: Date;
}

export interface OtpDispatchResult {
  provider: string;
  status: 'SENT' | 'PENDING_PROVIDER_CONFIG';
  providerMessageId?: string;
}

@Injectable()
export class ContactOtpDeliveryAdapter {
  private readonly logger = new StructuredLogger('gitpronet-api');

  async dispatchOtp(payload: OtpDispatchPayload): Promise<OtpDispatchResult> {
    const env = loadApiEnv();

    if (payload.contactType === 'EMAIL') {
      if (env.EMAIL_PROVIDER === 'resend' && env.RESEND_API_KEY && env.EMAIL_FROM) {
        const res = await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${env.RESEND_API_KEY}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            from: env.EMAIL_FROM,
            to: [payload.destination],
            subject: 'GITProNet Membership Contact Verification Code',
            text: `Your GITProNet verification code is ${payload.otpCode}. It expires at ${payload.expiresAt.toISOString()}.`,
          }),
        });
        if (!res.ok) {
          throw new BadRequestException({
            errorCode: ErrorCode.INTERNAL_ERROR,
            message: 'Email verification delivery provider rejected request',
          });
        }
        const json = (await res.json().catch(() => ({}))) as { id?: string };
        return {
          provider: 'resend',
          status: 'SENT',
          providerMessageId: json.id,
        };
      }

      this.logger.info(
        'Email OTP delivery provider not configured; challenge queued without external send',
        {
          provider: env.EMAIL_PROVIDER,
        },
      );
      return {
        provider: 'unconfigured',
        status: 'PENDING_PROVIDER_CONFIG',
      };
    }

    if (env.SMS_PROVIDER === 'webhook' && env.SMS_WEBHOOK_URL) {
      const res = await fetch(env.SMS_WEBHOOK_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(env.SMS_API_KEY ? { Authorization: `Bearer ${env.SMS_API_KEY}` } : {}),
        },
        body: JSON.stringify({
          to: payload.destination,
          message: `Your GITProNet verification code is ${payload.otpCode}.`,
          expiresAt: payload.expiresAt.toISOString(),
        }),
      });
      if (!res.ok) {
        throw new BadRequestException({
          errorCode: ErrorCode.INTERNAL_ERROR,
          message: 'SMS verification delivery provider rejected request',
        });
      }
      const json = (await res.json().catch(() => ({}))) as { messageId?: string };
      return {
        provider: 'sms-webhook',
        status: 'SENT',
        providerMessageId: json.messageId,
      };
    }

    this.logger.info(
      'SMS OTP delivery provider not configured; challenge queued without external send',
      {
        provider: env.SMS_PROVIDER,
      },
    );
    return {
      provider: 'unconfigured',
      status: 'PENDING_PROVIDER_CONFIG',
    };
  }
}

function maskDestination(contactType: ContactType, valueNormalized: string): string {
  if (contactType === ContactType.EMAIL) {
    const [local, domain] = valueNormalized.split('@');
    if (!local || !domain) return '***';
    const prefix = local.slice(0, 2);
    return `${prefix}***@${domain}`;
  }
  if (valueNormalized.length <= 4) return '***';
  return `${valueNormalized.slice(0, 3)}****${valueNormalized.slice(-4)}`;
}

@Injectable()
export class ContactVerificationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cryptoTokenService: CryptoTokenService,
    private readonly auditService: AuditService,
    private readonly deliveryAdapter: ContactOtpDeliveryAdapter,
  ) {}

  private normalizeValue(contactType: ContactType, rawValue: string): string {
    return contactType === ContactType.EMAIL ? rawValue.trim().toLowerCase() : rawValue.trim();
  }

  private hashOtp(challengeId: string, otpCode: string): string {
    const env = loadApiEnv();
    return crypto
      .createHmac('sha256', env.SESSION_SECRET)
      .update(`contact-otp:${challengeId}:${otpCode}`)
      .digest('hex');
  }

  async listPersonContacts(personId: string): Promise<RegistrationContactStatusItem[]> {
    const contacts = await this.prisma.contact.findMany({
      where: {
        personId,
        releasedAt: null,
      },
      orderBy: [{ contactType: 'asc' }, { createdAt: 'asc' }],
    });

    return contacts.map((c) => ({
      id: c.id,
      contactType: c.contactType,
      valueNormalized: c.valueNormalized,
      isPrimary: c.isPrimary,
      verifiedAt: c.verifiedAt ? c.verifiedAt.toISOString() : null,
    }));
  }

  async initiateChallenge(params: {
    personId: string;
    applicationId?: string;
    countryId?: string;
    contactType: ContactType;
    rawValue: string;
    requestId?: string;
    ipHash?: string;
  }): Promise<RegistrationContactChallengeResponse> {
    const valueNormalized = this.normalizeValue(params.contactType, params.rawValue);

    // Never allow claiming an active verified contact owned by a different Person
    const ownerConflict = await this.prisma.contact.findFirst({
      where: {
        contactType: params.contactType,
        valueNormalized,
        verifiedAt: { not: null },
        releasedAt: null,
        personId: { not: params.personId },
      },
    });
    if (ownerConflict) {
      await this.prisma.runInContext(
        {
          countryId: params.countryId ?? null,
          personId: params.personId,
          role: 'SELF_ONBOARDING',
          allowSensitiveInclusion: false,
          allowSystemAuditWrite: true,
        },
        (auditTx) =>
          this.auditService.recordEvent(
            {
              actorPersonId: params.personId,
              actorRole: 'SELF_ONBOARDING',
              action: 'CONTACT_VERIFICATION_OWNERSHIP_CONFLICT',
              countryId: params.countryId ?? null,
              objectType: 'Contact',
              objectId: ownerConflict.id,
              reason: `Blocked attempt to claim verified ${params.contactType} belonging to another person`,
              requestId: params.requestId,
              ipHash: params.ipHash,
            },
            auditTx,
          ),
      );
      throw new ConflictException({
        errorCode: ErrorCode.CONFLICT,
        message: `This ${params.contactType.toLowerCase()} is already verified under another identity`,
      });
    }

    const challengeId = crypto.randomUUID();
    const otpNumeric = crypto.randomInt(0, 1_000_000).toString().padStart(6, '0');
    const codeHash = this.hashOtp(challengeId, otpNumeric);
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000);

    const dispatch = await this.deliveryAdapter.dispatchOtp({
      contactType: params.contactType,
      destination: valueNormalized,
      otpCode: otpNumeric,
      expiresAt,
    });

    await this.prisma.runInContext(
      {
        countryId: params.countryId ?? null,
        personId: params.personId,
        role: 'SELF_ONBOARDING',
        allowSensitiveInclusion: false,
        allowSystemAuditWrite: true,
      },
      async (tx) => {
        const now = new Date();
        const windowStart = new Date(now.getTime() - 10 * 60 * 1000);
        const recentCount = await tx.registrationContactVerification.count({
          where: {
            personId: params.personId,
            contactType: params.contactType,
            valueNormalized,
            createdAt: { gte: windowStart },
          },
        });
        if (recentCount >= 5) {
          throw new HttpException(
            {
              errorCode: ErrorCode.TOO_MANY_REQUESTS,
              message:
                'Too many OTP requests for this contact; wait before requesting another code',
            },
            HttpStatus.TOO_MANY_REQUESTS,
          );
        }

        // Invalidate any prior active unverified challenges for the same person + contact
        await tx.registrationContactVerification.updateMany({
          where: {
            personId: params.personId,
            contactType: params.contactType,
            valueNormalized,
            verifiedAt: null,
            expiresAt: { gt: now },
          },
          data: {
            expiresAt: now,
            attempts: 5,
          },
        });

        await tx.registrationContactVerification.create({
          data: {
            id: challengeId,
            personId: params.personId,
            applicationId: params.applicationId ?? null,
            countryId: params.countryId ?? null,
            contactType: params.contactType,
            valueNormalized,
            codeHash,
            deliveryProvider: dispatch.provider,
            providerMessageId: dispatch.providerMessageId ?? null,
            expiresAt,
          },
        });

        await this.auditService.recordEvent(
          {
            actorPersonId: params.personId,
            actorRole: 'SELF_ONBOARDING',
            action: 'CONTACT_VERIFICATION_CHALLENGE_ISSUED',
            countryId: params.countryId ?? null,
            objectType: 'RegistrationContactVerification',
            objectId: challengeId,
            reason: `Issued ${params.contactType} verification challenge via ${dispatch.provider}`,
            requestId: params.requestId,
            ipHash: params.ipHash,
            critical: true,
          },
          tx,
        );
      },
    );

    return {
      challengeId,
      contactType: params.contactType,
      maskedDestination: maskDestination(params.contactType, valueNormalized),
      deliveryProvider: dispatch.provider,
      deliveryStatus: dispatch.status,
      expiresAt: expiresAt.toISOString(),
    };
  }

  async verifyChallenge(params: {
    personId: string;
    challengeId: string;
    otpCode: string;
    requestId?: string;
    ipHash?: string;
  }): Promise<RegistrationContactStatusItem> {
    const result = await this.prisma.runInContext<
      | { outcome: 'VERIFIED'; contact: RegistrationContactStatusItem }
      | { outcome: 'INVALID'; countryId: string | null; attempts: number }
    >(
      {
        countryId: null,
        personId: params.personId,
        role: 'SELF_ONBOARDING',
        allowSensitiveInclusion: false,
        allowSystemAuditWrite: true,
      },
      async (tx) => {
        await tx.$executeRaw`
          SELECT "id" FROM "public"."registration_contact_verifications"
          WHERE "id" = ${params.challengeId}::uuid FOR UPDATE
        `;

        const challenge = await tx.registrationContactVerification.findUnique({
          where: { id: params.challengeId },
        });
        if (!challenge || challenge.personId !== params.personId) {
          throw new NotFoundException({
            errorCode: ErrorCode.NOT_FOUND,
            message: 'Contact verification challenge was not found',
          });
        }

        if (challenge.verifiedAt !== null) {
          throw new ConflictException({
            errorCode: ErrorCode.CONFLICT,
            message: 'Verification challenge has already been consumed',
          });
        }

        const now = new Date();
        if (challenge.expiresAt <= now) {
          throw new BadRequestException({
            errorCode: ErrorCode.VALIDATION_FAILED,
            message: 'Verification code has expired; request a new code',
          });
        }

        if (challenge.attempts >= challenge.maxAttempts) {
          throw new HttpException(
            {
              errorCode: ErrorCode.TOO_MANY_REQUESTS,
              message: 'Maximum OTP verification attempts exceeded',
            },
            HttpStatus.TOO_MANY_REQUESTS,
          );
        }

        const submittedHash = this.hashOtp(challenge.id, params.otpCode.trim());
        const expectedBuf = Buffer.from(challenge.codeHash, 'hex');
        const submittedBuf = Buffer.from(submittedHash, 'hex');
        const hashMatches =
          expectedBuf.length === submittedBuf.length &&
          crypto.timingSafeEqual(expectedBuf, submittedBuf);

        if (!hashMatches) {
          // Return INVALID rather than throwing inside the transaction so the incremented
          // failed-attempt counter commits durably to PostgreSQL.
          const updatedChallenge = await tx.registrationContactVerification.update({
            where: { id: challenge.id },
            data: { attempts: { increment: 1 } },
            select: { attempts: true, countryId: true },
          });
          return {
            outcome: 'INVALID',
            countryId: updatedChallenge.countryId,
            attempts: updatedChallenge.attempts,
          };
        }

        // Re-check ownership conflict atomically before marking verified
        const conflict = await tx.contact.findFirst({
          where: {
            contactType: challenge.contactType,
            valueNormalized: challenge.valueNormalized,
            verifiedAt: { not: null },
            releasedAt: null,
            personId: { not: params.personId },
          },
        });
        if (conflict) {
          throw new ConflictException({
            errorCode: ErrorCode.CONFLICT,
            message: 'Verified contact belongs to another person',
          });
        }

        const consumed = await tx.registrationContactVerification.updateMany({
          where: {
            id: challenge.id,
            verifiedAt: null,
            attempts: { lt: challenge.maxAttempts },
          },
          data: { verifiedAt: now },
        });
        if (consumed.count === 0) {
          throw new ConflictException({
            errorCode: ErrorCode.CONFLICT,
            message: 'Verification challenge has already been consumed',
          });
        }

        await tx.$executeRaw`
          SELECT "id" FROM "public"."persons" WHERE "id" = ${params.personId}::uuid FOR UPDATE
        `;

        let contact = await tx.contact.findFirst({
          where: {
            personId: params.personId,
            contactType: challenge.contactType,
            valueNormalized: challenge.valueNormalized,
            releasedAt: null,
          },
        });

        await tx.contact.updateMany({
          where: {
            personId: params.personId,
            contactType: challenge.contactType,
            isPrimary: true,
            releasedAt: null,
            ...(contact ? { id: { not: contact.id } } : {}),
          },
          data: { isPrimary: false },
        });

        if (contact) {
          contact = await tx.contact.update({
            where: { id: contact.id },
            data: { verifiedAt: now, isPrimary: true },
          });
        } else {
          try {
            contact = await tx.contact.create({
              data: {
                personId: params.personId,
                contactType: challenge.contactType,
                valueNormalized: challenge.valueNormalized,
                isPrimary: true,
                verifiedAt: now,
              },
            });
          } catch (error) {
            if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
              throw new ConflictException({
                errorCode: ErrorCode.CONFLICT,
                message: 'Verified contact is already claimed',
              });
            }
            throw error;
          }

          await tx.contactOwnershipHistory.create({
            data: {
              contactId: contact.id,
              personId: params.personId,
              eventType: ContactOwnershipEventType.CLAIMED,
              reason: 'Claimed during registration contact verification',
            },
          });
        }

        await tx.contactOwnershipHistory.create({
          data: {
            contactId: contact.id,
            personId: params.personId,
            eventType: ContactOwnershipEventType.VERIFIED,
            reason: `Verified via ${challenge.deliveryProvider} OTP`,
          },
        });

        await this.auditService.recordEvent(
          {
            actorPersonId: params.personId,
            actorRole: 'SELF_ONBOARDING',
            action: 'REGISTRATION_CONTACT_VERIFIED',
            countryId: challenge.countryId,
            objectType: 'Contact',
            objectId: contact.id,
            reason: `Verified ${challenge.contactType} contact`,
            requestId: params.requestId,
            ipHash: params.ipHash,
            critical: true,
          },
          tx,
        );

        return {
          outcome: 'VERIFIED',
          contact: {
            id: contact.id,
            contactType: contact.contactType,
            valueNormalized: contact.valueNormalized,
            isPrimary: contact.isPrimary,
            verifiedAt: contact.verifiedAt ? contact.verifiedAt.toISOString() : null,
          },
        };
      },
    );

    if (result.outcome === 'INVALID') {
      await this.prisma.runInContext(
        {
          countryId: result.countryId,
          personId: params.personId,
          role: 'SELF_ONBOARDING',
          allowSensitiveInclusion: false,
          allowSystemAuditWrite: true,
        },
        (auditTx) =>
          this.auditService.recordEvent(
            {
              actorPersonId: params.personId,
              actorRole: 'SELF_ONBOARDING',
              action: 'CONTACT_VERIFICATION_FAILED_ATTEMPT',
              countryId: result.countryId,
              objectType: 'RegistrationContactVerification',
              objectId: params.challengeId,
              reason: `Failed OTP verification attempt #${result.attempts}`,
              requestId: params.requestId,
              ipHash: params.ipHash,
            },
            auditTx,
          ),
      );
      throw new BadRequestException({
        errorCode: ErrorCode.VALIDATION_FAILED,
        message: 'Invalid verification code',
      });
    }

    return result.contact;
  }
}
