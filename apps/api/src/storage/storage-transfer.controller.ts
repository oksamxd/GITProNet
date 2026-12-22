import { createHash } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  HttpStatus,
  NotFoundException,
  Put,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { RegistrationDocumentScanStatus, RegistrationDocumentUploadStatus } from '@prisma/client';
import { type Request, type Response } from 'express';
import { ErrorCode } from '@gitpronet/shared';
import { Public } from '../authorization/decorators/auth.decorators';
import { loadApiEnv } from '../config/env.loader';
import { PrismaService } from '../prisma/prisma.service';
import { detectMimeTypeFromMagicBytes } from './object-storage.port';
import { ObjectStorageService } from './object-storage.service';

async function readRequestBuffer(req: Request, maxBytes: number): Promise<Buffer> {
  if (Buffer.isBuffer(req.body)) {
    if (req.body.length > maxBytes) {
      throw new BadRequestException({
        errorCode: ErrorCode.VALIDATION_FAILED,
        message: 'Uploaded payload exceeds maximum allowed size',
      });
    }
    return req.body;
  }

  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > maxBytes) {
      throw new BadRequestException({
        errorCode: ErrorCode.VALIDATION_FAILED,
        message: 'Uploaded payload exceeds maximum allowed size',
      });
    }
    chunks.push(buf);
  }
  return Buffer.concat(chunks);
}

@ApiTags('Storage')
@Controller({ path: 'storage', version: '1' })
export class StorageTransferController {
  constructor(
    private readonly storageService: ObjectStorageService,
    private readonly prisma: PrismaService,
  ) {}

  @Put('signed-upload')
  @Public()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Upload document bytes via HMAC-signed short-lived URL' })
  async uploadWithSignedToken(@Query('token') token: string, @Req() req: Request) {
    if (!token) {
      throw new BadRequestException({
        errorCode: ErrorCode.VALIDATION_FAILED,
        message: 'Signed upload token is required',
      });
    }

    const payload = this.storageService.verifyTransferToken(token, 'put');
    const env = loadApiEnv();
    const maxBytes = Math.min(
      payload.maxBytes ?? env.REGISTRATION_MAX_FILE_BYTES,
      env.REGISTRATION_MAX_FILE_BYTES,
    );
    const bytes = await readRequestBuffer(req, maxBytes);

    if (bytes.length === 0) {
      throw new BadRequestException({
        errorCode: ErrorCode.VALIDATION_FAILED,
        message: 'Uploaded file cannot be empty',
      });
    }

    const detected = detectMimeTypeFromMagicBytes(bytes);
    if (!detected) {
      throw new BadRequestException({
        errorCode: ErrorCode.VALIDATION_FAILED,
        message: 'Rejected file: signature does not match an allowed document type',
      });
    }
    if (payload.contentType && detected !== payload.contentType) {
      throw new BadRequestException({
        errorCode: ErrorCode.VALIDATION_FAILED,
        message: `Uploaded content signature '${detected}' does not match signed MIME type '${payload.contentType}'`,
      });
    }

    if (
      payload.scope === 'member_profile_photo' &&
      !['image/jpeg', 'image/png', 'image/webp'].includes(detected)
    ) {
      throw new BadRequestException({
        errorCode: ErrorCode.VALIDATION_FAILED,
        message: 'Profile photograph must have a verified JPEG, PNG, or WEBP signature',
      });
    }

    if (payload.documentId && payload.countryId) {
      await this.prisma.runInContext(
        {
          countryId: payload.countryId,
          personId: null,
          role: 'WORKER_SYSTEM',
          allowSensitiveInclusion: false,
          allowSystemAuditWrite: false,
        },
        async (tx) => {
          const targetRecord =
            payload.scope === 'member_profile_photo'
              ? await tx.memberProfilePhoto.findUnique({
                  where: { id: payload.documentId },
                  select: {
                    id: true,
                    countryId: true,
                    storageBucket: true,
                    storageKey: true,
                    uploadStatus: true,
                    uploadExpiresAt: true,
                  },
                })
              : await tx.registrationDocument.findUnique({
                  where: { id: payload.documentId },
                  select: {
                    id: true,
                    countryId: true,
                    storageBucket: true,
                    storageKey: true,
                    uploadStatus: true,
                    uploadExpiresAt: true,
                  },
                });
          if (
            !targetRecord ||
            targetRecord.countryId !== payload.countryId ||
            targetRecord.storageKey !== payload.key
          ) {
            throw new NotFoundException({
              errorCode: ErrorCode.NOT_FOUND,
              message: 'Target document record was not found',
            });
          }
          if (targetRecord.uploadStatus !== RegistrationDocumentUploadStatus.PENDING_UPLOAD) {
            throw new ConflictException({
              errorCode: ErrorCode.CONFLICT,
              message: 'Upload URL cannot overwrite a finalized or inactive document',
            });
          }
          if (targetRecord.uploadExpiresAt < new Date()) {
            throw new ForbiddenException({
              errorCode: ErrorCode.FORBIDDEN,
              message: 'Document upload window has expired',
            });
          }
        },
      );
    }

    await this.storageService.writeLocalObject(payload.bucket, payload.key, bytes);
    return { ok: true, sizeBytes: bytes.length };
  }

