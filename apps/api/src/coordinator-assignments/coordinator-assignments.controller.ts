import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  type CoordinatorAssignmentItem,
  type CoordinatorPersonSummary,
  type PaginatedResult,
} from '@gitpronet/types';
import { ErrorCode } from '@gitpronet/shared';
import {
  createCoordinatorAssignmentSchema,
  revokeCoordinatorAssignmentSchema,
  updateCoordinatorAssignmentSchema,
} from '@gitpronet/validation';
import { CryptoTokenService } from '../auth/crypto-token.service';
import { type SessionRequest } from '../auth/guards/auth-session.guard';
import { RequireCountry, RequirePermissions } from '../authorization/decorators/auth.decorators';
import {
  CreateCoordinatorAssignmentDto,
  ListCoordinatorAssignmentsQueryDto,
  RevokeCoordinatorAssignmentDto,
  UpdateCoordinatorAssignmentDto,
} from './coordinator-assignments.dto';
import { CoordinatorAssignmentsService } from './coordinator-assignments.service';

@ApiTags('Coordinator Assignments')
@ApiCookieAuth('gitpronet_session')
@Controller({ path: 'coordinator-assignments', version: '1' })
export class CoordinatorAssignmentsController {
  constructor(
    private readonly assignmentsService: CoordinatorAssignmentsService,
    private readonly cryptoTokenService: CryptoTokenService,
  ) {}

  @Get('candidates')
  @RequireCountry()
  @RequirePermissions('coordinator:manage')
  @ApiOperation({ summary: 'Search active Person records eligible for coordinator assignment' })
  findCandidates(@Query('search') search?: string): Promise<CoordinatorPersonSummary[]> {
    return this.assignmentsService.findCandidatePersons(search);
  }

  @Get()
  @RequireCountry()
  @RequirePermissions('coordinator:read')
  @ApiOperation({
    summary: 'List coordinator assignments filtered by person, location, chapter, or status',
  })
  listAssignments(
    @Query() query: ListCoordinatorAssignmentsQueryDto,
    @Req() req: SessionRequest,
  ): Promise<PaginatedResult<CoordinatorAssignmentItem>> {
    return this.assignmentsService.listAssignments(req.securityContext!, query);
  }

  @Post()
  @RequireCountry()
  @RequirePermissions('coordinator:manage')
  @ApiOperation({ summary: 'Create a coordinator assignment for a Person and locality/chapter' })
  createAssignment(
    @Body() dto: CreateCoordinatorAssignmentDto,
    @Req() req: SessionRequest,
  ): Promise<CoordinatorAssignmentItem> {
    const parsed = createCoordinatorAssignmentSchema.safeParse(dto);
    if (!parsed.success) {
      throw new BadRequestException({
        errorCode: ErrorCode.VALIDATION_FAILED,
        message: 'Invalid coordinator assignment payload',
        details: parsed.error.issues.map((i) => i.message),
      });
    }
    return this.assignmentsService.createAssignment(req.securityContext!, parsed.data, {
      requestId: req.requestId,
      ipHash: this.cryptoTokenService.hashTelemetry(req.ip) ?? undefined,
    });
  }

  @Get(':assignmentId')
  @RequireCountry()
  @RequirePermissions('coordinator:read')
  @ApiOperation({ summary: 'Get coordinator assignment details' })
  getAssignmentById(
    @Param('assignmentId', ParseUUIDPipe) assignmentId: string,
    @Req() req: SessionRequest,
  ): Promise<CoordinatorAssignmentItem> {
    return this.assignmentsService.getAssignmentById(req.securityContext!, assignmentId);
  }

  @Patch(':assignmentId')
  @RequireCountry()
  @RequirePermissions('coordinator:manage')
  @ApiOperation({ summary: 'Update coordinator assignment scope, status, or dates' })
  updateAssignment(
    @Param('assignmentId', ParseUUIDPipe) assignmentId: string,
    @Body() dto: UpdateCoordinatorAssignmentDto,
    @Req() req: SessionRequest,
  ): Promise<CoordinatorAssignmentItem> {
    const parsed = updateCoordinatorAssignmentSchema.safeParse(dto);
    if (!parsed.success) {
      throw new BadRequestException({
        errorCode: ErrorCode.VALIDATION_FAILED,
        message: 'Invalid coordinator assignment update payload',
        details: parsed.error.issues.map((i) => i.message),
      });
    }
    return this.assignmentsService.updateAssignment(
      req.securityContext!,
      assignmentId,
      parsed.data,
      {
        requestId: req.requestId,
        ipHash: this.cryptoTokenService.hashTelemetry(req.ip) ?? undefined,
      },
    );
  }

  @Post(':assignmentId/revoke')
  @HttpCode(HttpStatus.OK)
  @RequireCountry()
  @RequirePermissions('coordinator:manage')
  @ApiOperation({ summary: 'Revoke, suspend, or transfer a coordinator assignment' })
  revokeAssignment(
    @Param('assignmentId', ParseUUIDPipe) assignmentId: string,
    @Body() dto: RevokeCoordinatorAssignmentDto,
    @Req() req: SessionRequest,
  ): Promise<CoordinatorAssignmentItem> {
    const parsed = revokeCoordinatorAssignmentSchema.safeParse(dto);
    if (!parsed.success) {
      throw new BadRequestException({
        errorCode: ErrorCode.VALIDATION_FAILED,
        message: 'Invalid revocation payload',
        details: parsed.error.issues.map((i) => i.message),
      });
    }
    return this.assignmentsService.revokeAssignment(
      req.securityContext!,
      assignmentId,
      parsed.data,
      {
        requestId: req.requestId,
        ipHash: this.cryptoTokenService.hashTelemetry(req.ip) ?? undefined,
      },
    );
  }
}
