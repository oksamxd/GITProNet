import { z } from 'zod';
import {
  DEFAULT_WORKER_HEARTBEAT_INTERVAL_MS,
  DEFAULT_WORKER_HEARTBEAT_STALE_MS,
  DEFAULT_WORKER_POLL_INTERVAL_MS,
} from './constants';

const nodeEnvSchema = z
  .enum(['development', 'test', 'staging', 'production'])
  .default('development');
const logLevelSchema = z.enum(['debug', 'info', 'warn', 'error']).default('info');

function optionalBooleanFromEnv(defaultValue?: boolean) {
  return z
    .union([z.boolean(), z.string()])
    .optional()
    .transform((val, ctx): boolean | undefined => {
      if (val === undefined || val === '') {
        return defaultValue;
      }
      if (typeof val === 'boolean') {
        return val;
      }
      const normalized = val.trim().toLowerCase();
      if (normalized === 'true' || normalized === '1') {
        return true;
      }
      if (normalized === 'false' || normalized === '0') {
        return false;
      }
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `Expected boolean string ('true' or 'false'), received '${val}'`,
      });
      return z.NEVER;
    });
}

function optionalNonEmptyUrl() {
  return z
    .string()
    .optional()
    .transform((val) => (val && val.trim().length > 0 ? val.trim() : undefined))
    .pipe(z.string().url().optional());
}

function optionalNonEmptyString() {
  return z
    .string()
    .optional()
    .transform((val) => (val && val.trim().length > 0 ? val.trim() : undefined));
}

