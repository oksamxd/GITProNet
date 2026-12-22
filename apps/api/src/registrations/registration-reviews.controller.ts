import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  type PaginatedResult,
  type RegistrationApplicationItem,
  type SignedDownloadUrlResponse,
} from '@gitpronet/types';
import { ErrorCode } from '@gitpronet/shared';
import {
  decideRegistrationReviewSchema,
  requestRegistrationCorrectionSchema,
} from '@gitpronet/validation';
import { CryptoTokenService } from '../auth/crypto-token.service';
import { type SessionRequest } from '../auth/guards/auth-session.guard';
import { RequireCountry, RequirePermissions } from '../authorization/decorators/auth.decorators';
import {
  DecideRegistrationReviewDto,
  ListRegistrationsQueryDto,
  RequestRegistrationCorrectionDto,
} from './registrations.dto';
import { RegistrationsService } from './registrations.service';

@ApiTags('Registration Reviews')
@ApiCookieAuth('gitpronet_session')
@Controller({ path: 'admin/registrations', version: '1' })
export class RegistrationReviewsController {
  constructor(
    private readonly registrationsService: RegistrationsService,
    private readonly cryptoTokenService: CryptoTokenService,
  ) {}

  @Get()
  @RequireCountry()
  @RequirePermissions('registration:review:read')
  @ApiOperation({
    summary: 'List registration applications for review within authorized country/locality',
  })
  listApplications(
    @Query() query: ListRegistrationsQueryDto,
    @Req() req: SessionRequest,
  ): Promise<PaginatedResult<RegistrationApplicationItem>> {
    return this.registrationsService.listReviewApplications(req.securityContext!, query);
  }

  @Get(':applicationId')
  @RequireCountry()
  @RequirePermissions('registration:review:read')
  @ApiOperation({ summary: 'Inspect registration application details for review' })
  getApplication(
    @Param('applicationId', ParseUUIDPipe) applicationId: string,
    @Req() req: SessionRequest,
  ): Promise<RegistrationApplicationItem> {
    return this.registrationsService.getReviewApplication(req.securityContext!, applicationId);
  }

  @Get(':applicationId/documents/:documentId/download-url')
  @RequireCountry()
  @RequirePermissions('registration:review:read')
  @ApiOperation({
    summary: 'Issue short-lived signed download URL for reviewer document inspection',
  })
  getReviewerDownloadUrl(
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
      'reviewer',
      {
        requestId: req.requestId,
        ipHash: this.cryptoTokenService.hashTelemetry(req.ip) ?? undefined,
        apiOriginBaseUrl: originHint,
      },
    );
  }

  @Post(':applicationId/start-review')
  @HttpCode(HttpStatus.OK)
  @RequireCountry()
  @RequirePermissions('registration:review:decide')
  @ApiOperation({ summary: 'Claim and move submitted registration to UNDER_REVIEW' })
  startReview(
    @Param('applicationId', ParseUUIDPipe) applicationId: string,
    @Req() req: SessionRequest,
  ): Promise<RegistrationApplicationItem> {
    return this.registrationsService.startReview(req.securityContext!, applicationId, {
      requestId: req.requestId,
      ipHash: this.cryptoTokenService.hashTelemetry(req.ip) ?? undefined,
    });
  }

  @Post(':applicationId/request-correction')
  @HttpCode(HttpStatus.OK)
  @RequireCountry()
  @RequirePermissions('registration:review:decide')
  @ApiOperation({
    summary: 'Request applicant corrections and return application to NEEDS_CORRECTION',
  })
  requestCorrection(
    @Param('applicationId', ParseUUIDPipe) applicationId: string,
    @Body() dto: RequestRegistrationCorrectionDto,
    @Req() req: SessionRequest,
  ): Promise<RegistrationApplicationItem> {
    const parsed = requestRegistrationCorrectionSchema.safeParse(dto);
    if (!parsed.success) {
      throw new BadRequestException({
        errorCode: ErrorCode.VALIDATION_FAILED,
        message: 'Invalid correction request payload',
        details: parsed.error.issues.map((i) => i.message),
      });
    }
    return this.registrationsService.requestCorrections(
      req.securityContext!,
      applicationId,
      parsed.data,
      {
        requestId: req.requestId,
        ipHash: this.cryptoTokenService.hashTelemetry(req.ip) ?? undefined,
      },
    );
  }

  @Post(':applicationId/approve')
  @HttpCode(HttpStatus.OK)
  @RequireCountry()
  @RequirePermissions('registration:review:decide')
  @ApiOperation({
    summary: 'Approve registration and atomically provision Membership & identifier',
  })
  approve(
    @Param('applicationId', ParseUUIDPipe) applicationId: string,
    @Body() dto: DecideRegistrationReviewDto,
    @Req() req: SessionRequest,
  ): Promise<RegistrationApplicationItem> {
    const parsed = decideRegistrationReviewSchema.safeParse(dto);
    if (!parsed.success) {
      throw new BadRequestException({
        errorCode: ErrorCode.VALIDATION_FAILED,
        message: 'Invalid approval payload',
        details: parsed.error.issues.map((i) => i.message),
      });
    }
    return this.registrationsService.approveApplication(
      req.securityContext!,
      applicationId,
      parsed.data,
      {
        requestId: req.requestId,
        ipHash: this.cryptoTokenService.hashTelemetry(req.ip) ?? undefined,
      },
    );
  }

  @Post(':applicationId/reject')
  @HttpCode(HttpStatus.OK)
  @RequireCountry()
  @RequirePermissions('registration:review:decide')
  @ApiOperation({ summary: 'Reject registration application with audit history' })
  reject(
    @Param('applicationId', ParseUUIDPipe) applicationId: string,
    @Body() dto: DecideRegistrationReviewDto,
    @Req() req: SessionRequest,
  ): Promise<RegistrationApplicationItem> {
    const parsed = decideRegistrationReviewSchema.safeParse(dto);
    if (!parsed.success) {
      throw new BadRequestException({
        errorCode: ErrorCode.VALIDATION_FAILED,
        message: 'Invalid rejection payload',
        details: parsed.error.issues.map((i) => i.message),
      });
    }
    return this.registrationsService.rejectApplication(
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
