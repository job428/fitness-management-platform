import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise';

import { mysqlPool } from '../../db/mysql.js';
import type { CreateMembershipRecord, MembershipListQuery, MembershipListResult } from './membership.types.js';
import { mapRowToMembership, type MembershipRow } from './membership.entity.js';

const sortByColumnMap: Record<MembershipListQuery['sortBy'], string> = {
  createdAt: 'm.created_at',
  startDate: 'm.start_date',
  expireDate: 'm.expire_date',
  remainingDays: 'm.remaining_days',
  memberName: "CONCAT(mem.first_name, ' ', mem.last_name)",
  packageName: 'pkg.package_name',
};

interface CountRow extends RowDataPacket {
  total: number;
}

export class MembershipRepository {
  private async ensureColumn(columnName: string, definition: string): Promise<void> {
    const [rows] = await mysqlPool.query<Array<RowDataPacket & { count: number }>>(
      `
      SELECT COUNT(*) AS count
      FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE()
        AND TABLE_NAME = 'member_memberships'
        AND COLUMN_NAME = ?
      `,
      [columnName],
    );

    if ((rows[0]?.count ?? 0) > 0) return;
    await mysqlPool.query(`ALTER TABLE member_memberships ADD COLUMN ${columnName} ${definition}`);
  }

