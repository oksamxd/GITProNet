import { type LoggerService } from '@nestjs/common';
import { type LogLevel, StructuredLogger } from '@gitpronet/shared';

export class NestStructuredLogger implements LoggerService {
  private readonly logger: StructuredLogger;

  constructor(minLevel: LogLevel = 'info') {
    this.logger = new StructuredLogger('gitpronet-api', minLevel);
  }

  log(message: unknown, context?: string): void {
    this.logger.info(String(message), undefined, context);
  }

  error(message: unknown, trace?: string, context?: string): void {
    this.logger.error(String(message), trace ? { trace } : undefined, context);
  }

  warn(message: unknown, context?: string): void {
    this.logger.warn(String(message), undefined, context);
  }

  debug(message: unknown, context?: string): void {
    this.logger.debug(String(message), undefined, context);
  }

  verbose(message: unknown, context?: string): void {
    this.logger.debug(String(message), undefined, context);
  }

  getStructuredLogger(): StructuredLogger {
    return this.logger;
  }
}
