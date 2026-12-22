import { z } from 'zod';
import { languageCodeSchema } from './phase4';
import { registrationProfessionalGroupSchema } from './phase5';

export const ALLOWED_MEMBER_PHOTO_MIMES = ['image/jpeg', 'image/png', 'image/webp'] as const;

export const updateMemberProfileSchema = z
  .object({
    version: z.number().int().min(1),
    fullName: z.string().trim().min(2).max(200),
    preferredName: z.string().trim().min(1).max(120).nullable().optional(),
    preferredLanguage: languageCodeSchema,
    primaryLocationId: z.string().uuid().nullable(),
    pincode: z.string().trim().min(3).max(20).nullable(),
    professionalGroup: registrationProfessionalGroupSchema.nullable().optional(),
    skills: z.array(z.string().trim().min(1).max(80)).max(30).default([]),
    experienceYears: z.number().int().min(0).max(80).nullable().optional(),
    availabilityStatus: z.string().trim().min(1).max(64).nullable().optional(),
  })
  .strict();

export const initiateMemberPhotoUploadSchema = z
  .object({
    fileName: z.string().trim().min(1).max(255),
    declaredMimeType: z
      .enum(ALLOWED_MEMBER_PHOTO_MIMES)
      .describe('Allowed member profile photo MIME types'),
    sizeBytes: z
      .number()
      .int()
      .min(1)
      .max(5 * 1024 * 1024),
  })
  .strict();

export const finalizeMemberPhotoUploadSchema = z
  .object({
    sha256: z
      .string()
      .trim()
      .regex(/^[a-f0-9]{64}$/i, 'SHA-256 checksum must be 64 hex characters'),
  })
  .strict();
