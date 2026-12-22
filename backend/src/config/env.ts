import * as dotenv from 'dotenv';

dotenv.config();

function required(name: string, fallback?: string): string {
  const value = process.env[name] ?? fallback;
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

function numberFromEnv(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) {
    return fallback;
  }

  const parsed = Number(raw);
  if (Number.isNaN(parsed)) {
    throw new Error(`Environment variable ${name} must be a number`);
  }

  return parsed;
}

export const env = {
  nodeEnv: process.env.NODE_ENV ?? 'development',
  port: numberFromEnv('PORT', 4000),
  corsOrigin: required('CORS_ORIGIN', 'http://localhost:5173'),
  // In production set a long random secret; it encrypts every member QR token.
  qrTokenSecret: required('QR_TOKEN_SECRET', 'development-only-change-this-secret'),
  mysql: {
    host: required('MYSQL_HOST', 'localhost'),
    port: numberFromEnv('MYSQL_PORT', 3306),
    user: required('MYSQL_USER', 'fitness'),
    password: required('MYSQL_PASSWORD', 'fitness123'),
    database: required('MYSQL_DATABASE', 'fitness_platform'),
  },
  line: {
    channelAccessToken: process.env.LINE_CHANNEL_ACCESS_TOKEN ?? '',
    registerLiffId: process.env.LINE_REGISTER_LIFF_ID ?? '',
    checkinLiffId: process.env.LINE_CHECKIN_LIFF_ID ?? '',
    approvedRichMenuId: process.env.LINE_APPROVED_RICH_MENU_ID ?? '',
  },
  payment: {
    bankName: process.env.PAYMENT_BANK_NAME ?? 'กรุณาตั้งค่า PAYMENT_BANK_NAME',
    accountName: process.env.PAYMENT_ACCOUNT_NAME ?? 'กรุณาตั้งค่า PAYMENT_ACCOUNT_NAME',
    accountNumber: process.env.PAYMENT_ACCOUNT_NUMBER ?? 'กรุณาตั้งค่า PAYMENT_ACCOUNT_NUMBER',
    qrCodeUrl: process.env.PAYMENT_QR_CODE_URL ?? '',
  },
  auth: {
    // Used only to seed the first owner when the admins table is empty.
    bootstrapUsername: process.env.ADMIN_BOOTSTRAP_USERNAME ?? 'admin',
    bootstrapPassword: process.env.ADMIN_BOOTSTRAP_PASSWORD ?? 'ChangeMeNow!',
  },
} as const;
