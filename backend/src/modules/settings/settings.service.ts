import { env } from '../../config/env.js';
import { SettingsRepository, type SettingMap } from './settings.repository.js';

export class SettingsService {
  constructor(private readonly repository = new SettingsRepository()) {}
  async ensureReady(): Promise<void> { await this.repository.ensureSchema(); }
  async getPublic() { await this.ensureReady(); const saved = await this.repository.getAll(); return { LINE_REGISTER_LIFF_ID: saved.LINE_REGISTER_LIFF_ID ?? env.line.registerLiffId, LINE_CHECKIN_LIFF_ID: saved.LINE_CHECKIN_LIFF_ID ?? env.line.checkinLiffId, LINE_APPROVED_RICH_MENU_ID: saved.LINE_APPROVED_RICH_MENU_ID ?? env.line.approvedRichMenuId, PAYMENT_BANK_NAME: saved.PAYMENT_BANK_NAME ?? env.payment.bankName, PAYMENT_ACCOUNT_NAME: saved.PAYMENT_ACCOUNT_NAME ?? env.payment.accountName, PAYMENT_ACCOUNT_NUMBER: saved.PAYMENT_ACCOUNT_NUMBER ?? env.payment.accountNumber, PAYMENT_QR_CODE_URL: saved.PAYMENT_QR_CODE_URL ?? env.payment.qrCodeUrl, LINE_CHANNEL_ACCESS_TOKEN_CONFIGURED: Boolean(saved.LINE_CHANNEL_ACCESS_TOKEN || env.line.channelAccessToken) }; }
  async getRuntime(): Promise<{ lineChannelAccessToken: string; approvedRichMenuId: string; registerLiffId: string; checkinLiffId: string; bankName: string; accountName: string; accountNumber: string; qrCodeUrl: string }> { await this.ensureReady(); const saved = await this.repository.getAll(); return { lineChannelAccessToken: saved.LINE_CHANNEL_ACCESS_TOKEN ?? env.line.channelAccessToken, approvedRichMenuId: saved.LINE_APPROVED_RICH_MENU_ID ?? env.line.approvedRichMenuId, registerLiffId: saved.LINE_REGISTER_LIFF_ID ?? env.line.registerLiffId, checkinLiffId: saved.LINE_CHECKIN_LIFF_ID ?? env.line.checkinLiffId, bankName: saved.PAYMENT_BANK_NAME ?? env.payment.bankName, accountName: saved.PAYMENT_ACCOUNT_NAME ?? env.payment.accountName, accountNumber: saved.PAYMENT_ACCOUNT_NUMBER ?? env.payment.accountNumber, qrCodeUrl: saved.PAYMENT_QR_CODE_URL ?? env.payment.qrCodeUrl }; }
  async createApprovedRichMenu(input: { channelAccessToken?: string; definition?: Record<string, unknown> }) {
    await this.ensureReady();
    const runtime = await this.getRuntime();
    const channelAccessToken = input.channelAccessToken?.trim() || runtime.lineChannelAccessToken;
    if (!channelAccessToken) throw new Error('กรุณาใส่ LINE Channel Access Token ก่อนสร้าง Rich Menu');
    const headers = { Authorization: `Bearer ${channelAccessToken}` };
    const menuResponse = await fetch('https://api.line.me/v2/bot/richmenu', {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify(input.definition ?? { size: { width: 2500, height: 1686 }, selected: true, name: 'richmenu-2', chatBarText: 'เมนูสมาชิก', areas: [] }),
    });
    const result = await menuResponse.json().catch(() => ({})) as { richMenuId?: string; message?: string };
    if (!menuResponse.ok || !result.richMenuId) {
      if (menuResponse.status === 401 || menuResponse.status === 403) throw new Error('LINE Channel Access Token ไม่ถูกต้องหรือหมดอายุ กรุณาตรวจสอบ Token แล้วลองใหม่');
      throw new Error(result.message ?? `สร้าง Rich Menu ไม่สำเร็จ (${menuResponse.status})`);
    }
    await this.repository.upsert({ LINE_APPROVED_RICH_MENU_ID: result.richMenuId });
    return { richMenuId: result.richMenuId };
  }

  async uploadRichMenuImage(input: { richMenuId: string; channelAccessToken?: string; imageDataUrl: string }) {
    await this.ensureReady();
    const runtime = await this.getRuntime();
    const channelAccessToken = input.channelAccessToken?.trim() || runtime.lineChannelAccessToken;
    if (!channelAccessToken) throw new Error('กรุณาใส่ LINE Channel Access Token ก่อนอัปโหลดรูป');
    if (!/^richmenu-[A-Za-z0-9_-]+$/.test(input.richMenuId)) throw new Error('Rich Menu ID ไม่ถูกต้อง');
    const imageMatch = input.imageDataUrl.match(/^data:(image\/(?:jpeg|jpg|png));base64,(.+)$/);
    if (!imageMatch) throw new Error('กรุณาเลือกไฟล์รูป JPG หรือ PNG');
    const imageType = (imageMatch[1] ?? '') === 'image/jpg' ? 'image/jpeg' : (imageMatch[1] ?? '');
    const imageBuffer = Buffer.from(imageMatch[2] ?? '', 'base64');
    if (imageBuffer.length > 1024 * 1024) throw new Error('รูป Rich Menu ต้องมีขนาดไม่เกิน 1 MB');
    const response = await fetch(`https://api-data.line.me/v2/bot/richmenu/${input.richMenuId}/content`, { method: 'POST', headers: { Authorization: `Bearer ${channelAccessToken}`, 'Content-Type': imageType }, body: new Uint8Array(imageBuffer) });
    if (!response.ok) {
      if (response.status === 401 || response.status === 403) throw new Error('LINE Channel Access Token ไม่ถูกต้องหรือหมดอายุ กรุณาตรวจสอบ Token แล้วลองใหม่');
      throw new Error('อัปโหลดรูป Rich Menu ไม่สำเร็จ กรุณาตรวจสอบขนาดและสัดส่วนรูป');
    }
    await this.repository.upsert({ LINE_APPROVED_RICH_MENU_ID: input.richMenuId });
    return { richMenuId: input.richMenuId };
  }

  async save(input: Partial<SettingMap>) { await this.ensureReady(); const values = { ...input }; if (!values.LINE_CHANNEL_ACCESS_TOKEN) delete values.LINE_CHANNEL_ACCESS_TOKEN; await this.repository.upsert(values); return this.getPublic(); }

  async resetRichMenu(lineUserId: string) {
    const { unlinkRichMenu } = await import('../line/line-user-link.service.js');
    return unlinkRichMenu(lineUserId);
  }
}