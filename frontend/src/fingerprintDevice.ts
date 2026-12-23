/** Shared helper: local Windows ZK9500 bridge only for device I/O (no Linux API fallback). */
const apiBaseUrl = (import.meta.env.VITE_API_BASE_URL ?? '/api/v1').replace(/\/$/, '');
const configuredDeviceBaseUrl =
  (import.meta.env.VITE_FINGERPRINT_DEVICE_URL as string | undefined)?.replace(/\/$/, '') ?? '';

/** Local ZK9500 bridge (same PC as the scanner). */
export const LOCAL_ZK9500_BRIDGE_BASE = 'http://127.0.0.1:18787/api/v1';
const LOCAL_ZK9500_HEALTH = 'http://127.0.0.1:18787/api/health';

let localBridgeCache: { ok: boolean; checkedAt: number; detail?: string } | null = null;
const BRIDGE_CACHE_MS = 8_000;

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
    const timer = window.setTimeout(() => controller.abort(), 1200);
    const response = await fetch(LOCAL_ZK9500_HEALTH, { signal: controller.signal, cache: 'no-store' });
    window.clearTimeout(timer);
    const payload = (await response.json().catch(() => null)) as {
      status?: string;
      pocFound?: boolean;
    } | null;
    const ok = response.ok && payload?.status === 'ok' && payload?.pocFound !== false;
    localBridgeCache = {
      ok,
      checkedAt: now,
      detail: ok
        ? 'ok'
        : `health status=${payload?.status ?? response.status} pocFound=${String(payload?.pocFound)}`,
    };
    return ok;
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'unreachable';
    localBridgeCache = { ok: false, checkedAt: now, detail };
    return false;
  }
}

/**
 * Device capture/scan must stay on the Windows PC.
 * Never fall back to the Ubuntu production API (that yields spawn UNKNOWN).
 */
export async function resolveFingerprintDeviceBaseUrl(): Promise<string> {
  if (configuredDeviceBaseUrl) return configuredDeviceBaseUrl;
  if (await probeLocalZk9500Bridge()) return LOCAL_ZK9500_BRIDGE_BASE;

  const detail = localBridgeCache?.detail ? ` (${localBridgeCache.detail})` : '';
  throw new DeviceApiError(
    `เครื่องนี้ยังไม่ต่อ ZK9500 bridge ที่ 127.0.0.1:18787${detail} — รัน start-bridge.ps1 บน Windows ที่มีเครื่องสแกน แล้วอนุญาต Local network ใน Chrome`,
    'ZK_BRIDGE_OFFLINE',
    503,
  );
}

export async function fingerprintDeviceRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const baseUrl = await resolveFingerprintDeviceBaseUrl();
  let response: Response;
  try {
    response = await fetch(`${baseUrl}${path}`, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        ...(init?.headers ?? {}),
      },
    });
  } catch (error) {
    localBridgeCache = { ok: false, checkedAt: Date.now(), detail: 'fetch-failed' };
    const msg = error instanceof Error ? error.message : 'network error';
    throw new DeviceApiError(
      `ติดต่อ ZK9500 bridge ไม่ได้: ${msg} — ตรวจว่า bridge รันอยู่และ Chrome อนุญาต local network`,
      'ZK_BRIDGE_OFFLINE',
      503,
    );
  }

  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    const error = payload?.error;
    const rawMessage = String(error?.message ?? `Request failed with status ${response.status}`);
    const code = error?.code as string | undefined;
    if (/spawn\s+unknown/i.test(rawMessage) || code === 'FINGERPRINT_DEVICE_START_FAILED') {
      throw new DeviceApiError(
        'เริ่มโปรแกรมสแกนนิ้วไม่สำเร็จ (ZK-E10 spawn) — ติดตั้ง .NET 8 Desktop Runtime (x86) + ZKFinger SDK 5.3 แล้วรัน Zk9500Poc.exe ในโฟลเดอร์ poc ทดสอบเอง',
        code || 'FINGERPRINT_DEVICE_START_FAILED',
        response.status,
      );
    }
    throw new DeviceApiError(rawMessage, code, response.status);
  }
  return payload as T;
}

export function getApiBaseUrl(): string {
  return apiBaseUrl;
}
