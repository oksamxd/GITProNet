import * as path from 'path';
import * as dotenv from 'dotenv';
import {
  ContactType,
  CountryStatus,
  FinancialAccountType,
  FinancialPurpose,
  InclusionCategoryType,
  LocationLevel,
  PolicyStatus,
  PrismaClient,
  SystemRoleCode,
  TermsType,
} from '@prisma/client';

dotenv.config({ path: path.resolve(process.cwd(), '.env') });
dotenv.config({ path: path.resolve(process.cwd(), '../../.env') });

const PERMISSION_DEFINITIONS: ReadonlyArray<{
  code: string;
  name: string;
  description: string;
  category: string;
  isSensitive: boolean;
}> = [
  {
    code: 'membership:self:read',
    name: 'Read Own Membership',
    description: 'View own membership profile, identifier, and funding status',
    category: 'MEMBERSHIP',
    isSensitive: false,
  },
  {
    code: 'membership:self:write',
    name: 'Manage Own Membership',
    description: 'Create and update own membership draft and profile',
    category: 'MEMBERSHIP',
    isSensitive: false,
  },
  {
    code: 'membership:locality:read',
    name: 'Read Assigned Locality Members',
    description: 'View non-restricted member records within assigned coordinator jurisdiction',
    category: 'COORDINATION',
    isSensitive: false,
  },
  {
    code: 'membership:country:verify',
    name: 'Verify Country Memberships',
    description: 'Approve verification or request registration corrections within country',
    category: 'ADMINISTRATION',
    isSensitive: false,
  },
  {
    code: 'registration:review:read',
    name: 'Read Submitted Registrations',
    description:
      'View submitted and in-review registration applications and documents within authorized scope',
    category: 'ADMINISTRATION',
    isSensitive: false,
  },
  {
    code: 'registration:review:decide',
    name: 'Decide Registration Applications',
    description:
      'Request corrections, approve, or reject registration applications within authorized country',
    category: 'ADMINISTRATION',
    isSensitive: true,
  },
  {
    code: 'inclusion:read_restricted',
    name: 'Read Restricted Inclusion Declarations',
    description: 'Access sensitive inclusion declarations under explicit policy authorization',
    category: 'INCLUSION',
    isSensitive: true,
  },
  {
    code: 'sponsor:self:manage',
    name: 'Manage Sponsor Profile & Packages',
    description: 'Create sponsor profile, purchase blocks, and view aggregate capacity',
    category: 'SPONSORSHIP',
    isSensitive: false,
  },
  {
    code: 'sponsorship:allocate:preview',
    name: 'Preview Sponsorship Allocations',
    description: 'Run allocation matching preview within authorized scope',
    category: 'SPONSORSHIP',
    isSensitive: false,
  },
  {
    code: 'sponsorship:allocate:confirm',
    name: 'Confirm Sponsorship Allocations',
    description: 'Commit sponsorship allocations against funded blocks',
    category: 'SPONSORSHIP',
    isSensitive: true,
  },
  {
    code: 'finance:ledger:read',
    name: 'Read Financial Ledger & Reconciliation',
    description: 'View payment orders, payments, receipts, and reconciliation records',
    category: 'FINANCE',
    isSensitive: true,
  },
  {
    code: 'finance:refund:request',
    name: 'Request Refund or Adjustment',
    description: 'Initiate refund or reconciliation exception case',
    category: 'FINANCE',
    isSensitive: true,
  },
  {
    code: 'finance:refund:approve',
    name: 'Approve Sensitive Financial Actions',
    description: 'Independently approve refunds, reversals, and fee schedule approvals',
    category: 'FINANCE',
    isSensitive: true,
  },
  {
    code: 'country:config:manage',
    name: 'Manage Country Configuration',
    description: 'Configure country policies, fees, domains, and locations',
    category: 'COUNTRY',
    isSensitive: false,
  },
  {
    code: 'country:read',
    name: 'Read Countries & Configurations',
    description: 'View authorized countries, configurations, domains, and policy versions',
    category: 'COUNTRY',
    isSensitive: false,
  },
  {
    code: 'country:create',
    name: 'Create Countries',
    description: 'Register new countries in the global registry',
    category: 'COUNTRY',
    isSensitive: true,
  },
  {
    code: 'country:lifecycle:manage',
    name: 'Manage Country Lifecycle',
    description: 'Activate or deactivate countries after dependency verification',
    category: 'COUNTRY',
    isSensitive: true,
  },
  {
    code: 'location:read',
    name: 'Read Geographic Locations',
    description: 'View authorized geographic locations, children, descendants, and trees',
    category: 'LOCATION',
    isSensitive: false,
  },
  {
    code: 'location:manage',
    name: 'Manage Geographic Locations',
    description: 'Create, update, move, and deactivate geographic locations within country',
    category: 'LOCATION',
    isSensitive: false,
  },
  {
    code: 'chapter:read',
    name: 'Read Chapters & Scopes',
    description: 'View chapters and chapter-location scopes within authorized scope',
    category: 'CHAPTER',
    isSensitive: false,
  },
  {
    code: 'chapter:manage',
    name: 'Manage Chapters & Scopes',
    description: 'Create, update, activate/deactivate chapters and assign scopes',
    category: 'CHAPTER',
    isSensitive: false,
  },
  {
    code: 'coordinator:read',
    name: 'Read Coordinator Assignments',
    description: 'View coordinator assignments within authorized country or locality scope',
    category: 'COORDINATION',
    isSensitive: false,
  },
  {
    code: 'coordinator:manage',
    name: 'Manage Coordinator Assignments',
    description: 'Create, update, handover, and revoke coordinator assignments',
    category: 'COORDINATION',
    isSensitive: true,
  },
  {
    code: 'support:case:manage',
    name: 'Manage Support Cases',
    description: 'Triage, comment on, and resolve support cases within scope',
    category: 'SUPPORT',
    isSensitive: false,
  },
  {
    code: 'audit:read',
    name: 'Read Immutable Audit Trail',
    description: 'Query audit events within authorized country or global scope',
    category: 'AUDIT',
    isSensitive: true,
  },
  {
    code: 'global:platform:administer',
    name: 'Global Platform Administration',
    description: 'Manage global country registry and top-level administrative role assignments',
    category: 'GLOBAL',
    isSensitive: true,
  },
];

