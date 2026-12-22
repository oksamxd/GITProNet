import { z } from 'zod';
import { isSafeInternalReturnPath } from './return-path';

export const countryCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{2}$/, 'Country code must be a valid 2-letter ISO code');

export const paginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const healthStatusSchema = z.enum(['healthy', 'degraded', 'unhealthy']);

export const loginPlaceholderSchema = z.object({
  countryCode: countryCodeSchema.default('IN'),
  identifier: z
    .string()
    .trim()
    .min(5, 'Enter a valid mobile number or email address')
    .max(120, 'Identifier is too long'),
});

export const switchCountrySchema = z
  .object({
    countryId: z.string().uuid('countryId must be a valid UUID').optional(),
    countryCode: countryCodeSchema.optional(),
  })
  .refine((data) => Boolean(data.countryId || data.countryCode), {
    message: 'Either countryId or countryCode is required',
  });

export const oidcLoginQuerySchema = z.object({
  returnTo: z
    .string()
    .trim()
    .max(500)
    .refine(
      (val) => isSafeInternalReturnPath(val),
      'returnTo must be a valid relative internal path without backslashes, control characters, or malformed encodings',
    )
    .optional(),
});

export type PaginationQuery = z.infer<typeof paginationQuerySchema>;
export type LoginPlaceholderInput = z.infer<typeof loginPlaceholderSchema>;
export type SwitchCountryInput = z.infer<typeof switchCountrySchema>;
export type OidcLoginQuery = z.infer<typeof oidcLoginQuerySchema>;
