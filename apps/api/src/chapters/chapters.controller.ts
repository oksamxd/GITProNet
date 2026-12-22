import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  Req,
} from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { type ChapterItem, type ChapterScopeItem, type PaginatedResult } from '@gitpronet/types';
import { ErrorCode } from '@gitpronet/shared';
import {
  createChapterSchema,
  setChapterScopesSchema,
  updateChapterSchema,
} from '@gitpronet/validation';
import { CryptoTokenService } from '../auth/crypto-token.service';
import { type SessionRequest } from '../auth/guards/auth-session.guard';
import { RequireCountry, RequirePermissions } from '../authorization/decorators/auth.decorators';
import {
  CreateChapterDto,
  ListChaptersQueryDto,
  SetChapterScopesDto,
  UpdateChapterDto,
} from './chapters.dto';
import { ChaptersService } from './chapters.service';

@ApiTags('Chapters')
@ApiCookieAuth('gitpronet_session')
@Controller({ path: 'chapters', version: '1' })
export class ChaptersController {
  constructor(
    private readonly chaptersService: ChaptersService,
    private readonly cryptoTokenService: CryptoTokenService,
  ) {}

  @Get()
  @RequireCountry()
  @RequirePermissions('chapter:read')
  @ApiOperation({ summary: 'List chapters within authorized country/locality scope' })
  listChapters(
    @Query() query: ListChaptersQueryDto,
    @Req() req: SessionRequest,
  ): Promise<PaginatedResult<ChapterItem>> {
    return this.chaptersService.listChapters(req.securityContext!, query);
  }

  @Post()
  @RequireCountry()
  @RequirePermissions('chapter:manage')
  @ApiOperation({ summary: 'Create a local chapter and optional initial location scopes' })
  createChapter(@Body() dto: CreateChapterDto, @Req() req: SessionRequest): Promise<ChapterItem> {
    const parsed = createChapterSchema.safeParse(dto);
    if (!parsed.success) {
      throw new BadRequestException({
        errorCode: ErrorCode.VALIDATION_FAILED,
        message: 'Invalid chapter payload',
        details: parsed.error.issues.map((i) => i.message),
      });
    }
    return this.chaptersService.createChapter(req.securityContext!, parsed.data, {
      requestId: req.requestId,
      ipHash: this.cryptoTokenService.hashTelemetry(req.ip) ?? undefined,
    });
  }

  @Get(':chapterId')
  @RequireCountry()
  @RequirePermissions('chapter:read')
  @ApiOperation({ summary: 'Get chapter details and location scopes' })
  getChapterById(
    @Param('chapterId', ParseUUIDPipe) chapterId: string,
    @Req() req: SessionRequest,
  ): Promise<ChapterItem> {
    return this.chaptersService.getChapterById(req.securityContext!, chapterId);
  }

  @Patch(':chapterId')
  @RequireCountry()
  @RequirePermissions('chapter:manage')
  @ApiOperation({ summary: 'Update chapter code, name, or active status' })
  updateChapter(
    @Param('chapterId', ParseUUIDPipe) chapterId: string,
    @Body() dto: UpdateChapterDto,
    @Req() req: SessionRequest,
  ): Promise<ChapterItem> {
    const parsed = updateChapterSchema.safeParse(dto);
    if (!parsed.success) {
      throw new BadRequestException({
        errorCode: ErrorCode.VALIDATION_FAILED,
        message: 'Invalid chapter update payload',
        details: parsed.error.issues.map((i) => i.message),
      });
    }
    return this.chaptersService.updateChapter(req.securityContext!, chapterId, parsed.data, {
      requestId: req.requestId,
      ipHash: this.cryptoTokenService.hashTelemetry(req.ip) ?? undefined,
    });
  }

  @Get(':chapterId/scopes')
  @RequireCountry()
  @RequirePermissions('chapter:read')
  @ApiOperation({ summary: 'List locations scoped to a chapter' })
  getChapterScopes(
    @Param('chapterId', ParseUUIDPipe) chapterId: string,
    @Req() req: SessionRequest,
  ): Promise<ChapterScopeItem[]> {
    return this.chaptersService.getChapterScopes(req.securityContext!, chapterId);
  }

  @Put(':chapterId/scopes')
  @RequireCountry()
  @RequirePermissions('chapter:manage')
  @ApiOperation({ summary: 'Replace locations scoped to a chapter' })
  setChapterScopes(
    @Param('chapterId', ParseUUIDPipe) chapterId: string,
    @Body() dto: SetChapterScopesDto,
    @Req() req: SessionRequest,
  ): Promise<ChapterScopeItem[]> {
    const parsed = setChapterScopesSchema.safeParse(dto);
    if (!parsed.success) {
      throw new BadRequestException({
        errorCode: ErrorCode.VALIDATION_FAILED,
        message: 'Invalid chapter scopes payload',
        details: parsed.error.issues.map((i) => i.message),
      });
    }
    return this.chaptersService.setChapterScopes(
      req.securityContext!,
      chapterId,
      parsed.data.locationIds,
      {
        requestId: req.requestId,
        ipHash: this.cryptoTokenService.hashTelemetry(req.ip) ?? undefined,
      },
    );
  }
}