const ROLE_PERMISSION_MAP: Record<SystemRoleCode, readonly string[]> = {
  [SystemRoleCode.MEMBER]: ['membership:self:read', 'membership:self:write'],
  [SystemRoleCode.STUDENT]: ['membership:self:read', 'membership:self:write'],
  [SystemRoleCode.SPONSOR]: ['sponsor:self:manage'],
  [SystemRoleCode.LOCAL_COORDINATOR]: [
    'country:read',
    'location:read',
    'chapter:read',
    'coordinator:read',
    'membership:locality:read',
    'registration:review:read',
    'sponsorship:allocate:preview',
    'support:case:manage',
  ],
  [SystemRoleCode.COUNTRY_ADMIN]: [
    'country:read',
    'location:read',
    'location:manage',
    'chapter:read',
    'chapter:manage',
    'coordinator:read',
    'coordinator:manage',
    'membership:locality:read',
    'membership:country:verify',
    'registration:review:read',
    'registration:review:decide',
    'sponsorship:allocate:preview',
    'sponsorship:allocate:confirm',
    'country:config:manage',
    'support:case:manage',
    'audit:read',
  ],
  [SystemRoleCode.FINANCE_OFFICER]: [
    'country:read',
    'finance:ledger:read',
    'finance:refund:request',
    'support:case:manage',
  ],
  [SystemRoleCode.FINANCE_APPROVER]: [
    'country:read',
    'finance:ledger:read',
    'finance:refund:approve',
    'audit:read',
  ],
  [SystemRoleCode.GLOBAL_ADMIN]: [
    'global:platform:administer',
    'country:read',
    'country:create',
    'country:lifecycle:manage',
    'country:config:manage',
    'location:read',
    'location:manage',
    'chapter:read',
    'chapter:manage',
    'coordinator:read',
    'coordinator:manage',
    'registration:review:read',
    'registration:review:decide',
    'audit:read',
  ],
};

