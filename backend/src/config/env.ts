import dotenv from 'dotenv';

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
  mysql: {
    host: required('MYSQL_HOST', 'localhost'),
    port: numberFromEnv('MYSQL_PORT', 3306),
    user: required('MYSQL_USER', 'fitness'),
    password: required('MYSQL_PASSWORD', 'fitness123'),
    database: required('MYSQL_DATABASE', 'fitness_platform'),
  },
} as const;