  @Get('signed-download')
  @Public()
  @ApiOperation({ summary: 'Download document bytes via HMAC-signed short-lived URL' })
  async downloadWithSignedToken(@Query('token') token: string, @Res() res: Response) {
    if (!token) {
      throw new BadRequestException({
        errorCode: ErrorCode.VALIDATION_FAILED,
        message: 'Signed download token is required',
      });
    }

    const payload = this.storageService.verifyTransferToken(token, 'get');
    if (!payload.documentId || !payload.countryId) {
      throw new ForbiddenException({
        errorCode: ErrorCode.FORBIDDEN,
        message: 'Signed download token is missing required document scope',
      });
    }

    const expectedSha256 = await this.prisma.runInContext(
      {
        countryId: payload.countryId,
        personId: null,
        role: 'WORKER_SYSTEM',
        allowSensitiveInclusion: false,
        allowSystemAuditWrite: false,
      },
      async (tx) => {
        const record =
          payload.scope === 'member_profile_photo'
            ? await tx.memberProfilePhoto.findUnique({
                where: { id: payload.documentId },
                select: {
                  id: true,
                  countryId: true,
                  storageBucket: true,
                  storageKey: true,
                  uploadStatus: true,
                  scanStatus: true,
                  sha256: true,
                  deletedAt: true,
                },
              })
            : await tx.registrationDocument.findUnique({
                where: { id: payload.documentId },
                select: {
                  id: true,
                  countryId: true,
                  storageBucket: true,
                  storageKey: true,
                  uploadStatus: true,
                  scanStatus: true,
                  sha256: true,
                  deletedAt: true,
                },
              });
        if (
          !record ||
          record.countryId !== payload.countryId ||
          record.storageBucket !== payload.bucket ||
          record.storageKey !== payload.key ||
          record.uploadStatus !== RegistrationDocumentUploadStatus.UPLOADED ||
          record.deletedAt !== null
        ) {
          throw new NotFoundException({
            errorCode: ErrorCode.NOT_FOUND,
            message: 'Document is unavailable for download',
          });
        }
        if (record.scanStatus !== RegistrationDocumentScanStatus.CLEAN) {
          throw new ForbiddenException({
            errorCode: ErrorCode.FORBIDDEN,
            message: `Document cannot be downloaded until malware inspection passes cleanly (current status: ${record.scanStatus})`,
          });
        }
        return record.sha256;
      },
    );

    const bytes = await this.storageService.readObjectBytes(payload.bucket, payload.key);
    const actualSha256 = createHash('sha256').update(bytes).digest('hex');
    if (expectedSha256 && actualSha256 !== expectedSha256.toLowerCase()) {
      throw new ForbiddenException({
        errorCode: ErrorCode.FORBIDDEN,
        message: 'Stored document integrity verification failed',
      });
    }
    const detected = detectMimeTypeFromMagicBytes(bytes) ?? 'application/octet-stream';
    if (
      payload.scope === 'member_profile_photo' &&
      !['image/jpeg', 'image/png', 'image/webp'].includes(detected)
    ) {
      throw new ForbiddenException({
        errorCode: ErrorCode.FORBIDDEN,
        message: 'Profile photograph signature verification failed',
      });
    }
    const fileName = payload.key.split('/').pop() ?? 'document';
    const disposition =
      payload.scope === 'member_profile_photo' &&
      ['image/jpeg', 'image/png', 'image/webp'].includes(detected)
        ? 'inline'
        : 'attachment';

    res.setHeader('Content-Type', detected);
    res.setHeader('Content-Length', String(bytes.length));
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader(
      'Content-Disposition',
      `${disposition}; filename="${fileName.replace(/"/g, '')}"`,
    );
    res.setHeader('Cache-Control', 'no-store');
    res.status(HttpStatus.OK).send(bytes);
  }
}
