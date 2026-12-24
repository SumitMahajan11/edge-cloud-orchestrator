/**
 * Extract only the hostname from a connection URL without exposing
 * credentials, query parameters, or paths.
 */
export function extractUrlHostname(
  rawUrl?: string | null,
): string | undefined {
  if (!rawUrl) {
    return undefined;
  }

  const trimmed = rawUrl.trim().replace(/^["']|["']$/g, "");
  if (!trimmed) {
    return undefined;
  }

  try {
    const parsed = new URL(trimmed);
    return parsed.hostname || undefined;
  } catch {
    return undefined;
  }
}

/**
 * Build safe log metadata for a Redis connection URL.
 * Never includes the raw URL, username, password, or query string.
 */
export function getSafeRedisUrlLogMeta(rawUrl?: string | null): {
  redisUrlSet: boolean;
  redisHost?: string;
} {
  if (!rawUrl || !rawUrl.trim()) {
    return { redisUrlSet: false };
  }

  const redisHost = extractUrlHostname(rawUrl);
  return redisHost ? { redisUrlSet: true, redisHost } : { redisUrlSet: true };
}
