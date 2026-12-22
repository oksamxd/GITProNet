export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

const LOG_LEVEL_WEIGHT: Record<LogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
};

const SENSITIVE_KEY_PATTERN =
  /^(authorization|cookie|set-cookie|id[_-]?token|access[_-]?token|refresh[_-]?token|code[_-]?verifier|session[_-]?secret|client[_-]?secret|password|secret|token|code)$/i;

export function redactSensitiveMetadata(value: unknown, depth = 0): unknown {
  if (depth > 6 || value === null || value === undefined) {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => redactSensitiveMetadata(item, depth + 1));
  }
  if (typeof value === 'object') {
    const output: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEY_PATTERN.test(key)) {
        output[key] = '[REDACTED]';
      } else {
        output[key] = redactSensitiveMetadata(val, depth + 1);
      }
    }
    return output;
  }
  return value;
}

export interface StructuredLogEntry {
  timestamp: string;
  level: LogLevel;
  service: string;
  message: string;
  context?: string;
  requestId?: string;
  metadata?: Record<string, unknown>;
}

export class StructuredLogger {
  private readonly minLevelWeight: number;

  constructor(
    private readonly service: string,
    minLevel: LogLevel = 'info',
  ) {
    this.minLevelWeight = LOG_LEVEL_WEIGHT[minLevel];
  }

  debug(message: string, metadata?: Record<string, unknown>, context?: string): void {
    this.write('debug', message, metadata, context);
  }

  info(message: string, metadata?: Record<string, unknown>, context?: string): void {
    this.write('info', message, metadata, context);
  }

  warn(message: string, metadata?: Record<string, unknown>, context?: string): void {
    this.write('warn', message, metadata, context);
  }

  error(message: string, metadata?: Record<string, unknown>, context?: string): void {
    this.write('error', message, metadata, context);
  }

  formatEntry(
    level: LogLevel,
    message: string,
    metadata?: Record<string, unknown>,
    context?: string,
  ): StructuredLogEntry {
    const entry: StructuredLogEntry = {
      timestamp: new Date().toISOString(),
      level,
      service: this.service,
      message,
    };

    if (context) {
      entry.context = context;
    }

    if (metadata && Object.keys(metadata).length > 0) {
      const requestId = metadata.requestId;
      if (typeof requestId === 'string' && requestId.length > 0) {
        entry.requestId = requestId;
      }
      entry.metadata = redactSensitiveMetadata(metadata) as Record<string, unknown>;
    }

    return entry;
  }

  private write(
    level: LogLevel,
    message: string,
    metadata?: Record<string, unknown>,
    context?: string,
  ): void {
    if (LOG_LEVEL_WEIGHT[level] < this.minLevelWeight) {
      return;
    }

    const line = JSON.stringify(this.formatEntry(level, message, metadata, context));
    if (level === 'error') {
      process.stderr.write(`${line}\n`);
    } else {
      process.stdout.write(`${line}\n`);
    }
  }
}