export const apiEnvSchema = z
  .object({
    NODE_ENV: nodeEnvSchema,
    LOG_LEVEL: logLevelSchema,
    API_PORT: z.coerce.number().int().min(1).max(65535).default(4000),
    API_HOST: z.string().min(1).default('0.0.0.0'),
    CORS_ORIGIN: z.string().min(1).default('http://localhost:3000'),
    FRONTEND_URL: z.string().url().default('http://localhost:3000'),
    DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
    DATABASE_MIGRATION_URL: optionalNonEmptyString(),
    WORKER_HEARTBEAT_STALE_MS: z.coerce
      .number()
      .int()
      .min(1000)
      .default(DEFAULT_WORKER_HEARTBEAT_STALE_MS),

    // OIDC Configuration (Provider-Independent)
    OIDC_ISSUER_URL: optionalNonEmptyUrl(),
    OIDC_CLIENT_ID: optionalNonEmptyString(),
    OIDC_CLIENT_SECRET: optionalNonEmptyString(),
    OIDC_REDIRECT_URI: optionalNonEmptyUrl(),
    OIDC_AUDIENCE: optionalNonEmptyString(),
    OIDC_SCOPES: z.string().min(1).default('openid profile email'),
    OIDC_ALLOW_INSECURE_HTTP: optionalBooleanFromEnv(false),

    // Session & Cookie Configuration
    SESSION_SECRET: z
      .string()
      .optional()
      .transform((val) => (val && val.trim().length > 0 ? val.trim() : undefined)),
    SESSION_TTL_SECONDS: z.coerce.number().int().min(300).max(604800).default(28800),
    COOKIE_NAME: z.string().min(1).default('gitpronet_session'),
    COOKIE_SECURE: optionalBooleanFromEnv(undefined),
    COOKIE_SAME_SITE: z.enum(['lax', 'strict', 'none']).default('lax'),
    COOKIE_DOMAIN: optionalNonEmptyString(),
    COOKIE_PATH: z.string().min(1).default('/'),

    // Security & Rate Limiting
    ENABLE_SWAGGER: optionalBooleanFromEnv(undefined),
    AUTH_RATE_LIMIT_TTL_MS: z.coerce.number().int().min(1000).default(60000),
    AUTH_RATE_LIMIT_MAX: z.coerce.number().int().min(1).default(20),

    // Phase 5: Document Storage, Malware Scanning, Contact Verification & Onboarding
    STORAGE_PROVIDER: z.enum(['local', 's3']).default('local'),
    STORAGE_LOCAL_DIR: optionalNonEmptyString(),
    STORAGE_BUCKET: z.string().min(1).default('gitpronet-documents-dev'),
    STORAGE_REGION: z.string().min(1).default('ap-south-1'),
    STORAGE_ENDPOINT: optionalNonEmptyUrl(),
    STORAGE_ACCESS_KEY_ID: optionalNonEmptyString(),
    STORAGE_SECRET_ACCESS_KEY: optionalNonEmptyString(),
    STORAGE_SIGNED_URL_SECRET: optionalNonEmptyString(),
    REGISTRATION_MAX_FILE_BYTES: z.coerce
      .number()
      .int()
      .min(1024)
      .max(25 * 1024 * 1024)
      .default(5 * 1024 * 1024),
    MALWARE_SCANNER_PROVIDER: z.enum(['none', 'clamav', 'webhook']).default('none'),
    CLAMAV_HOST: optionalNonEmptyString(),
    CLAMAV_PORT: z.coerce.number().int().min(1).max(65535).default(3310),
    REGISTRATION_REQUIRE_CLEAN_SCAN: optionalBooleanFromEnv(undefined),
    REGISTRATION_DRAFT_TTL_DAYS: z.coerce.number().int().min(1).max(180).default(30),
    EMAIL_PROVIDER: z.enum(['none', 'resend']).default('none'),
    RESEND_API_KEY: optionalNonEmptyString(),
    EMAIL_FROM: optionalNonEmptyString(),
    SMS_PROVIDER: z.enum(['none', 'webhook']).default('none'),
    SMS_WEBHOOK_URL: optionalNonEmptyUrl(),
    SMS_API_KEY: optionalNonEmptyString(),
  })
  .superRefine((data, ctx) => {
    const isProd = data.NODE_ENV === 'production';

    if (data.SESSION_SECRET !== undefined && data.SESSION_SECRET.length < 32) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['SESSION_SECRET'],
        message: 'SESSION_SECRET must be at least 32 characters',
      });
    }

    if (isProd) {
      if (!data.SESSION_SECRET) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['SESSION_SECRET'],
          message: 'SESSION_SECRET is required in production',
        });
      }
      if (!data.OIDC_ISSUER_URL) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['OIDC_ISSUER_URL'],
          message: 'OIDC_ISSUER_URL is required in production',
        });
      }
      if (!data.OIDC_CLIENT_ID) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['OIDC_CLIENT_ID'],
          message: 'OIDC_CLIENT_ID is required in production',
        });
      }
      if (!data.OIDC_REDIRECT_URI) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['OIDC_REDIRECT_URI'],
          message: 'OIDC_REDIRECT_URI is required in production',
        });
      }
      if (data.OIDC_ALLOW_INSECURE_HTTP) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['OIDC_ALLOW_INSECURE_HTTP'],
          message: 'OIDC_ALLOW_INSECURE_HTTP cannot be enabled in production',
        });
      }
    }

    const corsOrigins = data.CORS_ORIGIN.split(',')
      .map((o) => o.trim())
      .filter(Boolean);
    if (corsOrigins.includes('*')) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['CORS_ORIGIN'],
        message: 'CORS_ORIGIN cannot contain wildcard * when cookie credentials are enabled',
      });
    }

    if (isProd && data.COOKIE_SECURE === false) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['COOKIE_SECURE'],
        message: 'COOKIE_SECURE cannot be false in production',
      });
    }

    if (data.COOKIE_DOMAIN) {
      const normalizedCookieDomain = data.COOKIE_DOMAIN.replace(/^\./, '').toLowerCase();
      const matchesCookieDomain = (urlStr: string): boolean => {
        try {
          const host = new URL(urlStr).hostname.toLowerCase();
          return host === normalizedCookieDomain || host.endsWith(`.${normalizedCookieDomain}`);
        } catch {
          return false;
        }
      };

      if (!matchesCookieDomain(data.FRONTEND_URL)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['COOKIE_DOMAIN'],
          message: 'COOKIE_DOMAIN must cover FRONTEND_URL hostname for CSRF cookie compatibility',
        });
      }
      if (data.OIDC_REDIRECT_URI && !matchesCookieDomain(data.OIDC_REDIRECT_URI)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['COOKIE_DOMAIN'],
          message: 'COOKIE_DOMAIN must cover OIDC_REDIRECT_URI hostname so session cookies persist',
        });
      }
    }

    const effectiveCookieSecure = data.COOKIE_SECURE ?? isProd;
    if (data.COOKIE_SAME_SITE === 'none' && !effectiveCookieSecure) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['COOKIE_SAME_SITE'],
        message: 'COOKIE_SAME_SITE=none requires COOKIE_SECURE=true',
      });
    }

    if (data.STORAGE_SIGNED_URL_SECRET && data.STORAGE_SIGNED_URL_SECRET.length < 32) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['STORAGE_SIGNED_URL_SECRET'],
        message: 'STORAGE_SIGNED_URL_SECRET must be at least 32 characters',
      });
    }

    if (data.STORAGE_PROVIDER === 's3') {
      if (!data.STORAGE_ACCESS_KEY_ID || !data.STORAGE_SECRET_ACCESS_KEY) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['STORAGE_PROVIDER'],
          message: 'S3 storage requires STORAGE_ACCESS_KEY_ID and STORAGE_SECRET_ACCESS_KEY',
        });
      }
    }

    if (isProd && data.STORAGE_PROVIDER === 'local') {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['STORAGE_PROVIDER'],
        message: 'STORAGE_PROVIDER=s3 is required in production',
      });
    }

    if (data.MALWARE_SCANNER_PROVIDER === 'clamav' && !data.CLAMAV_HOST) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['CLAMAV_HOST'],
        message: 'CLAMAV_HOST is required when MALWARE_SCANNER_PROVIDER=clamav',
      });
    }

    if (isProd) {
      if (data.MALWARE_SCANNER_PROVIDER === 'none') {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['MALWARE_SCANNER_PROVIDER'],
          message:
            'Production requires an active MALWARE_SCANNER_PROVIDER (clamav or webhook); none is prohibited',
        });
      }
      if (data.REGISTRATION_REQUIRE_CLEAN_SCAN === false) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['REGISTRATION_REQUIRE_CLEAN_SCAN'],
          message: 'REGISTRATION_REQUIRE_CLEAN_SCAN cannot be disabled in production',
        });
      }
    }
  })
  .transform((data) => {
    const isProd = data.NODE_ENV === 'production';
    const sessionSecret =
      data.SESSION_SECRET ?? 'dev-only-non-production-session-secret-change-in-env';
    return {
      ...data,
      OIDC_ALLOW_INSECURE_HTTP: data.OIDC_ALLOW_INSECURE_HTTP ?? false,
      COOKIE_SECURE: data.COOKIE_SECURE ?? isProd,
      ENABLE_SWAGGER: data.ENABLE_SWAGGER ?? !isProd,
      SESSION_SECRET: sessionSecret,
      STORAGE_SIGNED_URL_SECRET: data.STORAGE_SIGNED_URL_SECRET ?? sessionSecret,
      REGISTRATION_REQUIRE_CLEAN_SCAN: data.REGISTRATION_REQUIRE_CLEAN_SCAN ?? true,
    };
  });

