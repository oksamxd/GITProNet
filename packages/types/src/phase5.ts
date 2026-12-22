export type RegistrationApplicationStatus =
  | 'DRAFT'
  | 'IN_PROGRESS'
  | 'PENDING_SUBMISSION'
  | 'SUBMITTED'
  | 'UNDER_REVIEW'
  | 'NEEDS_CORRECTION'
  | 'APPROVED'
  | 'REJECTED'
  | 'WITHDRAWN'
  | 'EXPIRED';

export type RegistrationDocumentUploadStatus =
  'PENDING_UPLOAD' | 'UPLOADED' | 'SUPERSEDED' | 'DELETED';

export type RegistrationDocumentScanStatus =
  'PENDING_SCAN' | 'SCANNING' | 'CLEAN' | 'INFECTED' | 'SCAN_FAILED';

export type RegistrationReviewDecision = 'PENDING' | 'APPROVED' | 'NEEDS_CORRECTION' | 'REJECTED';

export interface RegistrationCountryEligibilityOption {
  id: string;
  code: string;
  name: string;
  currencyCode: string;
  supportedLanguages: string[];
  membershipTypes: Array<'PROFESSIONAL' | 'STUDENT'>;
  professionalGroups: Array<'TECHNOLOGY_AND_AI' | 'DATA_AND_MANAGEMENT' | 'JANMITRA_SUPPORT'>;
  activePolicyVersion: {
    id: string;
    code: string;
    versionNumber: number;
    title: string;
    contentHash: string;
  } | null;
  terms: Array<{
    id: string;
    termsType: 'MEMBERSHIP_TERMS' | 'PRIVACY_NOTICE' | 'SPONSORSHIP_RULES';
    title: string;
    bodyMarkdown: string;
    contentHash: string;
  }>;
  requiredContactTypes: Array<'EMAIL' | 'PHONE'>;
  requiredDocumentTypes: string[];
}

export interface RegistrationRequirementSnapshotItem {
  id: string;
  countryConfigurationId: string;
  policyVersionId: string;
  supportedLanguages: string[];
  requiredPersonalFields: string[];
  requiredContactTypes: Array<'EMAIL' | 'PHONE'>;
  requiredDocumentTypes: string[];
  requiredTermsIds: string[];
  eligibilityQuestions: Array<{
    key: string;
    label: string;
    required: boolean;
    type: 'boolean' | 'text' | 'select';
    options?: string[];
  }>;
  countryFieldSchema: Array<{
    key: string;
    label: string;
    required: boolean;
    type: 'text' | 'select';
    options?: string[];
  }>;
  createdAt: string;
}

export interface RegistrationContactStatusItem {
  id: string;
  contactType: 'EMAIL' | 'PHONE';
  valueNormalized: string;
  isPrimary: boolean;
  verifiedAt: string | null;
}

export interface RegistrationDocumentItem {
  id: string;
  applicationId: string;
  countryId: string;
  documentType: string;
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
  uploadExpiresAt: string;
  uploadedAt: string | null;
  createdAt: string;
}

export interface RegistrationConsentItem {
  id: string;
  applicationId: string;
  consentScope:
    | 'MEMBERSHIP_TERMS'
    | 'PRIVACY_POLICY'
    | 'INCLUSION_REPORTING'
    | 'EMAIL_CAMPAIGN'
    | 'SMS_CAMPAIGN'
    | 'IN_APP_CAMPAIGN';
  membershipTermsId: string | null;
  policyVersionId: string;
  consentTitle: string;
  contentHash: string;
  versionNumber: number;
  granted: boolean;
  acceptedAt: string;
}

export interface RegistrationStatusHistoryItem {
  id: string;
  versionNumber: number;
  previousStatus: RegistrationApplicationStatus | null;
  newStatus: RegistrationApplicationStatus;
  actorPersonId: string | null;
  actorRole: string | null;
  reason: string | null;
  createdAt: string;
}

export interface RegistrationReviewItem {
  id: string;
  reviewerPersonId: string | null;
  decision: RegistrationReviewDecision;
  notes: string | null;
  correctionFields: string[];
  createdAt: string;
  resolvedAt: string | null;
}

export interface RegistrationApplicationItem {
  id: string;
  applicationNumber: string;
  personId: string;
  countryId: string;
  countryCode: string;
  countryName: string;
  countryConfigurationId: string;
  policyVersionId: string;
  membershipType: 'PROFESSIONAL' | 'STUDENT';
  status: RegistrationApplicationStatus;
  version: number;
  preferredLanguage: string;
  fullName: string | null;
  primaryLocationId: string | null;
  pincode: string | null;
  professionalGroup: 'TECHNOLOGY_AND_AI' | 'DATA_AND_MANAGEMENT' | 'JANMITRA_SUPPORT' | null;
  skills: string[];
  experienceYears: number | null;
  availabilityStatus: string | null;
  eligibilityAnswers: Record<string, unknown> | null;
  countrySpecificData: Record<string, unknown> | null;
  applicantNotes: string | null;
  correctionNotes: string | null;
  decisionReason: string | null;
  approvalMembershipId: string | null;
  lastSavedAt: string;
  submittedAt: string | null;
  reviewStartedAt: string | null;
  reviewedAt: string | null;
  expiresAt: string;
  createdAt: string;
  updatedAt: string;
  requirementSnapshot: RegistrationRequirementSnapshotItem | null;
  documents: RegistrationDocumentItem[];
  consents: RegistrationConsentItem[];
  contacts: RegistrationContactStatusItem[];
  statusHistory: RegistrationStatusHistoryItem[];
  reviews: RegistrationReviewItem[];
}

export interface PresignedUploadResponse {
  document: RegistrationDocumentItem;
  uploadUrl: string;
  uploadMethod: 'PUT';
  requiredHeaders: Record<string, string>;
  expiresAt: string;
}

export interface SignedDownloadUrlResponse {
  documentId: string;
  downloadUrl: string;
  expiresAt: string;
}

export interface RegistrationContactChallengeResponse {
  challengeId: string;
  contactType: 'EMAIL' | 'PHONE';
  maskedDestination: string;
  deliveryProvider: string;
  deliveryStatus: 'SENT' | 'PENDING_PROVIDER_CONFIG';
  expiresAt: string;
}