const INDIA_INCLUSION_CATEGORIES: ReadonlyArray<{
  categoryType: InclusionCategoryType;
  code: string;
  label: string;
  parentCategoryCode?: string;
}> = [
  { categoryType: InclusionCategoryType.GENDER, code: 'FEMALE', label: 'Female' },
  { categoryType: InclusionCategoryType.GENDER, code: 'MALE', label: 'Male' },
  { categoryType: InclusionCategoryType.GENDER, code: 'OTHER', label: 'Other' },
  {
    categoryType: InclusionCategoryType.GENDER,
    code: 'PREFER_NOT_TO_SAY',
    label: 'Prefer not to say',
  },
  { categoryType: InclusionCategoryType.COMMUNITY_CATEGORY, code: 'SC', label: 'SC' },
  { categoryType: InclusionCategoryType.COMMUNITY_CATEGORY, code: 'ST', label: 'ST' },
  { categoryType: InclusionCategoryType.COMMUNITY_CATEGORY, code: 'OBC', label: 'OBC' },
  { categoryType: InclusionCategoryType.COMMUNITY_CATEGORY, code: 'GENERAL', label: 'General' },
  { categoryType: InclusionCategoryType.COMMUNITY_CATEGORY, code: 'MINORITY', label: 'Minority' },
  {
    categoryType: InclusionCategoryType.COMMUNITY_SUBGROUP,
    code: 'MUSLIM',
    label: 'Muslim',
    parentCategoryCode: 'MINORITY',
  },
  {
    categoryType: InclusionCategoryType.COMMUNITY_SUBGROUP,
    code: 'CHRISTIAN',
    label: 'Christian',
    parentCategoryCode: 'MINORITY',
  },
  {
    categoryType: InclusionCategoryType.COMMUNITY_SUBGROUP,
    code: 'JAIN',
    label: 'Jain',
    parentCategoryCode: 'MINORITY',
  },
  {
    categoryType: InclusionCategoryType.COMMUNITY_SUBGROUP,
    code: 'BUDDHIST',
    label: 'Buddhist',
    parentCategoryCode: 'MINORITY',
  },
  {
    categoryType: InclusionCategoryType.COMMUNITY_SUBGROUP,
    code: 'SIKH',
    label: 'Sikh',
    parentCategoryCode: 'MINORITY',
  },
  {
    categoryType: InclusionCategoryType.COMMUNITY_SUBGROUP,
    code: 'PARSI',
    label: 'Parsi',
    parentCategoryCode: 'MINORITY',
  },
];

