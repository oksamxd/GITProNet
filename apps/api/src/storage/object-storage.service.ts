import * as crypto from 'crypto';
import * as fs from 'fs/promises';
import * as os from 'os';
import * as path from 'path';
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ErrorCode } from '@gitpronet/shared';
import { loadApiEnv } from '../config/env.loader';
import {
  ALLOWED_REGISTRATION_DOCUMENT_MIMES,
  detectMimeTypeFromMagicBytes,
  type PresignedDownloadResult,
  type PresignedUploadResult,
  type StoredObjectMetadata,
  sha256Hex,
} from './object-storage.port';

export type StorageTransferScope = 'registration_document' | 'member_profile_photo';

export interface SignedTransferTokenPayload {
  op: 'put' | 'get';
  scope?: StorageTransferScope;
  bucket: string;
  key: string;
  documentId?: string;
  countryId?: string;
  maxBytes?: number;
  contentType?: string;
  exp: number;
}

@Injectable()
export class ObjectStorageService {
  private getLocalRootDir(): string {
    const env = loadApiEnv();
    return env.STORAGE_LOCAL_DIR ?? path.join(os.tmpdir(), 'gitpronet-private-storage');
  }

  private resolveSafeLocalPath(bucket: string, storageKey: string): string {
    const root = path.resolve(this.getLocalRootDir());
    const cleanBucket = bucket.replace(/[^a-zA-Z0-9._-]/g, '_');
    const segments = storageKey.split('/').filter((s) => s.length > 0 && s !== '.' && s !== '..');
    const full = path.resolve(root, cleanBucket, ...segments);
    if (!full.startsWith(root + path.sep)) {
      throw new ForbiddenException({
        errorCode: ErrorCode.FORBIDDEN,
        message: 'Invalid storage object key',
      });
    }
    return full;
  }

  signTransferToken(payload: SignedTransferTokenPayload): string {
    const env = loadApiEnv();
    const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
    const sig = crypto
      .createHmac('sha256', env.STORAGE_SIGNED_URL_SECRET)
      .update(body)
      .digest('base64url');
    return `${body}.${sig}`;
  }

  verifyTransferToken(token: string, expectedOp: 'put' | 'get'): SignedTransferTokenPayload {
    const env = loadApiEnv();
    const parts = token.split('.');
    if (parts.length !== 2 || !parts[0] || !parts[1]) {
      throw new ForbiddenException({
        errorCode: ErrorCode.FORBIDDEN,
        message: 'Invalid signed storage token',
      });
    }
    const [body, sig] = parts;
    const expectedSig = crypto
      .createHmac('sha256', env.STORAGE_SIGNED_URL_SECRET)
      .update(body)
      .digest('base64url');

    const sigBuf = Buffer.from(sig, 'utf8');
    const expectedBuf = Buffer.from(expectedSig, 'utf8');
    if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
      throw new ForbiddenException({
        errorCode: ErrorCode.FORBIDDEN,
        message: 'Invalid signed storage signature',
      });
    }

