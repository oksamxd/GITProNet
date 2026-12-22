import * as path from 'path';
import * as dotenv from 'dotenv';
import { type WorkerEnv, parseWorkerEnv } from '@gitpronet/config';

export function loadWorkerEnv(): WorkerEnv {
  dotenv.config({ path: path.resolve(process.cwd(), '.env') });
  dotenv.config({ path: path.resolve(process.cwd(), '../../.env') });

  return parseWorkerEnv(process.env);
}
