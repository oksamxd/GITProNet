-- CreateEnum
CREATE TYPE "ContactType" AS ENUM ('EMAIL', 'PHONE');

-- CreateEnum
CREATE TYPE "ContactOwnershipEventType" AS ENUM ('CLAIMED', 'VERIFIED', 'TRANSFERRED', 'RELEASED');

-- CreateEnum
CREATE TYPE "CountryStatus" AS ENUM ('PLANNED', 'ACTIVE', 'INACTIVE');

-- CreateEnum
CREATE TYPE "LocationLevel" AS ENUM ('COUNTRY', 'STATE', 'DISTRICT', 'TALUK', 'VILLAGE_TOWN', 'WARD');

-- CreateEnum
CREATE TYPE "ChapterStatus" AS ENUM ('ACTIVE', 'INACTIVE');

-- CreateEnum
CREATE TYPE "CoordinatorAssignmentStatus" AS ENUM ('ACTIVE', 'ENDED', 'SUSPENDED', 'TRANSFERRED');

-- CreateEnum
CREATE TYPE "SystemRoleCode" AS ENUM ('MEMBER', 'STUDENT', 'SPONSOR', 'LOCAL_COORDINATOR', 'COUNTRY_ADMIN', 'FINANCE_OFFICER', 'FINANCE_APPROVER', 'GLOBAL_ADMIN');