  async ensureSchema(): Promise<void> {
    await mysqlPool.query(`
      CREATE TABLE IF NOT EXISTS member_memberships (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
        member_id CHAR(36) NOT NULL,
        package_id BIGINT UNSIGNED NOT NULL,
        start_date DATE NOT NULL,
        expire_date DATE NOT NULL,
        status VARCHAR(16) NOT NULL DEFAULT 'Active',
        remaining_days INT UNSIGNED NOT NULL DEFAULT 0,
        remaining_visits INT NULL,
        remark TEXT NULL,
        is_deleted TINYINT(1) NOT NULL DEFAULT 0,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (id),
        KEY idx_member_memberships_member_id (member_id),
        KEY idx_member_memberships_package_id (package_id),
        KEY idx_member_memberships_status (status),
        KEY idx_member_memberships_expire_date (expire_date),
        KEY idx_member_memberships_created_at (created_at),
        UNIQUE KEY uq_member_memberships_member_active (member_id, status, is_deleted)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    await this.ensureColumn('member_id', 'CHAR(36) NOT NULL');
    await this.ensureColumn('remaining_days', 'INT UNSIGNED NOT NULL DEFAULT 0');
    await this.ensureColumn('remaining_visits', 'INT NULL');
    await this.ensureColumn('remark', 'TEXT NULL');
    await this.ensureColumn('is_deleted', 'TINYINT(1) NOT NULL DEFAULT 0');
    await this.ensureColumn('created_at', 'TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP');
    await this.ensureColumn('updated_at', 'TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP');

    await this.syncDerivedFields();
  }

  async syncDerivedFields(): Promise<void> {
    await mysqlPool.query(`
      UPDATE member_memberships
      SET
        remaining_days = GREATEST(DATEDIFF(expire_date, CURRENT_DATE()), 0),
        status = CASE
          WHEN status = 'Active' AND expire_date < CURRENT_DATE() THEN 'Expired'
          ELSE status
        END
      WHERE is_deleted = 0
    `);
  }

  async findMany(query: MembershipListQuery): Promise<MembershipListResult> {
    const { whereSql, params } = buildWhereClause(query);
    const orderByColumn = sortByColumnMap[query.sortBy];
    const orderByDirection = query.sortOrder.toUpperCase();
    const offset = (query.page - 1) * query.limit;

    const [countRows] = await mysqlPool.query<CountRow[]>(
      `
      SELECT COUNT(*) AS total
      FROM member_memberships m
      INNER JOIN members mem ON mem.id = m.member_id
      INNER JOIN membership_packages pkg ON pkg.id = m.package_id
      ${whereSql}
      `,
      params,
    );

    const totalItems = countRows[0]?.total ?? 0;

    const [rows] = await mysqlPool.query<MembershipRow[]>(
      `
      SELECT
        m.id,
        m.member_id,
        m.package_id,
        mem.member_code,
        mem.first_name,
        mem.last_name,
        mem.phone,
        pkg.package_code,
        pkg.package_name,
        pkg.price,
        pkg.duration_days,
        pkg.session_limit,
        pkg.color,
        m.start_date,
        m.expire_date,
        m.status,
        m.remaining_days,
        m.remaining_visits,
        m.remark,
        m.is_deleted,
        m.created_at,
        m.updated_at
      FROM member_memberships m
      INNER JOIN members mem ON mem.id = m.member_id
      INNER JOIN membership_packages pkg ON pkg.id = m.package_id
      ${whereSql}
      ORDER BY ${orderByColumn} ${orderByDirection}
      LIMIT ? OFFSET ?
      `,
      [...params, query.limit, offset],
    );

    const data = rows.map(mapRowToMembership);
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

  async findById(id: number): Promise<MembershipRow | null> {
    const [rows] = await mysqlPool.query<MembershipRow[]>(
      `
      SELECT
        m.id,
        m.member_id,
        m.package_id,
        mem.member_code,
        mem.first_name,
        mem.last_name,
        mem.phone,
        pkg.package_code,
        pkg.package_name,
        pkg.price,
        pkg.duration_days,
        pkg.session_limit,
        pkg.color,
        m.start_date,
        m.expire_date,
        m.status,
        m.remaining_days,
        m.remaining_visits,
        m.remark,
        m.is_deleted,
        m.created_at,
        m.updated_at
      FROM member_memberships m
      INNER JOIN members mem ON mem.id = m.member_id
      INNER JOIN membership_packages pkg ON pkg.id = m.package_id
      WHERE m.id = ? AND m.is_deleted = 0
      LIMIT 1
      `,
      [id],
    );

    return rows[0] ?? null;
  }

  async findCurrentByMemberId(memberId: string): Promise<MembershipRow | null> {
    const [rows] = await mysqlPool.query<MembershipRow[]>(
      `
      SELECT
        m.id,
        m.member_id,
        m.package_id,
        mem.member_code,
        mem.first_name,
        mem.last_name,
        mem.phone,
        pkg.package_code,
        pkg.package_name,
        pkg.price,
        pkg.duration_days,
        pkg.session_limit,
        pkg.color,
        m.start_date,
        m.expire_date,
        m.status,
        m.remaining_days,
        m.remaining_visits,
        m.remark,
        m.is_deleted,
        m.created_at,
        m.updated_at
      FROM member_memberships m
      INNER JOIN members mem ON mem.id = m.member_id
      INNER JOIN membership_packages pkg ON pkg.id = m.package_id
      WHERE m.member_id = ? AND m.is_deleted = 0 AND m.status = 'Active'
      ORDER BY m.expire_date DESC, m.created_at DESC
      LIMIT 1
      `,
      [memberId],
    );

    return rows[0] ?? null;
  }

  async findActiveByMemberId(memberId: string): Promise<MembershipRow | null> {
    return this.findCurrentByMemberId(memberId);
  }

  async create(input: CreateMembershipRecord): Promise<MembershipRow> {
    const [result] = await mysqlPool.query<ResultSetHeader>(
      `
      INSERT INTO member_memberships (
        member_id,
        package_id,
        start_date,
        expire_date,
        status,
        remaining_days,
        remaining_visits,
        remark,
        is_deleted
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0)
      `,
      [
        input.memberId,
        input.packageId,
        input.startDate,
        input.expireDate,
        input.status,
        input.remainingDays,
        input.remainingVisits,
        input.remark ?? null,
      ],
    );

    const created = await this.findById(Number(result.insertId));
    if (!created) throw new Error('Failed to read created membership');
    return created;
  }

  async update(id: number, input: CreateMembershipRecord): Promise<MembershipRow | null> {
    const [result] = await mysqlPool.query<ResultSetHeader>(
      `
      UPDATE member_memberships
      SET
        member_id = ?,
        package_id = ?,
        start_date = ?,
        expire_date = ?,
        status = ?,
        remaining_days = ?,
        remaining_visits = ?,
        remark = ?
      WHERE id = ? AND is_deleted = 0
      `,
      [
        input.memberId,
        input.packageId,
        input.startDate,
        input.expireDate,
        input.status,
        input.remainingDays,
        input.remainingVisits,
        input.remark ?? null,
        id,
      ],
    );

    if (result.affectedRows === 0) return null;
    return this.findById(id);
  }

  async updateRemainingVisits(id: number, remainingVisits: number | null): Promise<MembershipRow | null> {
    const [result] = await mysqlPool.query<ResultSetHeader>(
      `
      UPDATE member_memberships
      SET remaining_visits = ?
      WHERE id = ? AND is_deleted = 0
      `,
      [remainingVisits, id],
    );

    if (result.affectedRows === 0) return null;
    return this.findById(id);
  }

  async softDelete(id: number): Promise<boolean> {
    const [result] = await mysqlPool.query<ResultSetHeader>(
      `
      UPDATE member_memberships
      SET is_deleted = 1
      WHERE id = ? AND is_deleted = 0
      `,
      [id],
    );

    return result.affectedRows > 0;
  }
}

function buildWhereClause(query: MembershipListQuery): { whereSql: string; params: Array<string | number> } {
  const clauses: string[] = ['m.is_deleted = 0'];
  const params: Array<string | number> = [];

  if (query.memberId) {
    clauses.push('m.member_id = ?');
    params.push(query.memberId);
  }

  if (query.status) {
    clauses.push('m.status = ?');
    params.push(query.status);
  }

  if (query.q) {
    clauses.push('(mem.member_code LIKE ? OR mem.first_name LIKE ? OR mem.last_name LIKE ? OR pkg.package_name LIKE ? OR pkg.package_code LIKE ? OR m.remark LIKE ?)');
    const term = `%${query.q}%`;
    params.push(term, term, term, term, term, term);
  }

  return { whereSql: `WHERE ${clauses.join(' AND ')}`, params };
}
