import { createHash } from 'node:crypto';
import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { mysqlPool } from '../../db/mysql.js';

export interface QrTokenRow extends RowDataPacket {
  id: number;
  member_id: string;
  token_hash: string;
  issued_at: Date | string;
  expires_at: Date | string;
  used_at: Date | string | null;
}

export function hashQrToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export class QrCodeRepository {
  async ensureSchema(): Promise<void> {
    await mysqlPool.query(`
      CREATE TABLE IF NOT EXISTS member_qr_tokens (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
        member_id VARCHAR(64) NOT NULL,
        token_hash CHAR(64) NOT NULL,
        issued_at DATETIME NOT NULL,
        expires_at DATETIME NOT NULL,
        used_at DATETIME NULL,
        PRIMARY KEY (id),
        UNIQUE KEY uq_member_qr_token_hash (token_hash),
        KEY idx_member_qr_member_id (member_id),
        KEY idx_member_qr_expires_at (expires_at)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);
  }

  async create(memberId: string, token: string, issuedAt: string, expiresAt: string): Promise<void> {
    await mysqlPool.query<ResultSetHeader>(
      `INSERT INTO member_qr_tokens (member_id, token_hash, issued_at, expires_at) VALUES (?, ?, ?, ?)`,
      [memberId, hashQrToken(token), issuedAt, expiresAt],
    );
  }

  async findValid(token: string): Promise<QrTokenRow | null> {
    const [rows] = await mysqlPool.query<QrTokenRow[]>(
      `SELECT id, member_id, token_hash, issued_at, expires_at, used_at
       FROM member_qr_tokens
       WHERE token_hash = ? AND expires_at > UTC_TIMESTAMP()
       LIMIT 1`,
      [hashQrToken(token)],
    );
    return rows[0] ?? null;
  }

  async markUsed(id: number): Promise<boolean> {
    const [result] = await mysqlPool.query<ResultSetHeader>(
      `UPDATE member_qr_tokens SET used_at = UTC_TIMESTAMP() WHERE id = ? AND used_at IS NULL AND expires_at > UTC_TIMESTAMP()`,
      [id],
    );
    return result.affectedRows === 1;
  }

  /** บันทึกเวลาใช้งานล่าสุด โดยไม่ล็อกให้ใช้ได้ครั้งเดียว */
  async touchUsed(id: number): Promise<void> {
    await mysqlPool.query<ResultSetHeader>(
      `UPDATE member_qr_tokens SET used_at = UTC_TIMESTAMP() WHERE id = ? AND expires_at > UTC_TIMESTAMP()`,
      [id],
    );
  }

  // คืนโทเคนกลับให้ใช้ได้อีกครั้ง (ใช้เมื่อเช็คอินล้มเหลวหลังจองโทเคนไปแล้ว)
  async release(id: number): Promise<void> {
    await mysqlPool.query<ResultSetHeader>(`UPDATE member_qr_tokens SET used_at = NULL WHERE id = ?`, [id]);
  }
}
