/** Shared helper: prefer local ZK9500 bridge on the Windows PC, else API host. */
const apiBaseUrl = (import.meta.env.VITE_API_BASE_URL ?? '/api/v1').replace(/\/$/, '');
const configuredDeviceBaseUrl =
  (import.meta.env.VITE_FINGERPRINT_DEVICE_URL as string | undefined)?.replace(/\/$/, '') ?? '';

/** Local ZK9500 bridge (sunmi-style agent on the scanner PC). */
export const LOCAL_ZK9500_BRIDGE_BASE = 'http://127.0.0.1:18787/api/v1';
const LOCAL_ZK9500_HEALTH = 'http://127.0.0.1:18787/api/health';

let localBridgeCache: { ok: boolean; checkedAt: number } | null = null;
const BRIDGE_CACHE_MS = 15_000;

export class DeviceApiError extends Error {
  constructor(
    message: string,
    public readonly code?: string,
    public readonly status?: number,
  ) {
    super(message);
    this.name = 'DeviceApiError';
  }
}

export async function probeLocalZk9500Bridge(force = false): Promise<boolean> {
  const now = Date.now();
  if (!force && localBridgeCache && now - localBridgeCache.checkedAt < BRIDGE_CACHE_MS) {
    return localBridgeCache.ok;
  }
  try {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 900);
    const response = await fetch(LOCAL_ZK9500_HEALTH, { signal: controller.signal, cache: 'no-store' });
    window.clearTimeout(timer);
    const payload = (await response.json().catch(() => null)) as { status?: string; pocFound?: boolean } | null;
    const ok = response.ok && payload?.status === 'ok' && payload?.pocFound !== false;
    localBridgeCache = { ok, checkedAt: now };
    return ok;
  } catch {
    localBridgeCache = { ok: false, checkedAt: now };
    return false;
  }
}

export async function resolveFingerprintDeviceBaseUrl(): Promise<string> {
  if (configuredDeviceBaseUrl) return configuredDeviceBaseUrl;
  if (await probeLocalZk9500Bridge()) return LOCAL_ZK9500_BRIDGE_BASE;
  return apiBaseUrl;
}

export async function fingerprintDeviceRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const baseUrl = await resolveFingerprintDeviceBaseUrl();
  const response = await fetch(`${baseUrl}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    const error = payload?.error;
    throw new DeviceApiError(
      error?.message ?? `Request failed with status ${response.status}`,
      error?.code,
      response.status,
    );
  }
  return payload as T;
}

export function getApiBaseUrl(): string {
  return apiBaseUrl;
}
