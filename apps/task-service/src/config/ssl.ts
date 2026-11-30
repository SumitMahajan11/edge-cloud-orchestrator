export interface DatabaseSslConfig {
  rejectUnauthorized: boolean;
}

/**
 * Resolves SSL configuration for the database connection pool.
 * If DATABASE_SSL is false, returns false.
 * Otherwise returns { rejectUnauthorized: true },
 * unless DATABASE_SSL_REJECT_UNAUTHORIZED is exactly "false".
 */
export function getDatabaseSslOptions(
  databaseSsl?: boolean,
  rejectUnauthorized?: string,
): false | DatabaseSslConfig {
  const ssl =
    databaseSsl !== undefined
      ? databaseSsl
      : process.env.DATABASE_SSL === "true";

  const reject =
    rejectUnauthorized !== undefined
      ? rejectUnauthorized
      : (process.env.DATABASE_SSL_REJECT_UNAUTHORIZED ?? "true");

  if (!ssl) {
    return false;
  }

  if (reject === "false") {
    return { rejectUnauthorized: false };
  }

  return { rejectUnauthorized: true };
}
