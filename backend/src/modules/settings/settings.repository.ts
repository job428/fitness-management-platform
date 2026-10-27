import { mysqlPool } from '../../db/mysql.js';
import type { RowDataPacket } from 'mysql2/promise';

export const settingKeys = ['LINE_CHANNEL_ACCESS_TOKEN','LINE_REGISTER_LIFF_ID','LINE_CHECKIN_LIFF_ID','LINE_APPROVED_RICH_MENU_ID','PAYMENT_BANK_NAME','PAYMENT_ACCOUNT_NAME','PAYMENT_ACCOUNT_NUMBER','PAYMENT_QR_CODE_URL'] as const;
export type SettingKey = typeof settingKeys[number];
export type SettingMap = Record<SettingKey, string>;

interface SettingRow extends RowDataPacket { setting_key: SettingKey; setting_value: string; }

export class SettingsRepository {
  async ensureSchema(): Promise<void> { await mysqlPool.query(`CREATE TABLE IF NOT EXISTS app_settings (setting_key VARCHAR(80) NOT NULL PRIMARY KEY, setting_value LONGTEXT NOT NULL, updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`); }
  async getAll(): Promise<Partial<SettingMap>> { const [rows] = await mysqlPool.query<SettingRow[]>('SELECT setting_key, setting_value FROM app_settings'); return Object.fromEntries(rows.map((row) => [row.setting_key, row.setting_value])); }
  async upsert(values: Partial<SettingMap>): Promise<void> { for (const key of settingKeys) { if (values[key] !== undefined) await mysqlPool.execute('INSERT INTO app_settings (setting_key, setting_value) VALUES (?, ?) ON DUPLICATE KEY UPDATE setting_value=VALUES(setting_value)', [key, values[key]]); } }
}
