import { BadRequestException } from '@nestjs/common';
import { ContactType, RegistrationApplicationStatus } from '@prisma/client';
import {
  assertRegistrationTransitionAllowed,
  extractCountryRequirements,
  isApplicantEditableStatus,
  isReviewableStatus,
  isWithdrawableStatus,
} from './registration-state-machine';

describe('RegistrationStateMachine', () => {
  it('permits valid lifecycle transitions', () => {
    expect(() =>
      assertRegistrationTransitionAllowed(
        RegistrationApplicationStatus.DRAFT,
        RegistrationApplicationStatus.IN_PROGRESS,
      ),
    ).not.toThrow();
    expect(() =>
      assertRegistrationTransitionAllowed(
        RegistrationApplicationStatus.IN_PROGRESS,
        RegistrationApplicationStatus.SUBMITTED,
      ),
    ).not.toThrow();
    expect(() =>
      assertRegistrationTransitionAllowed(
        RegistrationApplicationStatus.SUBMITTED,
        RegistrationApplicationStatus.UNDER_REVIEW,
      ),
    ).not.toThrow();
    expect(() =>
      assertRegistrationTransitionAllowed(
        RegistrationApplicationStatus.UNDER_REVIEW,
        RegistrationApplicationStatus.NEEDS_CORRECTION,
      ),
    ).not.toThrow();
    expect(() =>
      assertRegistrationTransitionAllowed(
        RegistrationApplicationStatus.NEEDS_CORRECTION,
        RegistrationApplicationStatus.SUBMITTED,
      ),
    ).not.toThrow();
    expect(() =>
      assertRegistrationTransitionAllowed(
        RegistrationApplicationStatus.UNDER_REVIEW,
        RegistrationApplicationStatus.APPROVED,
      ),
    ).not.toThrow();
    expect(() =>
      assertRegistrationTransitionAllowed(
        RegistrationApplicationStatus.UNDER_REVIEW,
        RegistrationApplicationStatus.REJECTED,
      ),
    ).not.toThrow();
  });

  it('rejects invalid or terminal state bypass transitions', () => {
    // Draft cannot skip directly to APPROVED or REJECTED
    expect(() =>
      assertRegistrationTransitionAllowed(
        RegistrationApplicationStatus.DRAFT,
        RegistrationApplicationStatus.APPROVED,
      ),
    ).toThrow(BadRequestException);

    // Terminal statuses cannot transition back to active or submitted states
    expect(() =>
      assertRegistrationTransitionAllowed(
        RegistrationApplicationStatus.APPROVED,
        RegistrationApplicationStatus.APPROVED,
      ),
    ).toThrow(BadRequestException);

    expect(() =>
      assertRegistrationTransitionAllowed(
        RegistrationApplicationStatus.REJECTED,
        RegistrationApplicationStatus.APPROVED,
      ),
    ).toThrow(BadRequestException);

    expect(() =>
      assertRegistrationTransitionAllowed(
        RegistrationApplicationStatus.WITHDRAWN,
        RegistrationApplicationStatus.SUBMITTED,
      ),
    ).toThrow(BadRequestException);

    expect(() =>
      assertRegistrationTransitionAllowed(
        RegistrationApplicationStatus.EXPIRED,
        RegistrationApplicationStatus.SUBMITTED,
      ),
    ).toThrow(BadRequestException);
  });

  it('classifies editable, reviewable, and withdrawable statuses accurately', () => {
    expect(isApplicantEditableStatus(RegistrationApplicationStatus.DRAFT)).toBe(true);
    expect(isApplicantEditableStatus(RegistrationApplicationStatus.NEEDS_CORRECTION)).toBe(true);
    expect(isApplicantEditableStatus(RegistrationApplicationStatus.SUBMITTED)).toBe(false);
    expect(isApplicantEditableStatus(RegistrationApplicationStatus.APPROVED)).toBe(false);

    expect(isReviewableStatus(RegistrationApplicationStatus.SUBMITTED)).toBe(true);
    expect(isReviewableStatus(RegistrationApplicationStatus.UNDER_REVIEW)).toBe(true);
    expect(isReviewableStatus(RegistrationApplicationStatus.DRAFT)).toBe(false);
    expect(isReviewableStatus(RegistrationApplicationStatus.NEEDS_CORRECTION)).toBe(false);

    expect(isWithdrawableStatus(RegistrationApplicationStatus.SUBMITTED)).toBe(true);
    expect(isWithdrawableStatus(RegistrationApplicationStatus.APPROVED)).toBe(false);
    expect(isWithdrawableStatus(RegistrationApplicationStatus.REJECTED)).toBe(false);
  });

  it('extracts country registration requirements with safe defaults', () => {
    const parsed = extractCountryRequirements({
      registrationRequirements: {
        requiredPersonalFields: ['fullName', 'primaryLocationId', 'pincode'],
        requiredContactTypes: ['EMAIL', 'PHONE'],
        requiredDocumentTypes: ['GOVERNMENT_ID', 'QUALIFICATION_PROOF'],
        eligibilityQuestions: [
          { key: 'age18', label: 'Confirm age >= 18', required: true, type: 'boolean' },
        ],
        countryFieldSchema: [
          { key: 'panOrIdRef', label: 'Optional Ref', required: false, type: 'text' },
        ],
      },
    });

    expect(parsed.requiredPersonalFields).toEqual(['fullName', 'primaryLocationId', 'pincode']);
    expect(parsed.requiredContactTypes).toEqual([ContactType.EMAIL, ContactType.PHONE]);
    expect(parsed.requiredDocumentTypes).toEqual(['GOVERNMENT_ID', 'QUALIFICATION_PROOF']);
    expect(parsed.eligibilityQuestions).toHaveLength(1);
    expect(parsed.countryFieldSchema).toHaveLength(1);

    const defaults = extractCountryRequirements({});
    expect(defaults.requiredContactTypes).toEqual([ContactType.PHONE]);
    expect(defaults.requiredDocumentTypes).toEqual(['IDENTITY_PROOF']);
  });
});
