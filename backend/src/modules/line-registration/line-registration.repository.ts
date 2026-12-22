import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { mysqlPool } from '../../db/mysql.js';
import type { LineRegistrationInput, LineRegistrationRow, RegistrationListItem } from './line-registration.types.js';

interface JoinedRow extends RowDataPacket, LineRegistrationRow { package_name: string; package_price: number; duration_days: number; }

export class LineRegistrationRepository {
  async ensureSchema(): Promise<void> {
    await mysqlPool.query(`CREATE TABLE IF NOT EXISTS line_registrations (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT, line_user_id VARCHAR(80) NOT NULL,
      first_name VARCHAR(100) NOT NULL, last_name VARCHAR(100) NOT NULL, phone VARCHAR(30) NOT NULL,
      gender VARCHAR(16) NOT NULL, birth_date DATE NULL, branch VARCHAR(100) NOT NULL,
      package_id BIGINT UNSIGNED NOT NULL, slip_data_url LONGTEXT NOT NULL,
      avatar_data_url LONGTEXT NULL,
      status VARCHAR(16) NOT NULL DEFAULT 'Pending', rejection_reason TEXT NULL,
      member_id VARCHAR(36) NULL, created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      reviewed_at TIMESTAMP NULL, PRIMARY KEY(id), KEY idx_line_user(line_user_id), KEY idx_status(status)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
    await this.ensureMemberIdColumn();
    await this.ensureAvatarColumn();
  }

  private async ensureAvatarColumn(): Promise<void> {
    const [rows] = await mysqlPool.query<RowDataPacket[]>(
      `SELECT COLUMN_NAME FROM information_schema.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'line_registrations' AND COLUMN_NAME = 'avatar_data_url' LIMIT 1`,
    );
    if (!rows[0]) {
      await mysqlPool.query(`ALTER TABLE line_registrations ADD COLUMN avatar_data_url LONGTEXT NULL AFTER slip_data_url`);
    }
  }

  // members.id is a UUID, so member_id must be VARCHAR; older installs created it as BIGINT.
  private async ensureMemberIdColumn(): Promise<void> {
    const [rows] = await mysqlPool.query<RowDataPacket[]>(
      `SELECT DATA_TYPE FROM information_schema.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'line_registrations' AND COLUMN_NAME = 'member_id' LIMIT 1`,
    );
    const dataType = String((rows[0] as { DATA_TYPE?: string } | undefined)?.DATA_TYPE ?? '').toLowerCase();
    if (dataType && dataType !== 'varchar') {
      await mysqlPool.query(`ALTER TABLE line_registrations MODIFY COLUMN member_id VARCHAR(36) NULL`);
    }
  }

  async create(input: LineRegistrationInput): Promise<number> {
    const [result] = await mysqlPool.execute<ResultSetHeader>(
      `INSERT INTO line_registrations (line_user_id, first_name, last_name, phone, gender, birth_date, branch, package_id, slip_data_url, avatar_data_url)
       VALUES (?, ?, ?, ?, ?, NULLIF(?, ''), ?, ?, ?, ?)`,
      [input.lineUserId, input.firstName, input.lastName, input.phone, input.gender, input.birthDate ?? '', input.branch, input.packageId, input.slipDataUrl, input.avatarDataUrl ?? null],
    );
    return result.insertId;
  }

  async findById(id: string): Promise<JoinedRow | null> {
    const [rows] = await mysqlPool.query<JoinedRow[]>(`SELECT r.*, p.package_name, p.price AS package_price, p.duration_days
      FROM line_registrations r LEFT JOIN membership_packages p ON p.id = r.package_id WHERE r.id = ? LIMIT 1`, [id]);
    return rows[0] ?? null;
  }

  async findLatestByLineUserId(lineUserId: string): Promise<JoinedRow | null> {
    const [rows] = await mysqlPool.query<JoinedRow[]>(`SELECT r.*, p.package_name, p.price AS package_price, p.duration_days
      FROM line_registrations r LEFT JOIN membership_packages p ON p.id = r.package_id WHERE r.line_user_id = ? ORDER BY r.id DESC LIMIT 1`, [lineUserId]);
    return rows[0] ?? null;
  }

  async list(status?: string): Promise<JoinedRow[]> {
    const [rows] = await mysqlPool.query<JoinedRow[]>(`SELECT r.*, p.package_name, p.price AS package_price, p.duration_days
      FROM line_registrations r LEFT JOIN membership_packages p ON p.id = r.package_id ${status ? 'WHERE r.status = ?' : ''} ORDER BY r.id DESC`, status ? [status] : []);
    return rows;
  }

  async approve(id: string, memberId: string): Promise<void> {
    await mysqlPool.execute(`UPDATE line_registrations SET status='Approved', member_id=?, reviewed_at=NOW(), rejection_reason=NULL WHERE id=?`, [memberId, id]);
  }

  async reject(id: string, reason: string): Promise<void> {
    await mysqlPool.execute(`UPDATE line_registrations SET status='Rejected', rejection_reason=?, reviewed_at=NOW() WHERE id=?`, [reason, id]);
  }

  async remove(id: string): Promise<void> {
    await mysqlPool.execute(`DELETE FROM line_registrations WHERE id=?`, [id]);
  }
}

export function mapRegistration(row: JoinedRow, options?: { includeSlip?: boolean }): RegistrationListItem {
  const includeSlip = options?.includeSlip !== false;
  return {
    id: row.id, lineUserId: row.line_user_id, firstName: row.first_name, lastName: row.last_name,
    phone: row.phone, gender: row.gender, birthDate: row.birth_date ?? '', branch: row.branch,
    packageId: String(row.package_id), packageName: row.package_name ?? '-', packagePrice: Number(row.package_price ?? 0),
    // Keep slip for admin review UI; avatar stays server-side only for member creation.
    slipDataUrl: includeSlip ? row.slip_data_url : '',
    status: row.status, rejectionReason: row.rejection_reason ?? '', memberId: row.member_id,
    createdAt: new Date(row.created_at).toISOString(), reviewedAt: row.reviewed_at ? new Date(row.reviewed_at).toISOString() : null,
  };
}
