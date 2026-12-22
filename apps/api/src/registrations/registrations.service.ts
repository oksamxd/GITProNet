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
  ConsentScope,
  CountryStatus,
  EntitlementPurpose,
  EntitlementStatus,
  FundingStatus,
  MembershipReviewType,
  MembershipType,
  InclusionCategoryType,
  OutboxStatus,
  PolicyStatus,
  Prisma,
  type RegistrationApplication,
  RegistrationApplicationStatus,
  type RegistrationConsent,
  type RegistrationDocument,
  RegistrationDocumentScanStatus,
  RegistrationDocumentUploadStatus,
  type RegistrationRequirementSnapshot,
  type RegistrationReview,
  RegistrationReviewDecision,
  type RegistrationStatusHistory,
  RegistrationStatus,
  ReviewDecision,
  RoleAssignmentStatus,
  SystemRoleCode,
} from '@prisma/client';
import {
  type PaginatedResult,
  type PresignedUploadResponse,
  type RegistrationApplicationItem,
  type RegistrationApplicationStatus as RegistrationStatusType,
  type RegistrationContactStatusItem,
  type RegistrationCountryEligibilityOption,
  type RegistrationDocumentItem,
  type SignedDownloadUrlResponse,
  UserRole,
} from '@gitpronet/types';
import { ErrorCode } from '@gitpronet/shared';
import { AuditService } from '../audit/audit.service';
import { type RequestSecurityContext } from '../common/context/security-context';
import {
  buildPaginationMeta,
  isGlobalAdmin,
  resolveAuthoritativeCountryId,
} from '../common/utils/country-scope.util';
import { loadApiEnv } from '../config/env.loader';
import { PrismaService } from '../prisma/prisma.service';
import { MalwareScannerService } from '../storage/malware-scanner.service';
import { ALLOWED_REGISTRATION_DOCUMENT_MIMES } from '../storage/object-storage.port';
import { ObjectStorageService } from '../storage/object-storage.service';
import {
  assertRegistrationTransitionAllowed,
  extractCountryRequirements,
  isApplicantEditableStatus,
  isReviewableStatus,
  isWithdrawableStatus,
} from './registration-state-machine';
import {
  type CreateRegistrationDraftDto,
  type DecideRegistrationReviewDto,
  type FinalizeDocumentUploadDto,
  type InitiateDocumentUploadDto,
  type ListRegistrationsQueryDto,
  type RecordRegistrationConsentsDto,
  type RequestRegistrationCorrectionDto,
  type SubmitRegistrationDto,
  type UpdateRegistrationDraftDto,
  type WithdrawRegistrationDto,
} from './registrations.dto';

type ApplicationWithRelations = RegistrationApplication & {
  country: { id: string; code: string; name: string };
  requirementSnapshot: RegistrationRequirementSnapshot | null;
  documents: RegistrationDocument[];
  consents: RegistrationConsent[];
  statusHistory: RegistrationStatusHistory[];
  reviews: RegistrationReview[];
};

const NON_TERMINAL_STATUSES: RegistrationApplicationStatus[] = [
  RegistrationApplicationStatus.DRAFT,
  RegistrationApplicationStatus.IN_PROGRESS,
  RegistrationApplicationStatus.PENDING_SUBMISSION,
  RegistrationApplicationStatus.SUBMITTED,
  RegistrationApplicationStatus.UNDER_REVIEW,
  RegistrationApplicationStatus.NEEDS_CORRECTION,
];

