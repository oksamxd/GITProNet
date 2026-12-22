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
import { type LocationItem, type PaginatedResult } from '@gitpronet/types';
import { ErrorCode } from '@gitpronet/shared';
import {
  createLocationSchema,
  moveLocationSchema,
  updateLocationSchema,
} from '@gitpronet/validation';
import { CryptoTokenService } from '../auth/crypto-token.service';
import { type SessionRequest } from '../auth/guards/auth-session.guard';
import {
  RequireCountry,
  RequireLocality,
  RequirePermissions,
} from '../authorization/decorators/auth.decorators';
import {
  CreateLocationDto,
  ListLocationsQueryDto,
  MoveLocationDto,
  UpdateLocationDto,
} from './locations.dto';
import { LocationsService } from './locations.service';

@ApiTags('Locations')
@ApiCookieAuth('gitpronet_session')
@Controller({ path: 'locations', version: '1' })
export class LocationsController {
  constructor(
    private readonly locationsService: LocationsService,
    private readonly cryptoTokenService: CryptoTokenService,
  ) {}

  @Get()
  @RequireCountry()
  @RequirePermissions('location:read')
  @ApiOperation({ summary: 'List geographic locations within authorized country/locality scope' })
  listLocations(
    @Query() query: ListLocationsQueryDto,
    @Req() req: SessionRequest,
  ): Promise<PaginatedResult<LocationItem>> {
    return this.locationsService.listLocations(req.securityContext!, query);
  }

  @Post()
  @RequireCountry()
  @RequirePermissions('location:manage')
  @ApiOperation({ summary: 'Create a geographic location in the authorized country' })
  createLocation(
    @Body() dto: CreateLocationDto,
    @Req() req: SessionRequest,
  ): Promise<LocationItem> {
    const parsed = createLocationSchema.safeParse(dto);
    if (!parsed.success) {
      throw new BadRequestException({
        errorCode: ErrorCode.VALIDATION_FAILED,
        message: 'Invalid location payload',
        details: parsed.error.issues.map((i) => i.message),
      });
    }
    return this.locationsService.createLocation(req.securityContext!, parsed.data, {
      requestId: req.requestId,
      ipHash: this.cryptoTokenService.hashTelemetry(req.ip) ?? undefined,
    });
  }

  @Get(':locationId')
  @RequireCountry()
  @RequireLocality('locationId')
  @RequirePermissions('location:read')
  @ApiOperation({ summary: 'Get geographic location details' })
  getLocationById(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Req() req: SessionRequest,
  ): Promise<LocationItem> {
    return this.locationsService.getLocationById(req.securityContext!, locationId);
  }

  @Patch(':locationId')
  @RequireCountry()
  @RequireLocality('locationId')
  @RequirePermissions('location:manage')
  @ApiOperation({ summary: 'Update geographic location metadata or active status' })
  updateLocation(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Body() dto: UpdateLocationDto,
    @Req() req: SessionRequest,
  ): Promise<LocationItem> {
    const parsed = updateLocationSchema.safeParse(dto);
    if (!parsed.success) {
      throw new BadRequestException({
        errorCode: ErrorCode.VALIDATION_FAILED,
        message: 'Invalid location update payload',
        details: parsed.error.issues.map((i) => i.message),
      });
    }
    return this.locationsService.updateLocation(req.securityContext!, locationId, parsed.data, {
      requestId: req.requestId,
      ipHash: this.cryptoTokenService.hashTelemetry(req.ip) ?? undefined,
    });
  }

  @Get(':locationId/children')
  @RequireCountry()
  @RequireLocality('locationId')
  @RequirePermissions('location:read')
  @ApiOperation({ summary: 'List direct child locations' })
  getChildren(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Req() req: SessionRequest,
  ): Promise<LocationItem[]> {
    return this.locationsService.getChildren(req.securityContext!, locationId);
  }

  @Get(':locationId/descendants')
  @RequireCountry()
  @RequireLocality('locationId')
  @RequirePermissions('location:read')
  @ApiOperation({ summary: 'List all descendant locations via LocationClosure' })
  getDescendants(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Req() req: SessionRequest,
  ): Promise<LocationItem[]> {
    return this.locationsService.getDescendants(req.securityContext!, locationId);
  }

  @Post(':locationId/move')
  @HttpCode(HttpStatus.OK)
  @RequireCountry()
  @RequireLocality('locationId')
  @RequirePermissions('location:manage')
  @ApiOperation({ summary: 'Move a location subtree to a new parent atomically' })
  moveLocation(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Body() dto: MoveLocationDto,
    @Req() req: SessionRequest,
  ): Promise<LocationItem> {
    const parsed = moveLocationSchema.safeParse(dto);
    if (!parsed.success) {
      throw new BadRequestException({
        errorCode: ErrorCode.VALIDATION_FAILED,
        message: 'Invalid location move payload',
        details: parsed.error.issues.map((i) => i.message),
      });
    }
    return this.locationsService.moveLocation(
      req.securityContext!,
      locationId,
      parsed.data.newParentId,
      {
        requestId: req.requestId,
        ipHash: this.cryptoTokenService.hashTelemetry(req.ip) ?? undefined,
      },
    );
  }
}
