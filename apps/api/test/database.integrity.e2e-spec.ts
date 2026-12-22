import { randomUUID } from 'crypto';
import * as path from 'path';
import * as dotenv from 'dotenv';
import {
  ApprovalStatus,
  ContactType,
  CountryStatus,
  EntitlementPurpose,
  FinancialPurpose,
  FundingAllocationStatus,
  FundingCommitmentStatus,
  FundingSourceType,
  FundingStatus,
  JournalEntrySide,
  LocationLevel,
  MembershipType,
  PaymentOrderStatus,
  PaymentStatus,
  PolicyStatus,
  PrismaClient,
  RenewalFrequency,
  SponsorType,
  SponsorshipRestrictionType,
} from '@prisma/client';
import { runControlledSeed } from '../prisma/seed';

dotenv.config({ path: path.resolve(process.cwd(), '.env') });
dotenv.config({ path: path.resolve(process.cwd(), '../../.env') });

describe('Phase 2 PostgreSQL Database Integrity Integration Suite', () => {
  let prisma: PrismaClient;
  const runTag = randomUUID().slice(0, 8);

  let countryAId: string;
  let countryBId: string;
  let personId: string;

  beforeAll(async () => {
    if (!process.env.DATABASE_URL) {
      throw new Error(
        'DATABASE_URL must be set to execute real PostgreSQL database integrity tests.',
      );
    }

    prisma = new PrismaClient();
    await prisma.$connect();

    // Verify controlled seed runs idempotently without fictional members or payments
    await runControlledSeed(prisma);
    await runControlledSeed(prisma);

    const india = await prisma.country.findUniqueOrThrow({ where: { code: 'IN' } });
    countryAId = india.id;

    // Create a second isolated test country (unique 2-char code derived from runTag? Use existing or create once)
    const testCountryCode = 'ZZ';
    const countryB = await prisma.country.upsert({
      where: { code: testCountryCode },
      update: {},
      create: {
        code: testCountryCode,
        name: 'Test Federation Country',
        currencyCode: 'USD',
        timezone: 'UTC',
        supportedLanguages: ['en'],
        status: CountryStatus.PLANNED,
      },
    });
    countryBId = countryB.id;

    const person = await prisma.person.create({
      data: {
        legalName: `Test Person ${runTag}`,
        preferredName: 'Test',
      },
    });
    personId = person.id;
  });

  afterAll(async () => {
    if (prisma) {
      await prisma.$disconnect();
    }
  });

  it('1. supports one global Person with multiple country memberships, sponsor profile, OIDC uniqueness, and E.164 phone validation', async () => {
    await prisma.authIdentity.create({
      data: {
        personId,
        issuer: `https://oidc.example.org/${runTag}`,
        subject: `sub-${runTag}`,
      },
    });

    await expect(
      prisma.authIdentity.create({
        data: {
          personId,
          issuer: `https://oidc.example.org/${runTag}`,
          subject: `sub-${runTag}`,
        },
      }),
    ).rejects.toThrow();

    // Invalid non-E.164 phone rejected by DB constraint
    await expect(
      prisma.contact.create({
        data: {
          personId,
          contactType: ContactType.PHONE,
          valueNormalized: '9876543210',
        },
      }),
    ).rejects.toThrow();

    await prisma.contact.create({
      data: {
        personId,
        contactType: ContactType.PHONE,
        valueNormalized: `+9198${String(Math.floor(10000000 + Math.random() * 89999999))}`,
        isPrimary: true,
        verifiedAt: new Date(),
      },
    });

    const mA = await prisma.membership.create({
      data: {
        personId,
        countryId: countryAId,
        membershipType: MembershipType.PROFESSIONAL,
      },
    });
    const mB = await prisma.membership.create({
      data: {
        personId,
        countryId: countryBId,
        membershipType: MembershipType.STUDENT,
      },
    });
    const sponsor = await prisma.sponsorProfile.create({
      data: {
        personId,
        countryId: countryAId,
        sponsorType: SponsorType.INDIVIDUAL,
        displayName: `Sponsor ${runTag}`,
      },
    });

    expect(mA.countryId).toBe(countryAId);
    expect(mB.countryId).toBe(countryBId);
    expect(sponsor.personId).toBe(personId);
  });

  it('2. prevents duplicate membership for the same person and country', async () => {
    await expect(
      prisma.membership.create({
        data: {
          personId,
          countryId: countryAId,
          membershipType: MembershipType.STUDENT,
        },
      }),
    ).rejects.toThrow();
  });

  it('3. enforces unique and immutable membership identifiers', async () => {
    const membership = await prisma.membership.findUniqueOrThrow({
      where: { personId_countryId: { personId, countryId: countryAId } },
    });

    const idValue = `GPN-IN-${runTag}`;
    const identifier = await prisma.membershipIdentifier.create({
      data: {
        membershipId: membership.id,
        countryId: countryAId,
        identifierValue: idValue,
      },
    });

    // Immutability trigger blocks updates and deletes
    await expect(
      prisma.membershipIdentifier.update({
        where: { id: identifier.id },
        data: { identifierValue: `GPN-IN-TAMPER-${runTag}` },
      }),
    ).rejects.toThrow(/immutable/i);

    await expect(
      prisma.membershipIdentifier.delete({
        where: { id: identifier.id },
      }),
    ).rejects.toThrow(/immutable/i);
  });

  it('4. prevents cross-country relationships via composite foreign keys', async () => {
    const membershipA = await prisma.membership.findUniqueOrThrow({
      where: { personId_countryId: { personId, countryId: countryAId } },
    });

    const locationB = await prisma.location.create({
      data: {
        countryId: countryBId,
        level: LocationLevel.STATE,
        code: `ST-${runTag}`,
        name: 'Foreign State',
      },
    });

    // Attempting to attach Country B's location to Country A's membership profile must fail FK check
    await expect(
      prisma.membershipProfile.create({
        data: {
          membershipId: membershipA.id,
          countryId: countryAId,
          fullName: 'Cross Country Violation',
          preferredLanguage: 'en',
          primaryLocationId: locationB.id,
        },
      }),
    ).rejects.toThrow();
  });

  it('5. maintains location hierarchy closure and prevents circular hierarchies', async () => {
    const indiaRoot = await prisma.location.findUniqueOrThrow({
      where: {
        countryId_level_code: {
          countryId: countryAId,
          level: LocationLevel.COUNTRY,
          code: 'IN',
        },
      },
    });

    const state = await prisma.location.create({
      data: {
        countryId: countryAId,
        parentId: indiaRoot.id,
        level: LocationLevel.STATE,
        code: `KA-${runTag}`,
        name: 'Karnataka',
      },
    });

    const district = await prisma.location.create({
      data: {
        countryId: countryAId,
        parentId: state.id,
        level: LocationLevel.DISTRICT,
        code: `BLR-${runTag}`,
        name: 'Bengaluru Urban',
      },
    });

    const ward = await prisma.location.create({
      data: {
        countryId: countryAId,
        parentId: district.id,
        level: LocationLevel.WARD,
        code: `W1-${runTag}`,
        name: 'Ward 1',
      },
    });

    // Closure table automatically populated by trigger
    const closure = await prisma.locationClosure.findUnique({
      where: { ancestorId_descendantId: { ancestorId: indiaRoot.id, descendantId: ward.id } },
    });
    expect(closure?.depth).toBe(3);

    // Attempting to set state's parent to its descendant ward must be rejected by cycle trigger
    await expect(
      prisma.location.update({
        where: { id: state.id },
        data: { parentId: ward.id },
      }),
    ).rejects.toThrow(/Circular geographic hierarchy/i);
  });

  it('6. enforces fee schedule versioning and immutability once approved', async () => {
    const fee1 = await prisma.feeSchedule.create({
      data: {
        countryId: countryAId,
        membershipType: MembershipType.PROFESSIONAL,
        purpose: FinancialPurpose.MEMBERSHIP_CONTRIBUTION,
        versionNumber: Math.floor(1000 + Math.random() * 90000),
        amountMinor: BigInt(15000),
        currencyCode: 'INR',
        renewalFrequency: RenewalFrequency.ANNUAL,
        approvalStatus: ApprovalStatus.APPROVED,
        effectiveFrom: new Date('2026-01-01T00:00:00.000Z'),
        approvedAt: new Date(),
      },
    });

    await expect(
      prisma.feeSchedule.update({
        where: { id: fee1.id },
        data: { amountMinor: BigInt(20000) },
      }),
    ).rejects.toThrow(/immutable/i);

    // Retiring an approved schedule and creating a new version is allowed
    const retired = await prisma.feeSchedule.update({
      where: { id: fee1.id },
      data: {
        approvalStatus: ApprovalStatus.RETIRED,
        effectiveTo: new Date('2026-12-31T23:59:59.000Z'),
      },
    });
    expect(retired.approvalStatus).toBe(ApprovalStatus.RETIRED);
  });

  it('7. prevents duplicate membership entitlements for the same membership, purpose, and period', async () => {
    const membershipA = await prisma.membership.findUniqueOrThrow({
      where: { personId_countryId: { personId, countryId: countryAId } },
    });

    const periodStart = new Date('2026-04-01T00:00:00.000Z');
    const periodEnd = new Date('2027-03-31T23:59:59.000Z');

    await prisma.membershipEntitlement.create({
      data: {
        membershipId: membershipA.id,
        countryId: countryAId,
        purpose: EntitlementPurpose.MEMBERSHIP_ENROLLMENT,
        periodStart,
        periodEnd,
      },
    });

    await expect(
      prisma.membershipEntitlement.create({
        data: {
          membershipId: membershipA.id,
          countryId: countryAId,
          purpose: EntitlementPurpose.MEMBERSHIP_ENROLLMENT,
          periodStart,
          periodEnd,
        },
      }),
    ).rejects.toThrow();
  });

  it('8. prevents duplicate provider payment transactions and blocks payment amount mutation', async () => {
    const membershipA = await prisma.membership.findUniqueOrThrow({
      where: { personId_countryId: { personId, countryId: countryAId } },
    });
    const entitlement = await prisma.membershipEntitlement.findFirstOrThrow({
      where: { membershipId: membershipA.id },
    });

    const order = await prisma.paymentOrder.create({
      data: {
        countryId: countryAId,
        payerPersonId: personId,
        purpose: FinancialPurpose.MEMBERSHIP_CONTRIBUTION,
        membershipEntitlementId: entitlement.id,
        amountMinor: BigInt(15000),
        currencyCode: 'INR',
        provider: 'RAZORPAY',
        merchantAccountId: `acc_${runTag}`,
        providerOrderId: `order_${runTag}`,
        idempotencyKey: `idem_${runTag}`,
        status: PaymentOrderStatus.CAPTURED,
      },
    });

    const payment = await prisma.payment.create({
      data: {
        paymentOrderId: order.id,
        countryId: countryAId,
        purpose: FinancialPurpose.MEMBERSHIP_CONTRIBUTION,
        provider: 'RAZORPAY',
        merchantAccountId: `acc_${runTag}`,
        providerTransactionId: `pay_${runTag}`,
        paymentReference: `ref_${runTag}`,
        amountMinor: BigInt(15000),
        currencyCode: 'INR',
        status: PaymentStatus.CAPTURED,
        capturedAt: new Date(),
      },
    });

    // Duplicate provider transaction must fail
    await expect(
      prisma.payment.create({
        data: {
          paymentOrderId: order.id,
          countryId: countryAId,
          purpose: FinancialPurpose.MEMBERSHIP_CONTRIBUTION,
          provider: 'RAZORPAY',
          merchantAccountId: `acc_${runTag}`,
          providerTransactionId: `pay_${runTag}`,
          paymentReference: `ref_dup_${runTag}`,
          amountMinor: BigInt(15000),
          currencyCode: 'INR',
          status: PaymentStatus.CAPTURED,
          capturedAt: new Date(),
        },
      }),
    ).rejects.toThrow();

    // Mutating payment amount must fail immutability trigger
    await expect(
      prisma.payment.update({
        where: { id: payment.id },
        data: { amountMinor: BigInt(100) },
      }),
    ).rejects.toThrow(/immutable/i);
  });

  it('9. enforces at most one LIVE funding source per entitlement', async () => {
    const membershipA = await prisma.membership.findUniqueOrThrow({
      where: { personId_countryId: { personId, countryId: countryAId } },
    });
    const entitlement = await prisma.membershipEntitlement.findFirstOrThrow({
      where: { membershipId: membershipA.id },
    });
    const payment = await prisma.payment.findFirstOrThrow({
      where: { providerTransactionId: `pay_${runTag}` },
    });

    const firstCommitment = await prisma.fundingCommitment.create({
      data: {
        countryId: countryAId,
        membershipEntitlementId: entitlement.id,
        fundingSourceType: FundingSourceType.SELF_PAYMENT,
        paymentId: payment.id,
        amountMinor: BigInt(15000),
        currencyCode: 'INR',
        status: FundingCommitmentStatus.LIVE,
      },
    });

    // Second LIVE commitment on same entitlement must fail partial unique index
    await expect(
      prisma.fundingCommitment.create({
        data: {
          countryId: countryAId,
          membershipEntitlementId: entitlement.id,
          fundingSourceType: FundingSourceType.SELF_PAYMENT,
          paymentId: payment.id,
          amountMinor: BigInt(15000),
          currencyCode: 'INR',
          status: FundingCommitmentStatus.LIVE,
        },
      }),
    ).rejects.toThrow();

    // Reversing first commitment allows creating a new LIVE commitment later
    await prisma.fundingCommitment.update({
      where: { id: firstCommitment.id },
      data: {
        status: FundingCommitmentStatus.REVERSED,
        reversedAt: new Date(),
        reversalReason: 'Test reversal',
      },
    });
  });

  it('10. enforces sponsorship allocation uniqueness and confirmed block capacity checks', async () => {
    const sponsorProfile = await prisma.sponsorProfile.findUniqueOrThrow({
      where: { personId_countryId: { personId, countryId: countryAId } },
    });

    const policy = await prisma.policyVersion.create({
      data: {
        countryId: countryAId,
        code: `SPON-POL-${runTag}`,
        versionNumber: 1,
        title: 'Sponsorship Policy',
        contentHash: `hash-${runTag}`,
        status: PolicyStatus.ACTIVE,
        effectiveFrom: new Date('2026-01-01T00:00:00.000Z'),
      },
    });

    const fee = await prisma.feeSchedule.create({
      data: {
        countryId: countryAId,
        membershipType: MembershipType.PROFESSIONAL,
        purpose: FinancialPurpose.SPONSORSHIP_FUND,
        versionNumber: Math.floor(100000 + Math.random() * 800000),
        amountMinor: BigInt(10000),
        currencyCode: 'INR',
        renewalFrequency: RenewalFrequency.ANNUAL,
        approvalStatus: ApprovalStatus.APPROVED,
        effectiveFrom: new Date('2026-01-01T00:00:00.000Z'),
        policyVersionId: policy.id,
      },
    });

    // Invalid slot count (e.g. 50) rejected by DB check constraint
    await expect(
      prisma.sponsorshipBlock.create({
        data: {
          countryId: countryAId,
          sponsorProfileId: sponsorProfile.id,
          membershipType: MembershipType.PROFESSIONAL,
          slotCount: 50,
          unitFeeMinor: BigInt(10000),
          totalAmountMinor: BigInt(500000),
          currencyCode: 'INR',
          restrictionType: SponsorshipRestrictionType.OPEN,
          policyVersionId: policy.id,
          feeScheduleId: fee.id,
        },
      }),
    ).rejects.toThrow();

    // Unconfirmed block (PENDING_PAYMENT) cannot allocate
    const block = await prisma.sponsorshipBlock.create({
      data: {
        countryId: countryAId,
        sponsorProfileId: sponsorProfile.id,
        membershipType: MembershipType.PROFESSIONAL,
        slotCount: 100,
        unitFeeMinor: BigInt(10000),
        totalAmountMinor: BigInt(1000000),
        currencyCode: 'INR',
        restrictionType: SponsorshipRestrictionType.OPEN,
        policyVersionId: policy.id,
        feeScheduleId: fee.id,
        fundingStatus: FundingStatus.PENDING_PAYMENT,
      },
    });

    const membershipA = await prisma.membership.findUniqueOrThrow({
      where: { personId_countryId: { personId, countryId: countryAId } },
    });
    const entitlement = await prisma.membershipEntitlement.findFirstOrThrow({
      where: { membershipId: membershipA.id },
    });

    await expect(
      prisma.fundingAllocation.create({
        data: {
          countryId: countryAId,
          sponsorshipBlockId: block.id,
          membershipEntitlementId: entitlement.id,
          allocationStatus: FundingAllocationStatus.ACTIVE,
        },
      }),
    ).rejects.toThrow(/unconfirmed sponsorship block/i);

    // Mark block SPONSORED and allocate once; duplicate active allocation must fail
    await prisma.sponsorshipBlock.update({
      where: { id: block.id },
      data: { fundingStatus: FundingStatus.SPONSORED, confirmedAt: new Date() },
    });

    await prisma.fundingAllocation.create({
      data: {
        countryId: countryAId,
        sponsorshipBlockId: block.id,
        membershipEntitlementId: entitlement.id,
        allocationStatus: FundingAllocationStatus.ACTIVE,
      },
    });

    await expect(
      prisma.fundingAllocation.create({
        data: {
          countryId: countryAId,
          sponsorshipBlockId: block.id,
          membershipEntitlementId: entitlement.id,
          allocationStatus: FundingAllocationStatus.ACTIVE,
        },
      }),
    ).rejects.toThrow();
  });

  it('11. enforces double-entry journal balance and immutability with reversal entry support', async () => {
    const assetAcc = await prisma.financialAccount.findUniqueOrThrow({
      where: { countryId_code: { countryId: countryAId, code: 'IN-ASSET-GATEWAY-CLEARING' } },
    });
    const revAcc = await prisma.financialAccount.findUniqueOrThrow({
      where: {
        countryId_code: { countryId: countryAId, code: 'IN-REV-MEMBERSHIP-CONTRIBUTION' },
      },
    });

    // Unbalanced journal must fail at transaction commit
    await expect(
      prisma.journal.create({
        data: {
          countryId: countryAId,
          journalNumber: `JRN-BAD-${runTag}`,
          purpose: FinancialPurpose.MEMBERSHIP_CONTRIBUTION,
          referenceType: 'TEST',
          referenceId: randomUUID(),
          description: 'Unbalanced journal test',
          lines: {
            create: [
              {
                financialAccountId: assetAcc.id,
                entrySide: JournalEntrySide.DEBIT,
                amountMinor: BigInt(15000),
                currencyCode: 'INR',
              },
              {
                financialAccountId: revAcc.id,
                entrySide: JournalEntrySide.CREDIT,
                amountMinor: BigInt(10000),
                currencyCode: 'INR',
              },
            ],
          },
        },
      }),
    ).rejects.toThrow(/unbalanced/i);

    // Balanced journal succeeds and supports linked reversal entry
    const posted = await prisma.journal.create({
      data: {
        countryId: countryAId,
        journalNumber: `JRN-OK-${runTag}`,
        purpose: FinancialPurpose.MEMBERSHIP_CONTRIBUTION,
        referenceType: 'PAYMENT',
        referenceId: randomUUID(),
        description: 'Balanced contribution entry',
        lines: {
          create: [
            {
              financialAccountId: assetAcc.id,
              entrySide: JournalEntrySide.DEBIT,
              amountMinor: BigInt(15000),
              currencyCode: 'INR',
            },
            {
              financialAccountId: revAcc.id,
              entrySide: JournalEntrySide.CREDIT,
              amountMinor: BigInt(15000),
              currencyCode: 'INR',
            },
          ],
        },
      },
    });

    await expect(prisma.journal.delete({ where: { id: posted.id } })).rejects.toThrow(/immutable/i);

    const reversal = await prisma.journal.create({
      data: {
        countryId: countryAId,
        journalNumber: `JRN-REV-${runTag}`,
        purpose: FinancialPurpose.MEMBERSHIP_CONTRIBUTION,
        referenceType: 'REVERSAL',
        referenceId: posted.id,
        reversesJournalId: posted.id,
        description: 'Reversal of contribution entry',
        lines: {
          create: [
            {
              financialAccountId: revAcc.id,
              entrySide: JournalEntrySide.DEBIT,
              amountMinor: BigInt(15000),
              currencyCode: 'INR',
            },
            {
              financialAccountId: assetAcc.id,
              entrySide: JournalEntrySide.CREDIT,
              amountMinor: BigInt(15000),
              currencyCode: 'INR',
            },
          ],
        },
      },
    });
    expect(reversal.reversesJournalId).toBe(posted.id);
  });

  it('12. enforces configurable advisory seat limits and prevents overlapping seat occupancy', async () => {
    const board = await prisma.advisoryBoard.create({
      data: {
        countryId: countryAId,
        name: `Local Advisory Board ${runTag}`,
        configuredSeatCount: 7,
      },
    });

    await expect(
      prisma.advisorySeat.create({
        data: {
          advisoryBoardId: board.id,
          countryId: countryAId,
          seatNumber: 8,
        },
      }),
    ).rejects.toThrow(/configured_seat_count/i);

    const seat = await prisma.advisorySeat.create({
      data: {
        advisoryBoardId: board.id,
        countryId: countryAId,
        seatNumber: 1,
        seatTitle: 'Technology Seat',
      },
    });

    await prisma.appointment.create({
      data: {
        advisorySeatId: seat.id,
        countryId: countryAId,
        appointeePersonId: personId,
        appointedByPersonId: personId,
        termStart: new Date('2026-01-01T00:00:00.000Z'),
        termEnd: new Date('2028-01-01T00:00:00.000Z'),
      },
    });

    // Overlapping term on the same seat must fail
    await expect(
      prisma.appointment.create({
        data: {
          advisorySeatId: seat.id,
          countryId: countryAId,
          appointeePersonId: personId,
          appointedByPersonId: personId,
          termStart: new Date('2027-01-01T00:00:00.000Z'),
          termEnd: new Date('2029-01-01T00:00:00.000Z'),
        },
      }),
    ).rejects.toThrow(/overlapping appointment|uq_appointments_active_seat/i);
  });

  it('13. enforces immutable audit events', async () => {
    const audit = await prisma.auditEvent.create({
      data: {
        actorPersonId: personId,
        actorRole: 'COUNTRY_ADMIN',
        action: 'MEMBERSHIP_VERIFIED',
        countryId: countryAId,
        objectType: 'Membership',
        objectId: randomUUID(),
        reason: 'Initial verification',
      },
    });

    await expect(
      prisma.auditEvent.update({
        where: { id: audit.id },
        data: { reason: 'Tampered reason' },
      }),
    ).rejects.toThrow(/immutable/i);

    await expect(prisma.auditEvent.delete({ where: { id: audit.id } })).rejects.toThrow(
      /immutable/i,
    );
  });

  it('14. enforces outbox and webhook deduplication constraints', async () => {
    const aggregateId = randomUUID();
    await prisma.outboxEvent.create({
      data: {
        countryId: countryAId,
        aggregateType: 'Membership',
        aggregateId,
        eventType: 'MembershipVerified',
        dedupKey: `dedup-${runTag}`,
        payload: { test: true },
      },
    });

    await expect(
      prisma.outboxEvent.create({
        data: {
          countryId: countryAId,
          aggregateType: 'Membership',
          aggregateId,
          eventType: 'MembershipVerified',
          dedupKey: `dedup-${runTag}`,
          payload: { test: true },
        },
      }),
    ).rejects.toThrow();

    await prisma.webhookInbox.create({
      data: {
        provider: 'RAZORPAY',
        merchantAccountId: `acc_${runTag}`,
        providerEventId: `evt_${runTag}`,
        eventType: 'payment.captured',
        signatureValid: true,
        payload: { event: 'payment.captured' },
      },
    });

    await expect(
      prisma.webhookInbox.create({
        data: {
          provider: 'RAZORPAY',
          merchantAccountId: `acc_${runTag}`,
          providerEventId: `evt_${runTag}`,
          eventType: 'payment.captured',
          signatureValid: true,
          payload: { event: 'payment.captured' },
        },
      }),
    ).rejects.toThrow();
  });

  it('15. enforces inclusion subgroup separation and verifies RLS policy isolation under non-superuser role', async () => {
    const membershipA = await prisma.membership.findUniqueOrThrow({
      where: { personId_countryId: { personId, countryId: countryAId } },
    });

    const minorityCat = await prisma.inclusionCategory.findUniqueOrThrow({
      where: {
        countryId_categoryType_code: {
          countryId: countryAId,
          categoryType: 'COMMUNITY_CATEGORY',
          code: 'MINORITY',
        },
      },
    });
    const muslimSubgroup = await prisma.inclusionCategory.findUniqueOrThrow({
      where: {
        countryId_categoryType_code: {
          countryId: countryAId,
          categoryType: 'COMMUNITY_SUBGROUP',
          code: 'MUSLIM',
        },
      },
    });

    // Putting subgroup ID into communityCategoryId column must fail trigger validation
    await expect(
      prisma.inclusionDeclaration.create({
        data: {
          membershipId: membershipA.id,
          countryId: countryAId,
          communityCategoryId: muslimSubgroup.id,
        },
      }),
    ).rejects.toThrow(/COMMUNITY_CATEGORY/i);

    await prisma.inclusionDeclaration.create({
      data: {
        membershipId: membershipA.id,
        countryId: countryAId,
        communityCategoryId: minorityCat.id,
        communitySubgroupId: muslimSubgroup.id,
      },
    });

    // Verify RLS policy blocks unprivileged reads when running as gitpronet_app without allow_sensitive_inclusion
    const roleCheck = await prisma.$queryRaw<Array<{ rolname: string }>>`
      SELECT rolname FROM pg_roles WHERE rolname = 'gitpronet_app'
    `;
    if (roleCheck.length > 0) {
      const counts = await prisma.$transaction(async (tx) => {
        await tx.$executeRawUnsafe(`SET LOCAL ROLE "gitpronet_app"`);
        await tx.$executeRawUnsafe(
          `SELECT set_config('app.current_country_id', '${countryAId}', true)`,
        );
        await tx.$executeRawUnsafe(`SELECT set_config('app.current_role', 'COUNTRY_ADMIN', true)`);
        await tx.$executeRawUnsafe(
          `SELECT set_config('app.allow_sensitive_inclusion', 'false', true)`,
        );
        const hiddenRows = await tx.$queryRaw<Array<{ count: bigint }>>`
          SELECT COUNT(*)::bigint AS count FROM "inclusion_declarations"
        `;
        await tx.$executeRawUnsafe(
          `SELECT set_config('app.allow_sensitive_inclusion', 'true', true)`,
        );
        const allowedRows = await tx.$queryRaw<Array<{ count: bigint }>>`
          SELECT COUNT(*)::bigint AS count FROM "inclusion_declarations"
        `;
        return {
          hidden: Number(hiddenRows[0]?.count ?? 0),
          allowed: Number(allowedRows[0]?.count ?? 0),
        };
      });
      expect(counts.hidden).toBe(0);
      expect(counts.allowed).toBeGreaterThanOrEqual(1);
    }
  });
});
