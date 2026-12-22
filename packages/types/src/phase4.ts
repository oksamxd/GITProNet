export type CountryLifecycleStatus = 'PLANNED' | 'ACTIVE' | 'INACTIVE';

export type LocationHierarchyLevel =
  'COUNTRY' | 'STATE' | 'DISTRICT' | 'TALUK' | 'VILLAGE_TOWN' | 'WARD';

export type ChapterLifecycleStatus = 'ACTIVE' | 'INACTIVE';

export type CoordinatorAssignmentLifecycleStatus = 'ACTIVE' | 'ENDED' | 'SUSPENDED' | 'TRANSFERRED';

export interface PaginatedResult<T> {
  items: T[];
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface CountryDomainItem {
  id: string;
  countryId: string;
  hostname: string;
  isPrimary: boolean;
  isActive: boolean;
  createdAt: string;
}

export interface CountrySummaryItem {
  id: string;
  code: string;
  name: string;
  currencyCode: string;
  timezone: string;
  supportedLanguages: string[];
  status: CountryLifecycleStatus;
  createdAt: string;
  updatedAt: string;
  domains?: CountryDomainItem[];
}

export interface CountryConfigurationItem {
  id: string;
  countryId: string;
  versionNumber: number;
  isCurrent: boolean;
  membershipConfig: Record<string, unknown>;
  campaignConfig: Record<string, unknown>;
  effectiveFrom: string;
  effectiveTo: string | null;
  approvedByPersonId: string | null;
  approvedAt: string | null;
  createdAt: string;
}

export interface CountryConfigurationResponse {
  country: CountrySummaryItem;
  currentConfiguration: CountryConfigurationItem | null;
  configurationHistory: CountryConfigurationItem[];
  domains: CountryDomainItem[];
}

export interface CountryPolicyVersionItem {
  id: string;
  countryId: string;
  code: string;
  versionNumber: number;
  title: string;
  contentHash: string;
  status: 'DRAFT' | 'ACTIVE' | 'SUPERSEDED';
  effectiveFrom: string;
  effectiveTo: string | null;
  createdAt: string;
  isLinkedActive: boolean;
}

export interface LocationItem {
  id: string;
  countryId: string;
  parentId: string | null;
  level: LocationHierarchyLevel;
  code: string;
  name: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  parentName?: string | null;
}

export interface LocationTreeNode extends LocationItem {
  children: LocationTreeNode[];
}

export interface ChapterScopeItem {
  id: string;
  countryId: string;
  chapterId: string;
  locationId: string;
  locationCode: string;
  locationName: string;
  locationLevel: LocationHierarchyLevel;
  locationIsActive: boolean;
  createdAt: string;
}

export interface ChapterItem {
  id: string;
  countryId: string;
  code: string;
  name: string;
  status: ChapterLifecycleStatus;
  createdAt: string;
  updatedAt: string;
  scopeCount?: number;
  scopes?: ChapterScopeItem[];
}

export interface CoordinatorPersonSummary {
  id: string;
  legalName: string | null;
  preferredName: string | null;
  status: string;
}

export interface CoordinatorAssignmentItem {
  id: string;
  countryId: string;
  personId: string;
  chapterId: string | null;
  locationId: string | null;
  assignedByPersonId: string;
  handoverToAssignmentId: string | null;
  status: CoordinatorAssignmentLifecycleStatus;
  reason: string;
  startDate: string;
  endDate: string | null;
  createdAt: string;
  updatedAt: string;
  person: CoordinatorPersonSummary;
  location: { id: string; code: string; name: string; level: LocationHierarchyLevel } | null;
  chapter: { id: string; code: string; name: string; status: ChapterLifecycleStatus } | null;
}
