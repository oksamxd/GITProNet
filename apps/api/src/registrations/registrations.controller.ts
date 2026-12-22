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
import { Throttle } from '@nestjs/throttler';
import {
  type PresignedUploadResponse,
  type RegistrationApplicationItem,
  type RegistrationContactChallengeResponse,
  type RegistrationContactStatusItem,
  type RegistrationCountryEligibilityOption,
  type RegistrationDocumentItem,
  type SignedDownloadUrlResponse,
} from '@gitpronet/types';
import { ErrorCode } from '@gitpronet/shared';
import {
  createRegistrationDraftSchema,
  finalizeDocumentUploadSchema,
  initiateDocumentUploadSchema,
  recordRegistrationConsentsSchema,
  requestContactVerificationSchema,
  submitRegistrationSchema,
  updateRegistrationDraftSchema,
  verifyContactOtpSchema,
  withdrawRegistrationSchema,
} from '@gitpronet/validation';
import { CryptoTokenService } from '../auth/crypto-token.service';
import { type SessionRequest } from '../auth/guards/auth-session.guard';
import { AuthenticatedSelfService, Public } from '../authorization/decorators/auth.decorators';
import { ContactVerificationService } from './contact-verification.service';
import {
  CreateRegistrationDraftDto,
  FinalizeDocumentUploadDto,
  InitiateDocumentUploadDto,
  RecordRegistrationConsentsDto,
  RequestContactVerificationDto,
  SubmitRegistrationDto,
  UpdateRegistrationDraftDto,
  VerifyContactOtpDto,
  WithdrawRegistrationDto,
} from './registrations.dto';
import { RegistrationsService } from './registrations.service';

@ApiTags('Registrations')
@Controller({ path: 'registrations', version: '1' })
export class RegistrationsController {
  constructor(
    private readonly registrationsService: RegistrationsService,
    private readonly contactVerificationService: ContactVerificationService,
    private readonly cryptoTokenService: CryptoTokenService,
  ) {}

  @Get('countries')
  @Public()
  @ApiOperation({
    summary: 'List active countries eligible for registration and baseline requirements',
  })
  listEligibleCountries(): Promise<RegistrationCountryEligibilityOption[]> {
    return this.registrationsService.listEligibleCountries();
  }

  @Get('countries/:countryId/locations')
  @Public()
  @ApiOperation({ summary: 'List active geographic locations for country registration selector' })
  listCountryLocations(@Param('countryId', ParseUUIDPipe) countryId: string) {
    return this.registrationsService.listPublicLocationsForCountry(countryId);
  }

  @Get('countries/:countryId/inclusion-categories')
  @Public()
  @ApiOperation({ summary: 'List active inclusion categories for optional applicant declaration' })
  listCountryInclusionCategories(@Param('countryId', ParseUUIDPipe) countryId: string) {
    return this.registrationsService.listPublicInclusionCategoriesForCountry(countryId);
  }

  @Get('me')
  @AuthenticatedSelfService()
  @ApiCookieAuth('gitpronet_session')
  @ApiOperation({
    summary: 'List all registration applications belonging to the authenticated person',
  })
  listMyApplications(@Req() req: SessionRequest): Promise<RegistrationApplicationItem[]> {
    return this.registrationsService.listMyApplications(req.securityContext!);
  }

  @Post('drafts')
  @AuthenticatedSelfService()
  @ApiCookieAuth('gitpronet_session')
  @ApiOperation({ summary: 'Start or resume active registration draft for selected country' })
  startOrResumeDraft(
    @Body() dto: CreateRegistrationDraftDto,
    @Req() req: SessionRequest,
  ): Promise<RegistrationApplicationItem> {
    const parsed = createRegistrationDraftSchema.safeParse(dto);
    if (!parsed.success) {
      throw new BadRequestException({
        errorCode: ErrorCode.VALIDATION_FAILED,
        message: 'Invalid registration draft request',
        details: parsed.error.issues.map((i) => i.message),
      });
    }
    return this.registrationsService.startOrResumeDraft(req.securityContext!, parsed.data, {
      requestId: req.requestId,
      ipHash: this.cryptoTokenService.hashTelemetry(req.ip) ?? undefined,
    });
  }

