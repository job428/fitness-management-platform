import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise';

import { mysqlPool } from '../../db/mysql.js';
import type { AdminRecord, AdminRole, AdminStatus, CreateAdminInput, UpdateAdminInput } from './auth.types.js';

interface AdminRow extends RowDataPacket {
  id: number;
  username: string;
  display_name: string;
  role: AdminRole;
  status: AdminStatus;
  password_hash: string;
  created_at: Date | string;
  updated_at: Date | string;
  last_login_at: Date | string | null;
}

interface SessionRow extends RowDataPacket {
  id: number;
  admin_id: number;
  token_hash: string;
  expires_at: Date | string;
}

function mapAdmin(row: AdminRow): AdminRecord {
  return {
    id: Number(row.id),
    username: row.username,
    displayName: row.display_name,
    role: row.role,
    status: row.status,
    passwordHash: row.password_hash,
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
    lastLoginAt: row.last_login_at ? new Date(row.last_login_at).toISOString() : null,
  };
}

export class AuthRepository {
  async ensureSchema(): Promise<void> {
    await mysqlPool.query(`
      CREATE TABLE IF NOT EXISTS admins (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
        username VARCHAR(64) NOT NULL,
        display_name VARCHAR(120) NOT NULL,
        role VARCHAR(16) NOT NULL DEFAULT 'admin',
        status VARCHAR(16) NOT NULL DEFAULT 'Active',
        password_hash VARCHAR(255) NOT NULL,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        last_login_at TIMESTAMP NULL,
        PRIMARY KEY (id),
        UNIQUE KEY uq_admins_username (username)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    await mysqlPool.query(`
      CREATE TABLE IF NOT EXISTS admin_sessions (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
        admin_id BIGINT UNSIGNED NOT NULL,
        token_hash CHAR(64) NOT NULL,
        expires_at TIMESTAMP NOT NULL,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (id),
        UNIQUE KEY uq_admin_sessions_token (token_hash),
        KEY idx_admin_sessions_admin (admin_id),
        KEY idx_admin_sessions_expires (expires_at),
        CONSTRAINT fk_admin_sessions_admin FOREIGN KEY (admin_id) REFERENCES admins(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);
  }

  async countAdmins(): Promise<number> {
    const [rows] = await mysqlPool.query<RowDataPacket[]>(`SELECT COUNT(*) AS total FROM admins`);
    return Number(rows[0]?.total ?? 0);
  }

  async listAdmins(): Promise<AdminRecord[]> {
    const [rows] = await mysqlPool.query<AdminRow[]>(
      `SELECT * FROM admins ORDER BY FIELD(role, 'owner', 'admin'), username ASC`,
    );
    return rows.map(mapAdmin);
  }

  async findById(id: number): Promise<AdminRecord | null> {
    const [rows] = await mysqlPool.query<AdminRow[]>(`SELECT * FROM admins WHERE id = ? LIMIT 1`, [id]);
    return rows[0] ? mapAdmin(rows[0]) : null;
  }

  async findByUsername(username: string): Promise<AdminRecord | null> {
    const [rows] = await mysqlPool.query<AdminRow[]>(
      `SELECT * FROM admins WHERE username = ? LIMIT 1`,
      [username],
    );
    return rows[0] ? mapAdmin(rows[0]) : null;
  }

  async createAdmin(input: {
    username: string;
    displayName: string;
    role: AdminRole;
    passwordHash: string;
  }): Promise<AdminRecord> {
    const [result] = await mysqlPool.execute<ResultSetHeader>(
      `INSERT INTO admins (username, display_name, role, status, password_hash)
       VALUES (?, ?, ?, 'Active', ?)`,
      [input.username, input.displayName, input.role, input.passwordHash],
    );
    const created = await this.findById(Number(result.insertId));
    if (!created) throw new Error('สร้างแอดมินไม่สำเร็จ');
    return created;
  }

  async updateAdmin(
    id: number,
    input: {
      displayName?: string;
      role?: AdminRole;
      status?: AdminStatus;
      passwordHash?: string;
    },
  ): Promise<AdminRecord | null> {
    const current = await this.findById(id);
    if (!current) return null;

    await mysqlPool.execute(
      `UPDATE admins
          SET display_name = ?,
              role = ?,
              status = ?,
              password_hash = ?,
              updated_at = CURRENT_TIMESTAMP
        WHERE id = ?`,
      [
        input.displayName ?? current.displayName,
        input.role ?? current.role,
        input.status ?? current.status,
        input.passwordHash ?? current.passwordHash,
        id,
      ],
    );
    return this.findById(id);
  }

  async deleteAdmin(id: number): Promise<boolean> {
    const [result] = await mysqlPool.execute<ResultSetHeader>(`DELETE FROM admins WHERE id = ?`, [id]);
    return result.affectedRows > 0;
  }

  async touchLogin(id: number): Promise<void> {
    await mysqlPool.execute(`UPDATE admins SET last_login_at = CURRENT_TIMESTAMP WHERE id = ?`, [id]);
  }

  async createSession(adminId: number, tokenHash: string, expiresAt: Date): Promise<void> {
    await mysqlPool.execute(
      `INSERT INTO admin_sessions (admin_id, token_hash, expires_at) VALUES (?, ?, ?)`,
      [adminId, tokenHash, expiresAt],
    );
  }

  async findSessionByTokenHash(tokenHash: string): Promise<{ adminId: number; expiresAt: Date } | null> {
    const [rows] = await mysqlPool.query<SessionRow[]>(
      `SELECT admin_id, expires_at FROM admin_sessions WHERE token_hash = ? LIMIT 1`,
      [tokenHash],
    );
    if (!rows[0]) return null;
    return { adminId: Number(rows[0].admin_id), expiresAt: new Date(rows[0].expires_at) };
  }

  async deleteSessionByTokenHash(tokenHash: string): Promise<void> {
    await mysqlPool.execute(`DELETE FROM admin_sessions WHERE token_hash = ?`, [tokenHash]);
  }

  async deleteSessionsForAdmin(adminId: number): Promise<void> {
    await mysqlPool.execute(`DELETE FROM admin_sessions WHERE admin_id = ?`, [adminId]);
  }

  async deleteExpiredSessions(): Promise<void> {
    await mysqlPool.execute(`DELETE FROM admin_sessions WHERE expires_at < NOW()`);
  }
}