    let parsed: SignedTransferTokenPayload;
    try {
      parsed = JSON.parse(
        Buffer.from(body, 'base64url').toString('utf8'),
      ) as SignedTransferTokenPayload;
    } catch {
      throw new ForbiddenException({
        errorCode: ErrorCode.FORBIDDEN,
        message: 'Invalid signed storage token payload',
      });
    }
    if (
      !parsed ||
      typeof parsed.op !== 'string' ||
      typeof parsed.bucket !== 'string' ||
      typeof parsed.key !== 'string' ||
      typeof parsed.exp !== 'number' ||
      parsed.op !== expectedOp ||
      parsed.exp < Math.floor(Date.now() / 1000)
    ) {
      throw new ForbiddenException({
        errorCode: ErrorCode.FORBIDDEN,
        message: 'Signed storage URL has expired or does not match operation',
      });
    }
    return parsed;
  }

  private signAwsV4PresignedUrl(params: {
    method: 'PUT' | 'GET' | 'DELETE';
    bucket: string;
    key: string;
    expiresSeconds: number;
    contentType?: string;
  }): string {
    const env = loadApiEnv();
    if (!env.STORAGE_ACCESS_KEY_ID || !env.STORAGE_SECRET_ACCESS_KEY) {
      throw new Error('S3 storage credentials are not configured');
    }
    const region = env.STORAGE_REGION;
    const baseEndpoint = env.STORAGE_ENDPOINT ?? `https://s3.${region}.amazonaws.com`;
    const url = new URL(baseEndpoint);
    const objectPath = `${url.pathname.replace(/\/$/, '')}/${params.bucket}/${params.key
      .split('/')
      .map(encodeURIComponent)
      .join('/')}`;
    const host = url.host;

    const now = new Date();
    const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
    const dateStamp = amzDate.slice(0, 8);
    const credentialScope = `${dateStamp}/${region}/s3/aws4_request`;

    const queryParams = new URLSearchParams({
      'X-Amz-Algorithm': 'AWS4-HMAC-SHA256',
      'X-Amz-Credential': `${env.STORAGE_ACCESS_KEY_ID}/${credentialScope}`,
      'X-Amz-Date': amzDate,
      'X-Amz-Expires': String(params.expiresSeconds),
      'X-Amz-SignedHeaders': 'host',
    });

    const canonicalQuery = Array.from(queryParams.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
      .join('&');

    const canonicalHeaders = `host:${host}\n`;
    const canonicalRequest = [
      params.method,
      objectPath,
      canonicalQuery,
      canonicalHeaders,
      'host',
      'UNSIGNED-PAYLOAD',
    ].join('\n');

    const stringToSign = [
      'AWS4-HMAC-SHA256',
      amzDate,
      credentialScope,
      crypto.createHash('sha256').update(canonicalRequest).digest('hex'),
    ].join('\n');

    const hmac = (key: Buffer | string, msg: string) =>
      crypto.createHmac('sha256', key).update(msg).digest();
    const kDate = hmac(`AWS4${env.STORAGE_SECRET_ACCESS_KEY}`, dateStamp);
    const kRegion = hmac(kDate, region);
    const kService = hmac(kRegion, 's3');
    const kSigning = hmac(kService, 'aws4_request');
    const signature = crypto.createHmac('sha256', kSigning).update(stringToSign).digest('hex');

    return `${url.origin}${objectPath}?${canonicalQuery}&X-Amz-Signature=${signature}`;
  }

  getProviderAndBucket(): { provider: 'local' | 's3'; bucket: string } {
    const env = loadApiEnv();
    return { provider: env.STORAGE_PROVIDER, bucket: env.STORAGE_BUCKET };
  }

  createPresignedUpload(params: {
    bucket: string;
    key: string;
    scope?: StorageTransferScope;
    documentId?: string;
    countryId?: string;
    contentType: string;
    maxBytes: number;
    apiOriginBaseUrl?: string;
    ttlSeconds?: number;
  }): PresignedUploadResult {
    const env = loadApiEnv();
    const ttlSeconds = params.ttlSeconds ?? 300;
    const expiresAt = new Date(Date.now() + ttlSeconds * 1000);

    if (env.STORAGE_PROVIDER === 's3') {
      const uploadUrl = this.signAwsV4PresignedUrl({
        method: 'PUT',
        bucket: params.bucket,
        key: params.key,
        expiresSeconds: ttlSeconds,
        contentType: params.contentType,
      });
      return {
        uploadUrl,
        requiredHeaders: { 'Content-Type': params.contentType },
        expiresAt,
      };
    }

    const token = this.signTransferToken({
      op: 'put',
      ...(params.scope ? { scope: params.scope } : {}),
      bucket: params.bucket,
      key: params.key,
      ...(params.documentId ? { documentId: params.documentId } : {}),
      ...(params.countryId ? { countryId: params.countryId } : {}),
      maxBytes: params.maxBytes,
      contentType: params.contentType,
      exp: Math.floor(expiresAt.getTime() / 1000),
    });

    const base = params.apiOriginBaseUrl ?? '';
    return {
      uploadUrl: `${base}/api/v1/storage/signed-upload?token=${encodeURIComponent(token)}`,
      requiredHeaders: { 'Content-Type': params.contentType },
      expiresAt,
    };
  }

  createPresignedDownload(params: {
    bucket: string;
    key: string;
    scope?: StorageTransferScope;
    documentId: string;
    countryId: string;
    apiOriginBaseUrl?: string;
    ttlSeconds?: number;
  }): PresignedDownloadResult {
    const ttlSeconds = params.ttlSeconds ?? 120;
    const expiresAt = new Date(Date.now() + ttlSeconds * 1000);

    // Always issue HMAC-gated API transfer tokens for both local and S3 backends so
    // consumption re-validates live PostgreSQL scanStatus === CLEAN and uploadStatus === UPLOADED.
    const token = this.signTransferToken({
      op: 'get',
      ...(params.scope ? { scope: params.scope } : {}),
      bucket: params.bucket,
      key: params.key,
      documentId: params.documentId,
      countryId: params.countryId,
      exp: Math.floor(expiresAt.getTime() / 1000),
    });
    const base = params.apiOriginBaseUrl ?? '';
    return {
      downloadUrl: `${base}/api/v1/storage/signed-download?token=${encodeURIComponent(token)}`,
      expiresAt,
    };
  }

  async writeLocalObject(bucket: string, storageKey: string, bytes: Buffer): Promise<void> {
    const filePath = this.resolveSafeLocalPath(bucket, storageKey);
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    await fs.writeFile(filePath, bytes);
  }

  async readObjectBytes(bucket: string, storageKey: string): Promise<Buffer> {
    const env = loadApiEnv();
    if (env.STORAGE_PROVIDER === 's3') {
      const signed = this.signAwsV4PresignedUrl({
        method: 'GET',
        bucket,
        key: storageKey,
        expiresSeconds: 120,
      });
      const res = await fetch(signed);
      if (!res.ok) {
        throw new NotFoundException({
          errorCode: ErrorCode.NOT_FOUND,
          message: 'Uploaded object could not be retrieved from storage',
        });
      }
      return Buffer.from(await res.arrayBuffer());
    }

    const filePath = this.resolveSafeLocalPath(bucket, storageKey);
    try {
      return await fs.readFile(filePath);
    } catch {
      throw new NotFoundException({
        errorCode: ErrorCode.NOT_FOUND,
        message: 'Uploaded document payload was not found in private storage',
      });
    }
  }

  async deleteObject(bucket: string, storageKey: string): Promise<void> {
    const env = loadApiEnv();
    if (env.STORAGE_PROVIDER === 's3') {
      const signed = this.signAwsV4PresignedUrl({
        method: 'DELETE',
        bucket,
        key: storageKey,
        expiresSeconds: 120,
      });
      const res = await fetch(signed, { method: 'DELETE' });
      if (!res.ok && res.status !== 404) {
        throw new Error(`S3 object deletion failed with status ${res.status}`);
      }
      return;
    }
    const filePath = this.resolveSafeLocalPath(bucket, storageKey);
    await fs.unlink(filePath).catch((err: NodeJS.ErrnoException) => {
      if (err.code !== 'ENOENT') {
        throw err;
      }
    });
  }

  async inspectAndVerifyUploadedObject(params: {
    bucket: string;
    storageKey: string;
    fileExtension: string;
    maxBytes: number;
    expectedSha256?: string;
    allowedMimeTypes?: readonly string[];
  }): Promise<StoredObjectMetadata> {
    const bytes = await this.readObjectBytes(params.bucket, params.storageKey);
    if (bytes.length === 0 || bytes.length > params.maxBytes) {
      throw new BadRequestException({
        errorCode: ErrorCode.VALIDATION_FAILED,
        message: `Uploaded file size (${bytes.length} bytes) violates configured limit (1..${params.maxBytes} bytes)`,
      });
    }

    const actualSha256 = sha256Hex(bytes);
    if (
      params.expectedSha256 &&
      actualSha256.toLowerCase() !== params.expectedSha256.trim().toLowerCase()
    ) {
      throw new BadRequestException({
        errorCode: ErrorCode.VALIDATION_FAILED,
        message: 'Uploaded document checksum mismatch against finalized SHA-256 digest',
      });
    }

    const detectedMime = detectMimeTypeFromMagicBytes(bytes);
    if (!detectedMime) {
      throw new BadRequestException({
        errorCode: ErrorCode.VALIDATION_FAILED,
        message: 'Uploaded file header does not match a permitted PDF/JPEG/PNG/WEBP signature',
      });
    }

    if (params.allowedMimeTypes && !params.allowedMimeTypes.includes(detectedMime)) {
      throw new BadRequestException({
        errorCode: ErrorCode.VALIDATION_FAILED,
        message: `Uploaded file signature '${detectedMime}' is not permitted for this upload target`,
      });
    }

    const allowedExtensions = ALLOWED_REGISTRATION_DOCUMENT_MIMES.get(detectedMime) ?? [];
    if (!allowedExtensions.includes(params.fileExtension.toLowerCase())) {
      throw new BadRequestException({
        errorCode: ErrorCode.VALIDATION_FAILED,
        message: `File extension '${params.fileExtension}' does not match verified content signature '${detectedMime}'`,
      });
    }

    return {
      sizeBytes: bytes.length,
      sha256: actualSha256,
      detectedMimeType: detectedMime,
    };
  }
}
