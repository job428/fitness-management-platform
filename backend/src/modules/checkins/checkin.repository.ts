import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise';

import { mysqlPool } from '../../db/mysql.js';
import type { CheckInHistoryItem, CheckInListResult, CheckInRecord, CheckInSearchQuery } from './checkin.types.js';

interface CountRow extends RowDataPacket {
  total: number;
}

export interface CheckInRow extends RowDataPacket {
  id: number;
  member_id: string;
  membership_id: number | null;
  member_code: string;
  member_name: string;
  phone: string;
  branch: string;
  package_code: string | null;
  package_name: string | null;
  checked_in_at: Date | string;
  status: 'CheckedIn';
  remaining_visits_after: number | null;
  remark: string | null;
  avatar_url: string | null;
  created_at: Date | string;
  updated_at: Date | string;
}

function mapRow(row: CheckInRow): CheckInHistoryItem {
  return {
    id: row.id,
    memberId: row.member_id,
    membershipId: row.membership_id,
    memberCode: row.member_code,
    memberName: row.member_name,
    phone: row.phone,
    branch: row.branch,
    packageCode: row.package_code,
    packageName: row.package_name,
    checkedInAt: typeof row.checked_in_at === 'string' ? row.checked_in_at : row.checked_in_at.toISOString(),
    status: row.status,
    remainingVisitsAfter: row.remaining_visits_after,
    remark: row.remark ?? '',
    avatarUrl: row.avatar_url ?? '',
    createdAt: typeof row.created_at === 'string' ? row.created_at : row.created_at.toISOString(),
    updatedAt: typeof row.updated_at === 'string' ? row.updated_at : row.updated_at.toISOString(),
  };
}

export class CheckInRepository {
  async ensureSchema(): Promise<void> {
    await mysqlPool.query(`
      CREATE TABLE IF NOT EXISTS check_ins (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
        member_id CHAR(36) NOT NULL,
        membership_id BIGINT UNSIGNED NULL,
        member_code VARCHAR(32) NOT NULL,
        member_name VARCHAR(255) NOT NULL,
        phone VARCHAR(20) NOT NULL,
        branch VARCHAR(100) NOT NULL,
        package_code VARCHAR(32) NULL,
        package_name VARCHAR(255) NULL,
        checked_in_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        status VARCHAR(16) NOT NULL DEFAULT 'CheckedIn',
        remaining_visits_after INT NULL,
        remark TEXT NULL,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (id),
        KEY idx_check_ins_member_id (member_id),
        KEY idx_check_ins_membership_id (membership_id),
        KEY idx_check_ins_checked_in_at (checked_in_at)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);
  }

  async create(record: CheckInRecord): Promise<CheckInHistoryItem> {
    const [result] = await mysqlPool.query<ResultSetHeader>(
      `
      INSERT INTO check_ins (
        member_id,
        membership_id,
        member_code,
        member_name,
        phone,
        branch,
        package_code,
        package_name,
        checked_in_at,
        status,
        remaining_visits_after,
        remark
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
      [
        record.memberId,
        record.membershipId,
        record.memberCode,
        record.memberName,
        record.phone,
        record.branch,
        record.packageCode,
        record.packageName,
        record.checkedInAt,
        record.status,
        record.remainingVisitsAfter,
        record.remark ?? null,
      ],
    );

    return this.findById(Number(result.insertId)).then((row) => {
      if (!row) throw new Error('Failed to read created check-in record');
      return row;
    });
  }

  async findById(id: number): Promise<CheckInHistoryItem | null> {
    const [rows] = await mysqlPool.query<CheckInRow[]>(
      `
      SELECT
        id,
        member_id,
        membership_id,
        member_code,
        member_name,
        phone,
        branch,
        package_code,
        package_name,
        checked_in_at,
        status,
        remaining_visits_after,
        remark,
        (SELECT m.avatar_url FROM members m WHERE m.id = check_ins.member_id) AS avatar_url,
        created_at,
        updated_at
      FROM check_ins
      WHERE id = ?
      LIMIT 1
      `,
      [id],
    );

    return rows[0] ? mapRow(rows[0]) : null;
  }

  async findMany(query: CheckInSearchQuery): Promise<CheckInListResult> {
    const clauses: string[] = [];
    const params: Array<string | number> = [];

    if (query.memberId) {
      clauses.push('member_id = ?');
      params.push(query.memberId);
    }

    if (query.q) {
      clauses.push('(member_code LIKE ? OR member_name LIKE ? OR phone LIKE ? OR branch LIKE ?)');
      const like = `%${query.q}%`;
      params.push(like, like, like, like);
    }

    const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const offset = (query.page - 1) * query.limit;

    const [countRows] = await mysqlPool.query<CountRow[]>(
      `SELECT COUNT(*) AS total FROM check_ins ${whereSql}`,
      params,
    );

    const totalItems = countRows[0]?.total ?? 0;
    const [rows] = await mysqlPool.query<CheckInRow[]>(
      `
      SELECT
        id,
        member_id,
        membership_id,
        member_code,
        member_name,
        phone,
        branch,
        package_code,
        package_name,
        checked_in_at,
        status,
        remaining_visits_after,
        remark,
        (SELECT m.avatar_url FROM members m WHERE m.id = check_ins.member_id) AS avatar_url,
        created_at,
        updated_at
      FROM check_ins
      ${whereSql}
      ORDER BY checked_in_at DESC, id DESC
      LIMIT ? OFFSET ?
      `,
      [...params, query.limit, offset],
    );

    const data = rows.map(mapRow);
    const totalPages = totalItems === 0 ? 0 : Math.ceil(totalItems / query.limit);

    return {
      data,
      meta: {
        page: query.page,
        limit: query.limit,
        totalItems,
        totalPages,
        hasNext: query.page < totalPages,
        hasPrev: query.page > 1,
      },
    };
  }

  async hasCheckInOnBangkokDay(memberId: string, bangkokDay: string): Promise<boolean> {
    // checked_in_at ถูกบันทึกเป็นเวลาไทยอยู่แล้ว จึงเทียบ DATE โดยตรง
    const [rows] = await mysqlPool.query<Array<RowDataPacket & { total: number }>>(
      `
      SELECT COUNT(*) AS total
      FROM check_ins
      WHERE member_id = ?
        AND DATE(checked_in_at) = ?
      `,
      [memberId, bangkokDay],
    );
    return Number(rows[0]?.total ?? 0) > 0;
  }

  async findRecentByMemberId(memberId: string, limit = 5): Promise<CheckInHistoryItem[]> {
    const [rows] = await mysqlPool.query<CheckInRow[]>(
      `
      SELECT
        id,
        member_id,
        membership_id,
        member_code,
        member_name,
        phone,
        branch,
        package_code,
        package_name,
        checked_in_at,
        status,
        remaining_visits_after,
        remark,
        (SELECT m.avatar_url FROM members m WHERE m.id = check_ins.member_id) AS avatar_url,
        created_at,
        updated_at
      FROM check_ins
      WHERE member_id = ?
      ORDER BY checked_in_at DESC, id DESC
      LIMIT ?
      `,
      [memberId, limit],
    );

    return rows.map(mapRow);
  }
}