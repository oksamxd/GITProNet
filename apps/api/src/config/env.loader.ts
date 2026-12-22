import * as path from 'path';
import * as dotenv from 'dotenv';
import { type ApiEnv, parseApiEnv } from '@gitpronet/config';

let cachedEnv: ApiEnv | null = null;

export function loadApiEnv(): ApiEnv {
  if (cachedEnv) {
    return cachedEnv;
  }

  // Load workspace root .env if present before validating
  dotenv.config({ path: path.resolve(process.cwd(), '.env') });
  dotenv.config({ path: path.resolve(process.cwd(), '../../.env') });

  cachedEnv = parseApiEnv(process.env);
  return cachedEnv;
}

export function resetApiEnvCache(): void {
  cachedEnv = null;
}
