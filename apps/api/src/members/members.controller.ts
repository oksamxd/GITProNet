import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Req,
} from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  type MemberPhotoPresignResponse,
  type MemberProfilePhotoItem,
  type MemberWorkspaceProfile,
  type RegistrationContactStatusItem,
  type SignedDownloadUrlResponse,
} from '@gitpronet/types';
import { ErrorCode } from '@gitpronet/shared';
import {
  finalizeMemberPhotoUploadSchema,
  initiateMemberPhotoUploadSchema,
  updateMemberProfileSchema,
} from '@gitpronet/validation';
import { CryptoTokenService } from '../auth/crypto-token.service';
import { type SessionRequest } from '../auth/guards/auth-session.guard';
import { RequireCountry, RequirePermissions } from '../authorization/decorators/auth.decorators';
import {
  FinalizeMemberPhotoUploadDto,
  InitiateMemberPhotoUploadDto,
  UpdateMemberProfileDto,
} from './members.dto';
import { MembersService } from './members.service';

@ApiTags('Members')
@ApiCookieAuth('gitpronet_session')
@Controller({ path: 'members', version: '1' })
export class MembersController {
  constructor(
    private readonly membersService: MembersService,
    private readonly cryptoTokenService: CryptoTokenService,
  ) {}

  @Get('me')
  @RequireCountry()
  @RequirePermissions('membership:self:read')
  @ApiOperation({ summary: 'Retrieve authenticated member profile and membership overview' })
  getMyProfile(@Req() req: SessionRequest): Promise<MemberWorkspaceProfile> {
    return this.membersService.getMyProfile(req.securityContext!);
  }

  @Patch('me/profile')
  @RequireCountry()
  @RequirePermissions('membership:self:write')
  @ApiOperation({
    summary: 'Update permitted personal profile details with optimistic concurrency',
  })
  updateMyProfile(
    @Body() dto: UpdateMemberProfileDto,
    @Req() req: SessionRequest,
  ): Promise<MemberWorkspaceProfile> {
    const parsed = updateMemberProfileSchema.safeParse(dto);
    if (!parsed.success) {
      throw new BadRequestException({
        errorCode: ErrorCode.VALIDATION_FAILED,
        message: 'Invalid member profile update payload',
        details: parsed.error.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`),
      });
    }
    return this.membersService.updateMyProfile(req.securityContext!, parsed.data, {
      requestId: req.requestId,
      ipHash: this.cryptoTokenService.hashTelemetry(req.ip) ?? undefined,
    });
  }

  @Post('me/contacts/:contactId/set-primary')
  @RequireCountry()
  @RequirePermissions('membership:self:write')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Set an already-verified contact as primary for its channel' })
  setPrimaryContact(
    @Param('contactId', ParseUUIDPipe) contactId: string,
    @Req() req: SessionRequest,
  ): Promise<RegistrationContactStatusItem> {
    return this.membersService.setPrimaryContact(req.securityContext!, contactId, {
      requestId: req.requestId,
      ipHash: this.cryptoTokenService.hashTelemetry(req.ip) ?? undefined,
    });
  }

  @Delete('me/contacts/:contactId')
  @RequireCountry()
  @RequirePermissions('membership:self:write')
  @ApiOperation({
    summary: 'Release a secondary contact from profile preserving ownership history',
  })
  releaseContact(
    @Param('contactId', ParseUUIDPipe) contactId: string,
    @Req() req: SessionRequest,
  ): Promise<{ released: true; contactId: string }> {
    return this.membersService.releaseContact(req.securityContext!, contactId, {
      requestId: req.requestId,
      ipHash: this.cryptoTokenService.hashTelemetry(req.ip) ?? undefined,
    });
  }

  @Post('me/photo/presign-upload')
  @RequireCountry()
  @RequirePermissions('membership:self:write')
  @ApiOperation({ summary: 'Initiate private short-lived signed upload for member profile photo' })
  initiatePhotoUpload(
    @Body() dto: InitiateMemberPhotoUploadDto,
    @Req() req: SessionRequest,
  ): Promise<MemberPhotoPresignResponse> {
    const parsed = initiateMemberPhotoUploadSchema.safeParse(dto);
    if (!parsed.success) {
      throw new BadRequestException({
        errorCode: ErrorCode.VALIDATION_FAILED,
        message: 'Invalid profile photograph upload payload',
        details: parsed.error.issues.map((i) => i.message),
      });
    }
    const host = req.get('host');
    const originHint = host ? `${req.protocol}://${host}` : undefined;
    return this.membersService.initiatePhotoUpload(req.securityContext!, parsed.data, {
      requestId: req.requestId,
      ipHash: this.cryptoTokenService.hashTelemetry(req.ip) ?? undefined,
      apiOriginBaseUrl: originHint,
    });
  }

  @Post('me/photo/:photoId/finalize')
  @RequireCountry()
  @RequirePermissions('membership:self:write')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Verify uploaded profile photograph magic bytes, SHA-256, and scan' })
  finalizePhotoUpload(
    @Param('photoId', ParseUUIDPipe) photoId: string,
    @Body() dto: FinalizeMemberPhotoUploadDto,
    @Req() req: SessionRequest,
  ): Promise<MemberProfilePhotoItem> {
    const parsed = finalizeMemberPhotoUploadSchema.safeParse(dto);
    if (!parsed.success) {
      throw new BadRequestException({
        errorCode: ErrorCode.VALIDATION_FAILED,
        message: 'Invalid profile photograph finalization payload',
        details: parsed.error.issues.map((i) => i.message),
      });
    }
    return this.membersService.finalizePhotoUpload(req.securityContext!, photoId, parsed.data, {
      requestId: req.requestId,
      ipHash: this.cryptoTokenService.hashTelemetry(req.ip) ?? undefined,
    });
  }

  @Get('me/photo/:photoId/download-url')
  @RequireCountry()
  @RequirePermissions('membership:self:read')
  @ApiOperation({ summary: 'Obtain short-lived signed download URL for own CLEAN profile photo' })
  getSignedPhotoDownloadUrl(
    @Param('photoId', ParseUUIDPipe) photoId: string,
    @Req() req: SessionRequest,
  ): Promise<SignedDownloadUrlResponse> {
    const host = req.get('host');
    const originHint = host ? `${req.protocol}://${host}` : undefined;
    return this.membersService.getSignedPhotoDownloadUrl(req.securityContext!, photoId, {
      requestId: req.requestId,
      ipHash: this.cryptoTokenService.hashTelemetry(req.ip) ?? undefined,
      apiOriginBaseUrl: originHint,
    });
  }

  @Delete('me/photo/:photoId')
  @RequireCountry()
  @RequirePermissions('membership:self:write')
  @ApiOperation({ summary: 'Remove profile photograph and enqueue async private storage purge' })
  deletePhoto(
    @Param('photoId', ParseUUIDPipe) photoId: string,
    @Req() req: SessionRequest,
  ): Promise<{ deleted: true; photoId: string }> {
    return this.membersService.deletePhoto(req.securityContext!, photoId, {
      requestId: req.requestId,
      ipHash: this.cryptoTokenService.hashTelemetry(req.ip) ?? undefined,
    });
  }
}
