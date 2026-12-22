import * as crypto from 'crypto';
import * as path from 'path';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  ChapterStatus,
  ContactOwnershipEventType,
  MembershipType,
  Prisma,
  ProfessionalGroup,
  RegistrationDocumentScanStatus,
  RegistrationDocumentUploadStatus,
  RegistrationStatus,
} from '@prisma/client';
import {
  type FundingStatus as DomainFundingStatus,
  type MemberChapterSummary,
  type MemberLocationBreadcrumb,
  type MemberPhotoPresignResponse,
  type MemberProfilePhotoItem,
  type MemberWorkspaceProfile,
  type RegistrationStatus as DomainRegistrationStatus,
  type SignedDownloadUrlResponse,
} from '@gitpronet/types';
import { ErrorCode } from '@gitpronet/shared';
import { ALLOWED_MEMBER_PHOTO_MIMES } from '@gitpronet/validation';
import { AuditService } from '../audit/audit.service';
import { type RequestSecurityContext } from '../common/context/security-context';
import { loadApiEnv } from '../config/env.loader';
import { PrismaService } from '../prisma/prisma.service';
import { MalwareScannerService } from '../storage/malware-scanner.service';
import { ObjectStorageService } from '../storage/object-storage.service';
import {
  type FinalizeMemberPhotoUploadDto,
  type InitiateMemberPhotoUploadDto,
  type UpdateMemberProfileDto,
} from './members.dto';

const PHOTO_MIME_EXTENSION_MAP: Record<'image/jpeg' | 'image/png' | 'image/webp', string[]> = {
  'image/jpeg': ['.jpg', '.jpeg'],
  'image/png': ['.png'],
  'image/webp': ['.webp'],
};

