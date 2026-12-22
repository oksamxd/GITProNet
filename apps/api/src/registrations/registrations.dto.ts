import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ConsentScope,
  ContactType,
  MembershipType,
  ProfessionalGroup,
  RegistrationApplicationStatus,
} from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';

export class CreateRegistrationDraftDto {
  @ApiProperty()
  @IsUUID()
  countryId!: string;

  @ApiPropertyOptional({ enum: MembershipType, default: MembershipType.PROFESSIONAL })
  @IsOptional()
  @IsEnum(MembershipType)
  membershipType?: MembershipType;

  @ApiPropertyOptional({ example: 'en' })
  @IsOptional()
  @IsString()
  preferredLanguage?: string;
}

export class InclusionDraftDto {
  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsUUID()
  genderCategoryId?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsUUID()
  communityCategoryId?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsUUID()
  communitySubgroupId?: string | null;
}

export class UpdateRegistrationDraftDto {
  @ApiProperty({ minimum: 1 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  version!: number;

  @ApiPropertyOptional({ enum: MembershipType })
  @IsOptional()
  @IsEnum(MembershipType)
  membershipType?: MembershipType;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  preferredLanguage?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(200)
  fullName?: string;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsUUID()
  primaryLocationId?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(20)
  pincode?: string | null;

  @ApiPropertyOptional({ enum: ProfessionalGroup, nullable: true })
  @IsOptional()
  @IsEnum(ProfessionalGroup)
  professionalGroup?: ProfessionalGroup | null;

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  skills?: string[];

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(80)
  experienceYears?: number | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  availabilityStatus?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsObject()
  eligibilityAnswers?: Record<string, unknown> | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsObject()
  countrySpecificData?: Record<string, unknown> | null;

  @ApiPropertyOptional({ type: InclusionDraftDto, nullable: true })
  @IsOptional()
  @ValidateNested()
  @Type(() => InclusionDraftDto)
  inclusionDraft?: InclusionDraftDto | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  applicantNotes?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  markPendingSubmission?: boolean;
}

export class RequestContactVerificationDto {
  @ApiProperty({ enum: ContactType })
  @IsEnum(ContactType)
  contactType!: ContactType;

  @ApiProperty()
  @IsString()
  @MinLength(3)
  @MaxLength(255)
  value!: string;
}

export class VerifyContactOtpDto {
  @ApiProperty()
  @IsUUID()
  challengeId!: string;

  @ApiProperty()
  @IsString()
  otpCode!: string;
}

export class ConsentAcceptanceItemDto {
  @ApiProperty({ enum: ConsentScope })
  @IsEnum(ConsentScope)
  consentScope!: ConsentScope;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsUUID()
  membershipTermsId?: string | null;

  @ApiProperty()
  @IsBoolean()
  granted!: boolean;
}

export class RecordRegistrationConsentsDto {
  @ApiProperty({ minimum: 1 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  version!: number;

  @ApiProperty({ type: [ConsentAcceptanceItemDto] })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ConsentAcceptanceItemDto)
  acceptances!: ConsentAcceptanceItemDto[];
}

export class InitiateDocumentUploadDto {
  @ApiProperty({ minimum: 1 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  version!: number;

  @ApiProperty({ example: 'IDENTITY_PROOF' })
  @IsString()
  documentType!: string;

  @ApiProperty({ example: 'id-card.pdf' })
  @IsString()
  fileName!: string;

  @ApiProperty({ example: 'application/pdf' })
  @IsString()
  declaredMimeType!: 'application/pdf' | 'image/jpeg' | 'image/png' | 'image/webp';

  @ApiProperty({ example: 102400 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  sizeBytes!: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  replaceDocumentId?: string;
}

export class FinalizeDocumentUploadDto {
  @ApiProperty({ description: 'SHA-256 hex digest of the uploaded file' })
  @IsString()
  sha256!: string;
}

export class SubmitRegistrationDto {
  @ApiProperty({ minimum: 1 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  version!: number;

  @ApiProperty({ minLength: 8, maxLength: 128 })
  @IsString()
  @MinLength(8)
  @MaxLength(128)
  idempotencyKey!: string;
}

export class WithdrawRegistrationDto {
  @ApiProperty({ minimum: 1 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  version!: number;

  @ApiProperty()
  @IsString()
  @MinLength(3)
  @MaxLength(500)
  reason!: string;
}

export class RequestRegistrationCorrectionDto {
  @ApiProperty()
  @IsString()
  @MinLength(5)
  @MaxLength(1000)
  notes!: string;

  @ApiProperty({ type: [String] })
  @IsArray()
  @IsString({ each: true })
  correctionFields!: string[];
}

export class DecideRegistrationReviewDto {
  @ApiProperty()
  @IsString()
  @MinLength(3)
  @MaxLength(1000)
  notes!: string;
}

export class ListRegistrationsQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  countryId?: string;

  @ApiPropertyOptional({ enum: RegistrationApplicationStatus })
  @IsOptional()
  @IsEnum(RegistrationApplicationStatus)
  status?: RegistrationApplicationStatus;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : undefined))
  @IsString()
  search?: string;

  @ApiPropertyOptional({ default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @ApiPropertyOptional({ default: 20 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}
