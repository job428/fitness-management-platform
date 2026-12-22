import type { NextFunction, Request, Response } from 'express';
import { randomUUID } from 'node:crypto';

import { AuthService } from './auth.service.js';

const authService = new AuthService();

const PUBLIC_API_RULES: Array<{ method: string; pattern: RegExp }> = [
  { method: 'POST', pattern: /^\/auth\/login\/?$/ },
  { method: 'GET', pattern: /^\/auth\/status\/?$/ },
  { method: 'GET', pattern: /^\/line-registration\/config\/?$/ },
  { method: 'POST', pattern: /^\/line-registration\/?$/ },
  { method: 'POST', pattern: /^\/line-registration\/qr\/?$/ },
  { method: 'POST', pattern: /^\/qr-codes\/redeem\/?$/ },
  { method: 'POST', pattern: /^\/checkins\/?$/ },
  { method: 'GET', pattern: /^\/checkins\/preview\/[^/]+\/?$/ },
  { method: 'POST', pattern: /^\/fingerprints\/scan\/?$/ },
  { method: 'POST', pattern: /^\/fingerprints\/mock-scan\/?$/ },
  { method: 'GET', pattern: /^\/fingerprints\/device\/progress\/?$/ },
  { method: 'POST', pattern: /^\/fingerprints\/device\/capture\/?$/ },
  { method: 'POST', pattern: /^\/fingerprints\/device\/raw-capture\/?$/ },
  { method: 'POST', pattern: /^\/fingerprints\/device\/scan\/?$/ },
  { method: 'GET', pattern: /^\/fingerprints\/device\/identify-templates\/?$/ },
  { method: 'GET', pattern: /^\/scanner-events\/stream\/?$/ },
  { method: 'POST', pattern: /^\/scanner-events\/?$/ },
  { method: 'POST', pattern: /^\/scanner-events\/fingerprint\/?$/ },
  { method: 'GET', pattern: /^\/kiosk\/members\/[^/]+\/card\/?$/ },
];

function extractBearerToken(req: Request): string | undefined {
  const header = req.header('authorization') ?? '';
  if (header.startsWith('Bearer ')) {
    const token = header.slice('Bearer '.length).trim();
    if (token) return token;
  }
  const queryToken = typeof req.query.access_token === 'string' ? req.query.access_token.trim() : '';
  return queryToken || undefined;
}

export function isPublicApiRequest(method: string, path: string): boolean {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return PUBLIC_API_RULES.some(
    (rule) => rule.method === method.toUpperCase() && rule.pattern.test(normalizedPath),
  );
}

export async function requireAdminAuth(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    if (isPublicApiRequest(req.method, req.path)) {
      next();
      return;
    }

    const token = extractBearerToken(req);
    const admin = await authService.resolveSession(token);
    if (!admin || !token) {
      res.status(401).json({
        error: {
          code: 'UNAUTHORIZED',
          message: 'กรุณาเข้าสู่ระบบก่อนใช้งาน',
          details: [],
          requestId: randomUUID(),
        },
      });
      return;
    }

    req.admin = admin;
    req.adminSessionToken = token;
    next();
  } catch (error) {
    next(error);
  }
}

export { authService, extractBearerToken };