  @Get('contacts')
  @AuthenticatedSelfService()
  @ApiCookieAuth('gitpronet_session')
  @ApiOperation({ summary: 'List verified and claimed contacts for the authenticated person' })
  listMyContacts(@Req() req: SessionRequest): Promise<RegistrationContactStatusItem[]> {
    return this.contactVerificationService.listPersonContacts(req.securityContext!.personId);
  }

  @Post('contacts/request-otp')
  @AuthenticatedSelfService()
  @Throttle({ auth: { ttl: 60_000, limit: Number(process.env.AUTH_RATE_LIMIT_MAX) || 20 } })
  @HttpCode(HttpStatus.OK)
  @ApiCookieAuth('gitpronet_session')
  @ApiOperation({ summary: 'Issue email or E.164 phone OTP verification challenge' })
  requestContactOtp(
    @Body() dto: RequestContactVerificationDto,
    @Req() req: SessionRequest,
  ): Promise<RegistrationContactChallengeResponse> {
    const parsed = requestContactVerificationSchema.safeParse(dto);
    if (!parsed.success) {
      throw new BadRequestException({
        errorCode: ErrorCode.VALIDATION_FAILED,
        message: 'Invalid contact verification request',
        details: parsed.error.issues.map((i) => i.message),
      });
    }
    return this.contactVerificationService.initiateChallenge({
      personId: req.securityContext!.personId,
      contactType: parsed.data.contactType,
      rawValue: parsed.data.value,
      requestId: req.requestId,
      ipHash: this.cryptoTokenService.hashTelemetry(req.ip) ?? undefined,
    });
  }

  @Post('contacts/verify-otp')
  @AuthenticatedSelfService()
  @Throttle({ auth: { ttl: 60_000, limit: Number(process.env.AUTH_RATE_LIMIT_MAX) || 20 } })
  @HttpCode(HttpStatus.OK)
  @ApiCookieAuth('gitpronet_session')
  @ApiOperation({ summary: 'Verify contact OTP code and persist verified contact ownership' })
  verifyContactOtp(
    @Body() dto: VerifyContactOtpDto,
    @Req() req: SessionRequest,
  ): Promise<RegistrationContactStatusItem> {
    const parsed = verifyContactOtpSchema.safeParse(dto);
    if (!parsed.success) {
      throw new BadRequestException({
        errorCode: ErrorCode.VALIDATION_FAILED,
        message: 'Invalid OTP verification payload',
        details: parsed.error.issues.map((i) => i.message),
      });
    }
    return this.contactVerificationService.verifyChallenge({
      personId: req.securityContext!.personId,
      challengeId: parsed.data.challengeId,
      otpCode: parsed.data.otpCode,
      requestId: req.requestId,
      ipHash: this.cryptoTokenService.hashTelemetry(req.ip) ?? undefined,
    });
  }

  @Get(':applicationId')
  @AuthenticatedSelfService()
  @ApiCookieAuth('gitpronet_session')
  @ApiOperation({
    summary: 'Retrieve own registration application details for resumption/tracking',
  })
  getMyApplication(
    @Param('applicationId', ParseUUIDPipe) applicationId: string,
    @Req() req: SessionRequest,
  ): Promise<RegistrationApplicationItem> {
    return this.registrationsService.getMyApplication(req.securityContext!, applicationId);
  }

