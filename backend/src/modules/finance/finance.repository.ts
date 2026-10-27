import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise';

import { mysqlPool } from '../../db/mysql.js';
import type {
  CreateFinanceEntryInput,
  DateRange,
  FinanceEntry,
  FinanceEntryType,
  FinanceSummary,
} from './finance.types.js';

interface FinanceRow extends RowDataPacket {
  id: number;
  entry_type: string;
  category: string;
  title: string;
  amount: number;
  entry_date: Date | string;
  note: string | null;
  created_at: Date | string;
}

interface SummaryRow extends RowDataPacket {
  income: number | string | null;
  expense: number | string | null;
  entryCount: number | string | null;
}

function toIsoDay(value: Date | string): string {
  if (value instanceof Date) {
    const year = value.getFullYear();
    const month = `${value.getMonth() + 1}`.padStart(2, '0');
    const day = `${value.getDate()}`.padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  return String(value).slice(0, 10);
}

function toNumber(value: number | string | null | undefined): number {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

function mapRow(row: FinanceRow): FinanceEntry {
  return {
    id: Number(row.id),
    type: row.entry_type === 'expense' ? 'expense' : 'income',
    category: row.category,
    title: row.title,
    amount: Number(row.amount),
    entryDate: toIsoDay(row.entry_date),
    note: row.note,
    createdAt: String(row.created_at),
  };
}

export class FinanceRepository {
  async ensureSchema(): Promise<void> {
    await mysqlPool.query(`
      CREATE TABLE IF NOT EXISTS finance_entries (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
        entry_type VARCHAR(16) NOT NULL,
        category VARCHAR(64) NOT NULL,
        title VARCHAR(160) NOT NULL,
        amount INT UNSIGNED NOT NULL,
        entry_date DATE NOT NULL,
        note VARCHAR(255) NULL,
        is_deleted TINYINT(1) NOT NULL DEFAULT 0,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (id),
        KEY idx_finance_entries_type_date (entry_type, entry_date),
        KEY idx_finance_entries_date (entry_date)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);
  }

  async findMany(range: DateRange, type?: FinanceEntryType): Promise<FinanceEntry[]> {
    const params: Array<string> = [range.from, range.to];
    let typeSql = '';

    if (type) {
      typeSql = 'AND entry_type = ?';
      params.push(type);
    }

    const [rows] = await mysqlPool.query<FinanceRow[]>(
      `
      SELECT id, entry_type, category, title, amount, entry_date, note, created_at
      FROM finance_entries
      WHERE is_deleted = 0
        AND entry_date BETWEEN ? AND ?
        ${typeSql}
      ORDER BY entry_date DESC, id DESC
      LIMIT 500
      `,
      params,
    );

    return rows.map(mapRow);
  }

  async getSummary(range: DateRange): Promise<FinanceSummary> {
    const [rows] = await mysqlPool.query<SummaryRow[]>(
      `
      SELECT
        COALESCE(SUM(CASE WHEN entry_type = 'income' THEN amount ELSE 0 END), 0) AS income,
        COALESCE(SUM(CASE WHEN entry_type = 'expense' THEN amount ELSE 0 END), 0) AS expense,
        COUNT(*) AS entryCount
      FROM finance_entries
      WHERE is_deleted = 0 AND entry_date BETWEEN ? AND ?
      `,
      [range.from, range.to],
    );

    const income = toNumber(rows[0]?.income);
    const expense = toNumber(rows[0]?.expense);

    return {
      income,
      expense,
      profit: income - expense,
      entryCount: toNumber(rows[0]?.entryCount),
    };
  }

  async findById(id: number): Promise<FinanceEntry | null> {
    const [rows] = await mysqlPool.query<FinanceRow[]>(
      `
      SELECT id, entry_type, category, title, amount, entry_date, note, created_at
      FROM finance_entries
      WHERE id = ? AND is_deleted = 0
      LIMIT 1
      `,
      [id],
    );

    return rows[0] ? mapRow(rows[0]) : null;
  }

  async create(input: CreateFinanceEntryInput): Promise<FinanceEntry> {
    const [result] = await mysqlPool.query<ResultSetHeader>(
      `
      INSERT INTO finance_entries (entry_type, category, title, amount, entry_date, note, is_deleted)
      VALUES (?, ?, ?, ?, ?, ?, 0)
      `,
      [input.type, input.category, input.title, input.amount, input.entryDate, input.note],
    );

    const created = await this.findById(Number(result.insertId));
    if (!created) {
      throw new Error('ไม่พบบันทึกรายการที่เพิ่งสร้าง');
    }

    return created;
  }

  async softDelete(id: number): Promise<boolean> {
    const [result] = await mysqlPool.query<ResultSetHeader>(
      `
      UPDATE finance_entries
      SET is_deleted = 1
      WHERE id = ? AND is_deleted = 0
      `,
      [id],
    );

    return result.affectedRows > 0;
  }
}
