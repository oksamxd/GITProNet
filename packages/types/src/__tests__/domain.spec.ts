import { FundingStatus, PUBLIC_VISITOR_ROLE, RegistrationStatus, UserRole } from '../domain';

describe('Domain enums', () => {
  it('aligns UserRole strictly with the eight Prisma SystemRoleCode values', () => {
    expect(Object.values(UserRole)).toEqual([
      'MEMBER',
      'STUDENT',
      'SPONSOR',
      'LOCAL_COORDINATOR',
      'COUNTRY_ADMIN',
      'FINANCE_OFFICER',
      'FINANCE_APPROVER',
      'GLOBAL_ADMIN',
    ]);
    expect(PUBLIC_VISITOR_ROLE).toBe('VISITOR');
  });

  it('defines registration and funding lifecycle statuses', () => {
    expect(RegistrationStatus.VERIFIED).toBe('VERIFIED');
    expect(FundingStatus.AWAITING_SPONSORSHIP).toBe('AWAITING_SPONSORSHIP');
  });
});
