import type { DataMode } from "@/lib/coingecko/types";

export interface CoinGeckoClientConfig {
  mode: DataMode;
  baseUrl: string;
  apiKey: string | null;
  headerName: "x-cg-pro-api-key" | "x-cg-demo-api-key" | null;
  proKeyConfigured: boolean;
  demoKeyConfigured: boolean;
}

export const COINGECKO_PRO_BASE_URL = "https://pro-api.coingecko.com/api/v3/onchain";
export const COINGECKO_DEMO_BASE_URL = "https://api.coingecko.com/api/v3/onchain";
export const GECKOTERMINAL_PUBLIC_BASE_URL = "https://api.geckoterminal.com/api/v2";

const UPSTREAM_TIMEOUT_MS = 10_000;

export function getCoinGeckoConfig(): CoinGeckoClientConfig {
  const proKey = process.env.COINGECKO_PRO_API_KEY?.trim() || "";
  const demoKey = process.env.COINGECKO_DEMO_API_KEY?.trim() || "";

  if (proKey.length > 0) {
    return {
      mode: "pro",
      baseUrl: COINGECKO_PRO_BASE_URL,
      apiKey: proKey,
      headerName: "x-cg-pro-api-key",
      proKeyConfigured: true,
      demoKeyConfigured: demoKey.length > 0,
    };
  }

  if (demoKey.length > 0) {
    return {
      mode: "demo",
      baseUrl: COINGECKO_DEMO_BASE_URL,
      apiKey: demoKey,
      headerName: "x-cg-demo-api-key",
      proKeyConfigured: false,
      demoKeyConfigured: true,
    };
  }

  return {
    mode: "public",
    baseUrl: GECKOTERMINAL_PUBLIC_BASE_URL,
    apiKey: null,
    headerName: null,
    proKeyConfigured: false,
    demoKeyConfigured: false,
  };
}

export class CoinGeckoClientError extends Error {
  readonly status: number;
  readonly retryAfterSeconds?: number;

  constructor(message: string, status: number, retryAfterSeconds?: number) {
    super(message);
    this.name = "CoinGeckoClientError";
    this.status = status;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export interface CacheEntry<T> {
  value: T;
  fetchedAt: string;
  expiresAt: number;
  mode: DataMode;
  endpoint: string;
}

export interface FetchResult<T> {
  data: T;
  mode: DataMode;
  endpoint: string;
  fetchedAt: string;
  cached: boolean;
  stale: boolean;
}

export class TtlCache {
  private readonly store = new Map<string, CacheEntry<unknown>>();
  private readonly inFlight = new Map<string, Promise<FetchResult<unknown>>>();
  private readonly maxEntries: number;

  constructor(maxEntries = 500) {
    this.maxEntries = Math.max(10, maxEntries);
  }

  get<T>(key: string, nowMs = Date.now()): CacheEntry<T> | null {
    const entry = this.store.get(key);
    if (!entry) return null;
    if (nowMs >= entry.expiresAt) return null;
    return entry as CacheEntry<T>;
  }

  getStale<T>(key: string): CacheEntry<T> | null {
    const entry = this.store.get(key);
    return entry ? (entry as CacheEntry<T>) : null;
  }

  set<T>(
    key: string,
    value: T,
    ttlMs: number,
    meta: { mode: DataMode; endpoint: string; fetchedAt?: string },
    nowMs = Date.now(),
  ): CacheEntry<T> {
    const entry: CacheEntry<T> = {
      value,
      fetchedAt: meta.fetchedAt ?? new Date(nowMs).toISOString(),
      expiresAt: nowMs + ttlMs,
      mode: meta.mode,
      endpoint: meta.endpoint,
    };
    if (this.store.has(key)) {
      this.store.delete(key);
    } else if (this.store.size >= this.maxEntries) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey !== undefined) {
        this.store.delete(oldestKey);
      }
    }
    this.store.set(key, entry);
    return entry;
  }

  clear(): void {
    this.store.clear();
    this.inFlight.clear();
  }

