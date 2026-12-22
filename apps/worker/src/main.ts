import { PrismaClient } from '@prisma/client';
import { StructuredLogger } from '@gitpronet/shared';
import { loadWorkerEnv } from './config/env.loader';
import { WorkerRunner } from './worker.runner';

async function bootstrap(): Promise<void> {
  const env = loadWorkerEnv();
  const logger = new StructuredLogger('gitpronet-worker', env.LOG_LEVEL);
  const prisma = new PrismaClient();
  const runner = new WorkerRunner(prisma, env, logger);

  const shutdown = (signal: string) => {
    void runner.stop(signal).finally(() => {
      process.exit(0);
    });
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));

  await runner.start();
}

void bootstrap();
