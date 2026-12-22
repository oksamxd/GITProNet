import { isSafeInternalReturnPath, sanitizeInternalReturnPath } from '../index';
import {
  countryCodeSchema,
  loginPlaceholderSchema,
  oidcLoginQuerySchema,
  paginationQuerySchema,
  switchCountrySchema,
} from '../schemas';
import { initiateMemberPhotoUploadSchema, updateMemberProfileSchema } from '../phase6';

describe('Shared Zod validation schemas', () => {
  it('normalizes and validates country codes', () => {
    expect(countryCodeSchema.parse('in')).toBe('IN');
    expect(() => countryCodeSchema.parse('INDIA')).toThrow();
  });

  it('parses pagination defaults', () => {
    expect(paginationQuerySchema.parse({})).toEqual({ page: 1, limit: 20 });
  });

  it('validates login placeholder inputs', () => {
    const valid = loginPlaceholderSchema.safeParse({
      countryCode: 'in',
      identifier: '+919876543210',
    });
    expect(valid.success).toBe(true);
    const invalid = loginPlaceholderSchema.safeParse({
      countryCode: 'IN',
      identifier: '12',
    });
    expect(invalid.success).toBe(false);
  });

  it('validates switchCountry inputs and prevents open redirects in returnTo', () => {
    expect(switchCountrySchema.safeParse({ countryCode: 'in' }).success).toBe(true);
    expect(switchCountrySchema.safeParse({}).success).toBe(false);

    expect(oidcLoginQuerySchema.safeParse({ returnTo: '/member' }).success).toBe(true);
    expect(
      oidcLoginQuerySchema.safeParse({ returnTo: '/register?country=IN&tab=a%20b#step1' }).success,
    ).toBe(true);
    expect(oidcLoginQuerySchema.safeParse({ returnTo: '//evil.example.com' }).success).toBe(false);
    expect(oidcLoginQuerySchema.safeParse({ returnTo: 'https://evil.example.com' }).success).toBe(
      false,
    );
    expect(oidcLoginQuerySchema.safeParse({ returnTo: '/\\evil.example.com' }).success).toBe(false);
    expect(oidcLoginQuerySchema.safeParse({ returnTo: '/%2f/evil.example.com' }).success).toBe(
      false,
    );
    expect(oidcLoginQuerySchema.safeParse({ returnTo: '/%5cevil.example.com' }).success).toBe(
      false,
    );
    expect(oidcLoginQuerySchema.safeParse({ returnTo: '/member\u0000' }).success).toBe(false);
    expect(oidcLoginQuerySchema.safeParse({ returnTo: '/%E0%A4%A' }).success).toBe(false);

    expect(isSafeInternalReturnPath('/member?next=1')).toBe(true);
    expect(sanitizeInternalReturnPath('/\\evil.example.com')).toBe('/');
    expect(sanitizeInternalReturnPath('/%2f/evil.example.com')).toBe('/');
    expect(sanitizeInternalReturnPath('/sponsor?tab=2')).toBe('/sponsor?tab=2');
  });

  it('enforces strict allowlist and rejects protected fields in member profile update schema', () => {
    const valid = updateMemberProfileSchema.safeParse({
      version: 1,
      fullName: 'Asha Rao',
      preferredName: 'Asha',
      preferredLanguage: 'en',
      primaryLocationId: '11111111-1111-4111-8111-111111111111',
      pincode: '560001',
      professionalGroup: 'TECHNOLOGY_AND_AI',
      skills: ['TypeScript', 'PostgreSQL'],
      experienceYears: 4,
      availabilityStatus: 'AVAILABLE',
    });
    expect(valid.success).toBe(true);

    // Unknown / administrative fields must be rejected by .strict()
    const escalationAttempt = updateMemberProfileSchema.safeParse({
      version: 1,
      fullName: 'Asha Rao',
      preferredLanguage: 'en',
      primaryLocationId: null,
      pincode: null,
      registrationStatus: 'VERIFIED',
      membershipType: 'PROFESSIONAL',
    });
    expect(escalationAttempt.success).toBe(false);

    // Profile photo rejects non-image MIME types such as PDF
    expect(
      initiateMemberPhotoUploadSchema.safeParse({
        fileName: 'avatar.pdf',
        declaredMimeType: 'application/pdf',
        sizeBytes: 1024,
      }).success,
    ).toBe(false);
  });
});
