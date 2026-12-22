import { z } from 'zod';
import { entityCodeSchema, languageCodeSchema } from './phase4';

export const emailSchema = z.string().trim().toLowerCase().email().max(255);
export const phoneE164Schema = z
  .string()
  .trim()
  .regex(/^\+[1-9][0-9]{1,14}$/, 'Phone number must be in E.164 format (e.g. +919876543210)');

export const registrationApplicationStatusSchema = z.enum([
  'DRAFT',
  'IN_PROGRESS',
  'PENDING_SUBMISSION',
  'SUBMITTED',
  'UNDER_REVIEW',
  'NEEDS_CORRECTION',
  'APPROVED',
  'REJECTED',
  'WITHDRAWN',
  'EXPIRED',
]);

export const registrationMembershipTypeSchema = z.enum(['PROFESSIONAL', 'STUDENT']);
export const registrationProfessionalGroupSchema = z.enum([
  'TECHNOLOGY_AND_AI',
  'DATA_AND_MANAGEMENT',
  'JANMITRA_SUPPORT',
]);

export const createRegistrationDraftSchema = z.object({
  countryId: z.string().uuid(),
  membershipType: registrationMembershipTypeSchema.default('PROFESSIONAL'),
  preferredLanguage: languageCodeSchema.default('en'),
});

export const updateRegistrationDraftSchema = z.object({
  version: z.number().int().min(1),
  membershipType: registrationMembershipTypeSchema.optional(),
  preferredLanguage: languageCodeSchema.optional(),
  fullName: z.string().trim().min(2).max(200).optional(),
  primaryLocationId: z.string().uuid().nullable().optional(),
  pincode: z.string().trim().min(3).max(20).nullable().optional(),
  professionalGroup: registrationProfessionalGroupSchema.nullable().optional(),
  skills: z.array(z.string().trim().min(1).max(80)).max(30).optional(),
  experienceYears: z.number().int().min(0).max(80).nullable().optional(),
  availabilityStatus: z.string().trim().min(1).max(64).nullable().optional(),
  eligibilityAnswers: z.record(z.unknown()).nullable().optional(),
  countrySpecificData: z.record(z.unknown()).nullable().optional(),
  inclusionDraft: z
    .object({
      genderCategoryId: z.string().uuid().nullable().optional(),
      communityCategoryId: z.string().uuid().nullable().optional(),
      communitySubgroupId: z.string().uuid().nullable().optional(),
    })
    .nullable()
    .optional(),
  applicantNotes: z.string().trim().max(2000).nullable().optional(),
  markPendingSubmission: z.boolean().optional(),
});

export const requestContactVerificationSchema = z
  .object({
    contactType: z.enum(['EMAIL', 'PHONE']),
    value: z.string().trim().min(3).max(255),
  })
  .superRefine((data, ctx) => {
    if (data.contactType === 'EMAIL') {
      const check = emailSchema.safeParse(data.value);
      if (!check.success) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['value'],
          message: 'Valid email address is required',
        });
      }
    } else {
      const check = phoneE164Schema.safeParse(data.value);
      if (!check.success) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['value'],
          message: 'Phone number must be in E.164 format (e.g. +919876543210)',
        });
      }
    }
  });

export const verifyContactOtpSchema = z.object({
  challengeId: z.string().uuid(),
  otpCode: z
    .string()
    .trim()
    .regex(/^\d{6}$/, 'OTP code must be a 6-digit numeric code'),
});

export const recordRegistrationConsentsSchema = z.object({
  version: z.number().int().min(1),
  acceptances: z
    .array(
      z.object({
        consentScope: z.enum([
          'MEMBERSHIP_TERMS',
          'PRIVACY_POLICY',
          'INCLUSION_REPORTING',
          'EMAIL_CAMPAIGN',
          'SMS_CAMPAIGN',
          'IN_APP_CAMPAIGN',
        ]),
        membershipTermsId: z.string().uuid().nullable().optional(),
        granted: z.boolean(),
      }),
    )
    .min(1)
    .max(10),
});

export const initiateDocumentUploadSchema = z.object({
  version: z.number().int().min(1),
  documentType: entityCodeSchema,
  fileName: z.string().trim().min(1).max(255),
  declaredMimeType: z
    .enum(['application/pdf', 'image/jpeg', 'image/png', 'image/webp'])
    .describe('Allowed document MIME types'),
  sizeBytes: z
    .number()
    .int()
    .min(1)
    .max(10 * 1024 * 1024),
  replaceDocumentId: z.string().uuid().optional(),
});

export const finalizeDocumentUploadSchema = z.object({
  sha256: z
    .string()
    .trim()
    .regex(/^[a-f0-9]{64}$/i, 'SHA-256 checksum must be 64 hex characters'),
});

export const submitRegistrationSchema = z.object({
  version: z.number().int().min(1),
  idempotencyKey: z.string().trim().min(8).max(128),
});

export const withdrawRegistrationSchema = z.object({
  version: z.number().int().min(1),
  reason: z.string().trim().min(3).max(500),
});

export const requestRegistrationCorrectionSchema = z.object({
  notes: z.string().trim().min(5).max(1000),
  correctionFields: z.array(z.string().trim().min(1).max(64)).min(1).max(20),
});

export const decideRegistrationReviewSchema = z.object({
  notes: z.string().trim().min(3).max(1000),
});
