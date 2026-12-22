function hasControlCharacter(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) {
      return true;
    }
  }
  return false;
}

/**
 * Validates that a returnTo target is strictly a relative internal frontend path
 * without protocol-relative prefixes, backslashes, control characters, or malformed encodings.
 */
export function isSafeInternalReturnPath(rawPath: string | null | undefined): boolean {
  if (typeof rawPath !== 'string') {
    return false;
  }
  const trimmed = rawPath.trim();
  if (trimmed.length === 0 || trimmed.length > 500) {
    return false;
  }
  if (hasControlCharacter(trimmed) || trimmed.includes('\\')) {
    return false;
  }
  if (!trimmed.startsWith('/') || /^\/[/\\]/.test(trimmed)) {
    return false;
  }

  let decoded: string;
  try {
    decoded = decodeURIComponent(trimmed);
  } catch {
    return false;
  }

  if (hasControlCharacter(decoded) || decoded.includes('\\')) {
    return false;
  }
  if (!decoded.startsWith('/') || /^\/[/\\]/.test(decoded)) {
    return false;
  }

  try {
    const parsed = new URL(trimmed, 'https://gitpronet.invalid');
    if (parsed.origin !== 'https://gitpronet.invalid') {
      return false;
    }
    if (!parsed.pathname.startsWith('/') || /^\/[/\\]/.test(parsed.pathname)) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function sanitizeInternalReturnPath(
  rawPath: string | null | undefined,
  fallback = '/',
): string {
  if (!rawPath) {
    return fallback;
  }
  const trimmed = rawPath.trim();
  return isSafeInternalReturnPath(trimmed) ? trimmed : fallback;
}
