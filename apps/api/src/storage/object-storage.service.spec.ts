import * as crypto from 'crypto';
import * as fs from 'fs/promises';
import * as os from 'os';
import * as path from 'path';
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { resetApiEnvCache } from '../config/env.loader';
import { detectMimeTypeFromMagicBytes, sha256Hex } from './object-storage.port';
import { ObjectStorageService } from './object-storage.service';

describe('ObjectStorageService & Magic-Byte Inspection', () => {
  let tmpStorageDir: string;
  let service: ObjectStorageService;

  beforeAll(async () => {
    tmpStorageDir = await fs.mkdtemp(path.join(os.tmpdir(), 'gitpronet-storage-spec-'));
    process.env.DATABASE_URL = 'postgresql://gitpronet_app:test@127.0.0.1:5432/gitpronet_test';
    process.env.SESSION_SECRET = '0123456789abcdef0123456789abcdef';
    process.env.STORAGE_PROVIDER = 'local';
    process.env.STORAGE_LOCAL_DIR = tmpStorageDir;
    process.env.STORAGE_BUCKET = 'gitpronet-unit-docs';
    process.env.STORAGE_SIGNED_URL_SECRET = 'unit-test-signed-url-secret-value-1234';
    resetApiEnvCache();
    service = new ObjectStorageService();
  });

  afterAll(async () => {
    await fs.rm(tmpStorageDir, { recursive: true, force: true });
    resetApiEnvCache();
  });

  it('detects magic bytes for PDF, JPEG, PNG, WEBP and rejects disguised payloads', () => {
    expect(detectMimeTypeFromMagicBytes(Buffer.from('%PDF-1.7\n...'))).toBe('application/pdf');
    expect(detectMimeTypeFromMagicBytes(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00]))).toBe(
      'image/jpeg',
    );
    expect(
      detectMimeTypeFromMagicBytes(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
    ).toBe('image/png');
    expect(detectMimeTypeFromMagicBytes(Buffer.from('RIFF\x00\x00\x00\x00WEBP'))).toBe(
      'image/webp',
    );
    expect(detectMimeTypeFromMagicBytes(Buffer.from('#!/bin/sh\nrm -rf /'))).toBeNull();
  });

  it('rejects tampered or expired signed transfer tokens', () => {
    const validToken = service.signTransferToken({
      op: 'put',
      bucket: 'gitpronet-unit-docs',
      key: 'test/a.pdf',
      maxBytes: 1024,
      exp: Math.floor(Date.now() / 1000) + 60,
    });
    expect(service.verifyTransferToken(validToken, 'put').key).toBe('test/a.pdf');

    // Wrong operation rejected
    expect(() => service.verifyTransferToken(validToken, 'get')).toThrow(ForbiddenException);

    // Tampered signature rejected
    const [body] = validToken.split('.');
    expect(() => service.verifyTransferToken(`${body}.tamperedSig`, 'put')).toThrow(
      ForbiddenException,
    );

    // Expired token rejected
    const expired = service.signTransferToken({
      op: 'get',
      bucket: 'gitpronet-unit-docs',
      key: 'test/a.pdf',
      exp: Math.floor(Date.now() / 1000) - 5,
    });
    expect(() => service.verifyTransferToken(expired, 'get')).toThrow(ForbiddenException);
  });

  it('verifies uploaded local PDF bytes, SHA-256, and rejects extension forgery or size overflow', async () => {
    const pdfPayload = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n%%EOF\n');
    const sha256 = sha256Hex(pdfPayload);
    await service.writeLocalObject('gitpronet-unit-docs', 'app1/doc1.pdf', pdfPayload);

    const verified = await service.inspectAndVerifyUploadedObject({
      bucket: 'gitpronet-unit-docs',
      storageKey: 'app1/doc1.pdf',
      fileExtension: '.pdf',
      maxBytes: 1024,
      expectedSha256: sha256,
    });
    expect(verified.detectedMimeType).toBe('application/pdf');
    expect(verified.sha256).toBe(sha256);

    // Mismatched checksum rejected
    await expect(
      service.inspectAndVerifyUploadedObject({
        bucket: 'gitpronet-unit-docs',
        storageKey: 'app1/doc1.pdf',
        fileExtension: '.pdf',
        maxBytes: 1024,
        expectedSha256: crypto.createHash('sha256').update('other').digest('hex'),
      }),
    ).rejects.toThrow(BadRequestException);

    // Disguised extension rejected (.png claiming PDF header)
    await expect(
      service.inspectAndVerifyUploadedObject({
        bucket: 'gitpronet-unit-docs',
        storageKey: 'app1/doc1.pdf',
        fileExtension: '.png',
        maxBytes: 1024,
      }),
    ).rejects.toThrow(BadRequestException);

    // Exceeded maxBytes rejected
    await expect(
      service.inspectAndVerifyUploadedObject({
        bucket: 'gitpronet-unit-docs',
        storageKey: 'app1/doc1.pdf',
        fileExtension: '.pdf',
        maxBytes: 10,
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('issues backend-gated signed-download URLs and executes AWSv4 DELETE in S3 mode', async () => {
    process.env.STORAGE_PROVIDER = 's3';
    process.env.STORAGE_ENDPOINT = 'https://s3.example.test';
    process.env.STORAGE_REGION = 'ap-south-1';
    process.env.STORAGE_ACCESS_KEY_ID = 'AKIAEXAMPLE';
    process.env.STORAGE_SECRET_ACCESS_KEY = 'secret-example-key';
    resetApiEnvCache();
    const s3Service = new ObjectStorageService();

    const signed = await s3Service.createPresignedDownload({
      bucket: 'gitpronet-unit-docs',
      key: 'app1/doc1.pdf',
      documentId: '11111111-1111-4111-8111-111111111111',
      countryId: '22222222-2222-4222-8222-222222222222',
      apiOriginBaseUrl: 'https://api.gitpronet.test',
    });
    expect(signed.downloadUrl).toContain(
      'https://api.gitpronet.test/api/v1/storage/signed-download?token=',
    );
    const token = new URL(signed.downloadUrl).searchParams.get('token')!;
    const verified = s3Service.verifyTransferToken(token, 'get');
    expect(verified.documentId).toBe('11111111-1111-4111-8111-111111111111');
    expect(verified.countryId).toBe('22222222-2222-4222-8222-222222222222');

    const fetchSpy = jest
      .spyOn(global, 'fetch')
      .mockResolvedValue({ ok: true, status: 204, text: async () => '' } as unknown as Response);
    await expect(
      s3Service.deleteObject('gitpronet-unit-docs', 'app1/doc1.pdf'),
    ).resolves.toBeUndefined();
    expect(fetchSpy).toHaveBeenCalledWith(
      expect.stringContaining('https://s3.example.test/gitpronet-unit-docs/app1/doc1.pdf'),
      expect.objectContaining({ method: 'DELETE' }),
    );
    fetchSpy.mockRestore();
  });
});