  @Patch(':applicationId')
  @AuthenticatedSelfService()
  @ApiCookieAuth('gitpronet_session')
  @ApiOperation({ summary: 'Save draft progress with optimistic concurrency protection' })
  saveDraft(
    @Param('applicationId', ParseUUIDPipe) applicationId: string,
    @Body() dto: UpdateRegistrationDraftDto,
    @Req() req: SessionRequest,
  ): Promise<RegistrationApplicationItem> {
    const parsed = updateRegistrationDraftSchema.safeParse(dto);
    if (!parsed.success) {
      throw new BadRequestException({
        errorCode: ErrorCode.VALIDATION_FAILED,
        message: 'Invalid draft update payload',
        details: parsed.error.issues.map((i) => i.message),
      });
    }
    return this.registrationsService.saveDraft(req.securityContext!, applicationId, parsed.data, {
      requestId: req.requestId,
      ipHash: this.cryptoTokenService.hashTelemetry(req.ip) ?? undefined,
    });
  }

  @Post(':applicationId/consents')
  @AuthenticatedSelfService()
  @HttpCode(HttpStatus.OK)
  @ApiCookieAuth('gitpronet_session')
  @ApiOperation({ summary: 'Record immutable versioned consent and terms acceptance records' })
  recordConsents(
    @Param('applicationId', ParseUUIDPipe) applicationId: string,
    @Body() dto: RecordRegistrationConsentsDto,
    @Req() req: SessionRequest,
  ): Promise<RegistrationApplicationItem> {
    const parsed = recordRegistrationConsentsSchema.safeParse(dto);
    if (!parsed.success) {
      throw new BadRequestException({
        errorCode: ErrorCode.VALIDATION_FAILED,
        message: 'Invalid consent acceptance payload',
        details: parsed.error.issues.map((i) => i.message),
      });
    }
    return this.registrationsService.recordConsents(
      req.securityContext!,
      applicationId,
      parsed.data,
      {
        requestId: req.requestId,
        ipHash: this.cryptoTokenService.hashTelemetry(req.ip) ?? undefined,
        userAgent:
          typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : undefined,
      },
    );
  }

  @Post(':applicationId/documents/presign-upload')
  @AuthenticatedSelfService()
  @ApiCookieAuth('gitpronet_session')
  @ApiOperation({
    summary: 'Create registration document record and short-lived presigned upload URL',
  })
  initiateDocumentUpload(
    @Param('applicationId', ParseUUIDPipe) applicationId: string,
    @Body() dto: InitiateDocumentUploadDto,
    @Req() req: SessionRequest,
  ): Promise<PresignedUploadResponse> {
    const parsed = initiateDocumentUploadSchema.safeParse(dto);
    if (!parsed.success) {
      throw new BadRequestException({
        errorCode: ErrorCode.VALIDATION_FAILED,
        message: 'Invalid document upload initialization payload',
        details: parsed.error.issues.map((i) => i.message),
      });
    }
    const host = req.get('host');
    const originHint = host ? `${req.protocol}://${host}` : undefined;
    return this.registrationsService.initiateDocumentUpload(
      req.securityContext!,
      applicationId,
      parsed.data,
      {
        requestId: req.requestId,
        ipHash: this.cryptoTokenService.hashTelemetry(req.ip) ?? undefined,
        apiOriginBaseUrl: originHint,
      },
    );
  }

  @Post(':applicationId/documents/:documentId/finalize')
  @AuthenticatedSelfService()
  @HttpCode(HttpStatus.OK)
  @ApiCookieAuth('gitpronet_session')
  @ApiOperation({
    summary: 'Verify uploaded document bytes, checksum, magic MIME, and scan status',
  })
  finalizeDocumentUpload(
    @Param('applicationId', ParseUUIDPipe) applicationId: string,
    @Param('documentId', ParseUUIDPipe) documentId: string,
    @Body() dto: FinalizeDocumentUploadDto,
    @Req() req: SessionRequest,
  ): Promise<RegistrationDocumentItem> {
    const parsed = finalizeDocumentUploadSchema.safeParse(dto);
    if (!parsed.success) {
      throw new BadRequestException({
        errorCode: ErrorCode.VALIDATION_FAILED,
        message: 'Invalid document finalization payload',
        details: parsed.error.issues.map((i) => i.message),
      });
    }
    return this.registrationsService.finalizeDocumentUpload(
      req.securityContext!,
      applicationId,
      documentId,
      parsed.data,
      {
        requestId: req.requestId,
        ipHash: this.cryptoTokenService.hashTelemetry(req.ip) ?? undefined,
      },
    );
  }

