import * as mysql from 'mysql2/promise';

import { env } from '../config/env.js';

export const mysqlPool = mysql.createPool({
  host: env.mysql.host,
  port: env.mysql.port,
  user: env.mysql.user,
  password: env.mysql.password,
  database: env.mysql.database,
  charset: 'utf8mb4',
  waitForConnections: true,
  connectionLimit: 10,
  enableKeepAlive: true,
});

export async function pingDatabase(): Promise<boolean> {
  const connection = await mysqlPool.getConnection();
  try {
    await connection.ping();
    return true;
  } finally {
    connection.release();
  }
}
