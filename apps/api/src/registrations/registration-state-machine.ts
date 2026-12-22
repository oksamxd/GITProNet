import { BadRequestException } from '@nestjs/common';
import { ContactType, RegistrationApplicationStatus } from '@prisma/client';
import { ErrorCode } from '@gitpronet/shared';

const ALLOWED_TRANSITIONS: Readonly<
  Record<RegistrationApplicationStatus, readonly RegistrationApplicationStatus[]>
> = {
  [RegistrationApplicationStatus.DRAFT]: [
    RegistrationApplicationStatus.IN_PROGRESS,
    RegistrationApplicationStatus.PENDING_SUBMISSION,
    RegistrationApplicationStatus.SUBMITTED,
    RegistrationApplicationStatus.WITHDRAWN,
    RegistrationApplicationStatus.EXPIRED,
  ],
  [RegistrationApplicationStatus.IN_PROGRESS]: [
    RegistrationApplicationStatus.IN_PROGRESS,
    RegistrationApplicationStatus.PENDING_SUBMISSION,
    RegistrationApplicationStatus.SUBMITTED,
    RegistrationApplicationStatus.WITHDRAWN,
    RegistrationApplicationStatus.EXPIRED,
  ],
  [RegistrationApplicationStatus.PENDING_SUBMISSION]: [
    RegistrationApplicationStatus.IN_PROGRESS,
    RegistrationApplicationStatus.PENDING_SUBMISSION,
    RegistrationApplicationStatus.SUBMITTED,
    RegistrationApplicationStatus.WITHDRAWN,
    RegistrationApplicationStatus.EXPIRED,
  ],
  [RegistrationApplicationStatus.SUBMITTED]: [
    RegistrationApplicationStatus.UNDER_REVIEW,
    RegistrationApplicationStatus.NEEDS_CORRECTION,
    RegistrationApplicationStatus.APPROVED,
    RegistrationApplicationStatus.REJECTED,
    RegistrationApplicationStatus.WITHDRAWN,
  ],
  [RegistrationApplicationStatus.UNDER_REVIEW]: [
    RegistrationApplicationStatus.NEEDS_CORRECTION,
    RegistrationApplicationStatus.APPROVED,
    RegistrationApplicationStatus.REJECTED,
    RegistrationApplicationStatus.WITHDRAWN,
  ],
  [RegistrationApplicationStatus.NEEDS_CORRECTION]: [
    RegistrationApplicationStatus.NEEDS_CORRECTION,
    RegistrationApplicationStatus.PENDING_SUBMISSION,
    RegistrationApplicationStatus.SUBMITTED,
    RegistrationApplicationStatus.WITHDRAWN,
    RegistrationApplicationStatus.EXPIRED,
  ],
  [RegistrationApplicationStatus.APPROVED]: [],
  [RegistrationApplicationStatus.REJECTED]: [],
  [RegistrationApplicationStatus.WITHDRAWN]: [],
  [RegistrationApplicationStatus.EXPIRED]: [],
};

const EDITABLE_STATUSES: ReadonlySet<RegistrationApplicationStatus> = new Set([
  RegistrationApplicationStatus.DRAFT,
  RegistrationApplicationStatus.IN_PROGRESS,
  RegistrationApplicationStatus.PENDING_SUBMISSION,
  RegistrationApplicationStatus.NEEDS_CORRECTION,
]);

const REVIEWABLE_STATUSES: ReadonlySet<RegistrationApplicationStatus> = new Set([
  RegistrationApplicationStatus.SUBMITTED,
  RegistrationApplicationStatus.UNDER_REVIEW,
]);

const WITHDRAWABLE_STATUSES: ReadonlySet<RegistrationApplicationStatus> = new Set([
  RegistrationApplicationStatus.DRAFT,
  RegistrationApplicationStatus.IN_PROGRESS,
  RegistrationApplicationStatus.PENDING_SUBMISSION,
  RegistrationApplicationStatus.NEEDS_CORRECTION,
  RegistrationApplicationStatus.SUBMITTED,
  RegistrationApplicationStatus.UNDER_REVIEW,
]);

export function assertRegistrationTransitionAllowed(
  from: RegistrationApplicationStatus,
  to: RegistrationApplicationStatus,
): void {
  const allowed = ALLOWED_TRANSITIONS[from] ?? [];
  if (!allowed.includes(to)) {
    throw new BadRequestException({
      errorCode: ErrorCode.BAD_REQUEST,
      message: `Invalid registration state transition from ${from} to ${to}`,
    });
  }
}

export function isApplicantEditableStatus(status: RegistrationApplicationStatus): boolean {
  return EDITABLE_STATUSES.has(status);
}

export function isReviewableStatus(status: RegistrationApplicationStatus): boolean {
  return REVIEWABLE_STATUSES.has(status);
}

export function isWithdrawableStatus(status: RegistrationApplicationStatus): boolean {
  return WITHDRAWABLE_STATUSES.has(status);
}

export interface ParsedCountryRequirements {
  requiredPersonalFields: string[];
  requiredContactTypes: ContactType[];
  requiredDocumentTypes: string[];
  eligibilityQuestions: Array<{
    key: string;
    label: string;
    required: boolean;
    type: 'boolean' | 'text' | 'select';
    options?: string[];
  }>;
  countryFieldSchema: Array<{
    key: string;
    label: string;
    required: boolean;
    type: 'text' | 'select';
    options?: string[];
  }>;
}

export function extractCountryRequirements(membershipConfig: unknown): ParsedCountryRequirements {
  const cfg =
    membershipConfig && typeof membershipConfig === 'object'
      ? (membershipConfig as Record<string, unknown>)
      : {};
  const rawReq =
    cfg.registrationRequirements && typeof cfg.registrationRequirements === 'object'
      ? (cfg.registrationRequirements as Record<string, unknown>)
      : {};

  const requiredPersonalFields = Array.isArray(rawReq.requiredPersonalFields)
    ? rawReq.requiredPersonalFields.filter(
        (v): v is string => typeof v === 'string' && v.length > 0,
      )
    : ['fullName', 'primaryLocationId'];

  const requiredContactTypes = Array.isArray(rawReq.requiredContactTypes)
    ? rawReq.requiredContactTypes.filter(
        (v): v is ContactType => v === ContactType.EMAIL || v === ContactType.PHONE,
      )
    : [ContactType.PHONE];

  const requiredDocumentTypes = Array.isArray(rawReq.requiredDocumentTypes)
    ? rawReq.requiredDocumentTypes.filter((v): v is string => typeof v === 'string' && v.length > 0)
    : ['IDENTITY_PROOF'];

  const eligibilityQuestions = Array.isArray(rawReq.eligibilityQuestions)
    ? (rawReq.eligibilityQuestions as ParsedCountryRequirements['eligibilityQuestions'])
    : [];

  const countryFieldSchema = Array.isArray(rawReq.countryFieldSchema)
    ? (rawReq.countryFieldSchema as ParsedCountryRequirements['countryFieldSchema'])
    : [];

  return {
    requiredPersonalFields,
    requiredContactTypes,
    requiredDocumentTypes,
    eligibilityQuestions,
    countryFieldSchema,
  };
}