@Injectable()
export class MembersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly storageService: ObjectStorageService,
    private readonly malwareScanner: MalwareScannerService,
  ) {}

  private requireCountryId(ctx: RequestSecurityContext): string {
    if (!ctx.countryId) {
      throw new ForbiddenException({
        errorCode: ErrorCode.COUNTRY_ACCESS_DENIED,
        message: 'An authorized active country context is required',
      });
    }
    return ctx.countryId;
  }

  private computeApiOriginBase(originHint?: string): string {
    if (originHint && /^https?:\/\//i.test(originHint)) {
      return originHint.replace(/\/$/, '');
    }
    const env = loadApiEnv();
    return `http://127.0.0.1:${env.API_PORT}`;
  }

  private toPhotoItem(row: {
    id: string;
    membershipId: string;
    countryId: string;
    fileName: string;
    fileExtension: string;
    declaredMimeType: string;
    detectedMimeType: string | null;
    sizeBytes: bigint | null;
    sha256: string | null;
    uploadStatus: RegistrationDocumentUploadStatus;
    scanStatus: RegistrationDocumentScanStatus;
    scanEngine: string | null;
    scanDetails: string | null;
    scannedAt: Date | null;
    isCurrent: boolean;
    uploadExpiresAt: Date;
    uploadedAt: Date | null;
    createdAt: Date;
  }): MemberProfilePhotoItem {
    return {
      id: row.id,
      membershipId: row.membershipId,
      countryId: row.countryId,
      fileName: row.fileName,
      fileExtension: row.fileExtension,
      declaredMimeType: row.declaredMimeType,
      detectedMimeType: row.detectedMimeType,
      sizeBytes: row.sizeBytes !== null ? Number(row.sizeBytes) : null,
      sha256: row.sha256,
      uploadStatus: row.uploadStatus,
      scanStatus: row.scanStatus,
      scanEngine: row.scanEngine,
      scanDetails: row.scanDetails,
      scannedAt: row.scannedAt ? row.scannedAt.toISOString() : null,
      isCurrent: row.isCurrent,
      uploadExpiresAt: row.uploadExpiresAt.toISOString(),
      uploadedAt: row.uploadedAt ? row.uploadedAt.toISOString() : null,
      createdAt: row.createdAt.toISOString(),
    };
  }

  private async runMemberSelf<T>(
    personId: string,
    countryId: string,
    callback: (tx: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    return this.prisma.runInContext(
      {
        countryId,
        personId,
        role: 'MEMBER_SELF',
        allowSensitiveInclusion: false,
        allowSystemAuditWrite: false,
      },
      callback,
    );
  }

  private async resolveLocationHierarchyAndChapters(
    tx: Prisma.TransactionClient,
    countryId: string,
    primaryLocationId: string | null,
  ): Promise<{
    locationHierarchy: MemberLocationBreadcrumb[];
    associatedChapters: MemberChapterSummary[];
  }> {
    if (!primaryLocationId) {
      return { locationHierarchy: [], associatedChapters: [] };
    }

    const closures = await tx.locationClosure.findMany({
      where: {
        countryId,
        descendantId: primaryLocationId,
      },
      include: {
        ancestor: {
          select: { id: true, level: true, code: true, name: true },
        },
      },
      orderBy: { depth: 'desc' },
    });

    const locationHierarchy: MemberLocationBreadcrumb[] = closures.map((c) => ({
      id: c.ancestor.id,
      level: c.ancestor.level,
      code: c.ancestor.code,
      name: c.ancestor.name,
    }));

    const hierarchyIds = locationHierarchy.map((l) => l.id);
    if (hierarchyIds.length === 0) {
      return { locationHierarchy: [], associatedChapters: [] };
    }

    const scopes = await tx.chapterScope.findMany({
      where: {
        countryId,
        locationId: { in: hierarchyIds },
        chapter: { status: ChapterStatus.ACTIVE },
      },
      include: {
        chapter: { select: { id: true, code: true, name: true } },
      },
      orderBy: { chapter: { name: 'asc' } },
    });

    const seen = new Map<string, MemberChapterSummary>();
    for (const scope of scopes) {
      if (!seen.has(scope.chapter.id)) {
        seen.set(scope.chapter.id, {
          id: scope.chapter.id,
          code: scope.chapter.code,
          name: scope.chapter.name,
        });
      }
    }

    return {
      locationHierarchy,
      associatedChapters: Array.from(seen.values()),
    };
  }

  async getMyProfile(ctx: RequestSecurityContext): Promise<MemberWorkspaceProfile> {
    const countryId = this.requireCountryId(ctx);

    return this.runMemberSelf(ctx.personId, countryId, async (tx) => {
      const membership = await tx.membership.findUnique({
        where: {
          personId_countryId: {
            personId: ctx.personId,
            countryId,
          },
        },
        include: {
          person: {
            select: {
              id: true,
              legalName: true,
              preferredName: true,
              primaryLocale: true,
            },
          },
          country: {
            select: {
              id: true,
              code: true,
              name: true,
              currencyCode: true,
              supportedLanguages: true,
            },
          },
          identifier: {
            select: {
              identifierValue: true,
              issuedAt: true,
            },
          },
          profiles: {
            where: { isCurrent: true },
            take: 1,
            include: {
              primaryLocation: {
                select: { id: true, name: true },
              },
            },
          },
          entitlements: {
            orderBy: { periodStart: 'desc' },
          },
          history: {
            orderBy: [{ version: 'desc' }, { createdAt: 'desc' }],
            take: 25,
          },
          profilePhotos: {
            where: {
              deletedAt: null,
              uploadStatus: {
                in: [
                  RegistrationDocumentUploadStatus.UPLOADED,
                  RegistrationDocumentUploadStatus.PENDING_UPLOAD,
                ],
              },
            },
            orderBy: [{ isCurrent: 'desc' }, { createdAt: 'desc' }],
            take: 1,
          },
        },
      });

      if (!membership) {
        throw new NotFoundException({
          errorCode: ErrorCode.NOT_FOUND,
          message: 'No membership record was found in the active country',
        });
      }

      const currentProfile = membership.profiles[0];
      if (!currentProfile) {
        throw new NotFoundException({
          errorCode: ErrorCode.NOT_FOUND,
          message: 'Current membership profile record was not found',
        });
      }

      const [{ locationHierarchy, associatedChapters }, contacts] = await Promise.all([
        this.resolveLocationHierarchyAndChapters(tx, countryId, currentProfile.primaryLocationId),
        tx.contact.findMany({
          where: {
            personId: ctx.personId,
            releasedAt: null,
          },
          orderBy: [{ contactType: 'asc' }, { isPrimary: 'desc' }, { verifiedAt: 'desc' }],
        }),
      ]);

      const photoRow = membership.profilePhotos[0] ?? null;

      return {
        person: {
          id: membership.person.id,
          legalName: membership.person.legalName,
          preferredName: membership.person.preferredName,
          primaryLocale: membership.person.primaryLocale,
        },
        country: {
          id: membership.country.id,
          code: membership.country.code,
          name: membership.country.name,
          currencyCode: membership.country.currencyCode,
          supportedLanguages: membership.country.supportedLanguages,
        },
        membership: {
          id: membership.id,
          membershipType: membership.membershipType,
          registrationStatus: membership.registrationStatus as unknown as DomainRegistrationStatus,
          fundingStatus: membership.fundingStatus as unknown as DomainFundingStatus,
          version: membership.version,
          submittedAt: membership.submittedAt ? membership.submittedAt.toISOString() : null,
          verifiedAt: membership.verifiedAt ? membership.verifiedAt.toISOString() : null,
          activatedAt: membership.activatedAt ? membership.activatedAt.toISOString() : null,
          closedAt: membership.closedAt ? membership.closedAt.toISOString() : null,
          createdAt: membership.createdAt.toISOString(),
          updatedAt: membership.updatedAt.toISOString(),
        },
        identifier: membership.identifier
          ? {
              identifierValue: membership.identifier.identifierValue,
              issuedAt: membership.identifier.issuedAt.toISOString(),
            }
          : null,
        profile: {
          id: currentProfile.id,
          version: currentProfile.version,
          fullName: currentProfile.fullName,
          preferredLanguage: currentProfile.preferredLanguage,
          primaryLocationId: currentProfile.primaryLocationId,
          primaryLocationName: currentProfile.primaryLocation?.name ?? null,
          locationHierarchy,
          associatedChapters,
          pincode: currentProfile.pincode,
          professionalGroup: currentProfile.professionalGroup,
          skills: currentProfile.skills,
          experienceYears: currentProfile.experienceYears,
          availabilityStatus: currentProfile.availabilityStatus,
          updatedAt: currentProfile.updatedAt.toISOString(),
        },
        contacts: contacts.map((c) => ({
          id: c.id,
          contactType: c.contactType,
          valueNormalized: c.valueNormalized,
          isPrimary: c.isPrimary,
          verifiedAt: c.verifiedAt ? c.verifiedAt.toISOString() : null,
        })),
        entitlements: membership.entitlements.map((e) => ({
          id: e.id,
          purpose: e.purpose,
          periodStart: e.periodStart.toISOString(),
          periodEnd: e.periodEnd.toISOString(),
          entitlementStatus: e.entitlementStatus,
          fundingStatus: e.fundingStatus as unknown as DomainFundingStatus,
        })),
        history: membership.history.map((h) => ({
          id: h.id,
          version: h.version,
          previousRegistrationStatus:
            (h.previousRegistrationStatus as unknown as DomainRegistrationStatus) ?? null,
          newRegistrationStatus: h.newRegistrationStatus as unknown as DomainRegistrationStatus,
          previousFundingStatus:
            (h.previousFundingStatus as unknown as DomainFundingStatus) ?? null,
          newFundingStatus: h.newFundingStatus as unknown as DomainFundingStatus,
          reason: h.reason,
          createdAt: h.createdAt.toISOString(),
        })),
        profilePhoto: photoRow ? this.toPhotoItem(photoRow) : null,
      };
    });
  }

  async updateMyProfile(
    ctx: RequestSecurityContext,
    dto: UpdateMemberProfileDto,
    meta?: { requestId?: string; ipHash?: string },
  ): Promise<MemberWorkspaceProfile> {
    const countryId = this.requireCountryId(ctx);

    await this.runMemberSelf(ctx.personId, countryId, async (tx) => {
      await tx.$executeRaw`
        SELECT "id" FROM "public"."persons" WHERE "id" = ${ctx.personId}::uuid FOR UPDATE
      `;

      const membership = await tx.membership.findUnique({
        where: {
          personId_countryId: {
            personId: ctx.personId,
            countryId,
          },
        },
        include: {
          country: {
            select: { id: true, supportedLanguages: true },
          },
          person: {
            select: { id: true, legalName: true, preferredName: true, primaryLocale: true },
          },
          profiles: {
            where: { isCurrent: true },
            take: 1,
          },
        },
      });

      if (!membership) {
        throw new NotFoundException({
          errorCode: ErrorCode.NOT_FOUND,
          message: 'No membership record was found in the active country',
        });
      }

      if (membership.registrationStatus !== RegistrationStatus.VERIFIED) {
        throw new ConflictException({
          errorCode: ErrorCode.CONFLICT,
          message: `Membership in status ${membership.registrationStatus} cannot edit profile details`,
        });
      }

      const currentProfile = membership.profiles[0];
      if (!currentProfile) {
        throw new NotFoundException({
          errorCode: ErrorCode.NOT_FOUND,
          message: 'Current membership profile record was not found',
        });
      }

      if (currentProfile.version !== dto.version) {
        throw new ConflictException({
          errorCode: ErrorCode.CONFLICT,
          message: `Stale profile version ${dto.version}; latest version is ${currentProfile.version}`,
        });
      }

      const normalizedLanguage = dto.preferredLanguage.trim().toLowerCase();
      const allowedLangs = membership.country.supportedLanguages.map((l) => l.toLowerCase());
      if (allowedLangs.length > 0 && !allowedLangs.includes(normalizedLanguage)) {
        throw new BadRequestException({
          errorCode: ErrorCode.VALIDATION_FAILED,
          message: `Language '${dto.preferredLanguage}' is not supported by this country`,
        });
      }

      if (dto.primaryLocationId !== null) {
        const location = await tx.location.findUnique({
          where: {
            countryId_id: {
              countryId,
              id: dto.primaryLocationId,
            },
          },
          select: { id: true, isActive: true },
        });
        if (!location || !location.isActive) {
          throw new BadRequestException({
            errorCode: ErrorCode.VALIDATION_FAILED,
            message: 'Selected location does not exist or is inactive in the active country',
          });
        }
      }

      if (
        membership.membershipType === MembershipType.STUDENT &&
        dto.professionalGroup !== undefined &&
        dto.professionalGroup !== null
      ) {
        throw new BadRequestException({
          errorCode: ErrorCode.VALIDATION_FAILED,
          message:
            'Student members cannot select a professional group; category reclassification requires administrative review',
        });
      }

      const normalizedSkills = Array.from(
        new Set((dto.skills ?? []).map((s) => s.trim()).filter((s) => s.length > 0)),
      );

      const nextProfessionalGroup =
        membership.membershipType === MembershipType.STUDENT
          ? null
          : dto.professionalGroup !== undefined
            ? (dto.professionalGroup as ProfessionalGroup | null)
            : currentProfile.professionalGroup;

      await tx.membershipProfile.update({
        where: { id: currentProfile.id },
        data: { isCurrent: false },
      });

      const nextProfile = await tx.membershipProfile.create({
        data: {
          membershipId: membership.id,
          countryId,
          version: currentProfile.version + 1,
          isCurrent: true,
          fullName: dto.fullName.trim(),
          preferredLanguage: normalizedLanguage,
          primaryLocationId: dto.primaryLocationId,
          pincode: dto.pincode ? dto.pincode.trim() : null,
          professionalGroup: nextProfessionalGroup,
          skills: normalizedSkills,
          experienceYears:
            dto.experienceYears !== undefined
              ? dto.experienceYears
              : currentProfile.experienceYears,
          availabilityStatus:
            dto.availabilityStatus !== undefined
              ? dto.availabilityStatus
                ? dto.availabilityStatus.trim()
                : null
              : currentProfile.availabilityStatus,
        },
      });

      await tx.person.update({
        where: { id: ctx.personId },
        data: {
          legalName: dto.fullName.trim(),
          preferredName:
            dto.preferredName !== undefined
              ? dto.preferredName
                ? dto.preferredName.trim()
                : null
              : membership.person.preferredName,
          primaryLocale: normalizedLanguage,
        },
      });

      await this.auditService.recordEvent(
        {
          actorPersonId: ctx.personId,
          actorRole: 'MEMBER_SELF',
          action: 'MEMBER_PROFILE_UPDATED',
          countryId,
          objectType: 'MembershipProfile',
          objectId: nextProfile.id,
          reason: `Updated member profile from version ${currentProfile.version} to ${nextProfile.version}`,
          requestId: meta?.requestId,
          ipHash: meta?.ipHash,
          beforeState: {
            version: currentProfile.version,
            fullName: currentProfile.fullName,
            preferredLanguage: currentProfile.preferredLanguage,
            primaryLocationId: currentProfile.primaryLocationId,
            pincode: currentProfile.pincode,
            professionalGroup: currentProfile.professionalGroup,
            availabilityStatus: currentProfile.availabilityStatus,
          },
          afterState: {
            version: nextProfile.version,
            fullName: nextProfile.fullName,
            preferredLanguage: nextProfile.preferredLanguage,
            primaryLocationId: nextProfile.primaryLocationId,
            pincode: nextProfile.pincode,
            professionalGroup: nextProfile.professionalGroup,
            availabilityStatus: nextProfile.availabilityStatus,
          },
          critical: true,
        },
        tx,
      );
    });

    return this.getMyProfile(ctx);
  }

  async setPrimaryContact(
    ctx: RequestSecurityContext,
    contactId: string,
    meta?: { requestId?: string; ipHash?: string },
  ) {
    const countryId = this.requireCountryId(ctx);

    return this.runMemberSelf(ctx.personId, countryId, async (tx) => {
      await tx.$executeRaw`
        SELECT "id" FROM "public"."persons" WHERE "id" = ${ctx.personId}::uuid FOR UPDATE
      `;

      const contact = await tx.contact.findUnique({ where: { id: contactId } });
      if (!contact || contact.personId !== ctx.personId || contact.releasedAt !== null) {
        throw new NotFoundException({
          errorCode: ErrorCode.NOT_FOUND,
          message: 'Contact record was not found',
        });
      }
      if (!contact.verifiedAt) {
        throw new BadRequestException({
          errorCode: ErrorCode.VALIDATION_FAILED,
          message: 'Only verified contacts can be marked as primary',
        });
      }

      await tx.contact.updateMany({
        where: {
          personId: ctx.personId,
          contactType: contact.contactType,
          isPrimary: true,
          releasedAt: null,
          id: { not: contact.id },
        },
        data: { isPrimary: false },
      });

      const updated = await tx.contact.update({
        where: { id: contact.id },
        data: { isPrimary: true },
      });

      await this.auditService.recordEvent(
        {
          actorPersonId: ctx.personId,
          actorRole: 'MEMBER_SELF',
          action: 'MEMBER_CONTACT_PRIMARY_CHANGED',
          countryId,
          objectType: 'Contact',
          objectId: updated.id,
          reason: `Set ${updated.contactType} contact as primary`,
          requestId: meta?.requestId,
          ipHash: meta?.ipHash,
          critical: true,
        },
        tx,
      );

      return {
        id: updated.id,
        contactType: updated.contactType,
        valueNormalized: updated.valueNormalized,
        isPrimary: updated.isPrimary,
        verifiedAt: updated.verifiedAt ? updated.verifiedAt.toISOString() : null,
      };
    });
  }

  async releaseContact(
    ctx: RequestSecurityContext,
    contactId: string,
    meta?: { requestId?: string; ipHash?: string },
  ): Promise<{ released: true; contactId: string }> {
    const countryId = this.requireCountryId(ctx);

    return this.runMemberSelf(ctx.personId, countryId, async (tx) => {
      await tx.$executeRaw`
        SELECT "id" FROM "public"."persons" WHERE "id" = ${ctx.personId}::uuid FOR UPDATE
      `;

      const contact = await tx.contact.findUnique({ where: { id: contactId } });
      if (!contact || contact.personId !== ctx.personId) {
        throw new NotFoundException({
          errorCode: ErrorCode.NOT_FOUND,
          message: 'Contact record was not found',
        });
      }
      if (contact.releasedAt !== null) {
        return { released: true, contactId: contact.id };
      }

      if (contact.verifiedAt !== null) {
        const otherVerifiedCount = await tx.contact.count({
          where: {
            personId: ctx.personId,
            contactType: contact.contactType,
            verifiedAt: { not: null },
            releasedAt: null,
            id: { not: contact.id },
          },
        });
        if (otherVerifiedCount === 0) {
          throw new BadRequestException({
            errorCode: ErrorCode.VALIDATION_FAILED,
            message: `Cannot remove your only verified ${contact.contactType.toLowerCase()} contact; verify a replacement first`,
          });
        }
      }

      const now = new Date();
      await tx.contact.update({
        where: { id: contact.id },
        data: {
          releasedAt: now,
          isPrimary: false,
        },
      });

      if (contact.isPrimary) {
        const fallback = await tx.contact.findFirst({
          where: {
            personId: ctx.personId,
            contactType: contact.contactType,
            verifiedAt: { not: null },
            releasedAt: null,
            id: { not: contact.id },
          },
          orderBy: { verifiedAt: 'desc' },
        });
        if (fallback) {
          await tx.contact.update({
            where: { id: fallback.id },
            data: { isPrimary: true },
          });
        }
      }

      await tx.contactOwnershipHistory.create({
        data: {
          contactId: contact.id,
          personId: ctx.personId,
          previousPersonId: ctx.personId,
          eventType: ContactOwnershipEventType.RELEASED,
          reason: `Member released ${contact.contactType} contact from profile`,
        },
      });

      await this.auditService.recordEvent(
        {
          actorPersonId: ctx.personId,
          actorRole: 'MEMBER_SELF',
          action: 'MEMBER_CONTACT_RELEASED',
          countryId,
          objectType: 'Contact',
          objectId: contact.id,
          reason: `Released ${contact.contactType} contact`,
          requestId: meta?.requestId,
          ipHash: meta?.ipHash,
          critical: true,
        },
        tx,
      );

      return { released: true, contactId: contact.id };
    });
  }

  async initiatePhotoUpload(
    ctx: RequestSecurityContext,
    dto: InitiateMemberPhotoUploadDto,
    meta?: { requestId?: string; ipHash?: string; apiOriginBaseUrl?: string },
  ): Promise<MemberPhotoPresignResponse> {
    const countryId = this.requireCountryId(ctx);
    const env = loadApiEnv();
    const maxPhotoBytes = Math.min(5 * 1024 * 1024, env.REGISTRATION_MAX_FILE_BYTES);

    if (dto.sizeBytes > maxPhotoBytes) {
      throw new BadRequestException({
        errorCode: ErrorCode.VALIDATION_FAILED,
        message: `Profile photograph exceeds maximum permitted size (${maxPhotoBytes} bytes)`,
      });
    }

    const ext = path.extname(dto.fileName.trim()).toLowerCase();
    const allowedExts = PHOTO_MIME_EXTENSION_MAP[dto.declaredMimeType];
    if (!allowedExts || !allowedExts.includes(ext)) {
      throw new BadRequestException({
        errorCode: ErrorCode.VALIDATION_FAILED,
        message: `File extension '${ext || '(none)'}' is not compatible with '${dto.declaredMimeType}'`,
      });
    }

    const { provider, bucket } = this.storageService.getProviderAndBucket();
    const photoId = crypto.randomUUID();

    const created = await this.runMemberSelf(ctx.personId, countryId, async (tx) => {
      const membership = await tx.membership.findUnique({
        where: {
          personId_countryId: {
            personId: ctx.personId,
            countryId,
          },
        },
        select: { id: true, registrationStatus: true },
      });
      if (!membership) {
        throw new NotFoundException({
          errorCode: ErrorCode.NOT_FOUND,
          message: 'Membership record was not found in the active country',
        });
      }
      if (membership.registrationStatus !== RegistrationStatus.VERIFIED) {
        throw new ConflictException({
          errorCode: ErrorCode.CONFLICT,
          message: `Cannot upload profile photo when membership is in status ${membership.registrationStatus}`,
        });
      }

      // Expire lingering unfinalized PENDING_UPLOAD entries and schedule orphan object cleanup
      const stalePending = await tx.memberProfilePhoto.findMany({
        where: {
          membershipId: membership.id,
          uploadStatus: RegistrationDocumentUploadStatus.PENDING_UPLOAD,
        },
        select: {
          id: true,
          storageBucket: true,
          storageKey: true,
        },
      });
      if (stalePending.length > 0) {
        const expireAt = new Date();
        await tx.memberProfilePhoto.updateMany({
          where: {
            id: { in: stalePending.map((item) => item.id) },
          },
          data: {
            uploadStatus: RegistrationDocumentUploadStatus.SUPERSEDED,
            isCurrent: false,
            deletedAt: expireAt,
          },
        });
        for (const stalePhoto of stalePending) {
          const existingPurge = await tx.outboxEvent.findFirst({
            where: { dedupKey: `delete-photo:${stalePhoto.id}` },
            select: { id: true },
          });
          if (!existingPurge) {
            await tx.outboxEvent.create({
              data: {
                countryId,
                aggregateType: 'MemberProfilePhoto',
                aggregateId: stalePhoto.id,
                eventType: 'MEMBER_PHOTO_DELETE_REQUESTED',
                dedupKey: `delete-photo:${stalePhoto.id}`,
                payload: {
                  photoId: stalePhoto.id,
                  storageBucket: stalePhoto.storageBucket,
                  storageKey: stalePhoto.storageKey,
                },
              },
            });
          }
        }
      }

      const storageKey = `members/${countryId}/${membership.id}/photos/${photoId}${ext}`;
      const uploadExpiresAt = new Date(Date.now() + 5 * 60 * 1000);

      const photo = await tx.memberProfilePhoto.create({
        data: {
          id: photoId,
          membershipId: membership.id,
          personId: ctx.personId,
          countryId,
          storageProvider: provider,
          storageBucket: bucket,
          storageKey,
          fileName: path.basename(dto.fileName.trim()).slice(0, 255),
          fileExtension: ext,
          declaredMimeType: dto.declaredMimeType,
          sizeBytes: BigInt(dto.sizeBytes),
          uploadStatus: RegistrationDocumentUploadStatus.PENDING_UPLOAD,
          scanStatus: RegistrationDocumentScanStatus.PENDING_SCAN,
          isCurrent: false,
          uploadExpiresAt,
        },
      });

      await this.auditService.recordEvent(
        {
          actorPersonId: ctx.personId,
          actorRole: 'MEMBER_SELF',
          action: 'MEMBER_PHOTO_UPLOAD_INITIATED',
          countryId,
          objectType: 'MemberProfilePhoto',
          objectId: photo.id,
          reason: `Initiated presigned profile photograph upload (${photo.declaredMimeType})`,
          requestId: meta?.requestId,
          ipHash: meta?.ipHash,
          critical: true,
        },
        tx,
      );

      return photo;
    });

    const presigned = this.storageService.createPresignedUpload({
      bucket: created.storageBucket,
      key: created.storageKey,
      scope: 'member_profile_photo',
      documentId: created.id,
      countryId,
      contentType: created.declaredMimeType,
      maxBytes: maxPhotoBytes,
      apiOriginBaseUrl: this.computeApiOriginBase(meta?.apiOriginBaseUrl),
      ttlSeconds: 300,
    });

    return {
      photo: this.toPhotoItem(created),
      uploadUrl: presigned.uploadUrl,
      uploadMethod: 'PUT',
      requiredHeaders: presigned.requiredHeaders,
      expiresAt: presigned.expiresAt.toISOString(),
    };
  }

  async finalizePhotoUpload(
    ctx: RequestSecurityContext,
    photoId: string,
    dto: FinalizeMemberPhotoUploadDto,
    meta?: { requestId?: string; ipHash?: string },
  ): Promise<MemberProfilePhotoItem> {
    const countryId = this.requireCountryId(ctx);
    const env = loadApiEnv();
    const maxPhotoBytes = Math.min(5 * 1024 * 1024, env.REGISTRATION_MAX_FILE_BYTES);

    const photo = await this.runMemberSelf(ctx.personId, countryId, async (tx) => {
      const existing = await tx.memberProfilePhoto.findUnique({
        where: { id: photoId },
      });
      if (!existing || existing.personId !== ctx.personId || existing.countryId !== countryId) {
        throw new NotFoundException({
          errorCode: ErrorCode.NOT_FOUND,
          message: 'Member profile photograph record was not found',
        });
      }
      if (existing.uploadStatus !== RegistrationDocumentUploadStatus.PENDING_UPLOAD) {
        throw new ConflictException({
          errorCode: ErrorCode.CONFLICT,
          message: `Profile photograph is already in upload status ${existing.uploadStatus}`,
        });
      }
      return existing;
    });

    const verified = await this.storageService.inspectAndVerifyUploadedObject({
      bucket: photo.storageBucket,
      storageKey: photo.storageKey,
      fileExtension: photo.fileExtension,
      maxBytes: maxPhotoBytes,
      expectedSha256: dto.sha256,
      allowedMimeTypes: ALLOWED_MEMBER_PHOTO_MIMES,
    });

    const objectBytes = await this.storageService.readObjectBytes(
      photo.storageBucket,
      photo.storageKey,
    );
    const scanOutcome = await this.malwareScanner.scanBuffer(objectBytes, photo.fileName);

    const finalized = await this.prisma.runInContext(
      {
        countryId,
        personId: ctx.personId,
        role: 'WORKER_SYSTEM',
        allowSensitiveInclusion: false,
        allowSystemAuditWrite: true,
      },
      async (tx) => {
        await tx.$executeRaw`
          SELECT "id" FROM "public"."member_profile_photos"
          WHERE "id" = ${photoId}::uuid FOR UPDATE
        `;

        const locked = await tx.memberProfilePhoto.findUniqueOrThrow({ where: { id: photoId } });
        await tx.$executeRaw`
          SELECT "id" FROM "public"."memberships"
          WHERE "id" = ${locked.membershipId}::uuid FOR UPDATE
        `;
        if (locked.deletedAt !== null) {
          throw new ConflictException({
            errorCode: ErrorCode.CONFLICT,
            message: 'Deleted profile photograph cannot be finalized',
          });
        }
        if (locked.uploadStatus !== RegistrationDocumentUploadStatus.PENDING_UPLOAD) {
          throw new ConflictException({
            errorCode: ErrorCode.CONFLICT,
            message: `Profile photograph is already in upload status ${locked.uploadStatus}`,
          });
        }

        const now = new Date();
        let nextScanStatus: RegistrationDocumentScanStatus =
          RegistrationDocumentScanStatus.PENDING_SCAN;
        if (scanOutcome.status === 'CLEAN') {
          nextScanStatus = RegistrationDocumentScanStatus.CLEAN;
        } else if (scanOutcome.status === 'INFECTED') {
          nextScanStatus = RegistrationDocumentScanStatus.INFECTED;
        } else if (scanOutcome.status === 'SCAN_FAILED') {
          nextScanStatus = RegistrationDocumentScanStatus.SCAN_FAILED;
        }

        const newerCurrent =
          nextScanStatus === RegistrationDocumentScanStatus.CLEAN
            ? await tx.memberProfilePhoto.findFirst({
                where: {
                  membershipId: locked.membershipId,
                  isCurrent: true,
                  id: { not: locked.id },
                  createdAt: { gt: locked.createdAt },
                },
                select: { id: true },
              })
            : null;
        const shouldPromoteCurrent =
          nextScanStatus === RegistrationDocumentScanStatus.CLEAN && !newerCurrent;

        if (shouldPromoteCurrent) {
          const priorCurrent = await tx.memberProfilePhoto.findMany({
            where: {
              membershipId: locked.membershipId,
              isCurrent: true,
              id: { not: locked.id },
            },
            select: { id: true, storageBucket: true, storageKey: true },
          });

          if (priorCurrent.length > 0) {
            await tx.memberProfilePhoto.updateMany({
              where: { id: { in: priorCurrent.map((p) => p.id) } },
              data: {
                isCurrent: false,
                uploadStatus: RegistrationDocumentUploadStatus.SUPERSEDED,
              },
            });

            for (const oldPhoto of priorCurrent) {
              const existingPurge = await tx.outboxEvent.findFirst({
                where: { dedupKey: `delete-photo:${oldPhoto.id}` },
                select: { id: true },
              });
              if (!existingPurge) {
                await tx.outboxEvent.create({
                  data: {
                    countryId,
                    aggregateType: 'MemberProfilePhoto',
                    aggregateId: oldPhoto.id,
                    eventType: 'MEMBER_PHOTO_DELETE_REQUESTED',
                    dedupKey: `delete-photo:${oldPhoto.id}`,
                    payload: {
                      photoId: oldPhoto.id,
                      storageBucket: oldPhoto.storageBucket,
                      storageKey: oldPhoto.storageKey,
                    },
                  },
                });
              }
            }
          }
        }

        const updated = await tx.memberProfilePhoto.update({
          where: { id: locked.id },
          data: {
            detectedMimeType: verified.detectedMimeType,
            sizeBytes: BigInt(verified.sizeBytes),
            sha256: verified.sha256,
            uploadStatus:
              nextScanStatus === RegistrationDocumentScanStatus.CLEAN && newerCurrent
                ? RegistrationDocumentUploadStatus.SUPERSEDED
                : RegistrationDocumentUploadStatus.UPLOADED,
            uploadedAt: now,
            scanStatus: nextScanStatus,
            scanEngine: scanOutcome.provider,
            scanDetails: scanOutcome.details,
            scannedAt: nextScanStatus === RegistrationDocumentScanStatus.PENDING_SCAN ? null : now,
            isCurrent: shouldPromoteCurrent,
          },
        });

        if (nextScanStatus === RegistrationDocumentScanStatus.CLEAN && newerCurrent) {
          const existingPurge = await tx.outboxEvent.findFirst({
            where: { dedupKey: `delete-photo:${updated.id}` },
            select: { id: true },
          });
          if (!existingPurge) {
            await tx.outboxEvent.create({
              data: {
                countryId,
                aggregateType: 'MemberProfilePhoto',
                aggregateId: updated.id,
                eventType: 'MEMBER_PHOTO_DELETE_REQUESTED',
                dedupKey: `delete-photo:${updated.id}`,
                payload: {
                  photoId: updated.id,
                  storageBucket: updated.storageBucket,
                  storageKey: updated.storageKey,
                },
              },
            });
          }
        }

        if (nextScanStatus === RegistrationDocumentScanStatus.PENDING_SCAN) {
          await tx.outboxEvent.create({
            data: {
              countryId,
              aggregateType: 'MemberProfilePhoto',
              aggregateId: updated.id,
              eventType: 'MEMBER_PHOTO_SCAN_REQUESTED',
              dedupKey: `scan-photo:${updated.id}:${verified.sha256}`,
              payload: {
                photoId: updated.id,
                membershipId: updated.membershipId,
                storageBucket: updated.storageBucket,
                storageKey: updated.storageKey,
                sha256: verified.sha256,
              },
            },
          });
        }

        await this.auditService.recordEvent(
          {
            actorPersonId: ctx.personId,
            actorRole: 'MEMBER_SELF',
            action:
              nextScanStatus === RegistrationDocumentScanStatus.INFECTED
                ? 'MEMBER_PHOTO_QUARANTINED'
                : 'MEMBER_PHOTO_UPLOAD_FINALIZED',
            countryId,
            objectType: 'MemberProfilePhoto',
            objectId: updated.id,
            reason: `Finalized member profile photograph (${verified.detectedMimeType}, scanStatus=${nextScanStatus})`,
            requestId: meta?.requestId,
            ipHash: meta?.ipHash,
            critical: true,
          },
          tx,
        );

        return updated;
      },
    );

    return this.toPhotoItem(finalized);
  }

  async getSignedPhotoDownloadUrl(
    ctx: RequestSecurityContext,
    photoId: string,
    meta?: { requestId?: string; ipHash?: string; apiOriginBaseUrl?: string },
  ): Promise<SignedDownloadUrlResponse> {
    const countryId = this.requireCountryId(ctx);

    return this.runMemberSelf(ctx.personId, countryId, async (tx) => {
      const photo = await tx.memberProfilePhoto.findUnique({ where: { id: photoId } });
      if (
        !photo ||
        photo.personId !== ctx.personId ||
        photo.countryId !== countryId ||
        photo.deletedAt !== null ||
        photo.uploadStatus !== RegistrationDocumentUploadStatus.UPLOADED
      ) {
        throw new NotFoundException({
          errorCode: ErrorCode.NOT_FOUND,
          message: 'Uploaded profile photograph was not found',
        });
      }

      if (photo.scanStatus !== RegistrationDocumentScanStatus.CLEAN) {
        throw new ForbiddenException({
          errorCode: ErrorCode.FORBIDDEN,
          message: `Profile photograph cannot be viewed until malware inspection passes cleanly (current status: ${photo.scanStatus})`,
        });
      }

      const signed = this.storageService.createPresignedDownload({
        bucket: photo.storageBucket,
        key: photo.storageKey,
        scope: 'member_profile_photo',
        documentId: photo.id,
        countryId,
        apiOriginBaseUrl: this.computeApiOriginBase(meta?.apiOriginBaseUrl),
        ttlSeconds: 120,
      });

      await this.auditService.recordEvent(
        {
          actorPersonId: ctx.personId,
          actorRole: 'MEMBER_SELF',
          action: 'MEMBER_PHOTO_DOWNLOAD_SIGNED',
          countryId,
          objectType: 'MemberProfilePhoto',
          objectId: photo.id,
          reason: 'Issued short-lived signed download URL for profile photograph',
          requestId: meta?.requestId,
          ipHash: meta?.ipHash,
          critical: true,
        },
        tx,
      );

      return {
        documentId: photo.id,
        downloadUrl: signed.downloadUrl,
        expiresAt: signed.expiresAt.toISOString(),
      };
    });
  }

  async deletePhoto(
    ctx: RequestSecurityContext,
    photoId: string,
    meta?: { requestId?: string; ipHash?: string },
  ): Promise<{ deleted: true; photoId: string }> {
    const countryId = this.requireCountryId(ctx);

    return this.runMemberSelf(ctx.personId, countryId, async (tx) => {
      const photo = await tx.memberProfilePhoto.findUnique({ where: { id: photoId } });
      if (!photo || photo.personId !== ctx.personId || photo.countryId !== countryId) {
        throw new NotFoundException({
          errorCode: ErrorCode.NOT_FOUND,
          message: 'Profile photograph was not found',
        });
      }

      if (photo.uploadStatus === RegistrationDocumentUploadStatus.DELETED) {
        const existingOutbox = await tx.outboxEvent.findFirst({
          where: {
            aggregateType: 'MemberProfilePhoto',
            aggregateId: photo.id,
            eventType: 'MEMBER_PHOTO_DELETE_REQUESTED',
          },
          select: { id: true },
        });
        if (!existingOutbox) {
          await tx.outboxEvent.create({
            data: {
              countryId,
              aggregateType: 'MemberProfilePhoto',
              aggregateId: photo.id,
              eventType: 'MEMBER_PHOTO_DELETE_REQUESTED',
              dedupKey: `delete-photo:${photo.id}`,
              payload: {
                photoId: photo.id,
                storageBucket: photo.storageBucket,
                storageKey: photo.storageKey,
              },
            },
          });
        }
        return { deleted: true, photoId: photo.id };
      }

      const now = new Date();
      await tx.memberProfilePhoto.update({
        where: { id: photo.id },
        data: {
          uploadStatus: RegistrationDocumentUploadStatus.DELETED,
          isCurrent: false,
          deletedAt: now,
        },
      });

      const existingOutbox = await tx.outboxEvent.findFirst({
        where: {
          aggregateType: 'MemberProfilePhoto',
          aggregateId: photo.id,
          eventType: 'MEMBER_PHOTO_DELETE_REQUESTED',
        },
        select: { id: true },
      });
      if (!existingOutbox) {
        await tx.outboxEvent.create({
          data: {
            countryId,
            aggregateType: 'MemberProfilePhoto',
            aggregateId: photo.id,
            eventType: 'MEMBER_PHOTO_DELETE_REQUESTED',
            dedupKey: `delete-photo:${photo.id}`,
            payload: {
              photoId: photo.id,
              storageBucket: photo.storageBucket,
              storageKey: photo.storageKey,
            },
          },
        });
      }

      await this.auditService.recordEvent(
        {
          actorPersonId: ctx.personId,
          actorRole: 'MEMBER_SELF',
          action: 'MEMBER_PHOTO_DELETED',
          countryId,
          objectType: 'MemberProfilePhoto',
          objectId: photo.id,
          reason: 'Member removed profile photograph (queued for storage purge)',
          requestId: meta?.requestId,
          ipHash: meta?.ipHash,
          critical: true,
        },
        tx,
      );

      return { deleted: true, photoId: photo.id };
    });
  }
}