  @Get(':applicationId/documents/:documentId/download-url')
  @AuthenticatedSelfService()
  @ApiCookieAuth('gitpronet_session')
  @ApiOperation({ summary: 'Get short-lived signed download URL for own uploaded document' })
  getMyDocumentDownloadUrl(
    @Param('applicationId', ParseUUIDPipe) applicationId: string,
    @Param('documentId', ParseUUIDPipe) documentId: string,
    @Req() req: SessionRequest,
  ): Promise<SignedDownloadUrlResponse> {
    const host = req.get('host');
    const originHint = host ? `${req.protocol}://${host}` : undefined;
    return this.registrationsService.getSignedDocumentDownloadUrl(
      req.securityContext!,
      applicationId,
      documentId,
      'applicant',
      {
        requestId: req.requestId,
        ipHash: this.cryptoTokenService.hashTelemetry(req.ip) ?? undefined,
        apiOriginBaseUrl: originHint,
      },
    );
  }

  @Delete(':applicationId/documents/:documentId')
  @AuthenticatedSelfService()
  @ApiCookieAuth('gitpronet_session')
  @ApiOperation({ summary: 'Remove an uploaded document from an editable draft application' })
  deleteMyDocument(
    @Param('applicationId', ParseUUIDPipe) applicationId: string,
    @Param('documentId', ParseUUIDPipe) documentId: string,
    @Req() req: SessionRequest,
  ) {
    return this.registrationsService.deleteDocument(
      req.securityContext!,
      applicationId,
      documentId,
      {
        requestId: req.requestId,
        ipHash: this.cryptoTokenService.hashTelemetry(req.ip) ?? undefined,
      },
    );
  }

  @Post(':applicationId/submit')
  @AuthenticatedSelfService()
  @HttpCode(HttpStatus.OK)
  @ApiCookieAuth('gitpronet_session')
  @ApiOperation({ summary: 'Validate all requirements and submit registration idempotently' })
  submitApplication(
    @Param('applicationId', ParseUUIDPipe) applicationId: string,
    @Body() dto: SubmitRegistrationDto,
    @Req() req: SessionRequest,
  ): Promise<RegistrationApplicationItem> {
    const parsed = submitRegistrationSchema.safeParse(dto);
    if (!parsed.success) {
      throw new BadRequestException({
        errorCode: ErrorCode.VALIDATION_FAILED,
        message: 'Invalid registration submission payload',
        details: parsed.error.issues.map((i) => i.message),
      });
    }
    return this.registrationsService.submitApplication(
      req.securityContext!,
      applicationId,
      parsed.data,
      {
        requestId: req.requestId,
        ipHash: this.cryptoTokenService.hashTelemetry(req.ip) ?? undefined,
      },
    );
  }

  @Post(':applicationId/withdraw')
  @AuthenticatedSelfService()
  @HttpCode(HttpStatus.OK)
  @ApiCookieAuth('gitpronet_session')
  @ApiOperation({ summary: 'Withdraw a draft or pending registration application' })
  withdrawApplication(
    @Param('applicationId', ParseUUIDPipe) applicationId: string,
    @Body() dto: WithdrawRegistrationDto,
    @Req() req: SessionRequest,
  ): Promise<RegistrationApplicationItem> {
    const parsed = withdrawRegistrationSchema.safeParse(dto);
    if (!parsed.success) {
      throw new BadRequestException({
        errorCode: ErrorCode.VALIDATION_FAILED,
        message: 'Invalid withdrawal payload',
        details: parsed.error.issues.map((i) => i.message),
      });
    }
    return this.registrationsService.withdrawApplication(
      req.securityContext!,
      applicationId,
      parsed.data,
      {
        requestId: req.requestId,
        ipHash: this.cryptoTokenService.hashTelemetry(req.ip) ?? undefined,
      },
    );
  }
}