@Injectable()
export class RegistrationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly storageService: ObjectStorageService,
    private readonly malwareScanner: MalwareScannerService,
  ) {}

  private isCoordinatorRestricted(ctx: RequestSecurityContext): boolean {
    return (
      !isGlobalAdmin(ctx) &&
      !ctx.roleCodes.includes(UserRole.COUNTRY_ADMIN) &&
      ctx.roleCodes.includes(UserRole.LOCAL_COORDINATOR)
    );
  }

  private assertReviewerCanActOnApplication(
    ctx: RequestSecurityContext,
    app: { personId: string; countryId: string; primaryLocationId: string | null },
  ): void {
    if (app.personId === ctx.personId) {
      throw new ForbiddenException({
        errorCode: ErrorCode.FORBIDDEN,
        message: 'Reviewers cannot review, modify, or approve their own registration application',
      });
    }
    if (!isGlobalAdmin(ctx) && app.countryId !== ctx.countryId) {
      throw new ForbiddenException({
        errorCode: ErrorCode.COUNTRY_ACCESS_DENIED,
        message: 'Cross-country registration review denied',
      });
    }
    if (
      this.isCoordinatorRestricted(ctx) &&
      (!app.primaryLocationId || !ctx.localityScopeIds.includes(app.primaryLocationId))
    ) {
      throw new ForbiddenException({
        errorCode: ErrorCode.LOCALITY_ACCESS_DENIED,
        message: 'Application is outside your assigned coordinator locality',
      });
    }
  }

  private assertCorrectionFieldsPermitted(
    app: ApplicationWithRelations,
    modifiedFields: string[],
    area: 'fields' | 'documents',
  ): void {
    if (app.status !== RegistrationApplicationStatus.NEEDS_CORRECTION) {
      return;
    }
    const latestCorrection = app.reviews.find(
      (r) => r.decision === RegistrationReviewDecision.NEEDS_CORRECTION,
    );
    const requested = latestCorrection?.correctionFields ?? [];
    if (requested.length === 0 || requested.includes('all')) {
      return;
    }

    const allowed = new Set(requested);
    if (area === 'documents') {
      if (!allowed.has('documents')) {
        throw new BadRequestException({
          errorCode: ErrorCode.VALIDATION_FAILED,
          message: 'Document updates were not requested in the correction notice',
        });
      }
      return;
    }

    const profileWildcardFields = new Set([
      'fullName',
      'primaryLocationId',
      'pincode',
      'professionalGroup',
      'skills',
      'experienceYears',
      'availabilityStatus',
      'preferredLanguage',
    ]);

    for (const field of modifiedFields) {
      if (allowed.has(field) || (allowed.has('profile') && profileWildcardFields.has(field))) {
        continue;
      }
      throw new BadRequestException({
        errorCode: ErrorCode.VALIDATION_FAILED,
        message: `Field '${field}' was not requested for correction`,
      });
    }
  }

  private toDocumentItem(doc: RegistrationDocument): RegistrationDocumentItem {
    return {
      id: doc.id,
      applicationId: doc.applicationId,
      countryId: doc.countryId,
      documentType: doc.documentType,
      fileName: doc.fileName,
      fileExtension: doc.fileExtension,
      declaredMimeType: doc.declaredMimeType,
      detectedMimeType: doc.detectedMimeType,
      sizeBytes: doc.sizeBytes !== null ? Number(doc.sizeBytes) : null,
      sha256: doc.sha256,
      uploadStatus: doc.uploadStatus,
      scanStatus: doc.scanStatus,
      scanEngine: doc.scanEngine,
      scanDetails: doc.scanDetails,
      scannedAt: doc.scannedAt ? doc.scannedAt.toISOString() : null,
      uploadExpiresAt: doc.uploadExpiresAt.toISOString(),
      uploadedAt: doc.uploadedAt ? doc.uploadedAt.toISOString() : null,
      createdAt: doc.createdAt.toISOString(),
    };
  }

  private toApplicationItem(
    app: ApplicationWithRelations,
    contacts: RegistrationContactStatusItem[],
  ): RegistrationApplicationItem {
    return {
      id: app.id,
      applicationNumber: app.applicationNumber,
      personId: app.personId,
      countryId: app.countryId,
      countryCode: app.country.code,
      countryName: app.country.name,
      countryConfigurationId: app.countryConfigurationId,
      policyVersionId: app.policyVersionId,
      membershipType: app.membershipType,
      status: app.status as RegistrationStatusType,
      version: app.version,
      preferredLanguage: app.preferredLanguage,
      fullName: app.fullName,
      primaryLocationId: app.primaryLocationId,
      pincode: app.pincode,
      professionalGroup: app.professionalGroup,
      skills: app.skills,
      experienceYears: app.experienceYears,
      availabilityStatus: app.availabilityStatus,
      eligibilityAnswers: (app.eligibilityAnswers as Record<string, unknown> | null) ?? null,
      countrySpecificData: (app.countrySpecificData as Record<string, unknown> | null) ?? null,
      applicantNotes: app.applicantNotes,
      correctionNotes: app.correctionNotes,
      decisionReason: app.decisionReason,
      approvalMembershipId: app.approvalMembershipId,
      lastSavedAt: app.lastSavedAt.toISOString(),
      submittedAt: app.submittedAt ? app.submittedAt.toISOString() : null,
      reviewStartedAt: app.reviewStartedAt ? app.reviewStartedAt.toISOString() : null,
      reviewedAt: app.reviewedAt ? app.reviewedAt.toISOString() : null,
      expiresAt: app.expiresAt.toISOString(),
      createdAt: app.createdAt.toISOString(),
      updatedAt: app.updatedAt.toISOString(),
      requirementSnapshot: app.requirementSnapshot
        ? {
            id: app.requirementSnapshot.id,
            countryConfigurationId: app.requirementSnapshot.countryConfigurationId,
            policyVersionId: app.requirementSnapshot.policyVersionId,
            supportedLanguages: app.requirementSnapshot.supportedLanguages,
            requiredPersonalFields: app.requirementSnapshot.requiredPersonalFields,
            requiredContactTypes: app.requirementSnapshot.requiredContactTypes,
            requiredDocumentTypes: app.requirementSnapshot.requiredDocumentTypes,
            requiredTermsIds: app.requirementSnapshot.requiredTermsIds,
            eligibilityQuestions: app.requirementSnapshot.eligibilityQuestions as Array<{
              key: string;
              label: string;
              required: boolean;
              type: 'boolean' | 'text' | 'select';
              options?: string[];
            }>,
            countryFieldSchema: app.requirementSnapshot.countryFieldSchema as Array<{
              key: string;
              label: string;
              required: boolean;
              type: 'text' | 'select';
              options?: string[];
            }>,
            createdAt: app.requirementSnapshot.createdAt.toISOString(),
          }
        : null,
      documents: app.documents
        .filter((d) => d.uploadStatus !== RegistrationDocumentUploadStatus.DELETED)
        .map((d) => this.toDocumentItem(d)),
      consents: app.consents.map((c) => ({
        id: c.id,
        applicationId: c.applicationId,
        consentScope: c.consentScope,
        membershipTermsId: c.membershipTermsId,
        policyVersionId: c.policyVersionId,
        consentTitle: c.consentTitle,
        contentHash: c.contentHash,
        versionNumber: c.versionNumber,
        granted: c.granted,
        acceptedAt: c.acceptedAt.toISOString(),
      })),
      contacts,
      statusHistory: app.statusHistory.map((h) => ({
        id: h.id,
        versionNumber: h.versionNumber,
        previousStatus: h.previousStatus as RegistrationStatusType | null,
        newStatus: h.newStatus as RegistrationStatusType,
        actorPersonId: h.actorPersonId,
        actorRole: h.actorRole,
        reason: h.reason,
        createdAt: h.createdAt.toISOString(),
      })),
      reviews: app.reviews.map((r) => ({
        id: r.id,
        reviewerPersonId: r.reviewerPersonId,
        decision: r.decision,
        notes: r.notes,
        correctionFields: r.correctionFields,
        createdAt: r.createdAt.toISOString(),
        resolvedAt: r.resolvedAt ? r.resolvedAt.toISOString() : null,
      })),
    };
  }

  private async loadFullApplicationInTx(
    tx: Prisma.TransactionClient,
    applicationId: string,
  ): Promise<ApplicationWithRelations> {
    const app = await tx.registrationApplication.findUnique({
      where: { id: applicationId },
      include: {
        country: { select: { id: true, code: true, name: true } },
        requirementSnapshot: true,
        documents: { orderBy: { createdAt: 'desc' } },
        consents: { orderBy: { acceptedAt: 'asc' } },
        statusHistory: { orderBy: { createdAt: 'asc' } },
        reviews: { orderBy: { createdAt: 'desc' } },
      },
    });
    if (!app) {
      throw new NotFoundException({
        errorCode: ErrorCode.NOT_FOUND,
        message: 'Registration application was not found',
      });
    }
    return app;
  }

  private async fetchPersonContactsInTx(
    tx: Prisma.TransactionClient,
    personId: string,
  ): Promise<RegistrationContactStatusItem[]> {
    const rows = await tx.contact.findMany({
      where: { personId, releasedAt: null },
      orderBy: [{ contactType: 'asc' }, { createdAt: 'asc' }],
    });
    return rows.map((c) => ({
      id: c.id,
      contactType: c.contactType,
      valueNormalized: c.valueNormalized,
      isPrimary: c.isPrimary,
      verifiedAt: c.verifiedAt ? c.verifiedAt.toISOString() : null,
    }));
  }

  private computeApiOriginBase(originHint?: string): string {
    if (originHint && /^https?:\/\//i.test(originHint)) {
      return originHint.replace(/\/$/, '');
    }
    const env = loadApiEnv();
    return `http://127.0.0.1:${env.API_PORT}`;
  }

  // --------------------------------------------------------------------------
  // Public Eligibility & Country Requirements Catalog
  // --------------------------------------------------------------------------

  async listEligibleCountries(): Promise<RegistrationCountryEligibilityOption[]> {
    const countries = await this.prisma.country.findMany({
      where: { status: CountryStatus.ACTIVE },
      orderBy: { name: 'asc' },
      include: {
        configurations: {
          where: { isCurrent: true },
          take: 1,
        },
        countryPolicyVersions: {
          where: { isActive: true },
          include: { policyVersion: true },
          orderBy: { activatedAt: 'desc' },
          take: 1,
        },
        policyVersions: {
          where: { status: PolicyStatus.ACTIVE },
          orderBy: { versionNumber: 'desc' },
          take: 1,
        },
        membershipTerms: {
          where: { isActive: true },
          orderBy: { effectiveFrom: 'desc' },
        },
      },
    });

    return countries.map((country) => {
      const cfg = country.configurations[0];
      const activePolicy =
        country.countryPolicyVersions[0]?.policyVersion ?? country.policyVersions[0] ?? null;
      const reqs = extractCountryRequirements(cfg?.membershipConfig);

      const mCfg =
        cfg?.membershipConfig && typeof cfg.membershipConfig === 'object'
          ? (cfg.membershipConfig as Record<string, unknown>)
          : {};
      const membershipTypes = Array.isArray(mCfg.supportedCategories)
        ? (mCfg.supportedCategories.filter((v) => v === 'PROFESSIONAL' || v === 'STUDENT') as Array<
            'PROFESSIONAL' | 'STUDENT'
          >)
        : (['PROFESSIONAL', 'STUDENT'] as Array<'PROFESSIONAL' | 'STUDENT'>);

      const professionalGroups = Array.isArray(mCfg.supportedProfessionalGroups)
        ? (mCfg.supportedProfessionalGroups.filter(
            (v) =>
              v === 'TECHNOLOGY_AND_AI' || v === 'DATA_AND_MANAGEMENT' || v === 'JANMITRA_SUPPORT',
          ) as Array<'TECHNOLOGY_AND_AI' | 'DATA_AND_MANAGEMENT' | 'JANMITRA_SUPPORT'>)
        : (['TECHNOLOGY_AND_AI', 'DATA_AND_MANAGEMENT', 'JANMITRA_SUPPORT'] as Array<
            'TECHNOLOGY_AND_AI' | 'DATA_AND_MANAGEMENT' | 'JANMITRA_SUPPORT'
          >);

      const termsForPolicy = activePolicy
        ? country.membershipTerms.filter((t) => t.policyVersionId === activePolicy.id)
        : country.membershipTerms;

      return {
        id: country.id,
        code: country.code,
        name: country.name,
        currencyCode: country.currencyCode,
        supportedLanguages: country.supportedLanguages,
        membershipTypes,
        professionalGroups,
        activePolicyVersion: activePolicy
          ? {
              id: activePolicy.id,
              code: activePolicy.code,
              versionNumber: activePolicy.versionNumber,
              title: activePolicy.title,
              contentHash: activePolicy.contentHash,
            }
          : null,
        terms: termsForPolicy.map((t) => ({
          id: t.id,
          termsType: t.termsType,
          title: t.title,
          bodyMarkdown: t.bodyMarkdown,
          contentHash: t.contentHash,
        })),
        requiredContactTypes: reqs.requiredContactTypes,
        requiredDocumentTypes: reqs.requiredDocumentTypes,
      };
    });
  }

  async listPublicLocationsForCountry(countryId: string) {
    const country = await this.prisma.country.findUnique({ where: { id: countryId } });
    if (!country || country.status !== CountryStatus.ACTIVE) {
      throw new NotFoundException({
        errorCode: ErrorCode.NOT_FOUND,
        message: 'Active country was not found',
      });
    }

    return this.prisma.location.findMany({
      where: { countryId, isActive: true },
      select: {
        id: true,
        parentId: true,
        level: true,
        code: true,
        name: true,
      },
      orderBy: [{ level: 'asc' }, { name: 'asc' }],
    });
  }

  async listPublicInclusionCategoriesForCountry(countryId: string) {
    const country = await this.prisma.country.findUnique({ where: { id: countryId } });
    if (!country || country.status !== CountryStatus.ACTIVE) {
      throw new NotFoundException({
        errorCode: ErrorCode.NOT_FOUND,
        message: 'Active country was not found',
      });
    }

    return this.prisma.inclusionCategory.findMany({
      where: { countryId, isActive: true },
      select: {
        id: true,
        categoryType: true,
        code: true,
        label: true,
        parentCategoryCode: true,
      },
      orderBy: [{ categoryType: 'asc' }, { label: 'asc' }],
    });
  }

  // --------------------------------------------------------------------------
  // Applicant Self-Service Onboarding Workflow (Authenticated Person)
  // --------------------------------------------------------------------------

  async listMyApplications(ctx: RequestSecurityContext): Promise<RegistrationApplicationItem[]> {
    return this.prisma.runInContext(
      {
        countryId: null,
        personId: ctx.personId,
        role: 'SELF_ONBOARDING',
        allowSensitiveInclusion: false,
      },
      async (tx) => {
        const apps = await tx.registrationApplication.findMany({
          where: { personId: ctx.personId },
          include: {
            country: { select: { id: true, code: true, name: true } },
            requirementSnapshot: true,
            documents: { orderBy: { createdAt: 'desc' } },
            consents: { orderBy: { acceptedAt: 'asc' } },
            statusHistory: { orderBy: { createdAt: 'asc' } },
            reviews: { orderBy: { createdAt: 'desc' } },
          },
          orderBy: { updatedAt: 'desc' },
        });
        const contacts = await this.fetchPersonContactsInTx(tx, ctx.personId);
        return apps.map((app) => this.toApplicationItem(app, contacts));
      },
    );
  }

  async startOrResumeDraft(
    ctx: RequestSecurityContext,
    dto: CreateRegistrationDraftDto,
    meta?: { requestId?: string; ipHash?: string },
  ): Promise<RegistrationApplicationItem> {
    const country = await this.prisma.country.findUnique({
      where: { id: dto.countryId },
      include: {
        configurations: { where: { isCurrent: true }, take: 1 },
        countryPolicyVersions: {
          where: { isActive: true },
          include: { policyVersion: true },
          orderBy: { activatedAt: 'desc' },
          take: 1,
        },
        policyVersions: {
          where: { status: PolicyStatus.ACTIVE },
          orderBy: { versionNumber: 'desc' },
          take: 1,
        },
        membershipTerms: { where: { isActive: true } },
      },
    });

    if (!country || country.status !== CountryStatus.ACTIVE) {
      throw new BadRequestException({
        errorCode: ErrorCode.BAD_REQUEST,
        message: 'Selected country is not active for member registration',
      });
    }

    const currentConfig = country.configurations[0];
    const activePolicy =
      country.countryPolicyVersions[0]?.policyVersion ?? country.policyVersions[0];

    if (!currentConfig || !activePolicy) {
      throw new BadRequestException({
        errorCode: ErrorCode.BAD_REQUEST,
        message: 'Country lacks active configuration or policy version for registration',
      });
    }

    const preferredLanguage = (dto.preferredLanguage ?? country.supportedLanguages[0] ?? 'en')
      .trim()
      .toLowerCase();
    if (!country.supportedLanguages.includes(preferredLanguage)) {
      throw new BadRequestException({
        errorCode: ErrorCode.VALIDATION_FAILED,
        message: `Language '${preferredLanguage}' is not supported for ${country.code}`,
      });
    }

    // Prevent starting duplicate onboarding if person already holds a non-closed membership in country
    const existingMembership = await this.prisma.runForPersonCountryDiscovery(ctx.personId, (tx) =>
      tx.membership.findUnique({
        where: { personId_countryId: { personId: ctx.personId, countryId: country.id } },
      }),
    );
    if (existingMembership && existingMembership.registrationStatus !== RegistrationStatus.DRAFT) {
      throw new ConflictException({
        errorCode: ErrorCode.CONFLICT,
        message: `You already hold a membership record in ${country.name}`,
      });
    }

    return this.prisma.runInContext(
      {
        countryId: country.id,
        personId: ctx.personId,
        role: 'SELF_ONBOARDING',
        allowSensitiveInclusion: false,
        allowSystemAuditWrite: true,
      },
      async (tx) => {
        const contacts = await this.fetchPersonContactsInTx(tx, ctx.personId);

        const existingActive = await tx.registrationApplication.findFirst({
          where: {
            personId: ctx.personId,
            countryId: country.id,
            status: { in: NON_TERMINAL_STATUSES },
          },
        });
        if (existingActive) {
          const full = await this.loadFullApplicationInTx(tx, existingActive.id);
          return this.toApplicationItem(full, contacts);
        }

        const env = loadApiEnv();
        const now = new Date();
        const expiresAt = new Date(
          now.getTime() + env.REGISTRATION_DRAFT_TTL_DAYS * 24 * 60 * 60 * 1000,
        );
        const reqs = extractCountryRequirements(currentConfig.membershipConfig);
        const termsForPolicy = country.membershipTerms.filter(
          (t) => t.policyVersionId === activePolicy.id,
        );
        const requiredTermsIds = (
          termsForPolicy.length > 0 ? termsForPolicy : country.membershipTerms
        ).map((t) => t.id);

        const appNumber = `REG-${country.code}-${now.getUTCFullYear()}-${crypto
          .randomBytes(4)
          .toString('hex')
          .toUpperCase()}`;

        let createdId: string;
        try {
          const created = await tx.registrationApplication.create({
            data: {
              applicationNumber: appNumber,
              personId: ctx.personId,
              countryId: country.id,
              countryConfigurationId: currentConfig.id,
              policyVersionId: activePolicy.id,
              membershipType: dto.membershipType ?? MembershipType.PROFESSIONAL,
              status: RegistrationApplicationStatus.DRAFT,
              version: 1,
              preferredLanguage,
              fullName: ctx.legalName ?? ctx.preferredName ?? null,
              expiresAt,
              lastSavedAt: now,
            },
          });
          createdId = created.id;

          await tx.registrationRequirementSnapshot.create({
            data: {
              applicationId: created.id,
              countryId: country.id,
              countryConfigurationId: currentConfig.id,
              policyVersionId: activePolicy.id,
              supportedLanguages: country.supportedLanguages,
              requiredPersonalFields: reqs.requiredPersonalFields,
              requiredContactTypes: reqs.requiredContactTypes,
              requiredDocumentTypes: reqs.requiredDocumentTypes,
              requiredTermsIds,
              eligibilityQuestions: reqs.eligibilityQuestions as Prisma.InputJsonValue,
              countryFieldSchema: reqs.countryFieldSchema as Prisma.InputJsonValue,
            },
          });

          await tx.registrationStatusHistory.create({
            data: {
              applicationId: created.id,
              countryId: country.id,
              versionNumber: 1,
              previousStatus: null,
              newStatus: RegistrationApplicationStatus.DRAFT,
              actorPersonId: ctx.personId,
              actorRole: 'SELF_ONBOARDING',
              reason: 'Started registration draft',
            },
          });

          await this.auditService.recordEvent(
            {
              actorPersonId: ctx.personId,
              actorRole: 'SELF_ONBOARDING',
              action: 'REGISTRATION_DRAFT_CREATED',
              countryId: country.id,
              objectType: 'RegistrationApplication',
              objectId: created.id,
              reason: `Started registration draft ${appNumber}`,
              requestId: meta?.requestId,
              ipHash: meta?.ipHash,
              afterState: {
                applicationNumber: appNumber,
                countryConfigurationId: currentConfig.id,
                policyVersionId: activePolicy.id,
                membershipType: created.membershipType,
              },
              critical: true,
            },
            tx,
          );
        } catch (error) {
          if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
            const raced = await tx.registrationApplication.findFirst({
              where: {
                personId: ctx.personId,
                countryId: country.id,
                status: { in: NON_TERMINAL_STATUSES },
              },
            });
            if (raced) {
              const fullRaced = await this.loadFullApplicationInTx(tx, raced.id);
              return this.toApplicationItem(fullRaced, contacts);
            }
          }
          throw error;
        }

        const full = await this.loadFullApplicationInTx(tx, createdId);
        return this.toApplicationItem(full, contacts);
      },
    );
  }

  async getMyApplication(
    ctx: RequestSecurityContext,
    applicationId: string,
  ): Promise<RegistrationApplicationItem> {
    return this.prisma.runInContext(
      {
        countryId: null,
        personId: ctx.personId,
        role: 'SELF_ONBOARDING',
        allowSensitiveInclusion: false,
      },
      async (tx) => {
        const app = await this.loadFullApplicationInTx(tx, applicationId);
        if (app.personId !== ctx.personId) {
          throw new ForbiddenException({
            errorCode: ErrorCode.FORBIDDEN,
            message: 'You are not authorized to access this registration application',
          });
        }
        const contacts = await this.fetchPersonContactsInTx(tx, ctx.personId);
        return this.toApplicationItem(app, contacts);
      },
    );
  }

  async saveDraft(
    ctx: RequestSecurityContext,
    applicationId: string,
    dto: UpdateRegistrationDraftDto,
    meta?: { requestId?: string; ipHash?: string },
  ): Promise<RegistrationApplicationItem> {
    const outcome = await this.prisma.runInContext<
      { kind: 'SAVED'; item: RegistrationApplicationItem } | { kind: 'EXPIRED' }
    >(
      {
        countryId: null,
        personId: ctx.personId,
        role: 'SELF_ONBOARDING',
        allowSensitiveInclusion: false,
        allowSystemAuditWrite: true,
      },
      async (tx) => {
        await tx.$executeRaw`
          SELECT "id" FROM "public"."registration_applications" WHERE "id" = ${applicationId}::uuid FOR UPDATE
        `;
        const current = await this.loadFullApplicationInTx(tx, applicationId);
        if (current.personId !== ctx.personId) {
          throw new ForbiddenException({
            errorCode: ErrorCode.FORBIDDEN,
            message: 'You are not authorized to modify this registration application',
          });
        }

        const now = new Date();
        if (current.expiresAt <= now && isApplicantEditableStatus(current.status)) {
          await tx.registrationApplication.update({
            where: { id: current.id },
            data: { status: RegistrationApplicationStatus.EXPIRED, version: { increment: 1 } },
          });
          await tx.registrationStatusHistory.create({
            data: {
              applicationId: current.id,
              countryId: current.countryId,
              versionNumber: current.version + 1,
              previousStatus: current.status,
              newStatus: RegistrationApplicationStatus.EXPIRED,
              actorPersonId: ctx.personId,
              actorRole: 'SELF_ONBOARDING',
              reason: 'Registration draft reached expiration deadline',
            },
          });
          await this.auditService.recordEvent(
            {
              actorPersonId: ctx.personId,
              actorRole: 'SELF_ONBOARDING',
              action: 'REGISTRATION_DRAFT_EXPIRED',
              countryId: current.countryId,
              objectType: 'RegistrationApplication',
              objectId: current.id,
              reason: 'Registration draft expired before submission',
              requestId: meta?.requestId,
              ipHash: meta?.ipHash,
              critical: true,
            },
            tx,
          );
          return { kind: 'EXPIRED' };
        }

        if (!isApplicantEditableStatus(current.status)) {
          throw new ConflictException({
            errorCode: ErrorCode.CONFLICT,
            message: `Application in status ${current.status} cannot be edited by applicant`,
          });
        }

        if (current.version !== dto.version) {
          throw new ConflictException({
            errorCode: ErrorCode.CONFLICT,
            message: `Stale application version ${dto.version}; latest version is ${current.version}`,
          });
        }

        const modifiedFields: string[] = [];
        if (dto.membershipType !== undefined && dto.membershipType !== current.membershipType) {
          modifiedFields.push('membershipType');
        }
        if (
          dto.preferredLanguage !== undefined &&
          dto.preferredLanguage.trim().toLowerCase() !== current.preferredLanguage
        ) {
          modifiedFields.push('preferredLanguage');
        }
        if (dto.fullName !== undefined && dto.fullName.trim() !== (current.fullName ?? '')) {
          modifiedFields.push('fullName');
        }
        if (
          dto.primaryLocationId !== undefined &&
          dto.primaryLocationId !== current.primaryLocationId
        ) {
          modifiedFields.push('primaryLocationId');
        }
        if (dto.pincode !== undefined && dto.pincode !== current.pincode) {
          modifiedFields.push('pincode');
        }
        if (
          dto.professionalGroup !== undefined &&
          dto.professionalGroup !== current.professionalGroup
        ) {
          modifiedFields.push('professionalGroup');
        }
        if (dto.skills !== undefined) modifiedFields.push('skills');
        if (dto.experienceYears !== undefined && dto.experienceYears !== current.experienceYears) {
          modifiedFields.push('experienceYears');
        }
        if (
          dto.availabilityStatus !== undefined &&
          dto.availabilityStatus !== current.availabilityStatus
        ) {
          modifiedFields.push('availabilityStatus');
        }
        if (dto.eligibilityAnswers !== undefined) modifiedFields.push('eligibilityAnswers');
        if (dto.countrySpecificData !== undefined) modifiedFields.push('countrySpecificData');
        if (dto.inclusionDraft !== undefined) modifiedFields.push('inclusionDraft');
        this.assertCorrectionFieldsPermitted(current, modifiedFields, 'fields');

        if (dto.preferredLanguage !== undefined) {
          const lang = dto.preferredLanguage.trim().toLowerCase();
          const supported = current.requirementSnapshot?.supportedLanguages ?? ['en'];
          if (!supported.includes(lang)) {
            throw new BadRequestException({
              errorCode: ErrorCode.VALIDATION_FAILED,
              message: `Language '${lang}' is not supported by the captured country requirements`,
            });
          }
        }

        if (dto.primaryLocationId !== undefined && dto.primaryLocationId !== null) {
          const loc = await tx.location.findUnique({ where: { id: dto.primaryLocationId } });
          if (!loc || loc.countryId !== current.countryId || !loc.isActive) {
            throw new BadRequestException({
              errorCode: ErrorCode.BAD_REQUEST,
              message: 'Selected location must be active within the registration country',
            });
          }
        }

        if (dto.inclusionDraft) {
          const ids = [
            dto.inclusionDraft.genderCategoryId,
            dto.inclusionDraft.communityCategoryId,
            dto.inclusionDraft.communitySubgroupId,
          ].filter((v): v is string => typeof v === 'string' && v.length > 0);
          if (ids.length > 0) {
            const validCats = await tx.inclusionCategory.findMany({
              where: { id: { in: ids }, countryId: current.countryId, isActive: true },
            });
            const catMap = new Map(validCats.map((c) => [c.id, c]));
            if (validCats.length !== new Set(ids).size) {
              throw new BadRequestException({
                errorCode: ErrorCode.BAD_REQUEST,
                message: 'One or more inclusion category selections are invalid for this country',
              });
            }
            if (
              dto.inclusionDraft.genderCategoryId &&
              catMap.get(dto.inclusionDraft.genderCategoryId)?.categoryType !==
                InclusionCategoryType.GENDER
            ) {
              throw new BadRequestException({
                errorCode: ErrorCode.VALIDATION_FAILED,
                message: 'genderCategoryId must reference a GENDER inclusion category',
              });
            }
            const commCat = dto.inclusionDraft.communityCategoryId
              ? catMap.get(dto.inclusionDraft.communityCategoryId)
              : undefined;
            if (
              dto.inclusionDraft.communityCategoryId &&
              commCat?.categoryType !== InclusionCategoryType.COMMUNITY_CATEGORY
            ) {
              throw new BadRequestException({
                errorCode: ErrorCode.VALIDATION_FAILED,
                message:
                  'communityCategoryId must reference a COMMUNITY_CATEGORY inclusion category',
              });
            }
            const subCat = dto.inclusionDraft.communitySubgroupId
              ? catMap.get(dto.inclusionDraft.communitySubgroupId)
              : undefined;
            if (
              dto.inclusionDraft.communitySubgroupId &&
              subCat?.categoryType !== InclusionCategoryType.COMMUNITY_SUBGROUP
            ) {
              throw new BadRequestException({
                errorCode: ErrorCode.VALIDATION_FAILED,
                message:
                  'communitySubgroupId must reference a COMMUNITY_SUBGROUP inclusion category',
              });
            }
            if (
              subCat &&
              subCat.parentCategoryCode &&
              commCat &&
              subCat.parentCategoryCode !== commCat.code
            ) {
              throw new BadRequestException({
                errorCode: ErrorCode.VALIDATION_FAILED,
                message:
                  'Selected communitySubgroupId does not belong to the selected communityCategoryId',
              });
            }
          }
        }

        const nextStatus = dto.markPendingSubmission
          ? RegistrationApplicationStatus.PENDING_SUBMISSION
          : current.status === RegistrationApplicationStatus.DRAFT
            ? RegistrationApplicationStatus.IN_PROGRESS
            : current.status;

        if (nextStatus !== current.status) {
          assertRegistrationTransitionAllowed(current.status, nextStatus);
        }

        const updatedCount = await tx.registrationApplication.updateMany({
          where: { id: current.id, version: dto.version },
          data: {
            version: { increment: 1 },
            status: nextStatus,
            ...(dto.membershipType !== undefined ? { membershipType: dto.membershipType } : {}),
            ...(dto.preferredLanguage !== undefined
              ? { preferredLanguage: dto.preferredLanguage.trim().toLowerCase() }
              : {}),
            ...(dto.fullName !== undefined ? { fullName: dto.fullName.trim() } : {}),
            ...(dto.primaryLocationId !== undefined
              ? { primaryLocationId: dto.primaryLocationId }
              : {}),
            ...(dto.pincode !== undefined ? { pincode: dto.pincode } : {}),
            ...(dto.professionalGroup !== undefined
              ? { professionalGroup: dto.professionalGroup }
              : {}),
            ...(dto.skills !== undefined ? { skills: dto.skills } : {}),
            ...(dto.experienceYears !== undefined ? { experienceYears: dto.experienceYears } : {}),
            ...(dto.availabilityStatus !== undefined
              ? { availabilityStatus: dto.availabilityStatus }
              : {}),
            ...(dto.eligibilityAnswers !== undefined
              ? {
                  eligibilityAnswers:
                    dto.eligibilityAnswers === null
                      ? Prisma.DbNull
                      : (dto.eligibilityAnswers as Prisma.InputJsonValue),
                }
              : {}),
            ...(dto.countrySpecificData !== undefined
              ? {
                  countrySpecificData:
                    dto.countrySpecificData === null
                      ? Prisma.DbNull
                      : (dto.countrySpecificData as Prisma.InputJsonValue),
                }
              : {}),
            ...(dto.inclusionDraft !== undefined
              ? {
                  inclusionDraft:
                    dto.inclusionDraft === null
                      ? Prisma.DbNull
                      : (dto.inclusionDraft as unknown as Prisma.InputJsonValue),
                }
              : {}),
            ...(dto.applicantNotes !== undefined ? { applicantNotes: dto.applicantNotes } : {}),
            lastSavedAt: now,
          },
        });

        if (updatedCount.count === 0) {
          throw new ConflictException({
            errorCode: ErrorCode.CONFLICT,
            message: 'Application was concurrently modified; reload before saving',
          });
        }

        if (nextStatus !== current.status) {
          await tx.registrationStatusHistory.create({
            data: {
              applicationId: current.id,
              countryId: current.countryId,
              versionNumber: dto.version + 1,
              previousStatus: current.status,
              newStatus: nextStatus,
              actorPersonId: ctx.personId,
              actorRole: 'SELF_ONBOARDING',
              reason: dto.markPendingSubmission
                ? 'Marked ready for final submission review'
                : 'Saved registration draft progress',
            },
          });
        }

        await this.auditService.recordEvent(
          {
            actorPersonId: ctx.personId,
            actorRole: 'SELF_ONBOARDING',
            action: 'REGISTRATION_DRAFT_SAVED',
            countryId: current.countryId,
            objectType: 'RegistrationApplication',
            objectId: current.id,
            reason: 'Saved registration application progress',
            requestId: meta?.requestId,
            ipHash: meta?.ipHash,
            afterState: { version: dto.version + 1, status: nextStatus },
            critical: true,
          },
          tx,
        );

        const refreshed = await this.loadFullApplicationInTx(tx, current.id);
        const contacts = await this.fetchPersonContactsInTx(tx, ctx.personId);
        return { kind: 'SAVED', item: this.toApplicationItem(refreshed, contacts) };
      },
    );

    if (outcome.kind === 'EXPIRED') {
      throw new BadRequestException({
        errorCode: ErrorCode.BAD_REQUEST,
        message: 'Registration draft has expired and cannot be edited',
      });
    }
    return outcome.item;
  }

  async recordConsents(
    ctx: RequestSecurityContext,
    applicationId: string,
    dto: RecordRegistrationConsentsDto,
    meta?: { requestId?: string; ipHash?: string; userAgent?: string },
  ): Promise<RegistrationApplicationItem> {
    return this.prisma.runInContext(
      {
        countryId: null,
        personId: ctx.personId,
        role: 'SELF_ONBOARDING',
        allowSensitiveInclusion: false,
        allowSystemAuditWrite: true,
      },
      async (tx) => {
        await tx.$executeRaw`
          SELECT "id" FROM "public"."registration_applications" WHERE "id" = ${applicationId}::uuid FOR UPDATE
        `;
        const current = await this.loadFullApplicationInTx(tx, applicationId);
        if (current.personId !== ctx.personId) {
          throw new ForbiddenException({
            errorCode: ErrorCode.FORBIDDEN,
            message: 'You are not authorized to update consents for this application',
          });
        }
        if (!isApplicantEditableStatus(current.status)) {
          throw new ConflictException({
            errorCode: ErrorCode.CONFLICT,
            message: `Consents cannot be changed while application is ${current.status}`,
          });
        }
        if (current.version !== dto.version) {
          throw new ConflictException({
            errorCode: ErrorCode.CONFLICT,
            message: `Stale application version ${dto.version}; latest version is ${current.version}`,
          });
        }

        const policy = await tx.policyVersion.findUniqueOrThrow({
          where: { id: current.policyVersionId },
        });

        for (const item of dto.acceptances) {
          let title: string = `${item.consentScope} Consent`;
          let contentHash: string = policy.contentHash;
          let termsAcceptanceId: string | null = null;
          let membershipTermsId: string | null = null;

          if (item.membershipTermsId) {
            const terms = await tx.membershipTerms.findUnique({
              where: { id: item.membershipTermsId },
            });
            if (!terms || terms.countryId !== current.countryId || !terms.isActive) {
              throw new BadRequestException({
                errorCode: ErrorCode.BAD_REQUEST,
                message: 'Referenced membership terms record is invalid for this country',
              });
            }
            title = terms.title;
            contentHash = terms.contentHash;
            membershipTermsId = terms.id;

            if (item.granted) {
              const existingTa = await tx.termsAcceptance.findUnique({
                where: {
                  personId_membershipTermsId: {
                    personId: ctx.personId,
                    membershipTermsId: terms.id,
                  },
                },
              });
              const ta =
                existingTa ??
                (await tx.termsAcceptance.create({
                  data: {
                    personId: ctx.personId,
                    countryId: current.countryId,
                    membershipTermsId: terms.id,
                    ipHash: meta?.ipHash ?? null,
                    userAgent: meta?.userAgent ? meta.userAgent.slice(0, 500) : null,
                  },
                }));
              termsAcceptanceId = ta.id;
            }
          }

          const consentEvent = await tx.consentEvent.create({
            data: {
              personId: ctx.personId,
              countryId: current.countryId,
              consentScope: item.consentScope,
              granted: item.granted,
              policyVersionId: current.policyVersionId,
              source: 'REGISTRATION_PORTAL',
            },
          });

          const existingRegConsent = await tx.registrationConsent.findUnique({
            where: {
              applicationId_consentScope_contentHash: {
                applicationId: current.id,
                consentScope: item.consentScope,
                contentHash,
              },
            },
          });

          if (!existingRegConsent || existingRegConsent.granted !== item.granted) {
            const nextConsentVersion =
              (current.consents.filter((c) => c.consentScope === item.consentScope).length || 0) +
              1;
            const effectiveHash = existingRegConsent
              ? crypto
                  .createHash('sha256')
                  .update(`${contentHash}:${item.granted}:${nextConsentVersion}`)
                  .digest('hex')
              : contentHash;

            await tx.registrationConsent.create({
              data: {
                applicationId: current.id,
                countryId: current.countryId,
                personId: ctx.personId,
                policyVersionId: current.policyVersionId,
                membershipTermsId,
                consentScope: item.consentScope,
                consentTitle: title,
                contentHash: effectiveHash,
                versionNumber: nextConsentVersion,
                granted: item.granted,
                ipHash: meta?.ipHash ?? null,
                userAgent: meta?.userAgent ? meta.userAgent.slice(0, 500) : null,
                consentEventId: consentEvent.id,
                termsAcceptanceId,
              },
            });
          }
        }

        await tx.registrationApplication.update({
          where: { id: current.id },
          data: { version: { increment: 1 }, lastSavedAt: new Date() },
        });

        await this.auditService.recordEvent(
          {
            actorPersonId: ctx.personId,
            actorRole: 'SELF_ONBOARDING',
            action: 'REGISTRATION_CONSENTS_RECORDED',
            countryId: current.countryId,
            objectType: 'RegistrationApplication',
            objectId: current.id,
            reason: `Recorded ${dto.acceptances.length} versioned declaration/consent decision(s)`,
            requestId: meta?.requestId,
            ipHash: meta?.ipHash,
            critical: true,
          },
          tx,
        );

        const refreshed = await this.loadFullApplicationInTx(tx, current.id);
        const contacts = await this.fetchPersonContactsInTx(tx, ctx.personId);
        return this.toApplicationItem(refreshed, contacts);
      },
    );
  }

  async initiateDocumentUpload(
    ctx: RequestSecurityContext,
    applicationId: string,
    dto: InitiateDocumentUploadDto,
    meta?: { requestId?: string; ipHash?: string; apiOriginBaseUrl?: string },
  ): Promise<PresignedUploadResponse> {
    const ext = path.extname(dto.fileName).toLowerCase();
    const allowedExts = ALLOWED_REGISTRATION_DOCUMENT_MIMES.get(dto.declaredMimeType);
    if (!allowedExts || !allowedExts.includes(ext)) {
      throw new BadRequestException({
        errorCode: ErrorCode.VALIDATION_FAILED,
        message: `File extension '${ext || '(none)'}' is not permitted for declared type '${dto.declaredMimeType}'`,
      });
    }

    const env = loadApiEnv();
    if (dto.sizeBytes > env.REGISTRATION_MAX_FILE_BYTES) {
      throw new BadRequestException({
        errorCode: ErrorCode.VALIDATION_FAILED,
        message: `File size exceeds configured limit of ${env.REGISTRATION_MAX_FILE_BYTES} bytes`,
      });
    }

    return this.prisma.runInContext(
      {
        countryId: null,
        personId: ctx.personId,
        role: 'SELF_ONBOARDING',
        allowSensitiveInclusion: false,
        allowSystemAuditWrite: true,
      },
      async (tx) => {
        await tx.$executeRaw`
          SELECT "id" FROM "public"."registration_applications" WHERE "id" = ${applicationId}::uuid FOR UPDATE
        `;
        const app = await this.loadFullApplicationInTx(tx, applicationId);
        if (app.personId !== ctx.personId) {
          throw new ForbiddenException({
            errorCode: ErrorCode.FORBIDDEN,
            message: 'You are not authorized to upload documents to this application',
          });
        }
        if (!isApplicantEditableStatus(app.status)) {
          throw new ConflictException({
            errorCode: ErrorCode.CONFLICT,
            message: `Documents cannot be uploaded while application is ${app.status}`,
          });
        }
        this.assertCorrectionFieldsPermitted(app, [], 'documents');
        if (app.version !== dto.version) {
          throw new ConflictException({
            errorCode: ErrorCode.CONFLICT,
            message: `Stale application version ${dto.version}; latest version is ${app.version}`,
          });
        }

        if (dto.replaceDocumentId) {
          const prev = app.documents.find((d) => d.id === dto.replaceDocumentId);
          if (
            !prev ||
            prev.uploadStatus === RegistrationDocumentUploadStatus.DELETED ||
            prev.uploadStatus === RegistrationDocumentUploadStatus.SUPERSEDED
          ) {
            throw new NotFoundException({
              errorCode: ErrorCode.NOT_FOUND,
              message: 'Target document to replace was not found on this application',
            });
          }
        }

        const docId = crypto.randomUUID();
        const { provider, bucket } = this.storageService.getProviderAndBucket();
        const storageKey = `registrations/${app.country.code.toLowerCase()}/${app.id}/${docId}${ext}`;
        const presigned = this.storageService.createPresignedUpload({
          bucket,
          key: storageKey,
          documentId: docId,
          countryId: app.countryId,
          contentType: dto.declaredMimeType,
          maxBytes: dto.sizeBytes,
          apiOriginBaseUrl: this.computeApiOriginBase(meta?.apiOriginBaseUrl),
          ttlSeconds: 300,
        });

        const doc = await tx.registrationDocument.create({
          data: {
            id: docId,
            applicationId: app.id,
            countryId: app.countryId,
            uploadedByPersonId: ctx.personId,
            documentType: dto.documentType.trim().toUpperCase(),
            storageProvider: provider,
            storageBucket: bucket,
            storageKey,
            fileName: path.basename(dto.fileName).slice(0, 255),
            fileExtension: ext,
            declaredMimeType: dto.declaredMimeType,
            sizeBytes: BigInt(dto.sizeBytes),
            uploadStatus: RegistrationDocumentUploadStatus.PENDING_UPLOAD,
            scanStatus: RegistrationDocumentScanStatus.PENDING_SCAN,
            uploadExpiresAt: presigned.expiresAt,
          },
        });

        if (dto.replaceDocumentId) {
          await tx.registrationDocument.update({
            where: { id: dto.replaceDocumentId },
            data: {
              uploadStatus: RegistrationDocumentUploadStatus.SUPERSEDED,
              replacedByDocumentId: doc.id,
            },
          });
        }

        await this.auditService.recordEvent(
          {
            actorPersonId: ctx.personId,
            actorRole: 'SELF_ONBOARDING',
            action: 'REGISTRATION_DOCUMENT_UPLOAD_INITIATED',
            countryId: app.countryId,
            objectType: 'RegistrationDocument',
            objectId: doc.id,
            reason: `Issued presigned upload for ${doc.documentType}`,
            requestId: meta?.requestId,
            ipHash: meta?.ipHash,
            critical: true,
          },
          tx,
        );

        return {
          document: this.toDocumentItem(doc),
          uploadUrl: presigned.uploadUrl,
          uploadMethod: 'PUT',
          requiredHeaders: presigned.requiredHeaders,
          expiresAt: presigned.expiresAt.toISOString(),
        };
      },
    );
  }

  async finalizeDocumentUpload(
    ctx: RequestSecurityContext,
    applicationId: string,
    documentId: string,
    dto: FinalizeDocumentUploadDto,
    meta?: { requestId?: string; ipHash?: string },
  ): Promise<RegistrationDocumentItem> {
    const finalizedPending = await this.prisma.runInContext(
      {
        countryId: null,
        personId: ctx.personId,
        role: 'SELF_ONBOARDING',
        allowSensitiveInclusion: false,
        allowSystemAuditWrite: true,
      },
      async (tx) => {
        await tx.$executeRaw`
          SELECT "id" FROM "public"."registration_applications" WHERE "id" = ${applicationId}::uuid FOR UPDATE
        `;
        const app = await this.loadFullApplicationInTx(tx, applicationId);
        if (app.personId !== ctx.personId) {
          throw new ForbiddenException({
            errorCode: ErrorCode.FORBIDDEN,
            message: 'You are not authorized to finalize this document',
          });
        }

        const doc = app.documents.find((d) => d.id === documentId);
        if (!doc) {
          throw new NotFoundException({
            errorCode: ErrorCode.NOT_FOUND,
            message: 'Registration document was not found',
          });
        }
        if (doc.uploadStatus !== RegistrationDocumentUploadStatus.PENDING_UPLOAD) {
          throw new ConflictException({
            errorCode: ErrorCode.CONFLICT,
            message: `Document in state ${doc.uploadStatus} cannot be finalized again`,
          });
        }
        if (doc.uploadExpiresAt < new Date()) {
          throw new BadRequestException({
            errorCode: ErrorCode.VALIDATION_FAILED,
            message: 'Presigned upload URL has expired',
          });
        }

        const env = loadApiEnv();
        const inspected = await this.storageService.inspectAndVerifyUploadedObject({
          bucket: doc.storageBucket,
          storageKey: doc.storageKey,
          fileExtension: doc.fileExtension,
          maxBytes: env.REGISTRATION_MAX_FILE_BYTES,
          expectedSha256: dto.sha256,
        });

        const now = new Date();
        // Always finalize initial applicant write with scanStatus = PENDING_SCAN under SELF_ONBOARDING;
        // synchronous malware scan results are persisted exclusively under server WORKER_SYSTEM context.
        const updatedDoc = await tx.registrationDocument.update({
          where: { id: doc.id },
          data: {
            uploadStatus: RegistrationDocumentUploadStatus.UPLOADED,
            detectedMimeType: inspected.detectedMimeType,
            sizeBytes: BigInt(inspected.sizeBytes),
            sha256: inspected.sha256,
            uploadedAt: now,
            scanStatus: RegistrationDocumentScanStatus.PENDING_SCAN,
            scanEngine:
              env.MALWARE_SCANNER_PROVIDER === 'none'
                ? 'unconfigured'
                : env.MALWARE_SCANNER_PROVIDER,
            scanDetails: 'Pending malware inspection',
            scannedAt: null,
          },
        });

        const outbox = await tx.outboxEvent.create({
          data: {
            countryId: app.countryId,
            aggregateType: 'RegistrationDocument',
            aggregateId: doc.id,
            eventType: 'REGISTRATION_DOCUMENT_SCAN_REQUESTED',
            dedupKey: `scan:${doc.id}:${inspected.sha256}`,
            payload: {
              documentId: doc.id,
              applicationId: app.id,
              countryId: app.countryId,
              storageBucket: doc.storageBucket,
              storageKey: doc.storageKey,
              sha256: inspected.sha256,
            },
            status: OutboxStatus.PENDING,
          },
        });

        await tx.registrationApplication.update({
          where: { id: app.id },
          data: { version: { increment: 1 }, lastSavedAt: now },
        });

        await this.auditService.recordEvent(
          {
            actorPersonId: ctx.personId,
            actorRole: 'SELF_ONBOARDING',
            action: 'REGISTRATION_DOCUMENT_UPLOADED',
            countryId: app.countryId,
            objectType: 'RegistrationDocument',
            objectId: doc.id,
            reason: `Finalized document ${doc.documentType} upload (awaiting malware scan)`,
            requestId: meta?.requestId,
            ipHash: meta?.ipHash,
            afterState: {
              sha256: inspected.sha256,
              detectedMimeType: inspected.detectedMimeType,
              scanStatus: RegistrationDocumentScanStatus.PENDING_SCAN,
            },
            critical: true,
          },
          tx,
        );

        return { updatedDoc, outboxId: outbox.id, countryId: app.countryId };
      },
    );

    const bytes = await this.storageService.readObjectBytes(
      finalizedPending.updatedDoc.storageBucket,
      finalizedPending.updatedDoc.storageKey,
    );
    const scanOutcome = await this.malwareScanner.scanBuffer(
      bytes,
      finalizedPending.updatedDoc.fileName,
    );

    if (scanOutcome.status === 'PENDING_SCAN') {
      return this.toDocumentItem(finalizedPending.updatedDoc);
    }

    const nextScanStatus =
      scanOutcome.status === 'CLEAN'
        ? RegistrationDocumentScanStatus.CLEAN
        : scanOutcome.status === 'INFECTED'
          ? RegistrationDocumentScanStatus.INFECTED
          : RegistrationDocumentScanStatus.SCAN_FAILED;

    const scannedDoc = await this.prisma.runInContext(
      {
        countryId: finalizedPending.countryId,
        personId: null,
        role: 'WORKER_SYSTEM',
        allowSensitiveInclusion: false,
        allowSystemAuditWrite: true,
      },
      async (tx) => {
        const scannedAt = new Date();
        const doc = await tx.registrationDocument.update({
          where: { id: finalizedPending.updatedDoc.id },
          data: {
            scanStatus: nextScanStatus,
            scanEngine: scanOutcome.provider,
            scanDetails: scanOutcome.details.slice(0, 512),
            scannedAt,
          },
        });

        await tx.outboxEvent.update({
          where: { id: finalizedPending.outboxId },
          data: {
            status: OutboxStatus.PROCESSED,
            processedAt: scannedAt,
            lastError:
              nextScanStatus === RegistrationDocumentScanStatus.SCAN_FAILED
                ? scanOutcome.details
                : null,
          },
        });

        await this.auditService.recordEvent(
          {
            actorPersonId: ctx.personId,
            actorRole: 'WORKER_SYSTEM',
            action: 'REGISTRATION_DOCUMENT_SCANNED',
            countryId: finalizedPending.countryId,
            objectType: 'RegistrationDocument',
            objectId: doc.id,
            reason: `Malware scan completed with status ${nextScanStatus}`,
            requestId: meta?.requestId,
            ipHash: meta?.ipHash,
            afterState: {
              scanStatus: nextScanStatus,
              scanEngine: scanOutcome.provider,
            },
            critical: true,
          },
          tx,
        );

        return doc;
      },
    );

    return this.toDocumentItem(scannedDoc);
  }

  async deleteDocument(
    ctx: RequestSecurityContext,
    applicationId: string,
    documentId: string,
    meta?: { requestId?: string; ipHash?: string },
  ): Promise<{ deleted: true; documentId: string }> {
    return this.prisma.runInContext(
      {
        countryId: null,
        personId: ctx.personId,
        role: 'SELF_ONBOARDING',
        allowSensitiveInclusion: false,
        allowSystemAuditWrite: true,
      },
      async (tx) => {
        await tx.$executeRaw`
          SELECT "id" FROM "public"."registration_applications" WHERE "id" = ${applicationId}::uuid FOR UPDATE
        `;
        const app = await this.loadFullApplicationInTx(tx, applicationId);
        if (app.personId !== ctx.personId) {
          throw new ForbiddenException({
            errorCode: ErrorCode.FORBIDDEN,
            message: 'You are not authorized to delete this document',
          });
        }
        if (!isApplicantEditableStatus(app.status)) {
          throw new ConflictException({
            errorCode: ErrorCode.CONFLICT,
            message: `Documents cannot be deleted while application is ${app.status}`,
          });
        }
        this.assertCorrectionFieldsPermitted(app, [], 'documents');

        const doc = app.documents.find((d) => d.id === documentId);
        if (!doc) {
          throw new NotFoundException({
            errorCode: ErrorCode.NOT_FOUND,
            message: 'Registration document was not found',
          });
        }

        const dedupKey = `delete:${doc.id}`;
        if (doc.uploadStatus === RegistrationDocumentUploadStatus.DELETED) {
          // Repeated deletion requests remain idempotent while ensuring outbox purge is queued.
          const existingOutbox = await tx.outboxEvent.findFirst({
            where: {
              aggregateType: 'RegistrationDocument',
              aggregateId: doc.id,
              eventType: 'REGISTRATION_DOCUMENT_DELETE_REQUESTED',
              dedupKey,
            },
          });
          if (!existingOutbox) {
            await tx.outboxEvent.create({
              data: {
                countryId: app.countryId,
                aggregateType: 'RegistrationDocument',
                aggregateId: doc.id,
                eventType: 'REGISTRATION_DOCUMENT_DELETE_REQUESTED',
                dedupKey,
                payload: {
                  documentId: doc.id,
                  applicationId: app.id,
                  countryId: app.countryId,
                  storageProvider: doc.storageProvider,
                  storageBucket: doc.storageBucket,
                  storageKey: doc.storageKey,
                },
                status: OutboxStatus.PENDING,
              },
            });
          }
          return { deleted: true, documentId: doc.id };
        }

        await tx.registrationDocument.update({
          where: { id: doc.id },
          data: {
            uploadStatus: RegistrationDocumentUploadStatus.DELETED,
            deletedAt: new Date(),
          },
        });

        await tx.outboxEvent.create({
          data: {
            countryId: app.countryId,
            aggregateType: 'RegistrationDocument',
            aggregateId: doc.id,
            eventType: 'REGISTRATION_DOCUMENT_DELETE_REQUESTED',
            dedupKey,
            payload: {
              documentId: doc.id,
              applicationId: app.id,
              countryId: app.countryId,
              storageProvider: doc.storageProvider,
              storageBucket: doc.storageBucket,
              storageKey: doc.storageKey,
            },
            status: OutboxStatus.PENDING,
          },
        });

        await this.auditService.recordEvent(
          {
            actorPersonId: ctx.personId,
            actorRole: 'SELF_ONBOARDING',
            action: 'REGISTRATION_DOCUMENT_DELETED',
            countryId: app.countryId,
            objectType: 'RegistrationDocument',
            objectId: doc.id,
            reason: `Applicant deleted document ${doc.documentType}; scheduled physical storage purge`,
            requestId: meta?.requestId,
            ipHash: meta?.ipHash,
            critical: true,
          },
          tx,
        );

        return { deleted: true, documentId: doc.id };
      },
    );
  }

  async getSignedDocumentDownloadUrl(
    ctx: RequestSecurityContext,
    applicationId: string,
    documentId: string,
    mode: 'applicant' | 'reviewer',
    meta?: { requestId?: string; ipHash?: string; apiOriginBaseUrl?: string },
  ): Promise<SignedDownloadUrlResponse> {
    const dbRole =
      mode === 'applicant'
        ? 'SELF_ONBOARDING'
        : isGlobalAdmin(ctx)
          ? 'GLOBAL_ADMIN'
          : (ctx.roleCodes[0] ?? 'COUNTRY_ADMIN');

    return this.prisma.runInContext(
      {
        countryId: mode === 'applicant' ? null : ctx.countryId,
        personId: ctx.personId,
        role: dbRole,
        allowSensitiveInclusion: false,
        allowSystemAuditWrite: true,
      },
      async (tx) => {
        const app = await this.loadFullApplicationInTx(tx, applicationId);
        if (mode === 'applicant') {
          if (app.personId !== ctx.personId) {
            throw new ForbiddenException({
              errorCode: ErrorCode.FORBIDDEN,
              message: 'You are not authorized to download this document',
            });
          }
        } else {
          if (!isGlobalAdmin(ctx) && app.countryId !== ctx.countryId) {
            throw new ForbiddenException({
              errorCode: ErrorCode.COUNTRY_ACCESS_DENIED,
              message: 'Cross-country document download denied',
            });
          }
          if (
            this.isCoordinatorRestricted(ctx) &&
            (!app.primaryLocationId || !ctx.localityScopeIds.includes(app.primaryLocationId))
          ) {
            throw new ForbiddenException({
              errorCode: ErrorCode.LOCALITY_ACCESS_DENIED,
              message: 'Document is outside your assigned coordinator locality',
            });
          }
        }

        const doc = app.documents.find((d) => d.id === documentId);
        if (
          !doc ||
          doc.uploadStatus === RegistrationDocumentUploadStatus.DELETED ||
          doc.uploadStatus === RegistrationDocumentUploadStatus.PENDING_UPLOAD
        ) {
          throw new NotFoundException({
            errorCode: ErrorCode.NOT_FOUND,
            message: 'Uploaded document was not found',
          });
        }

        if (doc.scanStatus !== RegistrationDocumentScanStatus.CLEAN) {
          throw new ForbiddenException({
            errorCode: ErrorCode.FORBIDDEN,
            message: `Document cannot be downloaded until malware inspection passes cleanly (current status: ${doc.scanStatus})`,
          });
        }

        const signed = this.storageService.createPresignedDownload({
          bucket: doc.storageBucket,
          key: doc.storageKey,
          documentId: doc.id,
          countryId: app.countryId,
          apiOriginBaseUrl: this.computeApiOriginBase(meta?.apiOriginBaseUrl),
          ttlSeconds: 120,
        });

        await this.auditService.recordEvent(
          {
            actorPersonId: ctx.personId,
            actorRole: dbRole,
            action: 'REGISTRATION_DOCUMENT_DOWNLOAD_SIGNED',
            countryId: app.countryId,
            objectType: 'RegistrationDocument',
            objectId: doc.id,
            reason: `Issued short-lived signed download URL (${mode})`,
            requestId: meta?.requestId,
            ipHash: meta?.ipHash,
            critical: true,
          },
          tx,
        );

        return {
          documentId: doc.id,
          downloadUrl: signed.downloadUrl,
          expiresAt: signed.expiresAt.toISOString(),
        };
      },
    );
  }

  async submitApplication(
    ctx: RequestSecurityContext,
    applicationId: string,
    dto: SubmitRegistrationDto,
    meta?: { requestId?: string; ipHash?: string },
  ): Promise<RegistrationApplicationItem> {
    const env = loadApiEnv();

    return this.prisma.runInContext(
      {
        countryId: null,
        personId: ctx.personId,
        role: 'SELF_ONBOARDING',
        allowSensitiveInclusion: false,
        allowSystemAuditWrite: true,
      },
      async (tx) => {
        await tx.$executeRaw`
          SELECT "id" FROM "public"."registration_applications" WHERE "id" = ${applicationId}::uuid FOR UPDATE
        `;
        const current = await this.loadFullApplicationInTx(tx, applicationId);
        const contacts = await this.fetchPersonContactsInTx(tx, ctx.personId);

        if (current.personId !== ctx.personId) {
          throw new ForbiddenException({
            errorCode: ErrorCode.FORBIDDEN,
            message: 'You are not authorized to submit this registration application',
          });
        }

        // Idempotent replay handling for identical idempotencyKey
        if (
          current.submissionIdempotencyKey === dto.idempotencyKey &&
          (current.status === RegistrationApplicationStatus.SUBMITTED ||
            current.status === RegistrationApplicationStatus.UNDER_REVIEW ||
            current.status === RegistrationApplicationStatus.APPROVED)
        ) {
          return this.toApplicationItem(current, contacts);
        }

        if (!isApplicantEditableStatus(current.status)) {
          throw new ConflictException({
            errorCode: ErrorCode.CONFLICT,
            message: `Application in status ${current.status} cannot be submitted`,
          });
        }

        if (current.expiresAt <= new Date()) {
          throw new BadRequestException({
            errorCode: ErrorCode.BAD_REQUEST,
            message: 'Expired application cannot be submitted',
          });
        }

        if (current.version !== dto.version) {
          throw new ConflictException({
            errorCode: ErrorCode.CONFLICT,
            message: `Stale application version ${dto.version}; latest version is ${current.version}`,
          });
        }

        assertRegistrationTransitionAllowed(
          current.status,
          RegistrationApplicationStatus.SUBMITTED,
        );

        // Validate captured requirements
        const snapshot = current.requirementSnapshot;
        if (!snapshot) {
          throw new BadRequestException({
            errorCode: ErrorCode.BAD_REQUEST,
            message: 'Registration requirement snapshot is missing',
          });
        }

        const missingReasons: string[] = [];

        for (const field of snapshot.requiredPersonalFields) {
          if (field === 'fullName' && (!current.fullName || current.fullName.trim().length < 2)) {
            missingReasons.push('fullName is required');
          }
          if (field === 'primaryLocationId' && !current.primaryLocationId) {
            missingReasons.push('primaryLocationId is required');
          }
          if (field === 'pincode' && (!current.pincode || current.pincode.trim().length < 3)) {
            missingReasons.push('pincode is required');
          }
        }

        if (current.membershipType === MembershipType.PROFESSIONAL && !current.professionalGroup) {
          missingReasons.push('professionalGroup is required for PROFESSIONAL applications');
        }

        for (const reqContact of snapshot.requiredContactTypes) {
          const verified = contacts.some(
            (c) => c.contactType === reqContact && c.verifiedAt !== null,
          );
          if (!verified) {
            missingReasons.push(`Verified ${reqContact} contact is required`);
          }
        }

        if (!snapshot.supportedLanguages.includes(current.preferredLanguage)) {
          missingReasons.push('preferredLanguage is not supported');
        }

        const eligQuestions = (snapshot.eligibilityQuestions ?? []) as Array<{
          key: string;
          required: boolean;
          type: string;
        }>;
        const eligAnswers = (current.eligibilityAnswers ?? {}) as Record<string, unknown>;
        for (const q of eligQuestions) {
          if (q.required) {
            const val = eligAnswers[q.key];
            if (q.type === 'boolean' ? val !== true : !val) {
              missingReasons.push(`Eligibility requirement '${q.key}' must be completed`);
            }
          }
        }

        const countryFields = (snapshot.countryFieldSchema ?? []) as Array<{
          key: string;
          required: boolean;
        }>;
        const countryData = (current.countrySpecificData ?? {}) as Record<string, unknown>;
        for (const f of countryFields) {
          if (f.required && !countryData[f.key]) {
            missingReasons.push(`Country field '${f.key}' is required`);
          }
        }

        const activeDocs = current.documents.filter(
          (d) => d.uploadStatus === RegistrationDocumentUploadStatus.UPLOADED,
        );
        for (const docType of snapshot.requiredDocumentTypes) {
          const matchingDoc = activeDocs.find((d) => d.documentType === docType);
          if (!matchingDoc) {
            missingReasons.push(`Uploaded document '${docType}' is required`);
            continue;
          }
          if (
            matchingDoc.scanStatus === RegistrationDocumentScanStatus.INFECTED ||
            matchingDoc.scanStatus === RegistrationDocumentScanStatus.SCAN_FAILED
          ) {
            missingReasons.push(
              `Document '${docType}' has blocked scan status ${matchingDoc.scanStatus}`,
            );
          } else if (
            (env.NODE_ENV === 'production' || env.REGISTRATION_REQUIRE_CLEAN_SCAN) &&
            matchingDoc.scanStatus !== RegistrationDocumentScanStatus.CLEAN
          ) {
            missingReasons.push(
              `Document '${docType}' must complete malware scanning cleanly before submission (current: ${matchingDoc.scanStatus})`,
            );
          }
        }

        for (const termId of snapshot.requiredTermsIds) {
          const accepted = current.consents.some(
            (c) => c.membershipTermsId === termId && c.granted === true,
          );
          if (!accepted) {
            missingReasons.push(`Required terms '${termId}' must be accepted`);
          }
        }

        if (missingReasons.length > 0) {
          throw new BadRequestException({
            errorCode: ErrorCode.VALIDATION_FAILED,
            message: 'Application is incomplete and cannot be submitted',
            details: missingReasons,
          });
        }

        const now = new Date();
        try {
          await tx.registrationApplication.update({
            where: { id: current.id },
            data: {
              status: RegistrationApplicationStatus.SUBMITTED,
              version: { increment: 1 },
              submissionIdempotencyKey: dto.idempotencyKey,
              submittedAt: now,
              lastSavedAt: now,
            },
          });
        } catch (error) {
          if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
            throw new ConflictException({
              errorCode: ErrorCode.CONFLICT,
              message: 'Idempotency key has already been used for another registration application',
            });
          }
          throw error;
        }

        await tx.registrationReview.create({
          data: {
            applicationId: current.id,
            countryId: current.countryId,
            decision: RegistrationReviewDecision.PENDING,
          },
        });

        await tx.registrationStatusHistory.create({
          data: {
            applicationId: current.id,
            countryId: current.countryId,
            versionNumber: current.version + 1,
            previousStatus: current.status,
            newStatus: RegistrationApplicationStatus.SUBMITTED,
            actorPersonId: ctx.personId,
            actorRole: 'SELF_ONBOARDING',
            reason:
              current.status === RegistrationApplicationStatus.NEEDS_CORRECTION
                ? 'Resubmitted application after applicant corrections'
                : 'Submitted registration application for administrative review',
          },
        });

        await tx.outboxEvent.create({
          data: {
            countryId: current.countryId,
            aggregateType: 'RegistrationApplication',
            aggregateId: current.id,
            eventType: 'REGISTRATION_SUBMITTED',
            dedupKey: `reg-submit:${current.id}:${current.version + 1}`,
            payload: {
              applicationId: current.id,
              applicationNumber: current.applicationNumber,
              countryId: current.countryId,
              personId: current.personId,
            },
            status: OutboxStatus.PENDING,
          },
        });

        await this.auditService.recordEvent(
          {
            actorPersonId: ctx.personId,
            actorRole: 'SELF_ONBOARDING',
            action: 'REGISTRATION_APPLICATION_SUBMITTED',
            countryId: current.countryId,
            objectType: 'RegistrationApplication',
            objectId: current.id,
            reason: `Submitted application ${current.applicationNumber} (membership NOT granted until approval)`,
            requestId: meta?.requestId,
            ipHash: meta?.ipHash,
            beforeState: { status: current.status },
            afterState: { status: RegistrationApplicationStatus.SUBMITTED },
            critical: true,
          },
          tx,
        );

        const refreshed = await this.loadFullApplicationInTx(tx, current.id);
        return this.toApplicationItem(refreshed, contacts);
      },
    );
  }

  async withdrawApplication(
    ctx: RequestSecurityContext,
    applicationId: string,
    dto: WithdrawRegistrationDto,
    meta?: { requestId?: string; ipHash?: string },
  ): Promise<RegistrationApplicationItem> {
    return this.prisma.runInContext(
      {
        countryId: null,
        personId: ctx.personId,
        role: 'SELF_ONBOARDING',
        allowSensitiveInclusion: false,
        allowSystemAuditWrite: true,
      },
      async (tx) => {
        await tx.$executeRaw`
          SELECT "id" FROM "public"."registration_applications" WHERE "id" = ${applicationId}::uuid FOR UPDATE
        `;
        const current = await this.loadFullApplicationInTx(tx, applicationId);
        if (current.personId !== ctx.personId) {
          throw new ForbiddenException({
            errorCode: ErrorCode.FORBIDDEN,
            message: 'You are not authorized to withdraw this application',
          });
        }
        if (!isWithdrawableStatus(current.status)) {
          throw new ConflictException({
            errorCode: ErrorCode.CONFLICT,
            message: `Application in status ${current.status} cannot be withdrawn`,
          });
        }
        if (current.version !== dto.version) {
          throw new ConflictException({
            errorCode: ErrorCode.CONFLICT,
            message: `Stale application version ${dto.version}; latest version is ${current.version}`,
          });
        }

        assertRegistrationTransitionAllowed(
          current.status,
          RegistrationApplicationStatus.WITHDRAWN,
        );

        await tx.registrationApplication.update({
          where: { id: current.id },
          data: {
            status: RegistrationApplicationStatus.WITHDRAWN,
            version: { increment: 1 },
            decisionReason: dto.reason.trim(),
          },
        });

        await tx.registrationStatusHistory.create({
          data: {
            applicationId: current.id,
            countryId: current.countryId,
            versionNumber: current.version + 1,
            previousStatus: current.status,
            newStatus: RegistrationApplicationStatus.WITHDRAWN,
            actorPersonId: ctx.personId,
            actorRole: 'SELF_ONBOARDING',
            reason: dto.reason.trim(),
          },
        });

        await this.auditService.recordEvent(
          {
            actorPersonId: ctx.personId,
            actorRole: 'SELF_ONBOARDING',
            action: 'REGISTRATION_APPLICATION_WITHDRAWN',
            countryId: current.countryId,
            objectType: 'RegistrationApplication',
            objectId: current.id,
            reason: dto.reason.trim(),
            requestId: meta?.requestId,
            ipHash: meta?.ipHash,
            critical: true,
          },
          tx,
        );

        const refreshed = await this.loadFullApplicationInTx(tx, current.id);
        const contacts = await this.fetchPersonContactsInTx(tx, ctx.personId);
        return this.toApplicationItem(refreshed, contacts);
      },
    );
  }

  // --------------------------------------------------------------------------
  // Administrative Review & Membership Conversion
  // --------------------------------------------------------------------------

  async listReviewApplications(
    ctx: RequestSecurityContext,
    query: ListRegistrationsQueryDto,
  ): Promise<PaginatedResult<RegistrationApplicationItem>> {
    const targetCountryId = resolveAuthoritativeCountryId(ctx, query.countryId);
    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(query.limit) || 20));
    const dbRole = isGlobalAdmin(ctx) ? 'GLOBAL_ADMIN' : (ctx.roleCodes[0] ?? 'COUNTRY_ADMIN');

    const where: Prisma.RegistrationApplicationWhereInput = {
      countryId: targetCountryId,
      ...(query.status ? { status: query.status } : {}),
      ...(query.search
        ? {
            OR: [
              { applicationNumber: { contains: query.search, mode: 'insensitive' } },
              { fullName: { contains: query.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    if (this.isCoordinatorRestricted(ctx)) {
      if (ctx.localityScopeIds.length === 0) {
        return { items: [], ...buildPaginationMeta(0, page, limit) };
      }
      where.primaryLocationId = { in: ctx.localityScopeIds };
    }

    return this.prisma.runInContext(
      {
        countryId: targetCountryId,
        personId: ctx.personId,
        role: dbRole,
        allowSensitiveInclusion: false,
      },
      async (tx) => {
        const [total, apps] = await Promise.all([
          tx.registrationApplication.count({ where }),
          tx.registrationApplication.findMany({
            where,
            include: {
              country: { select: { id: true, code: true, name: true } },
              requirementSnapshot: true,
              documents: { orderBy: { createdAt: 'desc' } },
              consents: { orderBy: { acceptedAt: 'asc' } },
              statusHistory: { orderBy: { createdAt: 'asc' } },
              reviews: { orderBy: { createdAt: 'desc' } },
            },
            orderBy: [{ submittedAt: 'desc' }, { createdAt: 'desc' }],
            skip: (page - 1) * limit,
            take: limit,
          }),
        ]);

        const items = await Promise.all(
          apps.map(async (app) => {
            const contacts = await this.fetchPersonContactsInTx(tx, app.personId);
            return this.toApplicationItem(app, contacts);
          }),
        );

        return {
          items,
          ...buildPaginationMeta(total, page, limit),
        };
      },
    );
  }

  async getReviewApplication(
    ctx: RequestSecurityContext,
    applicationId: string,
  ): Promise<RegistrationApplicationItem> {
    const dbRole = isGlobalAdmin(ctx) ? 'GLOBAL_ADMIN' : (ctx.roleCodes[0] ?? 'COUNTRY_ADMIN');
    return this.prisma.runInContext(
      {
        countryId: ctx.countryId,
        personId: ctx.personId,
        role: dbRole,
        allowSensitiveInclusion: false,
      },
      async (tx) => {
        const app = await this.loadFullApplicationInTx(tx, applicationId);
        if (!isGlobalAdmin(ctx) && app.countryId !== ctx.countryId) {
          throw new ForbiddenException({
            errorCode: ErrorCode.COUNTRY_ACCESS_DENIED,
            message: 'Cross-country registration access denied',
          });
        }
        if (
          this.isCoordinatorRestricted(ctx) &&
          (!app.primaryLocationId || !ctx.localityScopeIds.includes(app.primaryLocationId))
        ) {
          throw new ForbiddenException({
            errorCode: ErrorCode.LOCALITY_ACCESS_DENIED,
            message: 'Application is outside your assigned coordinator locality',
          });
        }
        const contacts = await this.fetchPersonContactsInTx(tx, app.personId);
        return this.toApplicationItem(app, contacts);
      },
    );
  }

  async startReview(
    ctx: RequestSecurityContext,
    applicationId: string,
    meta?: { requestId?: string; ipHash?: string },
  ): Promise<RegistrationApplicationItem> {
    const dbRole = isGlobalAdmin(ctx) ? 'GLOBAL_ADMIN' : (ctx.roleCodes[0] ?? 'COUNTRY_ADMIN');
    return this.prisma.runInContext(
      {
        countryId: ctx.countryId,
        personId: ctx.personId,
        role: dbRole,
        allowSensitiveInclusion: false,
        allowSystemAuditWrite: true,
      },
      async (tx) => {
        await tx.$executeRaw`
          SELECT "id" FROM "public"."registration_applications" WHERE "id" = ${applicationId}::uuid FOR UPDATE
        `;
        const current = await this.loadFullApplicationInTx(tx, applicationId);
        this.assertReviewerCanActOnApplication(ctx, current);
        assertRegistrationTransitionAllowed(
          current.status,
          RegistrationApplicationStatus.UNDER_REVIEW,
        );

        const now = new Date();
        await tx.registrationApplication.update({
          where: { id: current.id },
          data: {
            status: RegistrationApplicationStatus.UNDER_REVIEW,
            version: { increment: 1 },
            reviewedByPersonId: ctx.personId,
            reviewStartedAt: now,
          },
        });

        await tx.registrationStatusHistory.create({
          data: {
            applicationId: current.id,
            countryId: current.countryId,
            versionNumber: current.version + 1,
            previousStatus: current.status,
            newStatus: RegistrationApplicationStatus.UNDER_REVIEW,
            actorPersonId: ctx.personId,
            actorRole: dbRole,
            reason: 'Administrative reviewer started application review',
          },
        });

        await this.auditService.recordEvent(
          {
            actorPersonId: ctx.personId,
            actorRole: dbRole,
            action: 'REGISTRATION_REVIEW_STARTED',
            countryId: current.countryId,
            objectType: 'RegistrationApplication',
            objectId: current.id,
            reason: 'Application moved to UNDER_REVIEW',
            requestId: meta?.requestId,
            ipHash: meta?.ipHash,
            critical: true,
          },
          tx,
        );

        const refreshed = await this.loadFullApplicationInTx(tx, current.id);
        const contacts = await this.fetchPersonContactsInTx(tx, refreshed.personId);
        return this.toApplicationItem(refreshed, contacts);
      },
    );
  }

  async requestCorrections(
    ctx: RequestSecurityContext,
    applicationId: string,
    dto: RequestRegistrationCorrectionDto,
    meta?: { requestId?: string; ipHash?: string },
  ): Promise<RegistrationApplicationItem> {
    const dbRole = isGlobalAdmin(ctx) ? 'GLOBAL_ADMIN' : (ctx.roleCodes[0] ?? 'COUNTRY_ADMIN');
    return this.prisma.runInContext(
      {
        countryId: ctx.countryId,
        personId: ctx.personId,
        role: dbRole,
        allowSensitiveInclusion: false,
        allowSystemAuditWrite: true,
      },
      async (tx) => {
        await tx.$executeRaw`
          SELECT "id" FROM "public"."registration_applications" WHERE "id" = ${applicationId}::uuid FOR UPDATE
        `;
        const current = await this.loadFullApplicationInTx(tx, applicationId);
        this.assertReviewerCanActOnApplication(ctx, current);
        if (!isReviewableStatus(current.status)) {
          throw new ConflictException({
            errorCode: ErrorCode.CONFLICT,
            message: `Corrections cannot be requested while status is ${current.status}`,
          });
        }
        assertRegistrationTransitionAllowed(
          current.status,
          RegistrationApplicationStatus.NEEDS_CORRECTION,
        );

        const now = new Date();
        await tx.registrationApplication.update({
          where: { id: current.id },
          data: {
            status: RegistrationApplicationStatus.NEEDS_CORRECTION,
            version: { increment: 1 },
            correctionNotes: dto.notes.trim(),
            reviewedByPersonId: ctx.personId,
            reviewedAt: now,
          },
        });

        await tx.registrationReview.create({
          data: {
            applicationId: current.id,
            countryId: current.countryId,
            reviewerPersonId: ctx.personId,
            decision: RegistrationReviewDecision.NEEDS_CORRECTION,
            notes: dto.notes.trim(),
            correctionFields: dto.correctionFields,
            resolvedAt: now,
          },
        });

        await tx.registrationStatusHistory.create({
          data: {
            applicationId: current.id,
            countryId: current.countryId,
            versionNumber: current.version + 1,
            previousStatus: current.status,
            newStatus: RegistrationApplicationStatus.NEEDS_CORRECTION,
            actorPersonId: ctx.personId,
            actorRole: dbRole,
            reason: dto.notes.trim(),
            metadata: { correctionFields: dto.correctionFields },
          },
        });

        await this.auditService.recordEvent(
          {
            actorPersonId: ctx.personId,
            actorRole: dbRole,
            action: 'REGISTRATION_CORRECTION_REQUESTED',
            countryId: current.countryId,
            objectType: 'RegistrationApplication',
            objectId: current.id,
            reason: dto.notes.trim(),
            requestId: meta?.requestId,
            ipHash: meta?.ipHash,
            critical: true,
          },
          tx,
        );

        const refreshed = await this.loadFullApplicationInTx(tx, current.id);
        const contacts = await this.fetchPersonContactsInTx(tx, refreshed.personId);
        return this.toApplicationItem(refreshed, contacts);
      },
    );
  }

  async rejectApplication(
    ctx: RequestSecurityContext,
    applicationId: string,
    dto: DecideRegistrationReviewDto,
    meta?: { requestId?: string; ipHash?: string },
  ): Promise<RegistrationApplicationItem> {
    const dbRole = isGlobalAdmin(ctx) ? 'GLOBAL_ADMIN' : (ctx.roleCodes[0] ?? 'COUNTRY_ADMIN');
    return this.prisma.runInContext(
      {
        countryId: ctx.countryId,
        personId: ctx.personId,
        role: dbRole,
        allowSensitiveInclusion: false,
        allowSystemAuditWrite: true,
      },
      async (tx) => {
        await tx.$executeRaw`
          SELECT "id" FROM "public"."registration_applications" WHERE "id" = ${applicationId}::uuid FOR UPDATE
        `;
        const current = await this.loadFullApplicationInTx(tx, applicationId);
        this.assertReviewerCanActOnApplication(ctx, current);
        if (!isReviewableStatus(current.status)) {
          throw new ConflictException({
            errorCode: ErrorCode.CONFLICT,
            message: `Application in status ${current.status} cannot be rejected`,
          });
        }
        assertRegistrationTransitionAllowed(current.status, RegistrationApplicationStatus.REJECTED);

        const now = new Date();
        await tx.registrationApplication.update({
          where: { id: current.id },
          data: {
            status: RegistrationApplicationStatus.REJECTED,
            version: { increment: 1 },
            decisionReason: dto.notes.trim(),
            reviewedByPersonId: ctx.personId,
            reviewedAt: now,
          },
        });

        await tx.registrationReview.create({
          data: {
            applicationId: current.id,
            countryId: current.countryId,
            reviewerPersonId: ctx.personId,
            decision: RegistrationReviewDecision.REJECTED,
            notes: dto.notes.trim(),
            resolvedAt: now,
          },
        });

        await tx.registrationStatusHistory.create({
          data: {
            applicationId: current.id,
            countryId: current.countryId,
            versionNumber: current.version + 1,
            previousStatus: current.status,
            newStatus: RegistrationApplicationStatus.REJECTED,
            actorPersonId: ctx.personId,
            actorRole: dbRole,
            reason: dto.notes.trim(),
          },
        });

        await this.auditService.recordEvent(
          {
            actorPersonId: ctx.personId,
            actorRole: dbRole,
            action: 'REGISTRATION_APPLICATION_REJECTED',
            countryId: current.countryId,
            objectType: 'RegistrationApplication',
            objectId: current.id,
            reason: dto.notes.trim(),
            requestId: meta?.requestId,
            ipHash: meta?.ipHash,
            critical: true,
          },
          tx,
        );

        const refreshed = await this.loadFullApplicationInTx(tx, current.id);
        const contacts = await this.fetchPersonContactsInTx(tx, refreshed.personId);
        return this.toApplicationItem(refreshed, contacts);
      },
    );
  }

  async approveApplication(
    ctx: RequestSecurityContext,
    applicationId: string,
    dto: DecideRegistrationReviewDto,
    meta?: { requestId?: string; ipHash?: string },
  ): Promise<RegistrationApplicationItem> {
    const env = loadApiEnv();
    const dbRole = isGlobalAdmin(ctx) ? 'GLOBAL_ADMIN' : (ctx.roleCodes[0] ?? 'COUNTRY_ADMIN');

    // First look up countryId safely under reviewer role before establishing country-locked tx
    const lookup = await this.prisma.runInContext(
      {
        countryId: ctx.countryId,
        personId: ctx.personId,
        role: dbRole,
        allowSensitiveInclusion: false,
      },
      (tx) =>
        tx.registrationApplication.findUnique({
          where: { id: applicationId },
          select: { id: true, countryId: true },
        }),
    );

    if (!lookup) {
      throw new NotFoundException({
        errorCode: ErrorCode.NOT_FOUND,
        message: 'Registration application was not found',
      });
    }
    if (!isGlobalAdmin(ctx) && lookup.countryId !== ctx.countryId) {
      throw new ForbiddenException({
        errorCode: ErrorCode.COUNTRY_ACCESS_DENIED,
        message: 'Cross-country registration approval is prohibited',
      });
    }

    return this.prisma.runInContext(
      {
        countryId: lookup.countryId,
        personId: ctx.personId,
        role: dbRole,
        allowSensitiveInclusion: true,
        allowSystemAuditWrite: true,
      },
      async (tx) => {
        await tx.$executeRaw`
          SELECT "id" FROM "public"."registration_applications" WHERE "id" = ${applicationId}::uuid FOR UPDATE
        `;
        const current = await this.loadFullApplicationInTx(tx, applicationId);
        this.assertReviewerCanActOnApplication(ctx, current);

        if (
          current.status === RegistrationApplicationStatus.APPROVED ||
          current.approvalMembershipId !== null
        ) {
          throw new ConflictException({
            errorCode: ErrorCode.CONFLICT,
            message: 'Registration application has already been approved',
          });
        }
        if (!isReviewableStatus(current.status)) {
          throw new ConflictException({
            errorCode: ErrorCode.CONFLICT,
            message: `Application in status ${current.status} cannot be approved`,
          });
        }
        assertRegistrationTransitionAllowed(current.status, RegistrationApplicationStatus.APPROVED);

        // Re-verify uploaded documents before converting to Membership
        const activeDocs = current.documents.filter(
          (d) => d.uploadStatus === RegistrationDocumentUploadStatus.UPLOADED,
        );
        for (const doc of activeDocs) {
          if (
            doc.scanStatus === RegistrationDocumentScanStatus.INFECTED ||
            doc.scanStatus === RegistrationDocumentScanStatus.SCAN_FAILED
          ) {
            throw new BadRequestException({
              errorCode: ErrorCode.VALIDATION_FAILED,
              message: `Cannot approve application with unsafe document scan status (${doc.scanStatus})`,
            });
          }
          if (
            (env.NODE_ENV === 'production' || env.REGISTRATION_REQUIRE_CLEAN_SCAN) &&
            doc.scanStatus !== RegistrationDocumentScanStatus.CLEAN
          ) {
            throw new BadRequestException({
              errorCode: ErrorCode.VALIDATION_FAILED,
              message: `Cannot approve application until required documents pass malware scanning (${doc.documentType}: ${doc.scanStatus})`,
            });
          }
        }

        const existingMembership = await tx.membership.findUnique({
          where: {
            personId_countryId: {
              personId: current.personId,
              countryId: current.countryId,
            },
          },
        });
        if (existingMembership) {
          throw new ConflictException({
            errorCode: ErrorCode.CONFLICT,
            message: 'Person already holds an existing membership in this country',
          });
        }

        const now = new Date();
        const periodEnd = new Date(now);
        periodEnd.setUTCFullYear(periodEnd.getUTCFullYear() + 1);

        let membershipId: string;
        try {
          const membership = await tx.membership.create({
            data: {
              personId: current.personId,
              countryId: current.countryId,
              membershipType: current.membershipType,
              registrationStatus: RegistrationStatus.VERIFIED,
              fundingStatus: FundingStatus.UNFUNDED,
              version: 1,
              submittedAt: current.submittedAt ?? now,
              verifiedAt: now,
            },
          });
          membershipId = membership.id;

          const identifierValue = `GIT-${current.country.code}-${now.getUTCFullYear()}-${crypto
            .randomBytes(4)
            .toString('hex')
            .toUpperCase()}`;

          await tx.membershipIdentifier.create({
            data: {
              membershipId: membership.id,
              countryId: current.countryId,
              identifierValue,
              issuedAt: now,
            },
          });

          await tx.membershipProfile.create({
            data: {
              membershipId: membership.id,
              countryId: current.countryId,
              version: 1,
              isCurrent: true,
              fullName: current.fullName ?? 'Verified Member',
              preferredLanguage: current.preferredLanguage,
              primaryLocationId: current.primaryLocationId,
              pincode: current.pincode,
              professionalGroup: current.professionalGroup,
              skills: current.skills,
              experienceYears: current.experienceYears,
              availabilityStatus: current.availabilityStatus,
            },
          });

          await tx.membershipEntitlement.create({
            data: {
              membershipId: membership.id,
              countryId: current.countryId,
              purpose: EntitlementPurpose.MEMBERSHIP_ENROLLMENT,
              periodStart: now,
              periodEnd,
              entitlementStatus: EntitlementStatus.PENDING,
              fundingStatus: FundingStatus.UNFUNDED,
            },
          });

          await tx.membershipReview.create({
            data: {
              membershipId: membership.id,
              countryId: current.countryId,
              reviewerPersonId: ctx.personId,
              reviewType: MembershipReviewType.VERIFICATION,
              decision: ReviewDecision.APPROVED,
              blocking: false,
              notes: dto.notes.trim(),
              resolvedAt: now,
            },
          });

          await tx.membershipHistory.create({
            data: {
              membershipId: membership.id,
              countryId: current.countryId,
              version: 1,
              previousRegistrationStatus: null,
              newRegistrationStatus: RegistrationStatus.VERIFIED,
              previousFundingStatus: null,
              newFundingStatus: FundingStatus.UNFUNDED,
              changedByPersonId: ctx.personId,
              reason: `Converted from approved registration ${current.applicationNumber}`,
              snapshot: {
                applicationId: current.id,
                applicationNumber: current.applicationNumber,
                membershipType: current.membershipType,
                identifierValue,
              },
            },
          });

          const targetRole =
            current.membershipType === MembershipType.STUDENT
              ? SystemRoleCode.STUDENT
              : SystemRoleCode.MEMBER;
          const existingRole = await tx.roleAssignment.findFirst({
            where: {
              personId: current.personId,
              countryId: current.countryId,
              roleCode: targetRole,
              status: RoleAssignmentStatus.ACTIVE,
            },
          });
          if (!existingRole) {
            await tx.roleAssignment.create({
              data: {
                personId: current.personId,
                roleCode: targetRole,
                countryId: current.countryId,
                locationId: current.primaryLocationId,
                grantedByPersonId: ctx.personId,
                reason: `Granted ${targetRole} role upon approval of registration ${current.applicationNumber}`,
                startDate: now,
                status: RoleAssignmentStatus.ACTIVE,
              },
            });
          }

          // Persist optional sensitive InclusionDeclaration only if consented explicitly
          const inclusionConsent = current.consents.find(
            (c) => c.consentScope === ConsentScope.INCLUSION_REPORTING && c.granted,
          );
          const inclusionDraft = current.inclusionDraft as {
            genderCategoryId?: string | null;
            communityCategoryId?: string | null;
            communitySubgroupId?: string | null;
          } | null;

          if (
            inclusionConsent &&
            inclusionDraft &&
            (inclusionDraft.genderCategoryId ||
              inclusionDraft.communityCategoryId ||
              inclusionDraft.communitySubgroupId)
          ) {
            await tx.inclusionDeclaration.create({
              data: {
                membershipId: membership.id,
                countryId: current.countryId,
                genderCategoryId: inclusionDraft.genderCategoryId ?? null,
                communityCategoryId: inclusionDraft.communityCategoryId ?? null,
                communitySubgroupId: inclusionDraft.communitySubgroupId ?? null,
                consentEventId: inclusionConsent.consentEventId,
              },
            });
          }

          await tx.registrationApplication.update({
            where: { id: current.id },
            data: {
              status: RegistrationApplicationStatus.APPROVED,
              version: { increment: 1 },
              approvalMembershipId: membershipId,
              decisionReason: dto.notes.trim(),
              reviewedByPersonId: ctx.personId,
              reviewedAt: now,
            },
          });

          await tx.registrationReview.create({
            data: {
              applicationId: current.id,
              countryId: current.countryId,
              reviewerPersonId: ctx.personId,
              decision: RegistrationReviewDecision.APPROVED,
              notes: dto.notes.trim(),
              resolvedAt: now,
            },
          });

          await tx.registrationStatusHistory.create({
            data: {
              applicationId: current.id,
              countryId: current.countryId,
              versionNumber: current.version + 1,
              previousStatus: current.status,
              newStatus: RegistrationApplicationStatus.APPROVED,
              actorPersonId: ctx.personId,
              actorRole: dbRole,
              reason: dto.notes.trim(),
              metadata: { membershipId, identifierValue },
            },
          });

          await tx.outboxEvent.create({
            data: {
              countryId: current.countryId,
              aggregateType: 'RegistrationApplication',
              aggregateId: current.id,
              eventType: 'REGISTRATION_APPROVED',
              dedupKey: `reg-approve:${current.id}`,
              payload: {
                applicationId: current.id,
                applicationNumber: current.applicationNumber,
                membershipId,
                identifierValue,
                countryId: current.countryId,
                personId: current.personId,
              },
              status: OutboxStatus.PENDING,
            },
          });

          await this.auditService.recordEvent(
            {
              actorPersonId: ctx.personId,
              actorRole: dbRole,
              action: 'REGISTRATION_APPLICATION_APPROVED',
              countryId: current.countryId,
              objectType: 'RegistrationApplication',
              objectId: current.id,
              reason: dto.notes.trim(),
              requestId: meta?.requestId,
              ipHash: meta?.ipHash,
              afterState: {
                status: RegistrationApplicationStatus.APPROVED,
                membershipId,
                identifierValue,
              },
              critical: true,
            },
            tx,
          );
        } catch (error) {
          if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
            throw new ConflictException({
              errorCode: ErrorCode.CONFLICT,
              message: 'Duplicate membership conversion blocked',
            });
          }
          throw error;
        }

        const refreshed = await this.loadFullApplicationInTx(tx, current.id);
        const contacts = await this.fetchPersonContactsInTx(tx, refreshed.personId);
        return this.toApplicationItem(refreshed, contacts);
      },
    );
  }
}
