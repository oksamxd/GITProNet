import { type RegistrationStatus, type FundingStatus } from './domain';
import {
  type RegistrationContactStatusItem,
  type RegistrationDocumentScanStatus,
  type RegistrationDocumentUploadStatus,
} from './phase5';

export interface MemberLocationBreadcrumb {
  id: string;
  level: string;
  code: string;
  name: string;
}

export interface MemberChapterSummary {
  id: string;
  code: string;
  name: string;
}

export interface MemberEntitlementItem {
  id: string;
  purpose: string;
  periodStart: string;
  periodEnd: string;
  entitlementStatus: string;
  fundingStatus: FundingStatus;
}

export interface MemberHistoryEntry {
  id: string;
  version: number;
  previousRegistrationStatus: RegistrationStatus | null;
  newRegistrationStatus: RegistrationStatus;
  previousFundingStatus: FundingStatus | null;
  newFundingStatus: FundingStatus;
  reason: string | null;
  createdAt: string;
}

export interface MemberProfilePhotoItem {
  id: string;
  membershipId: string;
  countryId: string;
  fileName: string;
  fileExtension: string;
  declaredMimeType: string;
  detectedMimeType: string | null;
  sizeBytes: number | null;
  sha256: string | null;
  uploadStatus: RegistrationDocumentUploadStatus;
  scanStatus: RegistrationDocumentScanStatus;
  scanEngine: string | null;
  scanDetails: string | null;
  scannedAt: string | null;
  isCurrent: boolean;
  uploadExpiresAt: string;
  uploadedAt: string | null;
  createdAt: string;
}

export interface MemberProfileDetails {
  id: string;
  version: number;
  fullName: string;
  preferredLanguage: string;
  primaryLocationId: string | null;
  primaryLocationName: string | null;
  locationHierarchy: MemberLocationBreadcrumb[];
  associatedChapters: MemberChapterSummary[];
  pincode: string | null;
  professionalGroup: 'TECHNOLOGY_AND_AI' | 'DATA_AND_MANAGEMENT' | 'JANMITRA_SUPPORT' | null;
  skills: string[];
  experienceYears: number | null;
  availabilityStatus: string | null;
  updatedAt: string;
}

export interface MemberWorkspaceProfile {
  person: {
    id: string;
    legalName: string | null;
    preferredName: string | null;
    primaryLocale: string | null;
  };
  country: {
    id: string;
    code: string;
    name: string;
    currencyCode: string;
    supportedLanguages: string[];
  };
  membership: {
    id: string;
    membershipType: 'PROFESSIONAL' | 'STUDENT';
    registrationStatus: RegistrationStatus;
    fundingStatus: FundingStatus;
    version: number;
    submittedAt: string | null;
    verifiedAt: string | null;
    activatedAt: string | null;
    closedAt: string | null;
    createdAt: string;
    updatedAt: string;
  };
  identifier: {
    identifierValue: string;
    issuedAt: string;
  } | null;
  profile: MemberProfileDetails;
  contacts: RegistrationContactStatusItem[];
  entitlements: MemberEntitlementItem[];
  history: MemberHistoryEntry[];
  profilePhoto: MemberProfilePhotoItem | null;
}

export interface MemberPhotoPresignResponse {
  photo: MemberProfilePhotoItem;
  uploadUrl: string;
  uploadMethod: 'PUT';
  requiredHeaders: Record<string, string>;
  expiresAt: string;
}
