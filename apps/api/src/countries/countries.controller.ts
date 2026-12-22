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
  type CountryConfigurationResponse,
  type CountryPolicyVersionItem,
  type CountrySummaryItem,
  type LocationTreeNode,
  type PaginatedResult,
  UserRole,
} from '@gitpronet/types';
import { ErrorCode } from '@gitpronet/shared';
import {
  createCountrySchema,
  createPolicyVersionSchema,
  updateCountryConfigurationSchema,
  updateCountrySchema,
} from '@gitpronet/validation';
import { CryptoTokenService } from '../auth/crypto-token.service';
import { type SessionRequest } from '../auth/guards/auth-session.guard';
import {
  RequireCountry,
  RequirePermissions,
  Roles,
} from '../authorization/decorators/auth.decorators';
import { LocationsService } from '../locations/locations.service';
import {
  CreateCountryDto,
  CreatePolicyVersionDto,
  ListCountriesQueryDto,
  UpdateCountryConfigurationDto,
  UpdateCountryDto,
} from './countries.dto';
import { CountriesService } from './countries.service';

@ApiTags('Countries')
@ApiCookieAuth('gitpronet_session')
@Controller({ path: 'countries', version: '1' })
export class CountriesController {
  constructor(
    private readonly countriesService: CountriesService,
    private readonly locationsService: LocationsService,
    private readonly cryptoTokenService: CryptoTokenService,
  ) {}

  @Get()
  @RequirePermissions('country:read')
  @ApiOperation({ summary: 'List authorized countries with search and pagination' })
  listCountries(
    @Query() query: ListCountriesQueryDto,
    @Req() req: SessionRequest,
  ): Promise<PaginatedResult<CountrySummaryItem>> {
    return this.countriesService.listCountries(req.securityContext!, query);
  }

  @Post()
  @Roles(UserRole.GLOBAL_ADMIN)
  @RequirePermissions('country:create')
  @ApiOperation({ summary: 'Create a new country (GLOBAL_ADMIN only)' })
  createCountry(
    @Body() dto: CreateCountryDto,
    @Req() req: SessionRequest,
  ): Promise<CountrySummaryItem> {
    const parsed = createCountrySchema.safeParse(dto);
    if (!parsed.success) {
      throw new BadRequestException({
        errorCode: ErrorCode.VALIDATION_FAILED,
        message: 'Invalid country payload',
        details: parsed.error.issues.map((i) => i.message),
      });
    }
    return this.countriesService.createCountry(req.securityContext!, parsed.data, {
      requestId: req.requestId,
      ipHash: this.cryptoTokenService.hashTelemetry(req.ip) ?? undefined,
    });
  }

  @Get(':countryId')
  @RequireCountry({ param: 'countryId' })
  @RequirePermissions('country:read')
  @ApiOperation({ summary: 'Get country details and domains' })
  getCountryById(
    @Param('countryId', ParseUUIDPipe) countryId: string,
    @Req() req: SessionRequest,
  ): Promise<CountrySummaryItem> {
    return this.countriesService.getCountryById(req.securityContext!, countryId);
  }

  @Patch(':countryId')
  @RequireCountry({ param: 'countryId' })
  @RequirePermissions('country:config:manage')
  @ApiOperation({ summary: 'Update country metadata (name, currency, timezone, languages)' })
  updateCountry(
    @Param('countryId', ParseUUIDPipe) countryId: string,
    @Body() dto: UpdateCountryDto,
    @Req() req: SessionRequest,
  ): Promise<CountrySummaryItem> {
    const parsed = updateCountrySchema.safeParse(dto);
    if (!parsed.success) {
      throw new BadRequestException({
        errorCode: ErrorCode.VALIDATION_FAILED,
        message: 'Invalid country update payload',
        details: parsed.error.issues.map((i) => i.message),
      });
    }
    return this.countriesService.updateCountry(req.securityContext!, countryId, parsed.data, {
      requestId: req.requestId,
      ipHash: this.cryptoTokenService.hashTelemetry(req.ip) ?? undefined,
    });
  }

  @Post(':countryId/activate')
  @HttpCode(HttpStatus.OK)
  @Roles(UserRole.GLOBAL_ADMIN)
  @RequireCountry({ param: 'countryId' })
  @RequirePermissions('country:lifecycle:manage')
  @ApiOperation({ summary: 'Activate a planned or inactive country (GLOBAL_ADMIN only)' })
  activateCountry(
    @Param('countryId', ParseUUIDPipe) countryId: string,
    @Req() req: SessionRequest,
  ): Promise<CountrySummaryItem> {
    return this.countriesService.activateCountry(req.securityContext!, countryId, {
      requestId: req.requestId,
      ipHash: this.cryptoTokenService.hashTelemetry(req.ip) ?? undefined,
    });
  }

