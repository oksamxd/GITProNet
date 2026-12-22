import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { CountryStatus, PolicyStatus } from '@prisma/client';
import { Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsEnum,
  IsObject,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
  ValidateNested,
} from 'class-validator';

export class ListCountriesQueryDto {
  @ApiPropertyOptional({ enum: CountryStatus })
  @IsOptional()
  @IsEnum(CountryStatus)
  status?: CountryStatus;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(120)
  search?: string;

  @ApiPropertyOptional({ default: 1 })
  @IsOptional()
  page?: number;

  @ApiPropertyOptional({ default: 20 })
  @IsOptional()
  limit?: number;

  @ApiPropertyOptional({ enum: ['asc', 'desc'], default: 'asc' })
  @IsOptional()
  @IsEnum(['asc', 'desc'])
  sortOrder?: 'asc' | 'desc';
}

export class CreateCountryDto {
  @ApiProperty({ example: 'KE' })
  @IsString()
  @Matches(/^[A-Za-z]{2}$/)
  code!: string;

  @ApiProperty({ example: 'Kenya' })
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name!: string;

  @ApiProperty({ example: 'KES' })
  @IsString()
  @Matches(/^[A-Za-z]{3}$/)
  currencyCode!: string;

  @ApiProperty({ example: 'Africa/Nairobi' })
  @IsString()
  @MinLength(2)
  @MaxLength(64)
  timezone!: string;

  @ApiProperty({ example: ['en', 'sw'] })
  @IsArray()
  @IsString({ each: true })
  supportedLanguages!: string[];

  @ApiPropertyOptional({ enum: CountryStatus, default: CountryStatus.PLANNED })
  @IsOptional()
  @IsEnum(CountryStatus)
  status?: CountryStatus;

  @ApiPropertyOptional({ example: 'kenya.gitpronet.org' })
  @IsOptional()
  @IsString()
  primaryHostname?: string;
}

export class UpdateCountryDto {
  @ApiPropertyOptional({ example: 'Republic of India' })
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name?: string;

  @ApiPropertyOptional({ example: 'INR' })
  @IsOptional()
  @IsString()
  @Matches(/^[A-Za-z]{3}$/)
  currencyCode?: string;

  @ApiPropertyOptional({ example: 'Asia/Kolkata' })
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(64)
  timezone?: string;

  @ApiPropertyOptional({ example: ['en', 'kn', 'hi'] })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  supportedLanguages?: string[];
}

export class CountryDomainInputDto {
  @ApiProperty({ example: 'india.gitpronet.org' })
  @IsString()
  hostname!: string;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  isPrimary?: boolean;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class UpdateCountryConfigurationDto {
  @ApiProperty({ type: Object })
  @IsObject()
  membershipConfig!: Record<string, unknown>;

  @ApiProperty({ type: Object })
  @IsObject()
  campaignConfig!: Record<string, unknown>;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  effectiveFrom?: string;

  @ApiPropertyOptional({ type: [CountryDomainInputDto] })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CountryDomainInputDto)
  domains?: CountryDomainInputDto[];
}

export class CreatePolicyVersionDto {
  @ApiProperty({ example: 'MEMBERSHIP_TERMS_POLICY' })
  @IsString()
  @Matches(/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/)
  code!: string;

  @ApiProperty({ example: 'India Membership & Sponsorship Rules v2' })
  @IsString()
  @MinLength(3)
  @MaxLength(200)
  title!: string;

  @ApiProperty({ example: 'a'.repeat(64) })
  @IsString()
  @Matches(/^[a-f0-9]{64,128}$/i)
  contentHash!: string;

  @ApiPropertyOptional({ enum: PolicyStatus, default: PolicyStatus.ACTIVE })
  @IsOptional()
  @IsEnum(PolicyStatus)
  status?: PolicyStatus;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  effectiveFrom?: string;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  effectiveTo?: string | null;
}
