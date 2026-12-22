import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsArray,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

export class UpdateMemberProfileDto {
  @ApiProperty({ minimum: 1 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  version!: number;

  @ApiProperty({ minLength: 2, maxLength: 200 })
  @IsString()
  @MinLength(2)
  @MaxLength(200)
  fullName!: string;

  @ApiPropertyOptional({ nullable: true, maxLength: 120 })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  preferredName?: string | null;

  @ApiProperty({ example: 'en' })
  @IsString()
  preferredLanguage!: string;

  @ApiPropertyOptional({ format: 'uuid', nullable: true })
  @IsOptional()
  @IsUUID()
  primaryLocationId!: string | null;

  @ApiPropertyOptional({ nullable: true, example: '560001' })
  @IsOptional()
  @IsString()
  @MaxLength(20)
  pincode!: string | null;

  @ApiPropertyOptional({
    enum: ['TECHNOLOGY_AND_AI', 'DATA_AND_MANAGEMENT', 'JANMITRA_SUPPORT'],
    nullable: true,
  })
  @IsOptional()
  @IsEnum(['TECHNOLOGY_AND_AI', 'DATA_AND_MANAGEMENT', 'JANMITRA_SUPPORT'])
  professionalGroup?: 'TECHNOLOGY_AND_AI' | 'DATA_AND_MANAGEMENT' | 'JANMITRA_SUPPORT' | null;

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  skills?: string[];

  @ApiPropertyOptional({ nullable: true, minimum: 0, maximum: 80 })
  @IsOptional()
  @Transform(({ value }) => (value === null || value === undefined ? value : Number(value)))
  @IsInt()
  @Min(0)
  @Max(80)
  experienceYears?: number | null;

  @ApiPropertyOptional({ nullable: true, maxLength: 64 })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  availabilityStatus?: string | null;
}

export class InitiateMemberPhotoUploadDto {
  @ApiProperty({ example: 'portrait.jpg' })
  @IsString()
  @MinLength(1)
  @MaxLength(255)
  fileName!: string;

  @ApiProperty({ enum: ['image/jpeg', 'image/png', 'image/webp'] })
  @IsEnum(['image/jpeg', 'image/png', 'image/webp'])
  declaredMimeType!: 'image/jpeg' | 'image/png' | 'image/webp';

  @ApiProperty({ minimum: 1, maximum: 5_242_880 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(5_242_880)
  sizeBytes!: number;
}

export class FinalizeMemberPhotoUploadDto {
  @ApiProperty({ minLength: 64, maxLength: 64 })
  @IsString()
  @MinLength(64)
  @MaxLength(64)
  sha256!: string;
}
