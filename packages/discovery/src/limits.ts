export interface DiscoveryLimits {
  maxPages: number;
  maxDepth: number;
  maxInteractionsPerPage: number;
  maxTotalInteractions: number;
  navigationTimeoutMs: number;
  actionTimeoutMs: number;
  totalTimeoutMs: number;
  maxConcurrentSessions: number;
  maxSessionsPerTenant: number;
  maxSessionsPerMinute: number;
  searchQuery: string;
}

const DEFAULTS: DiscoveryLimits = {
  maxPages: 12,
  maxDepth: 2,
  maxInteractionsPerPage: 4,
  maxTotalInteractions: 20,
  navigationTimeoutMs: 15_000,
  actionTimeoutMs: 5_000,
  totalTimeoutMs: 120_000,
  maxConcurrentSessions: 2,
  maxSessionsPerTenant: 2,
  maxSessionsPerMinute: 6,
  searchQuery: "shirt",
};

function boundedNumber(
  raw: string | undefined,
  fallback: number,
  min: number,
  max: number
): number {
  const value = Number(raw);
  if (!Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.floor(value)));
}

export function discoveryLimitsFromEnv(
  env: NodeJS.ProcessEnv = process.env
): DiscoveryLimits {
  return {
    maxPages: boundedNumber(env.DISCOVERY_MAX_PAGES, DEFAULTS.maxPages, 1, 50),
    maxDepth: boundedNumber(env.DISCOVERY_MAX_DEPTH, DEFAULTS.maxDepth, 0, 5),
    maxInteractionsPerPage: boundedNumber(
      env.DISCOVERY_MAX_INTERACTIONS_PER_PAGE,
      DEFAULTS.maxInteractionsPerPage,
      0,
      20
    ),
    maxTotalInteractions: boundedNumber(
      env.DISCOVERY_MAX_TOTAL_INTERACTIONS,
      DEFAULTS.maxTotalInteractions,
      0,
      100
    ),
    navigationTimeoutMs: boundedNumber(
      env.DISCOVERY_NAV_TIMEOUT_MS,
      DEFAULTS.navigationTimeoutMs,
      1_000,
      60_000
    ),
    actionTimeoutMs: boundedNumber(
      env.DISCOVERY_ACTION_TIMEOUT_MS,
      DEFAULTS.actionTimeoutMs,
      500,
      30_000
    ),
    totalTimeoutMs: boundedNumber(
      env.DISCOVERY_TOTAL_TIMEOUT_MS,
      DEFAULTS.totalTimeoutMs,
      5_000,
      600_000
    ),
    maxConcurrentSessions: boundedNumber(
      env.DISCOVERY_MAX_CONCURRENT_SESSIONS,
      DEFAULTS.maxConcurrentSessions,
      1,
      10
    ),
    maxSessionsPerTenant: boundedNumber(
      env.DISCOVERY_MAX_SESSIONS_PER_TENANT,
      DEFAULTS.maxSessionsPerTenant,
      1,
      10
    ),
    maxSessionsPerMinute: boundedNumber(
      env.DISCOVERY_RATE_LIMIT_PER_MIN,
      DEFAULTS.maxSessionsPerMinute,
      1,
      120
    ),
    searchQuery: (env.DISCOVERY_SEARCH_QUERY ?? DEFAULTS.searchQuery)
      .trim()
      .slice(0, 80) || DEFAULTS.searchQuery,
  };
}

export function allowLocalhostFromEnv(
  env: NodeJS.ProcessEnv = process.env
): boolean {
  if (env.DISCOVERY_ALLOW_LOCALHOST === "true") return true;
  if (env.DISCOVERY_ALLOW_LOCALHOST === "false") return false;
  return env.NODE_ENV !== "production";
}
