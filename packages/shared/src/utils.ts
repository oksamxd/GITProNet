export function measureDurationMs(startTimeNs: bigint): number {
  const diffNs = process.hrtime.bigint() - startTimeNs;
  return Number((Number(diffNs) / 1_000_000).toFixed(2));
}

export function safeErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  if (typeof error === 'string') {
    return error;
  }
  return 'Unknown error';
}