export const workerEnvSchema = z
  .object({
    NODE_ENV: nodeEnvSchema,
    LOG_LEVEL: logLevelSchema,
    DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
    WORKER_ID: z.string().min(1).default('gitpronet-worker-local'),
    WORKER_POLL_INTERVAL_MS: z.coerce
      .number()
      .int()
      .min(500)
      .default(DEFAULT_WORKER_POLL_INTERVAL_MS),
    WORKER_HEARTBEAT_INTERVAL_MS: z.coerce
      .number()
      .int()
      .min(1000)
      .default(DEFAULT_WORKER_HEARTBEAT_INTERVAL_MS),
    STORAGE_PROVIDER: z.enum(['local', 's3']).default('local'),
    STORAGE_LOCAL_DIR: optionalNonEmptyString(),
    STORAGE_BUCKET: z.string().min(1).default('gitpronet-documents-dev'),
    STORAGE_REGION: z.string().min(1).default('ap-south-1'),
    STORAGE_ENDPOINT: optionalNonEmptyUrl(),
    STORAGE_ACCESS_KEY_ID: optionalNonEmptyString(),
    STORAGE_SECRET_ACCESS_KEY: optionalNonEmptyString(),
    MALWARE_SCANNER_PROVIDER: z.enum(['none', 'clamav', 'webhook']).default('none'),
    CLAMAV_HOST: optionalNonEmptyString(),
    CLAMAV_PORT: z.coerce.number().int().min(1).max(65535).default(3310),
  })
  .superRefine((data, ctx) => {
    const isProd = data.NODE_ENV === 'production';
    if (data.STORAGE_PROVIDER === 's3') {
      if (!data.STORAGE_ACCESS_KEY_ID || !data.STORAGE_SECRET_ACCESS_KEY) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['STORAGE_PROVIDER'],
          message: 'S3 storage requires STORAGE_ACCESS_KEY_ID and STORAGE_SECRET_ACCESS_KEY',
        });
      }
    }
    if (data.MALWARE_SCANNER_PROVIDER === 'clamav' && !data.CLAMAV_HOST) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['CLAMAV_HOST'],
        message: 'CLAMAV_HOST is required when MALWARE_SCANNER_PROVIDER=clamav',
      });
    }
    if (isProd) {
      if (data.STORAGE_PROVIDER === 'local') {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['STORAGE_PROVIDER'],
          message: 'STORAGE_PROVIDER=s3 is required for worker in production',
        });
      }
      if (data.MALWARE_SCANNER_PROVIDER === 'none') {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['MALWARE_SCANNER_PROVIDER'],
          message: 'Worker requires an active MALWARE_SCANNER_PROVIDER in production',
        });
      }
    }
  });

