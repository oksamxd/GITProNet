import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  hkdfSync,
  randomBytes,
  timingSafeEqual,
} from 'crypto';
import { Injectable } from '@nestjs/common';
import { loadApiEnv } from '../config/env.loader';

function loadApiEnvOrFallbackSessionSecret(): string {
  try {
    return loadApiEnv().SESSION_SECRET;
  } catch {
    return 'dev-only-non-production-session-secret-change-in-env';
  }
}

@Injectable()
export class CryptoTokenService {
  private readonly hmacKey: Buffer;
  private readonly encryptionKey: Buffer;

  constructor() {
    let secret = process.env.SESSION_SECRET;
    if (!secret || secret.trim().length === 0) {
      if (process.env.NODE_ENV === 'production') {
        throw new Error('SESSION_SECRET is required in production');
      }
      secret = loadApiEnvOrFallbackSessionSecret();
    } else if (secret.trim().length < 32) {
      throw new Error('SESSION_SECRET must be at least 32 characters');
    }

    this.hmacKey = Buffer.from(
      hkdfSync('sha256', secret.trim(), 'gitpronet-phase3-salt', 'session-hmac-v1', 32),
    );
    this.encryptionKey = Buffer.from(
      hkdfSync('sha256', secret.trim(), 'gitpronet-phase3-salt', 'oidc-pkce-aes-v1', 32),
    );
  }

  generateOpaqueToken(byteLength = 32): string {
    return randomBytes(byteLength).toString('base64url');
  }

  hashToken(rawValue: string): string {
    return createHmac('sha256', this.hmacKey).update(rawValue, 'utf8').digest('hex');
  }

  hashTelemetry(rawValue: string | undefined): string | null {
    if (!rawValue || rawValue.trim().length === 0) {
      return null;
    }
    return createHmac('sha256', this.hmacKey).update(rawValue.trim(), 'utf8').digest('hex');
  }

  verifyHashMatch(rawValue: string, expectedHexHash: string): boolean {
    const computedHex = this.hashToken(rawValue);
    const a = Buffer.from(computedHex, 'hex');
    const b = Buffer.from(expectedHexHash, 'hex');
    if (a.length !== b.length) {
      return false;
    }
    return timingSafeEqual(a, b);
  }

  encryptSecret(plaintext: string): string {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.encryptionKey, iv);
    const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return `${iv.toString('base64url')}.${tag.toString('base64url')}.${encrypted.toString('base64url')}`;
  }

  decryptSecret(encoded: string): string {
    const parts = encoded.split('.');
    if (parts.length !== 3) {
      throw new Error('Malformed encrypted OIDC verifier payload');
    }
    const [ivB64, tagB64, cipherB64] = parts as [string, string, string];
    const iv = Buffer.from(ivB64, 'base64url');
    const tag = Buffer.from(tagB64, 'base64url');
    const ciphertext = Buffer.from(cipherB64, 'base64url');
    const decipher = createDecipheriv('aes-256-gcm', this.encryptionKey, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
  }
}
