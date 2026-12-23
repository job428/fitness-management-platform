import express from 'express';
import cors from 'cors';
import type { NextFunction, Request, Response } from 'express';

import { env } from './config/env.js';
import { pingDatabase } from './db/mysql.js';
import { createAuthRouter } from './modules/auth/auth.routes.js';
import { requireAdminAuth } from './modules/auth/auth.middleware.js';
import { createMemberRouter } from './modules/members/member.routes.js';
import { createPackageRouter } from './modules/packages/package.routes.js';
import { createMembershipRouter } from './modules/memberships/membership.routes.js';
import { createCheckInRouter } from './modules/checkins/checkin.routes.js';
import { createFingerprintRouter } from './modules/fingerprints/fingerprint.routes.js';
import { createScannerRouter } from './modules/scanner/scanner.routes.js';
import { createQrCodeRouter } from './modules/qrcodes/qr-code.routes.js';
import { createLineRegistrationRouter } from './modules/line-registration/line-registration.routes.js';
import { createSettingsRouter } from './modules/settings/settings.routes.js';
import { createReportRouter } from './modules/reports/report.routes.js';
import { createFinanceRouter } from './modules/finance/finance.routes.js';

export const app = express();

const allowedOrigins = env.corsOrigin
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean)
  .concat(['http://127.0.0.1:5173']);

// โดเมน tunnel สาธารณะที่ใช้เทส (ngrok / Tailscale Funnel) — ใช้เฉพาะช่วงพัฒนา
const ALLOWED_TUNNEL_SUFFIXES = [/\.ngrok-free\.app$/i, /\.ngrok-free\.dev$/i, /\.ts\.net$/i, /\.kepsap\.com$/i];

// dev/preview บนเครื่องเดียวกันใช้ได้ทุกพอร์ต (5173 dev, 4173 vite preview)
const LOCAL_ORIGIN = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i;

const isAllowedOrigin = (origin?: string): boolean => {
  if (!origin) return true;
  if (allowedOrigins.includes(origin)) return true;
  if (LOCAL_ORIGIN.test(origin)) return true;
  try {
    const { hostname } = new URL(origin);
    return ALLOWED_TUNNEL_SUFFIXES.some((suffix) => suffix.test(hostname));
  } catch {
    return false;
  }
};
app.use(
  cors({
    origin(origin, callback) {
      if (isAllowedOrigin(origin)) {
        callback(null, true);
        return;
      }

      callback(new Error(`CORS blocked for origin: ${origin}`));
    },
  }),
);
app.use(express.json({ limit: '12mb' }));

app.get('/api/health', (_req: Request, res: Response) => {
  res.json({ status: 'ok', service: 'backend' });
});

app.get('/api/health/db', async (_req: Request, res: Response) => {
  try {
    await pingDatabase();
    res.json({ status: 'ok', database: 'connected' });
  } catch (error) {
    res.status(500).json({
      status: 'error',
      database: 'disconnected',
      message: error instanceof Error ? error.message : 'Unknown database error',
    });
  }
});

app.use('/api/v1', requireAdminAuth);
app.use('/api/v1', createAuthRouter());
app.use('/api/v1', createMemberRouter());
app.use('/api/v1', createPackageRouter());
app.use('/api/v1', createMembershipRouter());
app.use('/api/v1', createCheckInRouter());
app.use('/api/v1', createFingerprintRouter());
app.use('/api/v1', createScannerRouter());
app.use('/api/v1', createQrCodeRouter());
app.use('/api/v1', createLineRegistrationRouter());
app.use('/api/v1', createSettingsRouter());
app.use('/api/v1', createReportRouter());
app.use('/api/v1', createFinanceRouter());

app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
  const raw = error instanceof Error ? error.message : 'Unknown server error';
  const mysqlCode = typeof error === 'object' && error && 'code' in error ? String((error as { code?: unknown }).code ?? '') : '';
  const isDupMembership =
    mysqlCode === 'ER_DUP_ENTRY' || /Duplicate entry.*uq_member_mem|member_memberships/i.test(raw);

  const message = isDupMembership
    ? 'ข้อมูลแพ็กเกจสมาชิกขัดแย้งในระบบ — กรุณาลองใหม่หรือติดต่อพนักงาน'
    : /Duplicate entry/i.test(raw)
      ? 'ข้อมูลซ้ำในระบบ — กรุณาลองใหม่หรือติดต่อพนักงาน'
      : raw;

  res.status(isDupMembership ? 409 : 500).json({
    error: {
      code: isDupMembership ? 'MEMBERSHIP_CONFLICT' : 'INTERNAL_SERVER_ERROR',
      message,
      details: [],
      requestId: 'req_unknown',
    },
  });
});