  @Post(':countryId/deactivate')
  @HttpCode(HttpStatus.OK)
  @Roles(UserRole.GLOBAL_ADMIN)
  @RequireCountry({ param: 'countryId' })
  @RequirePermissions('country:lifecycle:manage')
  @ApiOperation({ summary: 'Deactivate a country after checking dependencies (GLOBAL_ADMIN only)' })
  deactivateCountry(
    @Param('countryId', ParseUUIDPipe) countryId: string,
    @Req() req: SessionRequest,
  ): Promise<CountrySummaryItem> {
    return this.countriesService.deactivateCountry(req.securityContext!, countryId, {
      requestId: req.requestId,
      ipHash: this.cryptoTokenService.hashTelemetry(req.ip) ?? undefined,
    });
  }

  @Get(':countryId/configuration')
  @RequireCountry({ param: 'countryId' })
  @RequirePermissions('country:read')
  @ApiOperation({ summary: 'Get current and historical country configuration versions' })
  getConfiguration(
    @Param('countryId', ParseUUIDPipe) countryId: string,
    @Req() req: SessionRequest,
  ): Promise<CountryConfigurationResponse> {
    return this.countriesService.getConfiguration(req.securityContext!, countryId);
  }

  @Patch(':countryId/configuration')
  @RequireCountry({ param: 'countryId' })
  @RequirePermissions('country:config:manage')
  @ApiOperation({ summary: 'Publish a new versioned country configuration and domain updates' })
  updateConfiguration(
    @Param('countryId', ParseUUIDPipe) countryId: string,
    @Body() dto: UpdateCountryConfigurationDto,
    @Req() req: SessionRequest,
  ): Promise<CountryConfigurationResponse> {
    const parsed = updateCountryConfigurationSchema.safeParse(dto);
    if (!parsed.success) {
      throw new BadRequestException({
        errorCode: ErrorCode.VALIDATION_FAILED,
        message: 'Invalid country configuration payload',
        details: parsed.error.issues.map((i) => i.message),
      });
    }
    return this.countriesService.updateConfiguration(req.securityContext!, countryId, parsed.data, {
      requestId: req.requestId,
      ipHash: this.cryptoTokenService.hashTelemetry(req.ip) ?? undefined,
    });
  }

  @Get(':countryId/policies')
  @RequireCountry({ param: 'countryId' })
  @RequirePermissions('country:read')
  @ApiOperation({ summary: 'List policy versions for a country' })
  listPolicies(
    @Param('countryId', ParseUUIDPipe) countryId: string,
    @Req() req: SessionRequest,
  ): Promise<CountryPolicyVersionItem[]> {
    return this.countriesService.listPolicies(req.securityContext!, countryId);
  }

  @Post(':countryId/policies')
  @RequireCountry({ param: 'countryId' })
  @RequirePermissions('country:config:manage')
  @ApiOperation({ summary: 'Create a new policy version for a country' })
  createPolicyVersion(
    @Param('countryId', ParseUUIDPipe) countryId: string,
    @Body() dto: CreatePolicyVersionDto,
    @Req() req: SessionRequest,
  ): Promise<CountryPolicyVersionItem> {
    const parsed = createPolicyVersionSchema.safeParse(dto);
    if (!parsed.success) {
      throw new BadRequestException({
        errorCode: ErrorCode.VALIDATION_FAILED,
        message: 'Invalid policy version payload',
        details: parsed.error.issues.map((i) => i.message),
      });
    }
    return this.countriesService.createPolicyVersion(req.securityContext!, countryId, parsed.data, {
      requestId: req.requestId,
      ipHash: this.cryptoTokenService.hashTelemetry(req.ip) ?? undefined,
    });
  }

  @Get(':countryId/locations/tree')
  @RequireCountry({ param: 'countryId' })
  @RequirePermissions('location:read')
  @ApiOperation({ summary: 'Get hierarchical location tree for a country' })
  getLocationTree(
    @Param('countryId', ParseUUIDPipe) countryId: string,
    @Req() req: SessionRequest,
  ): Promise<LocationTreeNode[]> {
    return this.locationsService.getLocationTree(req.securityContext!, countryId);
  }
}