export async function runControlledSeed(prisma: PrismaClient): Promise<void> {
  // 1. Seed India Country (Reference & Non-Production Baseline Config)
  const india = await prisma.country.upsert({
    where: { code: 'IN' },
    update: {
      name: 'India',
      currencyCode: 'INR',
      timezone: 'Asia/Kolkata',
      supportedLanguages: ['en', 'kn', 'hi'],
      status: CountryStatus.ACTIVE,
    },
    create: {
      code: 'IN',
      name: 'India',
      currencyCode: 'INR',
      timezone: 'Asia/Kolkata',
      supportedLanguages: ['en', 'kn', 'hi'],
      status: CountryStatus.ACTIVE,
    },
  });

  await prisma.countryDomain.upsert({
    where: { hostname: 'india.gitpronet.org' },
    update: { countryId: india.id, isPrimary: true, isActive: true },
    create: {
      countryId: india.id,
      hostname: 'india.gitpronet.org',
      isPrimary: true,
      isActive: true,
    },
  });

  // Historical version 1 configuration (no hardcoded membership pricing)
  await prisma.countryConfiguration.upsert({
    where: {
      countryId_versionNumber: {
        countryId: india.id,
        versionNumber: 1,
      },
    },
    update: {},
    create: {
      countryId: india.id,
      versionNumber: 1,
      isCurrent: true,
      effectiveFrom: new Date('2026-01-01T00:00:00.000Z'),
      membershipConfig: {
        environmentScope: 'non-production-baseline',
        supportedCategories: ['PROFESSIONAL', 'STUDENT'],
        supportedProfessionalGroups: [
          'TECHNOLOGY_AND_AI',
          'DATA_AND_MANAGEMENT',
          'JANMITRA_SUPPORT',
        ],
        pricingConfiguredViaFeeSchedule: true,
        registrationRequirements: {
          requiredPersonalFields: ['fullName', 'primaryLocationId'],
          requiredContactTypes: [ContactType.PHONE, ContactType.EMAIL],
          requiredDocumentTypes: ['IDENTITY_PROOF'],
          eligibilityQuestions: [
            {
              key: 'residesOrWorksInCountry',
              label: 'I confirm my primary residence or work is within India.',
              required: true,
              type: 'boolean',
            },
            {
              key: 'understandsNonShareholding',
              label:
                'I acknowledge GITProNet membership is separate from cooperative enrollment and does not guarantee employment or dividends.',
              required: true,
              type: 'boolean',
            },
          ],
          countryFieldSchema: [
            {
              key: 'occupationSummary',
              label: 'Current Role / Field of Study',
              required: false,
              type: 'text',
            },
          ],
        },
      },
      campaignConfig: {
        professionalTarget: 100000,
        urbanPilotRequired: true,
        ruralPilotRequired: true,
        supportedSponsorshipBlockSizes: [100, 200, 500, 1000],
      },
    },
  });

  // 1b. Seed baseline active PolicyVersion & MembershipTerms for India
  const indiaPolicy = await prisma.policyVersion.upsert({
    where: {
      countryId_code_versionNumber: {
        countryId: india.id,
        code: 'IN_MEMBERSHIP_CHARTER',
        versionNumber: 1,
      },
    },
    update: { status: PolicyStatus.ACTIVE },
    create: {
      countryId: india.id,
      code: 'IN_MEMBERSHIP_CHARTER',
      versionNumber: 1,
      title: 'GITProNet India Membership & JANA Framework Charter v1',
      contentHash: '9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08',
      status: PolicyStatus.ACTIVE,
      effectiveFrom: new Date('2026-01-01T00:00:00.000Z'),
    },
  });

  await prisma.countryPolicyVersion.upsert({
    where: {
      countryId_policyVersionId: {
        countryId: india.id,
        policyVersionId: indiaPolicy.id,
      },
    },
    update: { isActive: true },
    create: {
      countryId: india.id,
      policyVersionId: indiaPolicy.id,
      isActive: true,
    },
  });

  const existingTerms = await prisma.membershipTerms.findMany({
    where: { countryId: india.id, policyVersionId: indiaPolicy.id },
  });
  if (!existingTerms.some((t) => t.termsType === TermsType.MEMBERSHIP_TERMS)) {
    await prisma.membershipTerms.create({
      data: {
        countryId: india.id,
        policyVersionId: indiaPolicy.id,
        termsType: TermsType.MEMBERSHIP_TERMS,
        title: 'GITProNet India Membership Terms & Conditions (v1)',
        bodyMarkdown:
          'Membership in GITProNet India is governed by the JANA Framework and is separate from cooperative shareholding, employment, or dividends.',
        contentHash: '1a2b3c4d5e6f708192a3b4c5d6e7f8091a2b3c4d5e6f708192a3b4c5d6e7f809',
        isActive: true,
        effectiveFrom: new Date('2026-01-01T00:00:00.000Z'),
      },
    });
  }
  if (!existingTerms.some((t) => t.termsType === TermsType.PRIVACY_NOTICE)) {
    await prisma.membershipTerms.create({
      data: {
        countryId: india.id,
        policyVersionId: indiaPolicy.id,
        termsType: TermsType.PRIVACY_NOTICE,
        title: 'GITProNet India Privacy Notice (v1)',
        bodyMarkdown:
          'Personal contact, geographic, document, and optional inclusion data are processed strictly according to declared consent and role-based access rules.',
        contentHash: '2b3c4d5e6f708192a3b4c5d6e7f8091a2b3c4d5e6f708192a3b4c5d6e7f8091a',
        isActive: true,
        effectiveFrom: new Date('2026-01-01T00:00:00.000Z'),
      },
    });
  }

  // Root Country Location node for India
  await prisma.location.upsert({
    where: {
      countryId_level_code: {
        countryId: india.id,
        level: LocationLevel.COUNTRY,
        code: 'IN',
      },
    },
    update: { name: 'India', isActive: true },
    create: {
      countryId: india.id,
      level: LocationLevel.COUNTRY,
      code: 'IN',
      name: 'India',
      isActive: true,
    },
  });

  // 2. Seed System Permission Definitions & Role Permissions
  const permissionMap = new Map<string, string>();
  for (const def of PERMISSION_DEFINITIONS) {
    const record = await prisma.permissionDefinition.upsert({
      where: { code: def.code },
      update: {
        name: def.name,
        description: def.description,
        category: def.category,
        isSensitive: def.isSensitive,
      },
      create: def,
    });
    permissionMap.set(def.code, record.id);
  }

  for (const [roleCode, permissionCodes] of Object.entries(ROLE_PERMISSION_MAP) as Array<
    [SystemRoleCode, readonly string[]]
  >) {
    for (const permCode of permissionCodes) {
      const permissionId = permissionMap.get(permCode);
      if (!permissionId) continue;
      const existing = await prisma.rolePermission.findFirst({
        where: { roleCode, permissionId, countryId: null },
      });
      if (!existing) {
        await prisma.rolePermission.create({
          data: { roleCode, permissionId, countryId: null },
        });
      }
    }
  }

  // 3. Seed India Inclusion Categories (strictly separating COMMUNITY_CATEGORY vs COMMUNITY_SUBGROUP)
  for (const cat of INDIA_INCLUSION_CATEGORIES) {
    await prisma.inclusionCategory.upsert({
      where: {
        countryId_categoryType_code: {
          countryId: india.id,
          categoryType: cat.categoryType,
          code: cat.code,
        },
      },
      update: {
        label: cat.label,
        parentCategoryCode: cat.parentCategoryCode ?? null,
        isActive: true,
      },
      create: {
        countryId: india.id,
        categoryType: cat.categoryType,
        code: cat.code,
        label: cat.label,
        parentCategoryCode: cat.parentCategoryCode ?? null,
        isActive: true,
      },
    });
  }

  // 4. Seed Structural Financial Chart-of-Accounts for India (zero transactions)
  const indiaAccounts: ReadonlyArray<{
    code: string;
    name: string;
    accountType: FinancialAccountType;
    purpose: FinancialPurpose;
  }> = [
    {
      code: 'IN-ASSET-GATEWAY-CLEARING',
      name: 'India Payment Gateway Clearing Account',
      accountType: FinancialAccountType.ASSET,
      purpose: FinancialPurpose.MEMBERSHIP_CONTRIBUTION,
    },
    {
      code: 'IN-REV-MEMBERSHIP-CONTRIBUTION',
      name: 'India Membership Contribution Revenue',
      accountType: FinancialAccountType.REVENUE,
      purpose: FinancialPurpose.MEMBERSHIP_CONTRIBUTION,
    },
    {
      code: 'IN-LIAB-SPONSORSHIP-POOL',
      name: 'India Sponsorship Fund Liability Pool',
      accountType: FinancialAccountType.LIABILITY,
      purpose: FinancialPurpose.SPONSORSHIP_FUND,
    },
    {
      code: 'IN-EQUITY-COOP-SHARE-CONTROL',
      name: 'India Cooperative Share Capital Control (Separate Entity Handoff)',
      accountType: FinancialAccountType.EQUITY,
      purpose: FinancialPurpose.COOPERATIVE_SHARE_CAPITAL,
    },
  ];

  for (const acc of indiaAccounts) {
    await prisma.financialAccount.upsert({
      where: { countryId_code: { countryId: india.id, code: acc.code } },
      update: {
        name: acc.name,
        accountType: acc.accountType,
        purpose: acc.purpose,
        isActive: true,
      },
      create: {
        countryId: india.id,
        code: acc.code,
        name: acc.name,
        accountType: acc.accountType,
        purpose: acc.purpose,
        currencyCode: 'INR',
        isActive: true,
      },
    });
  }
}

async function main(): Promise<void> {
  if (
    process.env.NODE_ENV === 'production' &&
    process.env.ALLOW_PRODUCTION_REFERENCE_SEED !== 'true'
  ) {
    throw new Error(
      'Refusing to run seed script in production without explicit ALLOW_PRODUCTION_REFERENCE_SEED=true',
    );
  }

  const prisma = new PrismaClient();
  try {
    await runControlledSeed(prisma);
    process.stdout.write('Controlled Phase 2 reference seed completed successfully.\n');
  } finally {
    await prisma.$disconnect();
  }
}

if (require.main === module) {
  void main().catch((error) => {
    process.stderr.write(
      `Seed failed: ${error instanceof Error ? error.message : String(error)}\n`,
    );
    process.exit(1);
  });
}
