import { z } from 'zod';
import { countryCodeSchema } from './schemas';

export const countryStatusSchema = z.enum(['PLANNED', 'ACTIVE', 'INACTIVE']);
export const locationLevelSchema = z.enum([
  'COUNTRY',
  'STATE',
  'DISTRICT',
  'TALUK',
  'VILLAGE_TOWN',
  'WARD',
]);
export const chapterStatusSchema = z.enum(['ACTIVE', 'INACTIVE']);
export const coordinatorAssignmentStatusSchema = z.enum([
  'ACTIVE',
  'ENDED',
  'SUSPENDED',
  'TRANSFERRED',
]);
export const policyStatusSchema = z.enum(['DRAFT', 'ACTIVE', 'SUPERSEDED']);

export const currencyCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{3}$/, 'Currency code must be a valid 3-letter ISO currency code');

export const languageCodeSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z]{2,8}(-[a-z0-9]{2,8})?$/, 'Invalid language tag');

export const entityCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9][A-Z0-9_-]{0,63}$/, 'Code must use A-Z, 0-9, _ or - (max 64 chars)');

export const hostnameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(3)
  .max(255)
  .regex(/^[a-z0-9.-]+\.[a-z]{2,}$/, 'Invalid hostname');

export const listQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().trim().max(120).optional(),
  sortOrder: z.enum(['asc', 'desc']).default('asc'),
});

export const createCountrySchema = z.object({
  code: countryCodeSchema,
  name: z.string().trim().min(2).max(120),
  currencyCode: currencyCodeSchema,
  timezone: z.string().trim().min(2).max(64),
  supportedLanguages: z.array(languageCodeSchema).min(1).max(20),
  status: countryStatusSchema.optional().default('PLANNED'),
  primaryHostname: hostnameSchema.optional(),
});

export const updateCountrySchema = z
  .object({
    name: z.string().trim().min(2).max(120).optional(),
    currencyCode: currencyCodeSchema.optional(),
    timezone: z.string().trim().min(2).max(64).optional(),
    supportedLanguages: z.array(languageCodeSchema).min(1).max(20).optional(),
  })
  .refine((data) => Object.values(data).some((v) => v !== undefined), {
    message: 'At least one country field must be provided for update',
  });

export const countryDomainInputSchema = z.object({
  hostname: hostnameSchema,
  isPrimary: z.boolean().default(false),
  isActive: z.boolean().default(true),
});

export const updateCountryConfigurationSchema = z.object({
  membershipConfig: z.record(z.unknown()),
  campaignConfig: z.record(z.unknown()),
  effectiveFrom: z.string().datetime().optional(),
  domains: z.array(countryDomainInputSchema).max(20).optional(),
});

export const createPolicyVersionSchema = z.object({
  code: entityCodeSchema,
  title: z.string().trim().min(3).max(200),
  contentHash: z
    .string()
    .trim()
    .regex(/^[a-f0-9]{64,128}$/i, 'contentHash must be a valid hex SHA digest (64-128 hex chars)'),
  status: policyStatusSchema.default('ACTIVE'),
  effectiveFrom: z.string().datetime().optional(),
  effectiveTo: z.string().datetime().nullable().optional(),
});

export const createLocationSchema = z.object({
  countryId: z.string().uuid().optional(),
  parentId: z.string().uuid().nullable().optional(),
  level: locationLevelSchema,
  code: entityCodeSchema,
  name: z.string().trim().min(1).max(180),
  isActive: z.boolean().default(true),
});

export const updateLocationSchema = z
  .object({
    code: entityCodeSchema.optional(),
    name: z.string().trim().min(1).max(180).optional(),
    level: locationLevelSchema.optional(),
    isActive: z.boolean().optional(),
  })
  .refine((data) => Object.values(data).some((v) => v !== undefined), {
    message: 'At least one location field must be provided for update',
  });

export const moveLocationSchema = z.object({
  newParentId: z.string().uuid().nullable(),
});

export const createChapterSchema = z.object({
  countryId: z.string().uuid().optional(),
  code: entityCodeSchema,
  name: z.string().trim().min(2).max(180),
  status: chapterStatusSchema.default('ACTIVE'),
  locationIds: z.array(z.string().uuid()).max(200).optional(),
});

export const updateChapterSchema = z
  .object({
    code: entityCodeSchema.optional(),
    name: z.string().trim().min(2).max(180).optional(),
    status: chapterStatusSchema.optional(),
  })
  .refine((data) => Object.values(data).some((v) => v !== undefined), {
    message: 'At least one chapter field must be provided for update',
  });

export const setChapterScopesSchema = z.object({
  locationIds: z.array(z.string().uuid()).max(500),
});

export const createCoordinatorAssignmentSchema = z
  .object({
    countryId: z.string().uuid().optional(),
    personId: z.string().uuid(),
    chapterId: z.string().uuid().nullable().optional(),
    locationId: z.string().uuid().nullable().optional(),
    reason: z.string().trim().min(3).max(500),
    startDate: z.string().datetime().optional(),
    endDate: z.string().datetime().nullable().optional(),
  })
  .refine((data) => Boolean(data.chapterId || data.locationId), {
    message: 'Either chapterId or locationId must be specified',
  });

export const updateCoordinatorAssignmentSchema = z
  .object({
    chapterId: z.string().uuid().nullable().optional(),
    locationId: z.string().uuid().nullable().optional(),
    status: coordinatorAssignmentStatusSchema.optional(),
    reason: z.string().trim().min(3).max(500).optional(),
    endDate: z.string().datetime().nullable().optional(),
    handoverToAssignmentId: z.string().uuid().nullable().optional(),
  })
  .refine((data) => Object.values(data).some((v) => v !== undefined), {
    message: 'At least one assignment field must be provided for update',
  });

export const revokeCoordinatorAssignmentSchema = z.object({
  status: z.enum(['ENDED', 'SUSPENDED', 'TRANSFERRED']).default('ENDED'),
  reason: z.string().trim().min(3).max(500),
  handoverToAssignmentId: z.string().uuid().nullable().optional(),
});