-- CreateEnum
CREATE TYPE "RoleAssignmentStatus" AS ENUM ('PENDING', 'ACTIVE', 'REVOKED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "MembershipType" AS ENUM ('PROFESSIONAL', 'STUDENT');

-- CreateEnum
CREATE TYPE "ProfessionalGroup" AS ENUM ('TECHNOLOGY_AND_AI', 'DATA_AND_MANAGEMENT', 'JANMITRA_SUPPORT');

-- CreateEnum
CREATE TYPE "RegistrationStatus" AS ENUM ('DRAFT', 'SUBMITTED', 'NEEDS_CORRECTION', 'VERIFIED', 'SUSPENDED', 'CLOSED');

-- CreateEnum
CREATE TYPE "FundingStatus" AS ENUM ('UNFUNDED', 'PENDING_PAYMENT', 'AWAITING_SPONSORSHIP', 'SELF_FUNDED', 'SPONSORED', 'REFUNDED', 'REVERSED');

-- CreateEnum
CREATE TYPE "EntitlementPurpose" AS ENUM ('MEMBERSHIP_ENROLLMENT', 'MEMBERSHIP_RENEWAL', 'COOPERATIVE_HANDOFF');

-- CreateEnum
CREATE TYPE "EntitlementStatus" AS ENUM ('PENDING', 'ACTIVE', 'EXPIRED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "MembershipReviewType" AS ENUM ('VERIFICATION', 'CORRECTION_REQUEST', 'DUPLICATE_CHECK', 'ELIGIBILITY');

-- CreateEnum
CREATE TYPE "ReviewDecision" AS ENUM ('PENDING', 'APPROVED', 'NEEDS_CORRECTION', 'REJECTED');

-- CreateEnum
CREATE TYPE "FinancialPurpose" AS ENUM ('MEMBERSHIP_CONTRIBUTION', 'SPONSORSHIP_FUND', 'COOPERATIVE_SHARE_CAPITAL');

-- CreateEnum
CREATE TYPE "RenewalFrequency" AS ENUM ('ONE_TIME', 'ANNUAL', 'BIENNIAL', 'CUSTOM');

-- CreateEnum
CREATE TYPE "ApprovalStatus" AS ENUM ('DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'RETIRED');

-- CreateEnum
CREATE TYPE "PolicyStatus" AS ENUM ('DRAFT', 'ACTIVE', 'SUPERSEDED');

-- CreateEnum
CREATE TYPE "TermsType" AS ENUM ('MEMBERSHIP_TERMS', 'PRIVACY_NOTICE', 'SPONSORSHIP_RULES');

-- CreateEnum
CREATE TYPE "ConsentScope" AS ENUM ('MEMBERSHIP_TERMS', 'PRIVACY_POLICY', 'INCLUSION_REPORTING', 'EMAIL_CAMPAIGN', 'SMS_CAMPAIGN', 'IN_APP_CAMPAIGN');

-- CreateEnum
CREATE TYPE "InclusionCategoryType" AS ENUM ('GENDER', 'COMMUNITY_CATEGORY', 'COMMUNITY_SUBGROUP');

-- CreateEnum
CREATE TYPE "SponsorType" AS ENUM ('INDIVIDUAL', 'ORGANIZATION');

-- CreateEnum
CREATE TYPE "SponsorshipRestrictionType" AS ENUM ('OPEN', 'LOCAL_MEMBERS', 'COUNTRY_COMMUNITY', 'LOCALITY_COMMUNITY');

-- CreateEnum
CREATE TYPE "PaymentOrderStatus" AS ENUM ('CREATED', 'PENDING', 'AUTHORIZED', 'CAPTURED', 'FAILED', 'CANCELLED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "PaymentStatus" AS ENUM ('CAPTURED', 'SETTLED', 'PARTIALLY_REFUNDED', 'REFUNDED', 'REVERSED');

-- CreateEnum
CREATE TYPE "ReconciliationStatus" AS ENUM ('UNRECONCILED', 'MATCHED', 'EXCEPTION', 'RESOLVED');

-- CreateEnum
CREATE TYPE "RefundStatus" AS ENUM ('REQUESTED', 'APPROVED', 'PROCESSED', 'FAILED', 'REJECTED');

-- CreateEnum
CREATE TYPE "DisputeStatus" AS ENUM ('OPEN', 'EVIDENCE_SUBMITTED', 'WON', 'LOST', 'CLOSED');

-- CreateEnum
CREATE TYPE "FinancialAccountType" AS ENUM ('ASSET', 'LIABILITY', 'REVENUE', 'EXPENSE', 'EQUITY');

-- CreateEnum
CREATE TYPE "JournalEntrySide" AS ENUM ('DEBIT', 'CREDIT');

-- CreateEnum
CREATE TYPE "ReconciliationRecordStatus" AS ENUM ('MATCHED', 'VARIANCE', 'MISSING_IN_LEDGER', 'MISSING_IN_PROVIDER', 'RESOLVED');

-- CreateEnum
CREATE TYPE "FundingSourceType" AS ENUM ('SELF_PAYMENT', 'SPONSORSHIP');

-- CreateEnum
CREATE TYPE "FundingCommitmentStatus" AS ENUM ('LIVE', 'REVERSED', 'REFUNDED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "AllocationBatchStatus" AS ENUM ('PREVIEW', 'CONFIRMED', 'PARTIALLY_ALLOCATED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "AllocationReservationStatus" AS ENUM ('RESERVED', 'CONSUMED', 'EXPIRED', 'RELEASED');

-- CreateEnum
CREATE TYPE "FundingAllocationStatus" AS ENUM ('ACTIVE', 'REVERSED');

-- CreateEnum
CREATE TYPE "AdvisoryBoardStatus" AS ENUM ('DRAFT', 'ACTIVE', 'DISSOLVED');

-- CreateEnum
CREATE TYPE "AdvisorySeatStatus" AS ENUM ('VACANT', 'OCCUPIED', 'SUSPENDED');

-- CreateEnum
CREATE TYPE "NominationStatus" AS ENUM ('DRAFT', 'SUBMITTED', 'CONSENT_PENDING', 'UNDER_REVIEW', 'SELECTED', 'REJECTED', 'WITHDRAWN');

-- CreateEnum
CREATE TYPE "EligibilityStatus" AS ENUM ('PENDING', 'ELIGIBLE', 'INELIGIBLE');

-- CreateEnum
CREATE TYPE "SelectionDecision" AS ENUM ('PENDING', 'SELECTED', 'REJECTED', 'WITHDRAWN');

-- CreateEnum
CREATE TYPE "AppointmentStatus" AS ENUM ('ACTIVE', 'EXPIRED', 'RESIGNED', 'REVOKED');

-- CreateEnum
CREATE TYPE "NotificationChannel" AS ENUM ('IN_APP', 'EMAIL', 'SMS');

-- CreateEnum
CREATE TYPE "NotificationCategory" AS ENUM ('TRANSACTIONAL', 'CAMPAIGN', 'ANNOUNCEMENT');

-- CreateEnum
CREATE TYPE "DeliveryStatus" AS ENUM ('PENDING', 'SENT', 'DELIVERED', 'FAILED', 'SKIPPED_NO_CONSENT');

-- CreateEnum
CREATE TYPE "AnnouncementStatus" AS ENUM ('DRAFT', 'SCHEDULED', 'PUBLISHED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "SupportCaseStatus" AS ENUM ('OPEN', 'ASSIGNED', 'WAITING_FOR_MEMBER', 'WAITING_FOR_FINANCE', 'RESOLVED', 'REOPENED', 'CLOSED');

-- CreateEnum
CREATE TYPE "CaseCommentVisibility" AS ENUM ('PUBLIC_REQUESTER', 'INTERNAL_STAFF');

-- CreateEnum
CREATE TYPE "OutboxStatus" AS ENUM ('PENDING', 'PROCESSING', 'PROCESSED', 'FAILED', 'DEAD_LETTER');

-- CreateEnum
CREATE TYPE "BackgroundJobStatus" AS ENUM ('QUEUED', 'RUNNING', 'SUCCEEDED', 'FAILED', 'DEAD_LETTER');

-- CreateEnum
CREATE TYPE "WebhookStatus" AS ENUM ('RECEIVED', 'PROCESSING', 'PROCESSED', 'FAILED', 'DEAD_LETTER');

-- CreateEnum
CREATE TYPE "ImportExportStatus" AS ENUM ('PENDING', 'PROCESSING', 'COMPLETED', 'FAILED', 'EXPIRED');

-- CreateTable
CREATE TABLE "persons" (
    "id" UUID NOT NULL,
    "legalName" TEXT,
    "preferredName" TEXT,
    "primaryLocale" VARCHAR(16),
    "status" VARCHAR(32) NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "persons_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "contacts" (
    "id" UUID NOT NULL,
    "person_id" UUID NOT NULL,
    "contact_type" "ContactType" NOT NULL,
    "value_normalized" VARCHAR(255) NOT NULL,
    "is_primary" BOOLEAN NOT NULL DEFAULT false,
    "verified_at" TIMESTAMPTZ(6),
    "released_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "contacts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "auth_identities" (
    "id" UUID NOT NULL,
    "person_id" UUID NOT NULL,
    "issuer" VARCHAR(512) NOT NULL,
    "subject" VARCHAR(255) NOT NULL,
    "provider_type" VARCHAR(32) NOT NULL DEFAULT 'OIDC',
    "last_verified_at" TIMESTAMPTZ(6),
    "revoked_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "auth_identities_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "contact_ownership_history" (
    "id" UUID NOT NULL,
    "contact_id" UUID NOT NULL,
    "person_id" UUID NOT NULL,
    "previous_person_id" UUID,
    "event_type" "ContactOwnershipEventType" NOT NULL,
    "reason" TEXT,
    "recorded_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "contact_ownership_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "countries" (
    "id" UUID NOT NULL,
    "code" VARCHAR(2) NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "currency_code" VARCHAR(3) NOT NULL,
    "timezone" VARCHAR(64) NOT NULL,
    "supported_languages" TEXT[],
    "status" "CountryStatus" NOT NULL DEFAULT 'PLANNED',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "countries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "country_domains" (
    "id" UUID NOT NULL,
    "country_id" UUID NOT NULL,
    "hostname" VARCHAR(255) NOT NULL,
    "is_primary" BOOLEAN NOT NULL DEFAULT false,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "country_domains_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "country_configurations" (
    "id" UUID NOT NULL,
    "country_id" UUID NOT NULL,
    "version_number" INTEGER NOT NULL,
    "is_current" BOOLEAN NOT NULL DEFAULT false,
    "membership_config" JSONB NOT NULL,
    "campaign_config" JSONB NOT NULL,
    "effective_from" TIMESTAMPTZ(6) NOT NULL,
    "effective_to" TIMESTAMPTZ(6),
    "approved_by_person_id" UUID,
    "approved_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "country_configurations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "country_policy_versions" (
    "id" UUID NOT NULL,
    "country_id" UUID NOT NULL,
    "policy_version_id" UUID NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "activated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deactivated_at" TIMESTAMPTZ(6),

    CONSTRAINT "country_policy_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "locations" (
    "id" UUID NOT NULL,
    "country_id" UUID NOT NULL,
    "parent_id" UUID,
    "level" "LocationLevel" NOT NULL,
    "code" VARCHAR(64) NOT NULL,
    "name" VARCHAR(180) NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "locations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "location_closures" (
    "country_id" UUID NOT NULL,
    "ancestor_id" UUID NOT NULL,
    "descendant_id" UUID NOT NULL,
    "depth" INTEGER NOT NULL,

    CONSTRAINT "location_closures_pkey" PRIMARY KEY ("ancestor_id","descendant_id")
);

-- CreateTable
CREATE TABLE "chapters" (
    "id" UUID NOT NULL,
    "country_id" UUID NOT NULL,
    "code" VARCHAR(64) NOT NULL,
    "name" VARCHAR(180) NOT NULL,
    "status" "ChapterStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "chapters_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "chapter_scopes" (
    "id" UUID NOT NULL,
    "country_id" UUID NOT NULL,
    "chapter_id" UUID NOT NULL,
    "location_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "chapter_scopes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "coordinator_assignments" (
    "id" UUID NOT NULL,
    "country_id" UUID NOT NULL,
    "person_id" UUID NOT NULL,
    "chapter_id" UUID,
    "location_id" UUID,
    "assigned_by_person_id" UUID NOT NULL,
    "handover_to_assignment_id" UUID,
    "status" "CoordinatorAssignmentStatus" NOT NULL DEFAULT 'ACTIVE',
    "reason" TEXT NOT NULL,
    "start_date" TIMESTAMPTZ(6) NOT NULL,
    "end_date" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "coordinator_assignments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "permission_definitions" (
    "id" UUID NOT NULL,
    "code" VARCHAR(120) NOT NULL,
    "name" VARCHAR(160) NOT NULL,
    "description" TEXT,
    "category" VARCHAR(64) NOT NULL,
    "is_sensitive" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "permission_definitions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "role_permissions" (
    "id" UUID NOT NULL,
    "role_code" "SystemRoleCode" NOT NULL,
    "permission_id" UUID NOT NULL,
    "country_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "role_permissions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "role_assignments" (
    "id" UUID NOT NULL,
    "person_id" UUID NOT NULL,
    "role_code" "SystemRoleCode" NOT NULL,
    "country_id" UUID,
    "location_id" UUID,
    "chapter_id" UUID,
    "granted_by_person_id" UUID NOT NULL,
    "reason" TEXT NOT NULL,
    "start_date" TIMESTAMPTZ(6) NOT NULL,
    "end_date" TIMESTAMPTZ(6),
    "status" "RoleAssignmentStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "role_assignments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "memberships" (
    "id" UUID NOT NULL,
    "person_id" UUID NOT NULL,
    "country_id" UUID NOT NULL,
    "membership_type" "MembershipType" NOT NULL,
    "registration_status" "RegistrationStatus" NOT NULL DEFAULT 'DRAFT',
    "funding_status" "FundingStatus" NOT NULL DEFAULT 'UNFUNDED',
    "version" INTEGER NOT NULL DEFAULT 1,
    "draft_payload" JSONB,
    "submitted_at" TIMESTAMPTZ(6),
    "verified_at" TIMESTAMPTZ(6),
    "activated_at" TIMESTAMPTZ(6),
    "closed_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "memberships_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "membership_identifiers" (
    "id" UUID NOT NULL,
    "membership_id" UUID NOT NULL,
    "country_id" UUID NOT NULL,
    "identifier_value" VARCHAR(64) NOT NULL,
    "issued_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "membership_identifiers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "membership_profiles" (
    "id" UUID NOT NULL,
    "membership_id" UUID NOT NULL,
    "country_id" UUID NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "is_current" BOOLEAN NOT NULL DEFAULT true,
    "full_name" VARCHAR(200) NOT NULL,
    "preferred_language" VARCHAR(16) NOT NULL,
    "primary_location_id" UUID,
    "pincode" VARCHAR(20),
    "professional_group" "ProfessionalGroup",
    "skills" TEXT[],
    "experience_years" INTEGER,
    "availability_status" VARCHAR(64),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "membership_profiles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "membership_entitlements" (
    "id" UUID NOT NULL,
    "membership_id" UUID NOT NULL,
    "country_id" UUID NOT NULL,
    "purpose" "EntitlementPurpose" NOT NULL,
    "period_start" TIMESTAMPTZ(6) NOT NULL,
    "period_end" TIMESTAMPTZ(6) NOT NULL,
    "entitlement_status" "EntitlementStatus" NOT NULL DEFAULT 'PENDING',
    "funding_status" "FundingStatus" NOT NULL DEFAULT 'UNFUNDED',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "membership_entitlements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "membership_reviews" (
    "id" UUID NOT NULL,
    "membership_id" UUID NOT NULL,
    "country_id" UUID NOT NULL,
    "reviewer_person_id" UUID,
    "review_type" "MembershipReviewType" NOT NULL,
    "decision" "ReviewDecision" NOT NULL DEFAULT 'PENDING',
    "blocking" BOOLEAN NOT NULL DEFAULT true,
    "notes" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolved_at" TIMESTAMPTZ(6),

    CONSTRAINT "membership_reviews_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "membership_history" (
    "id" UUID NOT NULL,
    "membership_id" UUID NOT NULL,
    "country_id" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "previous_registration_status" "RegistrationStatus",
    "new_registration_status" "RegistrationStatus" NOT NULL,
    "previous_funding_status" "FundingStatus",
    "new_funding_status" "FundingStatus" NOT NULL,
    "changed_by_person_id" UUID,
    "reason" TEXT,
    "snapshot" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "membership_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "policy_versions" (
    "id" UUID NOT NULL,
    "country_id" UUID NOT NULL,
    "code" VARCHAR(64) NOT NULL,
    "version_number" INTEGER NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "content_hash" VARCHAR(128) NOT NULL,
    "status" "PolicyStatus" NOT NULL DEFAULT 'DRAFT',
    "effective_from" TIMESTAMPTZ(6) NOT NULL,
    "effective_to" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "policy_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fee_schedules" (
    "id" UUID NOT NULL,
    "country_id" UUID NOT NULL,
    "membership_type" "MembershipType" NOT NULL,
    "purpose" "FinancialPurpose" NOT NULL,
    "version_number" INTEGER NOT NULL,
    "amount_minor" BIGINT NOT NULL,
    "currency_code" VARCHAR(3) NOT NULL,
    "renewal_frequency" "RenewalFrequency" NOT NULL,
    "approval_status" "ApprovalStatus" NOT NULL DEFAULT 'DRAFT',
    "effective_from" TIMESTAMPTZ(6) NOT NULL,
    "effective_to" TIMESTAMPTZ(6),
    "policy_version_id" UUID,
    "approved_by_person_id" UUID,
    "approved_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fee_schedules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "membership_terms" (
    "id" UUID NOT NULL,
    "country_id" UUID NOT NULL,
    "policy_version_id" UUID NOT NULL,
    "terms_type" "TermsType" NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "body_markdown" TEXT NOT NULL,
    "content_hash" VARCHAR(128) NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "effective_from" TIMESTAMPTZ(6) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "membership_terms_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "terms_acceptances" (
    "id" UUID NOT NULL,
    "person_id" UUID NOT NULL,
    "membership_id" UUID,
    "country_id" UUID NOT NULL,
    "membership_terms_id" UUID NOT NULL,
    "ip_hash" VARCHAR(128),
    "user_agent" VARCHAR(512),
    "accepted_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "terms_acceptances_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "consent_events" (
    "id" UUID NOT NULL,
    "person_id" UUID NOT NULL,
    "country_id" UUID NOT NULL,
    "consent_scope" "ConsentScope" NOT NULL,
    "granted" BOOLEAN NOT NULL,
    "policy_version_id" UUID,
    "source" VARCHAR(64) NOT NULL,
    "recorded_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "consent_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inclusion_categories" (
    "id" UUID NOT NULL,
    "country_id" UUID NOT NULL,
    "category_type" "InclusionCategoryType" NOT NULL,
    "code" VARCHAR(64) NOT NULL,
    "label" VARCHAR(120) NOT NULL,
    "parent_category_code" VARCHAR(64),
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "inclusion_categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inclusion_declarations" (
    "id" UUID NOT NULL,
    "membership_id" UUID NOT NULL,
    "country_id" UUID NOT NULL,
    "gender_category_id" UUID,
    "community_category_id" UUID,
    "community_subgroup_id" UUID,
    "consent_event_id" UUID,
    "declared_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "withdrawn_at" TIMESTAMPTZ(6),

    CONSTRAINT "inclusion_declarations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sponsor_profiles" (
    "id" UUID NOT NULL,
    "person_id" UUID NOT NULL,
    "country_id" UUID NOT NULL,
    "sponsor_type" "SponsorType" NOT NULL,
    "display_name" VARCHAR(200) NOT NULL,
    "organization_name" VARCHAR(240),
    "tax_identifier" VARCHAR(64),
    "status" VARCHAR(32) NOT NULL DEFAULT 'ACTIVE',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "sponsor_profiles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sponsorship_campaigns" (
    "id" UUID NOT NULL,
    "country_id" UUID NOT NULL,
    "code" VARCHAR(64) NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "description" TEXT,
    "status" VARCHAR(32) NOT NULL DEFAULT 'ACTIVE',
    "starts_at" TIMESTAMPTZ(6) NOT NULL,
    "ends_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "sponsorship_campaigns_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sponsorship_blocks" (
    "id" UUID NOT NULL,
    "country_id" UUID NOT NULL,
    "sponsor_profile_id" UUID NOT NULL,
    "campaign_id" UUID,
    "membership_type" "MembershipType" NOT NULL,
    "slot_count" INTEGER NOT NULL,
    "unit_fee_minor" BIGINT NOT NULL,
    "total_amount_minor" BIGINT NOT NULL,
    "currency_code" VARCHAR(3) NOT NULL,
    "restriction_type" "SponsorshipRestrictionType" NOT NULL,
    "policy_version_id" UUID NOT NULL,
    "fee_schedule_id" UUID NOT NULL,
    "funding_status" "FundingStatus" NOT NULL DEFAULT 'PENDING_PAYMENT',
    "confirmed_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "sponsorship_blocks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sponsorship_restrictions" (
    "id" UUID NOT NULL,
    "sponsorship_block_id" UUID NOT NULL,
    "country_id" UUID NOT NULL,
    "location_id" UUID,
    "inclusion_category_id" UUID,
    "membership_type" "MembershipType",
    "rule_metadata" JSONB,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sponsorship_restrictions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sponsorship_preferences" (
    "id" UUID NOT NULL,
    "sponsor_profile_id" UUID NOT NULL,
    "country_id" UUID NOT NULL,
    "preferred_location_id" UUID,
    "preferred_inclusion_category_id" UUID,
    "notes" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sponsorship_preferences_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payment_orders" (
    "id" UUID NOT NULL,
    "country_id" UUID NOT NULL,
    "payer_person_id" UUID NOT NULL,
    "purpose" "FinancialPurpose" NOT NULL,
    "membership_entitlement_id" UUID,
    "sponsorship_block_id" UUID,
    "amount_minor" BIGINT NOT NULL,
    "currency_code" VARCHAR(3) NOT NULL,
    "provider" VARCHAR(64) NOT NULL,
    "merchant_account_id" VARCHAR(128) NOT NULL,
    "provider_order_id" VARCHAR(128),
    "idempotency_key" VARCHAR(128) NOT NULL,
    "status" "PaymentOrderStatus" NOT NULL DEFAULT 'CREATED',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "payment_orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payment_attempts" (
    "id" UUID NOT NULL,
    "payment_order_id" UUID NOT NULL,
    "country_id" UUID NOT NULL,
    "attempt_number" INTEGER NOT NULL,
    "provider_attempt_id" VARCHAR(128),
    "status" VARCHAR(40) NOT NULL,
    "failure_code" VARCHAR(64),
    "failure_reason" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payment_attempts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payments" (
    "id" UUID NOT NULL,
    "payment_order_id" UUID NOT NULL,
    "country_id" UUID NOT NULL,
    "purpose" "FinancialPurpose" NOT NULL,
    "provider" VARCHAR(64) NOT NULL,
    "merchant_account_id" VARCHAR(128) NOT NULL,
    "provider_transaction_id" VARCHAR(128) NOT NULL,
    "payment_reference" VARCHAR(128) NOT NULL,
    "amount_minor" BIGINT NOT NULL,
    "currency_code" VARCHAR(3) NOT NULL,
    "status" "PaymentStatus" NOT NULL,
    "reconciliation_status" "ReconciliationStatus" NOT NULL DEFAULT 'UNRECONCILED',
    "captured_at" TIMESTAMPTZ(6) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "refunds" (
    "id" UUID NOT NULL,
    "payment_id" UUID NOT NULL,
    "country_id" UUID NOT NULL,
    "provider" VARCHAR(64) NOT NULL,
    "merchant_account_id" VARCHAR(128) NOT NULL,
    "provider_refund_id" VARCHAR(128),
    "amount_minor" BIGINT NOT NULL,
    "currency_code" VARCHAR(3) NOT NULL,
    "reason" TEXT NOT NULL,
    "requested_by_person_id" UUID NOT NULL,
    "approved_by_person_id" UUID,
    "status" "RefundStatus" NOT NULL DEFAULT 'REQUESTED',
    "processed_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "refunds_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "disputes" (
    "id" UUID NOT NULL,
    "payment_id" UUID NOT NULL,
    "country_id" UUID NOT NULL,
    "provider" VARCHAR(64) NOT NULL,
    "merchant_account_id" VARCHAR(128) NOT NULL,
    "provider_dispute_id" VARCHAR(128) NOT NULL,
    "amount_minor" BIGINT NOT NULL,
    "currency_code" VARCHAR(3) NOT NULL,
    "status" "DisputeStatus" NOT NULL DEFAULT 'OPEN',
    "reason" TEXT,
    "opened_at" TIMESTAMPTZ(6) NOT NULL,
    "closed_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "disputes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "receipts" (
    "id" UUID NOT NULL,
    "payment_id" UUID NOT NULL,
    "country_id" UUID NOT NULL,
    "receipt_number" VARCHAR(64) NOT NULL,
    "issued_to_person_id" UUID NOT NULL,
    "purpose" "FinancialPurpose" NOT NULL,
    "amount_minor" BIGINT NOT NULL,
    "currency_code" VARCHAR(3) NOT NULL,
    "storage_key" VARCHAR(512),
    "issued_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "receipts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "financial_accounts" (
    "id" UUID NOT NULL,
    "country_id" UUID NOT NULL,
    "code" VARCHAR(64) NOT NULL,
    "name" VARCHAR(160) NOT NULL,
    "account_type" "FinancialAccountType" NOT NULL,
    "purpose" "FinancialPurpose" NOT NULL,
    "currency_code" VARCHAR(3) NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "financial_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "journals" (
    "id" UUID NOT NULL,
    "country_id" UUID NOT NULL,
    "journal_number" VARCHAR(64) NOT NULL,
    "purpose" "FinancialPurpose" NOT NULL,
    "reference_type" VARCHAR(64) NOT NULL,
    "reference_id" UUID NOT NULL,
    "reverses_journal_id" UUID,
    "description" TEXT NOT NULL,
    "created_by_person_id" UUID,
    "posted_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "journals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "journal_lines" (
    "id" UUID NOT NULL,
    "journal_id" UUID NOT NULL,
    "country_id" UUID NOT NULL,
    "financial_account_id" UUID NOT NULL,
    "entry_side" "JournalEntrySide" NOT NULL,
    "amount_minor" BIGINT NOT NULL,
    "currency_code" VARCHAR(3) NOT NULL,
    "memo" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "journal_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reconciliation_records" (
    "id" UUID NOT NULL,
    "country_id" UUID NOT NULL,
    "payment_id" UUID,
    "provider" VARCHAR(64) NOT NULL,
    "merchant_account_id" VARCHAR(128) NOT NULL,
    "provider_settlement_id" VARCHAR(128),
    "expected_amount_minor" BIGINT NOT NULL,
    "settled_amount_minor" BIGINT NOT NULL,
    "currency_code" VARCHAR(3) NOT NULL,
    "status" "ReconciliationRecordStatus" NOT NULL,
    "notes" TEXT,
    "reconciled_by_person_id" UUID,
    "reconciled_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "reconciliation_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "allocation_batches" (
    "id" UUID NOT NULL,
    "country_id" UUID NOT NULL,
    "sponsorship_block_id" UUID NOT NULL,
    "policy_version_id" UUID NOT NULL,
    "initiated_by_person_id" UUID NOT NULL,
    "approved_by_person_id" UUID,
    "status" "AllocationBatchStatus" NOT NULL DEFAULT 'PREVIEW',
    "eligible_count" INTEGER NOT NULL DEFAULT 0,
    "allocated_count" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "confirmed_at" TIMESTAMPTZ(6),

    CONSTRAINT "allocation_batches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "funding_commitments" (
    "id" UUID NOT NULL,
    "country_id" UUID NOT NULL,
    "membership_entitlement_id" UUID NOT NULL,
    "funding_source_type" "FundingSourceType" NOT NULL,
    "payment_id" UUID,
    "sponsorship_block_id" UUID,
    "amount_minor" BIGINT NOT NULL,
    "currency_code" VARCHAR(3) NOT NULL,
    "status" "FundingCommitmentStatus" NOT NULL DEFAULT 'LIVE',
    "committed_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reversed_at" TIMESTAMPTZ(6),
    "reversal_reason" TEXT,

    CONSTRAINT "funding_commitments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "allocation_reservations" (
    "id" UUID NOT NULL,
    "country_id" UUID NOT NULL,
    "sponsorship_block_id" UUID NOT NULL,
    "membership_entitlement_id" UUID NOT NULL,
    "allocation_batch_id" UUID,
    "status" "AllocationReservationStatus" NOT NULL DEFAULT 'RESERVED',
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "allocation_reservations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "funding_allocations" (
    "id" UUID NOT NULL,
    "country_id" UUID NOT NULL,
    "allocation_batch_id" UUID,
    "sponsorship_block_id" UUID NOT NULL,
    "membership_entitlement_id" UUID NOT NULL,
    "funding_commitment_id" UUID,
    "allocation_status" "FundingAllocationStatus" NOT NULL DEFAULT 'ACTIVE',
    "allocated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reversed_at" TIMESTAMPTZ(6),
    "reversal_reason" TEXT,
    "reversed_by_person_id" UUID,

    CONSTRAINT "funding_allocations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "allocation_reviews" (
    "id" UUID NOT NULL,
    "country_id" UUID NOT NULL,
    "funding_allocation_id" UUID,
    "allocation_batch_id" UUID,
    "reviewer_person_id" UUID NOT NULL,
    "decision" "ReviewDecision" NOT NULL DEFAULT 'PENDING',
    "notes" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "allocation_reviews_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "advisory_boards" (
    "id" UUID NOT NULL,
    "country_id" UUID NOT NULL,
    "chapter_id" UUID,
    "location_id" UUID,
    "policy_version_id" UUID,
    "name" VARCHAR(200) NOT NULL,
    "configured_seat_count" INTEGER NOT NULL,
    "status" "AdvisoryBoardStatus" NOT NULL DEFAULT 'DRAFT',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "advisory_boards_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "advisory_seats" (
    "id" UUID NOT NULL,
    "advisory_board_id" UUID NOT NULL,
    "country_id" UUID NOT NULL,
    "seat_number" INTEGER NOT NULL,
    "seat_title" VARCHAR(160),
    "status" "AdvisorySeatStatus" NOT NULL DEFAULT 'VACANT',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "advisory_seats_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "nominations" (
    "id" UUID NOT NULL,
    "advisory_board_id" UUID NOT NULL,
    "advisory_seat_id" UUID,
    "country_id" UUID NOT NULL,
    "nominee_person_id" UUID NOT NULL,
    "nominated_by_person_id" UUID NOT NULL,
    "eligibility_status" "EligibilityStatus" NOT NULL DEFAULT 'PENDING',
    "selection_decision" "SelectionDecision" NOT NULL DEFAULT 'PENDING',
    "status" "NominationStatus" NOT NULL DEFAULT 'DRAFT',
    "notes" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "nominations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "candidate_consents" (
    "id" UUID NOT NULL,
    "nomination_id" UUID NOT NULL,
    "country_id" UUID NOT NULL,
    "nominee_person_id" UUID NOT NULL,
    "consented" BOOLEAN NOT NULL,
    "statement" TEXT,
    "responded_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "candidate_consents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "appointments" (
    "id" UUID NOT NULL,
    "advisory_seat_id" UUID NOT NULL,
    "country_id" UUID NOT NULL,
    "nomination_id" UUID,
    "appointee_person_id" UUID NOT NULL,
    "appointed_by_person_id" UUID NOT NULL,
    "term_start" TIMESTAMPTZ(6) NOT NULL,
    "term_end" TIMESTAMPTZ(6) NOT NULL,
    "status" "AppointmentStatus" NOT NULL DEFAULT 'ACTIVE',
    "resigned_at" TIMESTAMPTZ(6),
    "resignation_reason" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "appointments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notifications" (
    "id" UUID NOT NULL,
    "country_id" UUID NOT NULL,
    "recipient_person_id" UUID NOT NULL,
    "notification_type" VARCHAR(80) NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "body" TEXT NOT NULL,
    "payload" JSONB,
    "read_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notification_preferences" (
    "id" UUID NOT NULL,
    "person_id" UUID NOT NULL,
    "country_id" UUID NOT NULL,
    "channel" "NotificationChannel" NOT NULL,
    "category" "NotificationCategory" NOT NULL,
    "is_opted_in" BOOLEAN NOT NULL,
    "consent_event_id" UUID,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "notification_preferences_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "recipient_deliveries" (
    "id" UUID NOT NULL,
    "notification_id" UUID NOT NULL,
    "country_id" UUID NOT NULL,
    "channel" "NotificationChannel" NOT NULL,
    "destination" VARCHAR(255),
    "status" "DeliveryStatus" NOT NULL DEFAULT 'PENDING',
    "provider_message_id" VARCHAR(160),
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "sent_at" TIMESTAMPTZ(6),
    "failed_reason" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "recipient_deliveries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "announcements" (
    "id" UUID NOT NULL,
    "country_id" UUID NOT NULL,
    "created_by_person_id" UUID NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "body" TEXT NOT NULL,
    "status" "AnnouncementStatus" NOT NULL DEFAULT 'DRAFT',
    "published_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "announcements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "announcement_audiences" (
    "id" UUID NOT NULL,
    "announcement_id" UUID NOT NULL,
    "country_id" UUID NOT NULL,
    "target_role_code" "SystemRoleCode",
    "target_location_id" UUID,
    "target_chapter_id" UUID,
    "channel" "NotificationChannel" NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "announcement_audiences_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "support_cases" (
    "id" UUID NOT NULL,
    "country_id" UUID NOT NULL,
    "case_number" VARCHAR(64) NOT NULL,
    "requester_person_id" UUID NOT NULL,
    "assigned_to_person_id" UUID,
    "membership_id" UUID,
    "category" VARCHAR(80) NOT NULL,
    "status" "SupportCaseStatus" NOT NULL DEFAULT 'OPEN',
    "priority" VARCHAR(32) NOT NULL DEFAULT 'NORMAL',
    "subject" VARCHAR(240) NOT NULL,
    "description" TEXT NOT NULL,
    "resolved_at" TIMESTAMPTZ(6),
    "closed_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "support_cases_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "case_events" (
    "id" UUID NOT NULL,
    "support_case_id" UUID NOT NULL,
    "country_id" UUID NOT NULL,
    "actor_person_id" UUID,
    "event_type" VARCHAR(64) NOT NULL,
    "from_status" "SupportCaseStatus",
    "to_status" "SupportCaseStatus",
    "metadata" JSONB,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "case_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "case_comments" (
    "id" UUID NOT NULL,
    "support_case_id" UUID NOT NULL,
    "country_id" UUID NOT NULL,
    "author_person_id" UUID NOT NULL,
    "visibility" "CaseCommentVisibility" NOT NULL DEFAULT 'PUBLIC_REQUESTER',
    "body" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "case_comments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "attachments" (
    "id" UUID NOT NULL,
    "country_id" UUID NOT NULL,
    "uploaded_by_person_id" UUID NOT NULL,
    "support_case_id" UUID,
    "case_comment_id" UUID,
    "membership_review_id" UUID,
    "storage_bucket" VARCHAR(128) NOT NULL,
    "storage_key" VARCHAR(512) NOT NULL,
    "file_name" VARCHAR(255) NOT NULL,
    "mime_type" VARCHAR(128) NOT NULL,
    "size_bytes" BIGINT NOT NULL,
    "sha256" VARCHAR(64) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "attachments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_events" (
    "id" UUID NOT NULL,
    "actor_person_id" UUID,
    "actor_role" VARCHAR(64),
    "action" VARCHAR(128) NOT NULL,
    "country_id" UUID,
    "object_type" VARCHAR(128) NOT NULL,
    "object_id" VARCHAR(128) NOT NULL,
    "reason" TEXT,
    "request_id" VARCHAR(128),
    "ip_hash" VARCHAR(128),
    "before_state" JSONB,
    "after_state" JSONB,
    "occurred_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "outbox_events" (
    "id" UUID NOT NULL,
    "country_id" UUID,
    "aggregate_type" VARCHAR(128) NOT NULL,
    "aggregate_id" VARCHAR(128) NOT NULL,
    "event_type" VARCHAR(128) NOT NULL,
    "dedup_key" VARCHAR(255),
    "payload" JSONB NOT NULL,
    "status" "OutboxStatus" NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "max_attempts" INTEGER NOT NULL DEFAULT 5,
    "next_retry_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "locked_at" TIMESTAMPTZ(6),
    "locked_by" VARCHAR(128),
    "processed_at" TIMESTAMPTZ(6),
    "last_error" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "outbox_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "background_jobs" (
    "id" UUID NOT NULL,
    "country_id" UUID,
    "job_type" VARCHAR(128) NOT NULL,
    "dedup_key" VARCHAR(255),
    "payload" JSONB NOT NULL,
    "status" "BackgroundJobStatus" NOT NULL DEFAULT 'QUEUED',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "max_attempts" INTEGER NOT NULL DEFAULT 5,
    "run_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "started_at" TIMESTAMPTZ(6),
    "finished_at" TIMESTAMPTZ(6),
    "dead_lettered_at" TIMESTAMPTZ(6),
    "last_error" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "background_jobs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "webhook_inbox" (
    "id" UUID NOT NULL,
    "provider" VARCHAR(64) NOT NULL,
    "merchant_account_id" VARCHAR(128) NOT NULL,
    "provider_event_id" VARCHAR(128) NOT NULL,
    "event_type" VARCHAR(128) NOT NULL,
    "signature_valid" BOOLEAN NOT NULL,
    "payload" JSONB NOT NULL,
    "status" "WebhookStatus" NOT NULL DEFAULT 'RECEIVED',
    "received_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processed_at" TIMESTAMPTZ(6),
    "last_error" TEXT,

    CONSTRAINT "webhook_inbox_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "import_jobs" (
    "id" UUID NOT NULL,
    "country_id" UUID NOT NULL,
    "batch_code" VARCHAR(64) NOT NULL,
    "import_type" VARCHAR(64) NOT NULL,
    "uploaded_by_person_id" UUID NOT NULL,
    "storage_key" VARCHAR(512) NOT NULL,
    "status" "ImportExportStatus" NOT NULL DEFAULT 'PENDING',
    "total_rows" INTEGER NOT NULL DEFAULT 0,
    "processed_rows" INTEGER NOT NULL DEFAULT 0,
    "failed_rows" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completed_at" TIMESTAMPTZ(6),

    CONSTRAINT "import_jobs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "import_job_rows" (
    "id" UUID NOT NULL,
    "import_job_id" UUID NOT NULL,
    "country_id" UUID NOT NULL,
    "source_row_number" INTEGER NOT NULL,
    "source_row_hash" VARCHAR(64) NOT NULL,
    "status" VARCHAR(32) NOT NULL,
    "error_message" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "import_job_rows_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "export_jobs" (
    "id" UUID NOT NULL,
    "country_id" UUID,
    "export_type" VARCHAR(64) NOT NULL,
    "requested_by_person_id" UUID NOT NULL,
    "authorized_by_role" "SystemRoleCode" NOT NULL,
    "authorization_reason" TEXT NOT NULL,
    "filter_criteria" JSONB NOT NULL,
    "status" "ImportExportStatus" NOT NULL DEFAULT 'PENDING',
    "row_count" INTEGER,
    "storage_key" VARCHAR(512),
    "expires_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completed_at" TIMESTAMPTZ(6),

    CONSTRAINT "export_jobs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "contacts_person_id_idx" ON "contacts"("person_id");

-- CreateIndex
CREATE INDEX "contacts_contact_type_value_normalized_idx" ON "contacts"("contact_type", "value_normalized");

-- CreateIndex
CREATE INDEX "auth_identities_person_id_idx" ON "auth_identities"("person_id");

-- CreateIndex
CREATE UNIQUE INDEX "auth_identities_issuer_subject_key" ON "auth_identities"("issuer", "subject");

-- CreateIndex
CREATE INDEX "contact_ownership_history_contact_id_recorded_at_idx" ON "contact_ownership_history"("contact_id", "recorded_at");

-- CreateIndex
CREATE INDEX "contact_ownership_history_person_id_idx" ON "contact_ownership_history"("person_id");

-- CreateIndex
CREATE UNIQUE INDEX "countries_code_key" ON "countries"("code");

-- CreateIndex
CREATE UNIQUE INDEX "country_domains_hostname_key" ON "country_domains"("hostname");

-- CreateIndex
CREATE INDEX "country_domains_country_id_idx" ON "country_domains"("country_id");

-- CreateIndex
CREATE INDEX "country_configurations_country_id_is_current_idx" ON "country_configurations"("country_id", "is_current");

-- CreateIndex
CREATE UNIQUE INDEX "country_configurations_country_id_version_number_key" ON "country_configurations"("country_id", "version_number");

-- CreateIndex
CREATE INDEX "country_policy_versions_country_id_is_active_idx" ON "country_policy_versions"("country_id", "is_active");

-- CreateIndex
CREATE UNIQUE INDEX "country_policy_versions_country_id_policy_version_id_key" ON "country_policy_versions"("country_id", "policy_version_id");

-- CreateIndex
CREATE INDEX "locations_country_id_parent_id_idx" ON "locations"("country_id", "parent_id");

-- CreateIndex
CREATE INDEX "locations_country_id_level_idx" ON "locations"("country_id", "level");

-- CreateIndex
CREATE UNIQUE INDEX "locations_country_id_id_key" ON "locations"("country_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "locations_country_id_level_code_key" ON "locations"("country_id", "level", "code");

-- CreateIndex
CREATE INDEX "location_closures_country_id_ancestor_id_depth_idx" ON "location_closures"("country_id", "ancestor_id", "depth");

-- CreateIndex
CREATE INDEX "location_closures_country_id_descendant_id_depth_idx" ON "location_closures"("country_id", "descendant_id", "depth");

-- CreateIndex
CREATE INDEX "chapters_country_id_status_idx" ON "chapters"("country_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "chapters_country_id_id_key" ON "chapters"("country_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "chapters_country_id_code_key" ON "chapters"("country_id", "code");

-- CreateIndex
CREATE INDEX "chapter_scopes_country_id_location_id_idx" ON "chapter_scopes"("country_id", "location_id");

-- CreateIndex
CREATE UNIQUE INDEX "chapter_scopes_chapter_id_location_id_key" ON "chapter_scopes"("chapter_id", "location_id");

-- CreateIndex
CREATE INDEX "coordinator_assignments_country_id_person_id_status_idx" ON "coordinator_assignments"("country_id", "person_id", "status");

-- CreateIndex
CREATE INDEX "coordinator_assignments_country_id_location_id_status_idx" ON "coordinator_assignments"("country_id", "location_id", "status");

-- CreateIndex
CREATE INDEX "coordinator_assignments_country_id_chapter_id_status_idx" ON "coordinator_assignments"("country_id", "chapter_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "permission_definitions_code_key" ON "permission_definitions"("code");

-- CreateIndex
CREATE INDEX "role_permissions_country_id_role_code_idx" ON "role_permissions"("country_id", "role_code");

-- CreateIndex
CREATE UNIQUE INDEX "role_permissions_role_code_permission_id_country_id_key" ON "role_permissions"("role_code", "permission_id", "country_id");

-- CreateIndex
CREATE INDEX "role_assignments_person_id_status_idx" ON "role_assignments"("person_id", "status");

-- CreateIndex
CREATE INDEX "role_assignments_country_id_role_code_status_idx" ON "role_assignments"("country_id", "role_code", "status");

-- CreateIndex
CREATE INDEX "role_assignments_country_id_location_id_idx" ON "role_assignments"("country_id", "location_id");

-- CreateIndex
CREATE INDEX "memberships_country_id_registration_status_idx" ON "memberships"("country_id", "registration_status");

-- CreateIndex
CREATE INDEX "memberships_country_id_funding_status_idx" ON "memberships"("country_id", "funding_status");

-- CreateIndex
CREATE INDEX "memberships_country_id_membership_type_idx" ON "memberships"("country_id", "membership_type");

-- CreateIndex
CREATE UNIQUE INDEX "memberships_person_id_country_id_key" ON "memberships"("person_id", "country_id");

-- CreateIndex
CREATE UNIQUE INDEX "memberships_country_id_id_key" ON "memberships"("country_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "membership_identifiers_membership_id_key" ON "membership_identifiers"("membership_id");

-- CreateIndex
CREATE UNIQUE INDEX "membership_identifiers_identifier_value_key" ON "membership_identifiers"("identifier_value");

-- CreateIndex
CREATE INDEX "membership_identifiers_country_id_idx" ON "membership_identifiers"("country_id");

-- CreateIndex
CREATE UNIQUE INDEX "membership_identifiers_country_id_membership_id_key" ON "membership_identifiers"("country_id", "membership_id");

-- CreateIndex
CREATE INDEX "membership_profiles_country_id_is_current_idx" ON "membership_profiles"("country_id", "is_current");

-- CreateIndex
CREATE INDEX "membership_profiles_country_id_primary_location_id_idx" ON "membership_profiles"("country_id", "primary_location_id");

-- CreateIndex
CREATE INDEX "membership_profiles_country_id_professional_group_idx" ON "membership_profiles"("country_id", "professional_group");

-- CreateIndex
CREATE UNIQUE INDEX "membership_profiles_membership_id_version_key" ON "membership_profiles"("membership_id", "version");

-- CreateIndex
CREATE INDEX "membership_entitlements_country_id_funding_status_idx" ON "membership_entitlements"("country_id", "funding_status");

-- CreateIndex
CREATE INDEX "membership_entitlements_country_id_entitlement_status_idx" ON "membership_entitlements"("country_id", "entitlement_status");

-- CreateIndex
CREATE UNIQUE INDEX "membership_entitlements_country_id_id_key" ON "membership_entitlements"("country_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "membership_entitlements_membership_id_purpose_period_start__key" ON "membership_entitlements"("membership_id", "purpose", "period_start", "period_end");

-- CreateIndex
CREATE INDEX "membership_reviews_country_id_membership_id_decision_idx" ON "membership_reviews"("country_id", "membership_id", "decision");

-- CreateIndex
CREATE UNIQUE INDEX "membership_reviews_country_id_id_key" ON "membership_reviews"("country_id", "id");

-- CreateIndex
CREATE INDEX "membership_history_country_id_membership_id_version_idx" ON "membership_history"("country_id", "membership_id", "version");

-- CreateIndex
CREATE INDEX "policy_versions_country_id_status_idx" ON "policy_versions"("country_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "policy_versions_country_id_id_key" ON "policy_versions"("country_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "policy_versions_country_id_code_version_number_key" ON "policy_versions"("country_id", "code", "version_number");

-- CreateIndex
CREATE INDEX "fee_schedules_country_id_membership_type_purpose_approval_s_idx" ON "fee_schedules"("country_id", "membership_type", "purpose", "approval_status", "effective_from");

-- CreateIndex
CREATE UNIQUE INDEX "fee_schedules_country_id_id_key" ON "fee_schedules"("country_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "fee_schedules_country_id_membership_type_purpose_version_nu_key" ON "fee_schedules"("country_id", "membership_type", "purpose", "version_number");

-- CreateIndex
CREATE INDEX "membership_terms_country_id_terms_type_is_active_idx" ON "membership_terms"("country_id", "terms_type", "is_active");

-- CreateIndex
CREATE UNIQUE INDEX "membership_terms_country_id_id_key" ON "membership_terms"("country_id", "id");

-- CreateIndex
CREATE INDEX "terms_acceptances_country_id_membership_id_idx" ON "terms_acceptances"("country_id", "membership_id");

-- CreateIndex
CREATE UNIQUE INDEX "terms_acceptances_person_id_membership_terms_id_key" ON "terms_acceptances"("person_id", "membership_terms_id");

-- CreateIndex
CREATE INDEX "consent_events_country_id_person_id_consent_scope_recorded__idx" ON "consent_events"("country_id", "person_id", "consent_scope", "recorded_at");

-- CreateIndex
CREATE UNIQUE INDEX "consent_events_country_id_id_key" ON "consent_events"("country_id", "id");

-- CreateIndex
CREATE INDEX "inclusion_categories_country_id_category_type_is_active_idx" ON "inclusion_categories"("country_id", "category_type", "is_active");

-- CreateIndex
CREATE UNIQUE INDEX "inclusion_categories_country_id_id_key" ON "inclusion_categories"("country_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "inclusion_categories_country_id_category_type_code_key" ON "inclusion_categories"("country_id", "category_type", "code");

-- CreateIndex
CREATE UNIQUE INDEX "inclusion_declarations_membership_id_key" ON "inclusion_declarations"("membership_id");

-- CreateIndex
CREATE INDEX "inclusion_declarations_country_id_idx" ON "inclusion_declarations"("country_id");

-- CreateIndex
CREATE INDEX "inclusion_declarations_country_id_community_category_id_idx" ON "inclusion_declarations"("country_id", "community_category_id");

-- CreateIndex
CREATE INDEX "inclusion_declarations_country_id_community_subgroup_id_idx" ON "inclusion_declarations"("country_id", "community_subgroup_id");

-- CreateIndex
CREATE UNIQUE INDEX "inclusion_declarations_country_id_membership_id_key" ON "inclusion_declarations"("country_id", "membership_id");

-- CreateIndex
CREATE INDEX "sponsor_profiles_country_id_status_idx" ON "sponsor_profiles"("country_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "sponsor_profiles_person_id_country_id_key" ON "sponsor_profiles"("person_id", "country_id");

-- CreateIndex
CREATE UNIQUE INDEX "sponsor_profiles_country_id_id_key" ON "sponsor_profiles"("country_id", "id");

-- CreateIndex
CREATE INDEX "sponsorship_campaigns_country_id_status_idx" ON "sponsorship_campaigns"("country_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "sponsorship_campaigns_country_id_id_key" ON "sponsorship_campaigns"("country_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "sponsorship_campaigns_country_id_code_key" ON "sponsorship_campaigns"("country_id", "code");

-- CreateIndex
CREATE INDEX "sponsorship_blocks_country_id_sponsor_profile_id_idx" ON "sponsorship_blocks"("country_id", "sponsor_profile_id");

-- CreateIndex
CREATE INDEX "sponsorship_blocks_country_id_funding_status_idx" ON "sponsorship_blocks"("country_id", "funding_status");

-- CreateIndex
CREATE INDEX "sponsorship_blocks_country_id_membership_type_funding_statu_idx" ON "sponsorship_blocks"("country_id", "membership_type", "funding_status");

-- CreateIndex
CREATE UNIQUE INDEX "sponsorship_blocks_country_id_id_key" ON "sponsorship_blocks"("country_id", "id");

-- CreateIndex
CREATE INDEX "sponsorship_restrictions_country_id_sponsorship_block_id_idx" ON "sponsorship_restrictions"("country_id", "sponsorship_block_id");

-- CreateIndex
CREATE INDEX "sponsorship_restrictions_country_id_location_id_idx" ON "sponsorship_restrictions"("country_id", "location_id");

-- CreateIndex
CREATE INDEX "sponsorship_restrictions_country_id_inclusion_category_id_idx" ON "sponsorship_restrictions"("country_id", "inclusion_category_id");

-- CreateIndex
CREATE INDEX "sponsorship_preferences_country_id_sponsor_profile_id_idx" ON "sponsorship_preferences"("country_id", "sponsor_profile_id");

-- CreateIndex
CREATE INDEX "payment_orders_country_id_payer_person_id_idx" ON "payment_orders"("country_id", "payer_person_id");

-- CreateIndex
CREATE INDEX "payment_orders_country_id_status_idx" ON "payment_orders"("country_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "payment_orders_country_id_id_key" ON "payment_orders"("country_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "payment_orders_country_id_idempotency_key_key" ON "payment_orders"("country_id", "idempotency_key");

-- CreateIndex
CREATE UNIQUE INDEX "payment_orders_provider_merchant_account_id_provider_order__key" ON "payment_orders"("provider", "merchant_account_id", "provider_order_id");

-- CreateIndex
CREATE INDEX "payment_attempts_country_id_payment_order_id_idx" ON "payment_attempts"("country_id", "payment_order_id");

-- CreateIndex
CREATE UNIQUE INDEX "payment_attempts_payment_order_id_attempt_number_key" ON "payment_attempts"("payment_order_id", "attempt_number");

-- CreateIndex
CREATE INDEX "payments_country_id_payment_order_id_idx" ON "payments"("country_id", "payment_order_id");

-- CreateIndex
CREATE INDEX "payments_country_id_reconciliation_status_idx" ON "payments"("country_id", "reconciliation_status");

-- CreateIndex
CREATE UNIQUE INDEX "payments_country_id_id_key" ON "payments"("country_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "payments_provider_merchant_account_id_provider_transaction__key" ON "payments"("provider", "merchant_account_id", "provider_transaction_id");

-- CreateIndex
CREATE INDEX "refunds_country_id_payment_id_idx" ON "refunds"("country_id", "payment_id");

-- CreateIndex
CREATE INDEX "refunds_country_id_status_idx" ON "refunds"("country_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "refunds_provider_merchant_account_id_provider_refund_id_key" ON "refunds"("provider", "merchant_account_id", "provider_refund_id");

-- CreateIndex
CREATE INDEX "disputes_country_id_payment_id_idx" ON "disputes"("country_id", "payment_id");

-- CreateIndex
CREATE INDEX "disputes_country_id_status_idx" ON "disputes"("country_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "disputes_provider_merchant_account_id_provider_dispute_id_key" ON "disputes"("provider", "merchant_account_id", "provider_dispute_id");

-- CreateIndex
CREATE UNIQUE INDEX "receipts_payment_id_key" ON "receipts"("payment_id");

-- CreateIndex
CREATE UNIQUE INDEX "receipts_receipt_number_key" ON "receipts"("receipt_number");

-- CreateIndex
CREATE INDEX "receipts_country_id_issued_to_person_id_idx" ON "receipts"("country_id", "issued_to_person_id");

-- CreateIndex
CREATE UNIQUE INDEX "receipts_country_id_payment_id_key" ON "receipts"("country_id", "payment_id");

-- CreateIndex
CREATE INDEX "financial_accounts_country_id_purpose_idx" ON "financial_accounts"("country_id", "purpose");

-- CreateIndex
CREATE UNIQUE INDEX "financial_accounts_country_id_id_key" ON "financial_accounts"("country_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "financial_accounts_country_id_code_key" ON "financial_accounts"("country_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "journals_journal_number_key" ON "journals"("journal_number");

-- CreateIndex
CREATE UNIQUE INDEX "journals_reverses_journal_id_key" ON "journals"("reverses_journal_id");

-- CreateIndex
CREATE INDEX "journals_country_id_reference_type_reference_id_idx" ON "journals"("country_id", "reference_type", "reference_id");

-- CreateIndex
CREATE INDEX "journals_country_id_posted_at_idx" ON "journals"("country_id", "posted_at");

-- CreateIndex
CREATE UNIQUE INDEX "journals_country_id_id_key" ON "journals"("country_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "journals_country_id_reverses_journal_id_key" ON "journals"("country_id", "reverses_journal_id");

-- CreateIndex
CREATE INDEX "journal_lines_country_id_journal_id_idx" ON "journal_lines"("country_id", "journal_id");

-- CreateIndex
CREATE INDEX "journal_lines_country_id_financial_account_id_idx" ON "journal_lines"("country_id", "financial_account_id");

-- CreateIndex
CREATE INDEX "reconciliation_records_country_id_status_idx" ON "reconciliation_records"("country_id", "status");

-- CreateIndex
CREATE INDEX "reconciliation_records_country_id_payment_id_idx" ON "reconciliation_records"("country_id", "payment_id");

-- CreateIndex
CREATE INDEX "allocation_batches_country_id_sponsorship_block_id_status_idx" ON "allocation_batches"("country_id", "sponsorship_block_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "allocation_batches_country_id_id_key" ON "allocation_batches"("country_id", "id");

-- CreateIndex
CREATE INDEX "funding_commitments_country_id_membership_entitlement_id_st_idx" ON "funding_commitments"("country_id", "membership_entitlement_id", "status");

-- CreateIndex
CREATE INDEX "funding_commitments_country_id_sponsorship_block_id_idx" ON "funding_commitments"("country_id", "sponsorship_block_id");

-- CreateIndex
CREATE UNIQUE INDEX "funding_commitments_country_id_id_key" ON "funding_commitments"("country_id", "id");

-- CreateIndex
CREATE INDEX "allocation_reservations_country_id_sponsorship_block_id_sta_idx" ON "allocation_reservations"("country_id", "sponsorship_block_id", "status");

-- CreateIndex
CREATE INDEX "allocation_reservations_expires_at_status_idx" ON "allocation_reservations"("expires_at", "status");

-- CreateIndex
CREATE INDEX "funding_allocations_country_id_sponsorship_block_id_allocat_idx" ON "funding_allocations"("country_id", "sponsorship_block_id", "allocation_status");

-- CreateIndex
CREATE INDEX "funding_allocations_country_id_membership_entitlement_id_al_idx" ON "funding_allocations"("country_id", "membership_entitlement_id", "allocation_status");

-- CreateIndex
CREATE UNIQUE INDEX "funding_allocations_country_id_id_key" ON "funding_allocations"("country_id", "id");

-- CreateIndex
CREATE INDEX "allocation_reviews_country_id_decision_idx" ON "allocation_reviews"("country_id", "decision");

-- CreateIndex
CREATE INDEX "advisory_boards_country_id_status_idx" ON "advisory_boards"("country_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "advisory_boards_country_id_id_key" ON "advisory_boards"("country_id", "id");

-- CreateIndex
CREATE INDEX "advisory_seats_country_id_status_idx" ON "advisory_seats"("country_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "advisory_seats_country_id_id_key" ON "advisory_seats"("country_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "advisory_seats_advisory_board_id_seat_number_key" ON "advisory_seats"("advisory_board_id", "seat_number");

-- CreateIndex
CREATE INDEX "nominations_country_id_advisory_board_id_status_idx" ON "nominations"("country_id", "advisory_board_id", "status");

-- CreateIndex
CREATE INDEX "nominations_nominee_person_id_idx" ON "nominations"("nominee_person_id");

-- CreateIndex
CREATE UNIQUE INDEX "nominations_country_id_id_key" ON "nominations"("country_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "candidate_consents_nomination_id_key" ON "candidate_consents"("nomination_id");

-- CreateIndex
CREATE INDEX "candidate_consents_country_id_nominee_person_id_idx" ON "candidate_consents"("country_id", "nominee_person_id");

-- CreateIndex
CREATE UNIQUE INDEX "candidate_consents_country_id_nomination_id_key" ON "candidate_consents"("country_id", "nomination_id");

-- CreateIndex
CREATE INDEX "appointments_country_id_advisory_seat_id_status_idx" ON "appointments"("country_id", "advisory_seat_id", "status");

-- CreateIndex
CREATE INDEX "appointments_appointee_person_id_idx" ON "appointments"("appointee_person_id");

-- CreateIndex
CREATE INDEX "notifications_country_id_recipient_person_id_created_at_idx" ON "notifications"("country_id", "recipient_person_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "notifications_country_id_id_key" ON "notifications"("country_id", "id");

-- CreateIndex
CREATE INDEX "notification_preferences_country_id_channel_is_opted_in_idx" ON "notification_preferences"("country_id", "channel", "is_opted_in");

-- CreateIndex
CREATE UNIQUE INDEX "notification_preferences_person_id_country_id_channel_categ_key" ON "notification_preferences"("person_id", "country_id", "channel", "category");

-- CreateIndex
CREATE INDEX "recipient_deliveries_country_id_status_idx" ON "recipient_deliveries"("country_id", "status");

-- CreateIndex
CREATE INDEX "recipient_deliveries_notification_id_idx" ON "recipient_deliveries"("notification_id");

-- CreateIndex
CREATE INDEX "announcements_country_id_status_idx" ON "announcements"("country_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "announcements_country_id_id_key" ON "announcements"("country_id", "id");

-- CreateIndex
CREATE INDEX "announcement_audiences_country_id_announcement_id_idx" ON "announcement_audiences"("country_id", "announcement_id");

-- CreateIndex
CREATE UNIQUE INDEX "support_cases_case_number_key" ON "support_cases"("case_number");

-- CreateIndex
CREATE INDEX "support_cases_country_id_status_idx" ON "support_cases"("country_id", "status");

-- CreateIndex
CREATE INDEX "support_cases_country_id_requester_person_id_idx" ON "support_cases"("country_id", "requester_person_id");

-- CreateIndex
CREATE INDEX "support_cases_country_id_assigned_to_person_id_idx" ON "support_cases"("country_id", "assigned_to_person_id");

-- CreateIndex
CREATE UNIQUE INDEX "support_cases_country_id_id_key" ON "support_cases"("country_id", "id");

-- CreateIndex
CREATE INDEX "case_events_country_id_support_case_id_created_at_idx" ON "case_events"("country_id", "support_case_id", "created_at");

-- CreateIndex
CREATE INDEX "case_comments_country_id_support_case_id_created_at_idx" ON "case_comments"("country_id", "support_case_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "case_comments_country_id_id_key" ON "case_comments"("country_id", "id");

-- CreateIndex
CREATE INDEX "attachments_country_id_support_case_id_idx" ON "attachments"("country_id", "support_case_id");

-- CreateIndex
CREATE UNIQUE INDEX "attachments_storage_bucket_storage_key_key" ON "attachments"("storage_bucket", "storage_key");

-- CreateIndex
CREATE INDEX "audit_events_country_id_occurred_at_idx" ON "audit_events"("country_id", "occurred_at");

-- CreateIndex
CREATE INDEX "audit_events_object_type_object_id_idx" ON "audit_events"("object_type", "object_id");

-- CreateIndex
CREATE INDEX "audit_events_actor_person_id_occurred_at_idx" ON "audit_events"("actor_person_id", "occurred_at");

-- CreateIndex
CREATE INDEX "outbox_events_status_next_retry_at_idx" ON "outbox_events"("status", "next_retry_at");

-- CreateIndex
CREATE INDEX "outbox_events_country_id_created_at_idx" ON "outbox_events"("country_id", "created_at");

-- CreateIndex
CREATE INDEX "background_jobs_status_run_at_idx" ON "background_jobs"("status", "run_at");

-- CreateIndex
CREATE INDEX "background_jobs_country_id_job_type_idx" ON "background_jobs"("country_id", "job_type");

-- CreateIndex
CREATE INDEX "webhook_inbox_status_received_at_idx" ON "webhook_inbox"("status", "received_at");

-- CreateIndex
CREATE UNIQUE INDEX "webhook_inbox_provider_merchant_account_id_provider_event_i_key" ON "webhook_inbox"("provider", "merchant_account_id", "provider_event_id");

-- CreateIndex
CREATE UNIQUE INDEX "import_jobs_batch_code_key" ON "import_jobs"("batch_code");

-- CreateIndex
CREATE INDEX "import_jobs_country_id_status_idx" ON "import_jobs"("country_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "import_jobs_country_id_id_key" ON "import_jobs"("country_id", "id");

-- CreateIndex
CREATE INDEX "import_job_rows_country_id_import_job_id_idx" ON "import_job_rows"("country_id", "import_job_id");

-- CreateIndex
CREATE UNIQUE INDEX "import_job_rows_import_job_id_source_row_number_key" ON "import_job_rows"("import_job_id", "source_row_number");

-- CreateIndex
CREATE UNIQUE INDEX "import_job_rows_import_job_id_source_row_hash_key" ON "import_job_rows"("import_job_id", "source_row_hash");

-- CreateIndex
CREATE INDEX "export_jobs_country_id_status_idx" ON "export_jobs"("country_id", "status");

-- CreateIndex
CREATE INDEX "export_jobs_requested_by_person_id_created_at_idx" ON "export_jobs"("requested_by_person_id", "created_at");

-- AddForeignKey
ALTER TABLE "contacts" ADD CONSTRAINT "contacts_person_id_fkey" FOREIGN KEY ("person_id") REFERENCES "persons"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "auth_identities" ADD CONSTRAINT "auth_identities_person_id_fkey" FOREIGN KEY ("person_id") REFERENCES "persons"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contact_ownership_history" ADD CONSTRAINT "contact_ownership_history_contact_id_fkey" FOREIGN KEY ("contact_id") REFERENCES "contacts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contact_ownership_history" ADD CONSTRAINT "contact_ownership_history_person_id_fkey" FOREIGN KEY ("person_id") REFERENCES "persons"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contact_ownership_history" ADD CONSTRAINT "contact_ownership_history_previous_person_id_fkey" FOREIGN KEY ("previous_person_id") REFERENCES "persons"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "country_domains" ADD CONSTRAINT "country_domains_country_id_fkey" FOREIGN KEY ("country_id") REFERENCES "countries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "country_configurations" ADD CONSTRAINT "country_configurations_country_id_fkey" FOREIGN KEY ("country_id") REFERENCES "countries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "country_configurations" ADD CONSTRAINT "country_configurations_approved_by_person_id_fkey" FOREIGN KEY ("approved_by_person_id") REFERENCES "persons"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "country_policy_versions" ADD CONSTRAINT "country_policy_versions_country_id_fkey" FOREIGN KEY ("country_id") REFERENCES "countries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "country_policy_versions" ADD CONSTRAINT "country_policy_versions_country_id_policy_version_id_fkey" FOREIGN KEY ("country_id", "policy_version_id") REFERENCES "policy_versions"("country_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "locations" ADD CONSTRAINT "locations_country_id_fkey" FOREIGN KEY ("country_id") REFERENCES "countries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "locations" ADD CONSTRAINT "locations_country_id_parent_id_fkey" FOREIGN KEY ("country_id", "parent_id") REFERENCES "locations"("country_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "location_closures" ADD CONSTRAINT "location_closures_country_id_ancestor_id_fkey" FOREIGN KEY ("country_id", "ancestor_id") REFERENCES "locations"("country_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "location_closures" ADD CONSTRAINT "location_closures_country_id_descendant_id_fkey" FOREIGN KEY ("country_id", "descendant_id") REFERENCES "locations"("country_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "chapters" ADD CONSTRAINT "chapters_country_id_fkey" FOREIGN KEY ("country_id") REFERENCES "countries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "chapter_scopes" ADD CONSTRAINT "chapter_scopes_country_id_chapter_id_fkey" FOREIGN KEY ("country_id", "chapter_id") REFERENCES "chapters"("country_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "chapter_scopes" ADD CONSTRAINT "chapter_scopes_country_id_location_id_fkey" FOREIGN KEY ("country_id", "location_id") REFERENCES "locations"("country_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coordinator_assignments" ADD CONSTRAINT "coordinator_assignments_country_id_fkey" FOREIGN KEY ("country_id") REFERENCES "countries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coordinator_assignments" ADD CONSTRAINT "coordinator_assignments_person_id_fkey" FOREIGN KEY ("person_id") REFERENCES "persons"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coordinator_assignments" ADD CONSTRAINT "coordinator_assignments_assigned_by_person_id_fkey" FOREIGN KEY ("assigned_by_person_id") REFERENCES "persons"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coordinator_assignments" ADD CONSTRAINT "coordinator_assignments_country_id_chapter_id_fkey" FOREIGN KEY ("country_id", "chapter_id") REFERENCES "chapters"("country_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coordinator_assignments" ADD CONSTRAINT "coordinator_assignments_country_id_location_id_fkey" FOREIGN KEY ("country_id", "location_id") REFERENCES "locations"("country_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coordinator_assignments" ADD CONSTRAINT "coordinator_assignments_handover_to_assignment_id_fkey" FOREIGN KEY ("handover_to_assignment_id") REFERENCES "coordinator_assignments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "role_permissions" ADD CONSTRAINT "role_permissions_permission_id_fkey" FOREIGN KEY ("permission_id") REFERENCES "permission_definitions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "role_permissions" ADD CONSTRAINT "role_permissions_country_id_fkey" FOREIGN KEY ("country_id") REFERENCES "countries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "role_assignments" ADD CONSTRAINT "role_assignments_person_id_fkey" FOREIGN KEY ("person_id") REFERENCES "persons"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "role_assignments" ADD CONSTRAINT "role_assignments_granted_by_person_id_fkey" FOREIGN KEY ("granted_by_person_id") REFERENCES "persons"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "role_assignments" ADD CONSTRAINT "role_assignments_country_id_fkey" FOREIGN KEY ("country_id") REFERENCES "countries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "role_assignments" ADD CONSTRAINT "role_assignments_country_id_location_id_fkey" FOREIGN KEY ("country_id", "location_id") REFERENCES "locations"("country_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "role_assignments" ADD CONSTRAINT "role_assignments_country_id_chapter_id_fkey" FOREIGN KEY ("country_id", "chapter_id") REFERENCES "chapters"("country_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "memberships" ADD CONSTRAINT "memberships_person_id_fkey" FOREIGN KEY ("person_id") REFERENCES "persons"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "memberships" ADD CONSTRAINT "memberships_country_id_fkey" FOREIGN KEY ("country_id") REFERENCES "countries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "membership_identifiers" ADD CONSTRAINT "membership_identifiers_country_id_membership_id_fkey" FOREIGN KEY ("country_id", "membership_id") REFERENCES "memberships"("country_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "membership_profiles" ADD CONSTRAINT "membership_profiles_country_id_membership_id_fkey" FOREIGN KEY ("country_id", "membership_id") REFERENCES "memberships"("country_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "membership_profiles" ADD CONSTRAINT "membership_profiles_country_id_primary_location_id_fkey" FOREIGN KEY ("country_id", "primary_location_id") REFERENCES "locations"("country_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "membership_entitlements" ADD CONSTRAINT "membership_entitlements_country_id_membership_id_fkey" FOREIGN KEY ("country_id", "membership_id") REFERENCES "memberships"("country_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "membership_reviews" ADD CONSTRAINT "membership_reviews_country_id_membership_id_fkey" FOREIGN KEY ("country_id", "membership_id") REFERENCES "memberships"("country_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "membership_reviews" ADD CONSTRAINT "membership_reviews_reviewer_person_id_fkey" FOREIGN KEY ("reviewer_person_id") REFERENCES "persons"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "membership_history" ADD CONSTRAINT "membership_history_country_id_membership_id_fkey" FOREIGN KEY ("country_id", "membership_id") REFERENCES "memberships"("country_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "membership_history" ADD CONSTRAINT "membership_history_changed_by_person_id_fkey" FOREIGN KEY ("changed_by_person_id") REFERENCES "persons"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "policy_versions" ADD CONSTRAINT "policy_versions_country_id_fkey" FOREIGN KEY ("country_id") REFERENCES "countries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fee_schedules" ADD CONSTRAINT "fee_schedules_country_id_fkey" FOREIGN KEY ("country_id") REFERENCES "countries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fee_schedules" ADD CONSTRAINT "fee_schedules_country_id_policy_version_id_fkey" FOREIGN KEY ("country_id", "policy_version_id") REFERENCES "policy_versions"("country_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fee_schedules" ADD CONSTRAINT "fee_schedules_approved_by_person_id_fkey" FOREIGN KEY ("approved_by_person_id") REFERENCES "persons"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "membership_terms" ADD CONSTRAINT "membership_terms_country_id_fkey" FOREIGN KEY ("country_id") REFERENCES "countries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "membership_terms" ADD CONSTRAINT "membership_terms_country_id_policy_version_id_fkey" FOREIGN KEY ("country_id", "policy_version_id") REFERENCES "policy_versions"("country_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "terms_acceptances" ADD CONSTRAINT "terms_acceptances_person_id_fkey" FOREIGN KEY ("person_id") REFERENCES "persons"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "terms_acceptances" ADD CONSTRAINT "terms_acceptances_country_id_fkey" FOREIGN KEY ("country_id") REFERENCES "countries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "terms_acceptances" ADD CONSTRAINT "terms_acceptances_country_id_membership_id_fkey" FOREIGN KEY ("country_id", "membership_id") REFERENCES "memberships"("country_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "terms_acceptances" ADD CONSTRAINT "terms_acceptances_country_id_membership_terms_id_fkey" FOREIGN KEY ("country_id", "membership_terms_id") REFERENCES "membership_terms"("country_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "consent_events" ADD CONSTRAINT "consent_events_person_id_fkey" FOREIGN KEY ("person_id") REFERENCES "persons"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "consent_events" ADD CONSTRAINT "consent_events_country_id_fkey" FOREIGN KEY ("country_id") REFERENCES "countries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "consent_events" ADD CONSTRAINT "consent_events_country_id_policy_version_id_fkey" FOREIGN KEY ("country_id", "policy_version_id") REFERENCES "policy_versions"("country_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inclusion_categories" ADD CONSTRAINT "inclusion_categories_country_id_fkey" FOREIGN KEY ("country_id") REFERENCES "countries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inclusion_declarations" ADD CONSTRAINT "inclusion_declarations_country_id_fkey" FOREIGN KEY ("country_id") REFERENCES "countries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inclusion_declarations" ADD CONSTRAINT "inclusion_declarations_country_id_membership_id_fkey" FOREIGN KEY ("country_id", "membership_id") REFERENCES "memberships"("country_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inclusion_declarations" ADD CONSTRAINT "inclusion_declarations_country_id_gender_category_id_fkey" FOREIGN KEY ("country_id", "gender_category_id") REFERENCES "inclusion_categories"("country_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inclusion_declarations" ADD CONSTRAINT "inclusion_declarations_country_id_community_category_id_fkey" FOREIGN KEY ("country_id", "community_category_id") REFERENCES "inclusion_categories"("country_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inclusion_declarations" ADD CONSTRAINT "inclusion_declarations_country_id_community_subgroup_id_fkey" FOREIGN KEY ("country_id", "community_subgroup_id") REFERENCES "inclusion_categories"("country_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inclusion_declarations" ADD CONSTRAINT "inclusion_declarations_country_id_consent_event_id_fkey" FOREIGN KEY ("country_id", "consent_event_id") REFERENCES "consent_events"("country_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sponsor_profiles" ADD CONSTRAINT "sponsor_profiles_person_id_fkey" FOREIGN KEY ("person_id") REFERENCES "persons"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sponsor_profiles" ADD CONSTRAINT "sponsor_profiles_country_id_fkey" FOREIGN KEY ("country_id") REFERENCES "countries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sponsorship_campaigns" ADD CONSTRAINT "sponsorship_campaigns_country_id_fkey" FOREIGN KEY ("country_id") REFERENCES "countries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sponsorship_blocks" ADD CONSTRAINT "sponsorship_blocks_country_id_fkey" FOREIGN KEY ("country_id") REFERENCES "countries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sponsorship_blocks" ADD CONSTRAINT "sponsorship_blocks_country_id_sponsor_profile_id_fkey" FOREIGN KEY ("country_id", "sponsor_profile_id") REFERENCES "sponsor_profiles"("country_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sponsorship_blocks" ADD CONSTRAINT "sponsorship_blocks_country_id_campaign_id_fkey" FOREIGN KEY ("country_id", "campaign_id") REFERENCES "sponsorship_campaigns"("country_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sponsorship_blocks" ADD CONSTRAINT "sponsorship_blocks_country_id_policy_version_id_fkey" FOREIGN KEY ("country_id", "policy_version_id") REFERENCES "policy_versions"("country_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sponsorship_blocks" ADD CONSTRAINT "sponsorship_blocks_country_id_fee_schedule_id_fkey" FOREIGN KEY ("country_id", "fee_schedule_id") REFERENCES "fee_schedules"("country_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sponsorship_restrictions" ADD CONSTRAINT "sponsorship_restrictions_country_id_sponsorship_block_id_fkey" FOREIGN KEY ("country_id", "sponsorship_block_id") REFERENCES "sponsorship_blocks"("country_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sponsorship_restrictions" ADD CONSTRAINT "sponsorship_restrictions_country_id_location_id_fkey" FOREIGN KEY ("country_id", "location_id") REFERENCES "locations"("country_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sponsorship_restrictions" ADD CONSTRAINT "sponsorship_restrictions_country_id_inclusion_category_id_fkey" FOREIGN KEY ("country_id", "inclusion_category_id") REFERENCES "inclusion_categories"("country_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sponsorship_preferences" ADD CONSTRAINT "sponsorship_preferences_country_id_sponsor_profile_id_fkey" FOREIGN KEY ("country_id", "sponsor_profile_id") REFERENCES "sponsor_profiles"("country_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sponsorship_preferences" ADD CONSTRAINT "sponsorship_preferences_country_id_preferred_location_id_fkey" FOREIGN KEY ("country_id", "preferred_location_id") REFERENCES "locations"("country_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sponsorship_preferences" ADD CONSTRAINT "sponsorship_preferences_country_id_preferred_inclusion_cat_fkey" FOREIGN KEY ("country_id", "preferred_inclusion_category_id") REFERENCES "inclusion_categories"("country_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_orders" ADD CONSTRAINT "payment_orders_country_id_fkey" FOREIGN KEY ("country_id") REFERENCES "countries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_orders" ADD CONSTRAINT "payment_orders_payer_person_id_fkey" FOREIGN KEY ("payer_person_id") REFERENCES "persons"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_orders" ADD CONSTRAINT "payment_orders_country_id_membership_entitlement_id_fkey" FOREIGN KEY ("country_id", "membership_entitlement_id") REFERENCES "membership_entitlements"("country_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_orders" ADD CONSTRAINT "payment_orders_country_id_sponsorship_block_id_fkey" FOREIGN KEY ("country_id", "sponsorship_block_id") REFERENCES "sponsorship_blocks"("country_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_attempts" ADD CONSTRAINT "payment_attempts_country_id_payment_order_id_fkey" FOREIGN KEY ("country_id", "payment_order_id") REFERENCES "payment_orders"("country_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_country_id_fkey" FOREIGN KEY ("country_id") REFERENCES "countries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_country_id_payment_order_id_fkey" FOREIGN KEY ("country_id", "payment_order_id") REFERENCES "payment_orders"("country_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_country_id_payment_id_fkey" FOREIGN KEY ("country_id", "payment_id") REFERENCES "payments"("country_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_requested_by_person_id_fkey" FOREIGN KEY ("requested_by_person_id") REFERENCES "persons"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_approved_by_person_id_fkey" FOREIGN KEY ("approved_by_person_id") REFERENCES "persons"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "disputes" ADD CONSTRAINT "disputes_country_id_payment_id_fkey" FOREIGN KEY ("country_id", "payment_id") REFERENCES "payments"("country_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "receipts" ADD CONSTRAINT "receipts_country_id_payment_id_fkey" FOREIGN KEY ("country_id", "payment_id") REFERENCES "payments"("country_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "receipts" ADD CONSTRAINT "receipts_issued_to_person_id_fkey" FOREIGN KEY ("issued_to_person_id") REFERENCES "persons"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "financial_accounts" ADD CONSTRAINT "financial_accounts_country_id_fkey" FOREIGN KEY ("country_id") REFERENCES "countries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "journals" ADD CONSTRAINT "journals_country_id_fkey" FOREIGN KEY ("country_id") REFERENCES "countries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "journals" ADD CONSTRAINT "journals_created_by_person_id_fkey" FOREIGN KEY ("created_by_person_id") REFERENCES "persons"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "journals" ADD CONSTRAINT "journals_country_id_reverses_journal_id_fkey" FOREIGN KEY ("country_id", "reverses_journal_id") REFERENCES "journals"("country_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "journal_lines" ADD CONSTRAINT "journal_lines_country_id_journal_id_fkey" FOREIGN KEY ("country_id", "journal_id") REFERENCES "journals"("country_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "journal_lines" ADD CONSTRAINT "journal_lines_country_id_financial_account_id_fkey" FOREIGN KEY ("country_id", "financial_account_id") REFERENCES "financial_accounts"("country_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reconciliation_records" ADD CONSTRAINT "reconciliation_records_country_id_fkey" FOREIGN KEY ("country_id") REFERENCES "countries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reconciliation_records" ADD CONSTRAINT "reconciliation_records_country_id_payment_id_fkey" FOREIGN KEY ("country_id", "payment_id") REFERENCES "payments"("country_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reconciliation_records" ADD CONSTRAINT "reconciliation_records_reconciled_by_person_id_fkey" FOREIGN KEY ("reconciled_by_person_id") REFERENCES "persons"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "allocation_batches" ADD CONSTRAINT "allocation_batches_country_id_fkey" FOREIGN KEY ("country_id") REFERENCES "countries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "allocation_batches" ADD CONSTRAINT "allocation_batches_country_id_sponsorship_block_id_fkey" FOREIGN KEY ("country_id", "sponsorship_block_id") REFERENCES "sponsorship_blocks"("country_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "allocation_batches" ADD CONSTRAINT "allocation_batches_country_id_policy_version_id_fkey" FOREIGN KEY ("country_id", "policy_version_id") REFERENCES "policy_versions"("country_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "allocation_batches" ADD CONSTRAINT "allocation_batches_initiated_by_person_id_fkey" FOREIGN KEY ("initiated_by_person_id") REFERENCES "persons"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "allocation_batches" ADD CONSTRAINT "allocation_batches_approved_by_person_id_fkey" FOREIGN KEY ("approved_by_person_id") REFERENCES "persons"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "funding_commitments" ADD CONSTRAINT "funding_commitments_country_id_fkey" FOREIGN KEY ("country_id") REFERENCES "countries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "funding_commitments" ADD CONSTRAINT "funding_commitments_country_id_membership_entitlement_id_fkey" FOREIGN KEY ("country_id", "membership_entitlement_id") REFERENCES "membership_entitlements"("country_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "funding_commitments" ADD CONSTRAINT "funding_commitments_country_id_payment_id_fkey" FOREIGN KEY ("country_id", "payment_id") REFERENCES "payments"("country_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "funding_commitments" ADD CONSTRAINT "funding_commitments_country_id_sponsorship_block_id_fkey" FOREIGN KEY ("country_id", "sponsorship_block_id") REFERENCES "sponsorship_blocks"("country_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "allocation_reservations" ADD CONSTRAINT "allocation_reservations_country_id_sponsorship_block_id_fkey" FOREIGN KEY ("country_id", "sponsorship_block_id") REFERENCES "sponsorship_blocks"("country_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "allocation_reservations" ADD CONSTRAINT "allocation_reservations_country_id_membership_entitlement__fkey" FOREIGN KEY ("country_id", "membership_entitlement_id") REFERENCES "membership_entitlements"("country_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "allocation_reservations" ADD CONSTRAINT "allocation_reservations_country_id_allocation_batch_id_fkey" FOREIGN KEY ("country_id", "allocation_batch_id") REFERENCES "allocation_batches"("country_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "funding_allocations" ADD CONSTRAINT "funding_allocations_country_id_fkey" FOREIGN KEY ("country_id") REFERENCES "countries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "funding_allocations" ADD CONSTRAINT "funding_allocations_country_id_allocation_batch_id_fkey" FOREIGN KEY ("country_id", "allocation_batch_id") REFERENCES "allocation_batches"("country_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "funding_allocations" ADD CONSTRAINT "funding_allocations_country_id_sponsorship_block_id_fkey" FOREIGN KEY ("country_id", "sponsorship_block_id") REFERENCES "sponsorship_blocks"("country_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "funding_allocations" ADD CONSTRAINT "funding_allocations_country_id_membership_entitlement_id_fkey" FOREIGN KEY ("country_id", "membership_entitlement_id") REFERENCES "membership_entitlements"("country_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "funding_allocations" ADD CONSTRAINT "funding_allocations_country_id_funding_commitment_id_fkey" FOREIGN KEY ("country_id", "funding_commitment_id") REFERENCES "funding_commitments"("country_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "funding_allocations" ADD CONSTRAINT "funding_allocations_reversed_by_person_id_fkey" FOREIGN KEY ("reversed_by_person_id") REFERENCES "persons"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "allocation_reviews" ADD CONSTRAINT "allocation_reviews_country_id_funding_allocation_id_fkey" FOREIGN KEY ("country_id", "funding_allocation_id") REFERENCES "funding_allocations"("country_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "allocation_reviews" ADD CONSTRAINT "allocation_reviews_country_id_allocation_batch_id_fkey" FOREIGN KEY ("country_id", "allocation_batch_id") REFERENCES "allocation_batches"("country_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "allocation_reviews" ADD CONSTRAINT "allocation_reviews_reviewer_person_id_fkey" FOREIGN KEY ("reviewer_person_id") REFERENCES "persons"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "advisory_boards" ADD CONSTRAINT "advisory_boards_country_id_fkey" FOREIGN KEY ("country_id") REFERENCES "countries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "advisory_boards" ADD CONSTRAINT "advisory_boards_country_id_chapter_id_fkey" FOREIGN KEY ("country_id", "chapter_id") REFERENCES "chapters"("country_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "advisory_boards" ADD CONSTRAINT "advisory_boards_country_id_location_id_fkey" FOREIGN KEY ("country_id", "location_id") REFERENCES "locations"("country_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "advisory_boards" ADD CONSTRAINT "advisory_boards_country_id_policy_version_id_fkey" FOREIGN KEY ("country_id", "policy_version_id") REFERENCES "policy_versions"("country_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "advisory_seats" ADD CONSTRAINT "advisory_seats_country_id_advisory_board_id_fkey" FOREIGN KEY ("country_id", "advisory_board_id") REFERENCES "advisory_boards"("country_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nominations" ADD CONSTRAINT "nominations_country_id_advisory_board_id_fkey" FOREIGN KEY ("country_id", "advisory_board_id") REFERENCES "advisory_boards"("country_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nominations" ADD CONSTRAINT "nominations_country_id_advisory_seat_id_fkey" FOREIGN KEY ("country_id", "advisory_seat_id") REFERENCES "advisory_seats"("country_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nominations" ADD CONSTRAINT "nominations_nominee_person_id_fkey" FOREIGN KEY ("nominee_person_id") REFERENCES "persons"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nominations" ADD CONSTRAINT "nominations_nominated_by_person_id_fkey" FOREIGN KEY ("nominated_by_person_id") REFERENCES "persons"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "candidate_consents" ADD CONSTRAINT "candidate_consents_country_id_nomination_id_fkey" FOREIGN KEY ("country_id", "nomination_id") REFERENCES "nominations"("country_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "candidate_consents" ADD CONSTRAINT "candidate_consents_nominee_person_id_fkey" FOREIGN KEY ("nominee_person_id") REFERENCES "persons"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_country_id_advisory_seat_id_fkey" FOREIGN KEY ("country_id", "advisory_seat_id") REFERENCES "advisory_seats"("country_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_country_id_nomination_id_fkey" FOREIGN KEY ("country_id", "nomination_id") REFERENCES "nominations"("country_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_appointee_person_id_fkey" FOREIGN KEY ("appointee_person_id") REFERENCES "persons"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_appointed_by_person_id_fkey" FOREIGN KEY ("appointed_by_person_id") REFERENCES "persons"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_country_id_fkey" FOREIGN KEY ("country_id") REFERENCES "countries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_recipient_person_id_fkey" FOREIGN KEY ("recipient_person_id") REFERENCES "persons"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_preferences" ADD CONSTRAINT "notification_preferences_person_id_fkey" FOREIGN KEY ("person_id") REFERENCES "persons"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_preferences" ADD CONSTRAINT "notification_preferences_country_id_fkey" FOREIGN KEY ("country_id") REFERENCES "countries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_preferences" ADD CONSTRAINT "notification_preferences_country_id_consent_event_id_fkey" FOREIGN KEY ("country_id", "consent_event_id") REFERENCES "consent_events"("country_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recipient_deliveries" ADD CONSTRAINT "recipient_deliveries_country_id_notification_id_fkey" FOREIGN KEY ("country_id", "notification_id") REFERENCES "notifications"("country_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "announcements" ADD CONSTRAINT "announcements_country_id_fkey" FOREIGN KEY ("country_id") REFERENCES "countries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "announcements" ADD CONSTRAINT "announcements_created_by_person_id_fkey" FOREIGN KEY ("created_by_person_id") REFERENCES "persons"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "announcement_audiences" ADD CONSTRAINT "announcement_audiences_country_id_announcement_id_fkey" FOREIGN KEY ("country_id", "announcement_id") REFERENCES "announcements"("country_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "announcement_audiences" ADD CONSTRAINT "announcement_audiences_country_id_target_location_id_fkey" FOREIGN KEY ("country_id", "target_location_id") REFERENCES "locations"("country_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "announcement_audiences" ADD CONSTRAINT "announcement_audiences_country_id_target_chapter_id_fkey" FOREIGN KEY ("country_id", "target_chapter_id") REFERENCES "chapters"("country_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "support_cases" ADD CONSTRAINT "support_cases_country_id_fkey" FOREIGN KEY ("country_id") REFERENCES "countries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "support_cases" ADD CONSTRAINT "support_cases_requester_person_id_fkey" FOREIGN KEY ("requester_person_id") REFERENCES "persons"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "support_cases" ADD CONSTRAINT "support_cases_assigned_to_person_id_fkey" FOREIGN KEY ("assigned_to_person_id") REFERENCES "persons"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "support_cases" ADD CONSTRAINT "support_cases_country_id_membership_id_fkey" FOREIGN KEY ("country_id", "membership_id") REFERENCES "memberships"("country_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "case_events" ADD CONSTRAINT "case_events_country_id_support_case_id_fkey" FOREIGN KEY ("country_id", "support_case_id") REFERENCES "support_cases"("country_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "case_events" ADD CONSTRAINT "case_events_actor_person_id_fkey" FOREIGN KEY ("actor_person_id") REFERENCES "persons"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "case_comments" ADD CONSTRAINT "case_comments_country_id_support_case_id_fkey" FOREIGN KEY ("country_id", "support_case_id") REFERENCES "support_cases"("country_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "case_comments" ADD CONSTRAINT "case_comments_author_person_id_fkey" FOREIGN KEY ("author_person_id") REFERENCES "persons"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attachments" ADD CONSTRAINT "attachments_uploaded_by_person_id_fkey" FOREIGN KEY ("uploaded_by_person_id") REFERENCES "persons"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attachments" ADD CONSTRAINT "attachments_country_id_support_case_id_fkey" FOREIGN KEY ("country_id", "support_case_id") REFERENCES "support_cases"("country_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attachments" ADD CONSTRAINT "attachments_country_id_case_comment_id_fkey" FOREIGN KEY ("country_id", "case_comment_id") REFERENCES "case_comments"("country_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attachments" ADD CONSTRAINT "attachments_country_id_membership_review_id_fkey" FOREIGN KEY ("country_id", "membership_review_id") REFERENCES "membership_reviews"("country_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_events" ADD CONSTRAINT "audit_events_actor_person_id_fkey" FOREIGN KEY ("actor_person_id") REFERENCES "persons"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_events" ADD CONSTRAINT "audit_events_country_id_fkey" FOREIGN KEY ("country_id") REFERENCES "countries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "import_jobs" ADD CONSTRAINT "import_jobs_country_id_fkey" FOREIGN KEY ("country_id") REFERENCES "countries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "import_jobs" ADD CONSTRAINT "import_jobs_uploaded_by_person_id_fkey" FOREIGN KEY ("uploaded_by_person_id") REFERENCES "persons"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "import_job_rows" ADD CONSTRAINT "import_job_rows_country_id_import_job_id_fkey" FOREIGN KEY ("country_id", "import_job_id") REFERENCES "import_jobs"("country_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "export_jobs" ADD CONSTRAINT "export_jobs_country_id_fkey" FOREIGN KEY ("country_id") REFERENCES "countries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "export_jobs" ADD CONSTRAINT "export_jobs_requested_by_person_id_fkey" FOREIGN KEY ("requested_by_person_id") REFERENCES "persons"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
