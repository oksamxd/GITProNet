import { parseApiEnv, parseWebEnv, parseWorkerEnv } from '../env';

describe('Environment configuration validation', () => {
  it('parses valid API env with safe non-production defaults', () => {
    const parsed = parseApiEnv({
      DATABASE_URL: 'postgresql://postgres:secret@127.0.0.1:5432/gitpronet_dev',
    });
    expect(parsed.API_PORT).toBe(4000);
    expect(parsed.NODE_ENV).toBe('development');
    expect(parsed.ENABLE_SWAGGER).toBe(true);
    expect(parsed.COOKIE_SECURE).toBe(false);
    expect(parsed.OIDC_ALLOW_INSECURE_HTTP).toBe(false);
  });

  it('rejects short SESSION_SECRET and invalid OIDC URLs', () => {
    expect(() =>
      parseApiEnv({
        DATABASE_URL: 'postgresql://postgres:secret@127.0.0.1:5432/gitpronet_dev',
        SESSION_SECRET: 'too-short',
      }),
    ).toThrow(/SESSION_SECRET/);

    expect(() =>
      parseApiEnv({
        DATABASE_URL: 'postgresql://postgres:secret@127.0.0.1:5432/gitpronet_dev',
        OIDC_ISSUER_URL: 'not-a-url',
      }),
    ).toThrow(/OIDC_ISSUER_URL/);
  });

  it('requires OIDC settings, strong SESSION_SECRET, and disables Swagger by default in production', () => {
    expect(() =>
      parseApiEnv({
        NODE_ENV: 'production',
        DATABASE_URL: 'postgresql://app:secret@db.internal:5432/gitpronet',
      }),
    ).toThrow(/SESSION_SECRET.*OIDC_ISSUER_URL/);

    const prod = parseApiEnv({
      NODE_ENV: 'production',
      DATABASE_URL: 'postgresql://app:secret@db.internal:5432/gitpronet',
      SESSION_SECRET: '0123456789abcdef0123456789abcdef',
      OIDC_ISSUER_URL: 'https://id.gitpronet.org/realms/main',
      OIDC_CLIENT_ID: 'gitpronet-web',
      OIDC_REDIRECT_URI: 'https://api.gitpronet.org/api/v1/auth/callback',
      STORAGE_PROVIDER: 's3',
      STORAGE_ACCESS_KEY_ID: 'test-access-key',
      STORAGE_SECRET_ACCESS_KEY: 'test-secret-key',
      MALWARE_SCANNER_PROVIDER: 'clamav',
      CLAMAV_HOST: 'clamav.internal',
    });

    expect(prod.ENABLE_SWAGGER).toBe(false);
    expect(prod.COOKIE_SECURE).toBe(true);
    expect(prod.OIDC_ALLOW_INSECURE_HTTP).toBe(false);
  });

  it('throws descriptive error when DATABASE_URL is missing for API or Worker', () => {
    expect(() => parseApiEnv({})).toThrow(/DATABASE_URL/);
    expect(() => parseWorkerEnv({})).toThrow(/DATABASE_URL/);
  });

  it('parses valid Web env with defaults and root-relative proxy paths', () => {
    const parsed = parseWebEnv({});
    expect(parsed.NEXT_PUBLIC_API_BASE_URL).toBe('http://localhost:4000/api/v1');
    expect(parsed.NEXT_PUBLIC_DEFAULT_COUNTRY_CODE).toBe('IN');

    const proxied = parseWebEnv({ NEXT_PUBLIC_API_BASE_URL: '/api/v1' });
    expect(proxied.NEXT_PUBLIC_API_BASE_URL).toBe('/api/v1');

    expect(() => parseWebEnv({ NEXT_PUBLIC_API_BASE_URL: 'not-a-url' })).toThrow(
      /NEXT_PUBLIC_API_BASE_URL/,
    );
  });

  it('validates CORS, COOKIE_SECURE, and COOKIE_DOMAIN topology consistency (SEC-05)', () => {
    expect(() =>
      parseApiEnv({
        DATABASE_URL: 'postgresql://app:secret@db.internal:5432/gitpronet',
        CORS_ORIGIN: '*',
      }),
    ).toThrow(/CORS_ORIGIN/);

    expect(() =>
      parseApiEnv({
        NODE_ENV: 'production',
        DATABASE_URL: 'postgresql://app:secret@db.internal:5432/gitpronet',
        SESSION_SECRET: '0123456789abcdef0123456789abcdef',
        OIDC_ISSUER_URL: 'https://id.gitpronet.org/realms/main',
        OIDC_CLIENT_ID: 'gitpronet-web',
        OIDC_REDIRECT_URI: 'https://api.gitpronet.org/api/v1/auth/callback',
        COOKIE_SECURE: 'false',
      }),
    ).toThrow(/COOKIE_SECURE/);

    const subdomainProd = parseApiEnv({
      NODE_ENV: 'production',
      DATABASE_URL: 'postgresql://app:secret@db.internal:5432/gitpronet',
      SESSION_SECRET: '0123456789abcdef0123456789abcdef',
      OIDC_ISSUER_URL: 'https://id.gitpronet.org/realms/main',
      OIDC_CLIENT_ID: 'gitpronet-web',
      OIDC_REDIRECT_URI: 'https://api.gitpronet.org/api/v1/auth/callback',
      FRONTEND_URL: 'https://india.gitpronet.org',
      CORS_ORIGIN: 'https://india.gitpronet.org,https://gitpronet.org',
      COOKIE_DOMAIN: '.gitpronet.org',
      STORAGE_PROVIDER: 's3',
      STORAGE_ACCESS_KEY_ID: 'test-access-key',
      STORAGE_SECRET_ACCESS_KEY: 'test-secret-key',
      MALWARE_SCANNER_PROVIDER: 'clamav',
      CLAMAV_HOST: 'clamav.internal',
    });
    expect(subdomainProd.COOKIE_DOMAIN).toBe('.gitpronet.org');
    expect(subdomainProd.COOKIE_SECURE).toBe(true);

    expect(() =>
      parseApiEnv({
        NODE_ENV: 'production',
        DATABASE_URL: 'postgresql://app:secret@db.internal:5432/gitpronet',
        SESSION_SECRET: '0123456789abcdef0123456789abcdef',
        OIDC_ISSUER_URL: 'https://id.gitpronet.org/realms/main',
        OIDC_CLIENT_ID: 'gitpronet-web',
        OIDC_REDIRECT_URI: 'https://api.gitpronet.org/api/v1/auth/callback',
        FRONTEND_URL: 'https://app.unrelated-domain.example',
        COOKIE_DOMAIN: '.gitpronet.org',
        STORAGE_PROVIDER: 's3',
        STORAGE_ACCESS_KEY_ID: 'test-access-key',
        STORAGE_SECRET_ACCESS_KEY: 'test-secret-key',
      }),
    ).toThrow(/COOKIE_DOMAIN/);
  });

  it('requires STORAGE_PROVIDER=s3 with credentials in production', () => {
    expect(() =>
      parseApiEnv({
        NODE_ENV: 'production',
        DATABASE_URL: 'postgresql://app:secret@db.internal:5432/gitpronet',
        SESSION_SECRET: '0123456789abcdef0123456789abcdef',
        OIDC_ISSUER_URL: 'https://id.gitpronet.org/realms/main',
        OIDC_CLIENT_ID: 'gitpronet-web',
        OIDC_REDIRECT_URI: 'https://api.gitpronet.org/api/v1/auth/callback',
        STORAGE_PROVIDER: 'local',
      }),
    ).toThrow(/STORAGE_PROVIDER=s3 is required in production/);
  });

  it('forbids disabling malware scanning or REGISTRATION_REQUIRE_CLEAN_SCAN in production', () => {
    expect(() =>
      parseApiEnv({
        NODE_ENV: 'production',
        DATABASE_URL: 'postgresql://app:secret@db.internal:5432/gitpronet',
        SESSION_SECRET: '0123456789abcdef0123456789abcdef',
        OIDC_ISSUER_URL: 'https://id.gitpronet.org/realms/main',
        OIDC_CLIENT_ID: 'gitpronet-web',
        OIDC_REDIRECT_URI: 'https://api.gitpronet.org/api/v1/auth/callback',
        STORAGE_PROVIDER: 's3',
        STORAGE_ACCESS_KEY_ID: 'test-access-key',
        STORAGE_SECRET_ACCESS_KEY: 'test-secret-key',
        MALWARE_SCANNER_PROVIDER: 'none',
      }),
    ).toThrow(/MALWARE_SCANNER_PROVIDER/);

    expect(() =>
      parseApiEnv({
        NODE_ENV: 'production',
        DATABASE_URL: 'postgresql://app:secret@db.internal:5432/gitpronet',
        SESSION_SECRET: '0123456789abcdef0123456789abcdef',
        OIDC_ISSUER_URL: 'https://id.gitpronet.org/realms/main',
        OIDC_CLIENT_ID: 'gitpronet-web',
        OIDC_REDIRECT_URI: 'https://api.gitpronet.org/api/v1/auth/callback',
        STORAGE_PROVIDER: 's3',
        STORAGE_ACCESS_KEY_ID: 'test-access-key',
        STORAGE_SECRET_ACCESS_KEY: 'test-secret-key',
        MALWARE_SCANNER_PROVIDER: 'clamav',
        CLAMAV_HOST: 'clamav.internal',
        REGISTRATION_REQUIRE_CLEAN_SCAN: 'false',
      }),
    ).toThrow(/REGISTRATION_REQUIRE_CLEAN_SCAN cannot be disabled in production/);

    expect(() =>
      parseWorkerEnv({
        NODE_ENV: 'production',
        DATABASE_URL: 'postgresql://app:secret@db.internal:5432/gitpronet',
        STORAGE_PROVIDER: 'local',
        MALWARE_SCANNER_PROVIDER: 'none',
      }),
    ).toThrow(/STORAGE_PROVIDER=s3.*MALWARE_SCANNER_PROVIDER/);
  });
});
