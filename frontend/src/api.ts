export const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL ?? '/api/v1').replace(/\/$/, '');

const TOKEN_KEY = 'fitness.admin.token';

export type AdminRole = 'owner' | 'admin';
export type AdminStatus = 'Active' | 'Disabled';

export interface AuthAdmin {
  id: number;
  username: string;
  displayName: string;
  role: AdminRole;
  status: AdminStatus;
  createdAt: string;
  updatedAt: string;
  lastLoginAt: string | null;
}

export function getAuthToken(): string {
  return localStorage.getItem(TOKEN_KEY) ?? '';
}

export function setAuthToken(token: string): void {
  localStorage.setItem(TOKEN_KEY, token);
}

export function clearAuthToken(): void {
  localStorage.removeItem(TOKEN_KEY);
}

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code?: string,
  ) {
    super(message);
  }
}

export async function apiFetch<T = unknown>(
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const headers = new Headers(init.headers ?? undefined);
  if (!headers.has('Content-Type') && init.body) {
    headers.set('Content-Type', 'application/json');
  }

  const token = getAuthToken();
  if (token) headers.set('Authorization', `Bearer ${token}`);

  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    headers,
  });

  let payload: any = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }

  if (response.status === 401 && !path.startsWith('/auth/login')) {
    clearAuthToken();
    if (!window.location.pathname.startsWith('/login') && !window.location.pathname.startsWith('/liff/')) {
      window.location.assign('/login');
    }
  }

  if (!response.ok) {
    throw new ApiError(
      payload?.error?.message ?? 'คำขอล้มเหลว',
      response.status,
      payload?.error?.code,
    );
  }

  return payload as T;
}