  async getOrFetchWithStaleFallback<T>(
    key: string,
    ttlMs: number,
    fetcher: () => Promise<{ data: T; mode: DataMode; endpoint: string }>,
    nowFn: () => number = () => Date.now(),
  ): Promise<FetchResult<T>> {
    const nowMs = nowFn();
    const fresh = this.get<T>(key, nowMs);
    if (fresh) {
      return {
        data: fresh.value,
        mode: fresh.mode,
        endpoint: fresh.endpoint,
        fetchedAt: fresh.fetchedAt,
        cached: true,
        stale: false,
      };
    }

    const existingFlight = this.inFlight.get(key);
    if (existingFlight) {
      return (await existingFlight) as FetchResult<T>;
    }

    const run = (async (): Promise<FetchResult<T>> => {
      try {
        const res = await fetcher();
        const entry = this.set(
          key,
          res.data,
          ttlMs,
          { mode: res.mode, endpoint: res.endpoint },
          nowFn(),
        );
        return {
          data: entry.value,
          mode: entry.mode,
          endpoint: entry.endpoint,
          fetchedAt: entry.fetchedAt,
          cached: false,
          stale: false,
        };
      } catch (err) {
        const staleEntry = this.getStale<T>(key);
        if (staleEntry && isRecoverableUpstreamError(err)) {
          return {
            data: staleEntry.value,
            mode: staleEntry.mode,
            endpoint: staleEntry.endpoint,
            fetchedAt: staleEntry.fetchedAt,
            cached: true,
            stale: true,
          };
        }
        throw err;
      } finally {
        this.inFlight.delete(key);
      }
    })();

    this.inFlight.set(key, run as Promise<FetchResult<unknown>>);
    return run;
  }
}

function isRecoverableUpstreamError(err: unknown): boolean {
  if (err instanceof CoinGeckoClientError) {
    return err.status === 429 || err.status >= 500 || err.status === 504;
  }
  return err instanceof Error;
}

function sanitizeMessage(raw: string): string {
  return raw
    .replace(/CG-[A-Za-z0-9_-]+/g, "[REDACTED]")
    .replace(/x-cg-(pro|demo)-api-key[:=]\s*[^\s,;]+/gi, "[REDACTED]")
    .slice(0, 240);
}

const globalForCache = globalThis as typeof globalThis & {
  __rangedriftCgCache?: TtlCache;
};

export const coinGeckoCache =
  globalForCache.__rangedriftCgCache ??
  (globalForCache.__rangedriftCgCache = new TtlCache());

async function fetchJsonWithTimeout<T>(
  url: string,
  headers: Record<string, string>,
): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);

  try {
    const response = await fetch(url, {
      method: "GET",
      headers,
      signal: controller.signal,
      cache: "no-store",
    });

    if (!response.ok) {
      const retryHeader = response.headers.get("retry-after");
      const retryAfterSeconds = retryHeader ? Number.parseInt(retryHeader, 10) : undefined;
      const bodyText = await response.text().catch(() => "");
      throw new CoinGeckoClientError(
        sanitizeMessage(`Upstream API error ${response.status}: ${bodyText || response.statusText}`),
        response.status,
        Number.isFinite(retryAfterSeconds) ? retryAfterSeconds : undefined,
      );
    }

    return (await response.json()) as T;
  } catch (err) {
    if (err instanceof CoinGeckoClientError) {
      throw err;
    }
    if (err instanceof Error && err.name === "AbortError") {
      throw new CoinGeckoClientError("Upstream market data request timed out", 504);
    }
    const msg = err instanceof Error ? err.message : "Unknown upstream network error";
    throw new CoinGeckoClientError(sanitizeMessage(msg), 502);
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchOnchainJson<T>(
  path: string,
  ttlMs: number,
  options?: { allowDemoFallbackToPublic?: boolean },
): Promise<FetchResult<T>> {
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  const config = getCoinGeckoConfig();
  const cacheKey = `${config.mode}:${normalizedPath}`;
  const allowDemoFallback = options?.allowDemoFallbackToPublic ?? true;

  return coinGeckoCache.getOrFetchWithStaleFallback<T>(cacheKey, ttlMs, async () => {
    const headers: Record<string, string> = {
      Accept:
        config.mode === "public"
          ? "application/json;version=20230302"
          : "application/json",
    };

    if (config.apiKey && config.headerName) {
      headers[config.headerName] = config.apiKey;
    }

    const primaryUrl = `${config.baseUrl}${normalizedPath}`;
    try {
      const data = await fetchJsonWithTimeout<T>(primaryUrl, headers);
      return {
        data,
        mode: config.mode,
        endpoint: normalizedPath,
      };
    } catch (err) {
      if (
        allowDemoFallback &&
        config.mode === "demo" &&
        err instanceof CoinGeckoClientError &&
        (err.status === 401 || err.status === 403 || err.status === 404)
      ) {
        const publicUrl = `${GECKOTERMINAL_PUBLIC_BASE_URL}${normalizedPath}`;
        const data = await fetchJsonWithTimeout<T>(publicUrl, {
          Accept: "application/json;version=20230302",
        });
        return {
          data,
          mode: "public",
          endpoint: normalizedPath,
        };
      }
      throw err;
    }
  });
}