export const webEnvSchema = z.object({
  NODE_ENV: nodeEnvSchema,
  NEXT_PUBLIC_APP_NAME: z.string().min(1).default('GITProNet'),
  NEXT_PUBLIC_API_BASE_URL: z
    .string()
    .refine(
      (val) => val.startsWith('/') || z.string().url().safeParse(val).success,
      'NEXT_PUBLIC_API_BASE_URL must be an absolute URL or a root-relative path starting with /',
    )
    .default('http://localhost:4000/api/v1'),
  NEXT_PUBLIC_DEFAULT_COUNTRY_CODE: z.string().length(2).default('IN'),
});

export type ApiEnv = z.infer<typeof apiEnvSchema>;
export type WorkerEnv = z.infer<typeof workerEnvSchema>;
export type WebEnv = z.infer<typeof webEnvSchema>;

function formatValidationErrors(issues: z.ZodIssue[]): string {
  return issues.map((issue) => `${issue.path.join('.') || 'root'}: ${issue.message}`).join('; ');
}

export function parseApiEnv(env: Record<string, string | undefined>): ApiEnv {
  const result = apiEnvSchema.safeParse(env);
  if (!result.success) {
    throw new Error(
      `Invalid API environment configuration: ${formatValidationErrors(result.error.issues)}`,
    );
  }
  return result.data;
}

export function parseWorkerEnv(env: Record<string, string | undefined>): WorkerEnv {
  const result = workerEnvSchema.safeParse(env);
  if (!result.success) {
    throw new Error(
      `Invalid Worker environment configuration: ${formatValidationErrors(result.error.issues)}`,
    );
  }
  return result.data;
}

export function parseWebEnv(env: Record<string, string | undefined>): WebEnv {
  const result = webEnvSchema.safeParse(env);
  if (!result.success) {
    throw new Error(
      `Invalid Web environment configuration: ${formatValidationErrors(result.error.issues)}`,
    );
  }
  return result.data;
}
