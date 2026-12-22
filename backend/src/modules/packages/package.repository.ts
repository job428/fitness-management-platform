import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise';

import { mysqlPool } from '../../db/mysql.js';
import type { CreatePackageInput, PackageListQuery, PackageListResult } from './package.types.js';
import { mapRowToPackage, type PackageRow } from './package.entity.js';

const sortByColumnMap: Record<PackageListQuery['sortBy'], string> = {
  createdAt: 'p.created_at',
  packageName: 'p.package_name',
  packageCode: 'p.package_code',
  price: 'p.price',
  durationDays: 'p.duration_days',
};

interface CountRow extends RowDataPacket {
  total: number;
}

export class PackageRepository {
  private async ensureColumn(columnName: string, definition: string): Promise<void> {
    const [rows] = await mysqlPool.query<Array<RowDataPacket & { count: number }>>(
      `
      SELECT COUNT(*) AS count
      FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE()
        AND TABLE_NAME = 'membership_packages'
        AND COLUMN_NAME = ?
      `,
      [columnName],
    );

    if ((rows[0]?.count ?? 0) > 0) {
      return;
    }

    await mysqlPool.query(`ALTER TABLE membership_packages ADD COLUMN ${columnName} ${definition}`);
  }

  async ensureSchema(): Promise<void> {
    await mysqlPool.query(`
      CREATE TABLE IF NOT EXISTS membership_packages (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
        package_code VARCHAR(64) NOT NULL,
        package_name VARCHAR(120) NOT NULL,
        price INT UNSIGNED NOT NULL,
        duration_days INT UNSIGNED NOT NULL,
        session_limit INT NULL,
        color VARCHAR(16) NOT NULL,
        description TEXT NULL,
        status VARCHAR(16) NOT NULL DEFAULT 'Active',
        is_deleted TINYINT(1) NOT NULL DEFAULT 0,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (id),
        UNIQUE KEY uq_membership_packages_code (package_code),
        KEY idx_membership_packages_status (status),
        KEY idx_membership_packages_created_at (created_at),
        KEY idx_membership_packages_name (package_name)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    await this.ensureColumn('session_limit', 'INT NULL');
    await this.ensureColumn('description', 'TEXT NULL');
    await this.ensureColumn('is_deleted', 'TINYINT(1) NOT NULL DEFAULT 0');
    await this.ensureColumn('created_at', 'TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP');
    await this.ensureColumn('updated_at', 'TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP');
  }

  async findMany(query: PackageListQuery): Promise<PackageListResult> {
    const { whereSql, params } = buildWhereClause(query);
    const orderByColumn = sortByColumnMap[query.sortBy];
    const orderByDirection = query.sortOrder.toUpperCase();
    const offset = (query.page - 1) * query.limit;

    const [countRows] = await mysqlPool.query<CountRow[]>(
      `
      SELECT COUNT(*) AS total
      FROM membership_packages p
      ${whereSql}
      `,
      params,
    );

    const totalItems = countRows[0]?.total ?? 0;

    const [rows] = await mysqlPool.query<PackageRow[]>(
      `
      SELECT
        p.id,
        p.package_code,
        p.package_name,
        p.price,
        p.duration_days,
        p.session_limit,
        p.color,
        p.description,
        p.status,
        p.is_deleted,
        p.created_at,
        p.updated_at
      FROM membership_packages p
      ${whereSql}
      ORDER BY ${orderByColumn} ${orderByDirection}
      LIMIT ? OFFSET ?
      `,
      [...params, query.limit, offset],
    );

    const data = rows.map(mapRowToPackage);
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

  async findById(id: number): Promise<PackageRow | null> {
    const [rows] = await mysqlPool.query<PackageRow[]>(
      `
      SELECT
        id,
        package_code,
        package_name,
        price,
        duration_days,
        session_limit,
        color,
        description,
        status,
        is_deleted,
        created_at,
        updated_at
      FROM membership_packages
      WHERE id = ? AND is_deleted = 0
      LIMIT 1
      `,
      [id],
    );

    return rows[0] ?? null;
  }

  async nextPackageCode(): Promise<string> {
    const [rows] = await mysqlPool.query<Array<RowDataPacket & { max_num: number | null }>>(
      `
      SELECT MAX(CAST(SUBSTRING(package_code, 5) AS UNSIGNED)) AS max_num
      FROM membership_packages
      WHERE package_code REGEXP '^PKG-[0-9]+$'
      `,
    );
    const next = Number(rows[0]?.max_num ?? 0) + 1;
    return `PKG-${String(next).padStart(4, '0')}`;
  }

  async create(input: CreatePackageInput): Promise<PackageRow> {
    const [result] = await mysqlPool.query<ResultSetHeader>(
      `
      INSERT INTO membership_packages (
        package_code,
        package_name,
        price,
        duration_days,
        session_limit,
        color,
        description,
        status,
        is_deleted
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0)
      `,
      [
        input.packageCode ?? '',
        input.packageName,
        input.price,
        input.durationDays,
        input.sessionLimit,
        input.color,
        input.description ?? null,
        input.status,
      ],
    );

    const created = await this.findById(Number(result.insertId));
    if (!created) {
      throw new Error('Failed to read created package');
    }

    return created;
  }

  async update(id: number, input: CreatePackageInput): Promise<PackageRow | null> {
    const [result] = await mysqlPool.query<ResultSetHeader>(
      `
      UPDATE membership_packages
      SET
        package_code = ?,
        package_name = ?,
        price = ?,
        duration_days = ?,
        session_limit = ?,
        color = ?,
        description = ?,
        status = ?
      WHERE id = ? AND is_deleted = 0
      `,
      [
        input.packageCode ?? '',
        input.packageName,
        input.price,
        input.durationDays,
        input.sessionLimit,
        input.color,
        input.description ?? null,
        input.status,
        id,
      ],
    );

    if (result.affectedRows === 0) {
      return null;
    }

    return this.findById(id);
  }

  async softDelete(id: number): Promise<boolean> {
    const [result] = await mysqlPool.query<ResultSetHeader>(
      `
      UPDATE membership_packages
      SET is_deleted = 1
      WHERE id = ? AND is_deleted = 0
      `,
      [id],
    );

    return result.affectedRows > 0;
  }
}

function buildWhereClause(query: PackageListQuery): { whereSql: string; params: Array<string | number> } {
  const clauses: string[] = ['p.is_deleted = 0'];
  const params: Array<string | number> = [];

  if (query.q) {
    clauses.push('(p.package_name LIKE ? OR p.package_code LIKE ? OR p.description LIKE ?)');
    const term = `%${query.q}%`;
    params.push(term, term, term);
  }

  if (query.status) {
    clauses.push('p.status = ?');
    params.push(query.status);
  }

  return {
    whereSql: `WHERE ${clauses.join(' AND ')}`,
    params,
  };
}
