import { useEffect, useState } from 'react';
import { QRCodeCanvas } from 'qrcode.react';
import { getAuthToken, clearAuthToken } from './api';

const apiBaseUrl = (import.meta.env.VITE_API_BASE_URL ?? '/api/v1').replace(/\/$/, '');

type Member = { id: string | number; memberCode: string; fullName?: string; firstName: string; lastName: string; status: string };
type QrData = { token: string; expiresAt: string; expiresInSeconds: number; memberId: string };

export default function MemberQrPage() {
  const [members, setMembers] = useState<Member[]>([]);
  const [memberId, setMemberId] = useState('');
  const [qr, setQr] = useState<QrData | null>(null);
  const [message, setMessage] = useState('เลือกสมาชิกเพื่อสร้าง QR ใหม่');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    void fetch(`${apiBaseUrl}/members?page=1&limit=100&sortBy=fullName&sortOrder=asc`, { headers: { ...(getAuthToken() ? { Authorization: `Bearer ${getAuthToken()}` } : {}) } })
      .then((response) => response.json())
      .then((payload) => setMembers((payload.data ?? []).filter((member: Member) => member.status.toLowerCase() === 'active')))
      .catch(() => setMessage('โหลดรายชื่อสมาชิกไม่สำเร็จ'));
  }, []);

  const issueQr = async () => {
    if (!memberId) return;
    setLoading(true);
    setQr(null);
    try {
      const response = await fetch(`${apiBaseUrl}/members/${memberId}/qr-code`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(getAuthToken() ? { Authorization: `Bearer ${getAuthToken()}` } : {}) } });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload?.error?.message ?? 'สร้าง QR ไม่สำเร็จ');
      setQr(payload.data as QrData);
      setMessage('QR นี้ใช้ซ้ำได้จนกว่าจะหมดอายุ (3 ชั่วโมง) — ถ้าสแกนไม่ติดให้ลองใหม่ได้');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'สร้าง QR ไม่สำเร็จ');
    } finally {
      setLoading(false);
    }
  };

  const selected = members.find((member) => String(member.id) === memberId);
  return (
    <section className="mx-auto max-w-3xl space-y-6">
      <div><p className="text-sm uppercase tracking-[0.3em] text-cyan-300">Member Access</p><h2 className="mt-2 text-3xl font-semibold text-white">QR เข้าใช้ฟิตเนส</h2><p className="mt-2 text-sm text-slate-400">ระบบเข้ารหัส QR ผูกกับสมาชิก ใช้ซ้ำได้จนกว่าจะหมดอายุภายใน 3 ชั่วโมง</p></div>
      <div className="rounded-3xl border border-white/10 bg-white/5 p-6">
        <label className="text-sm text-slate-300">สมาชิกที่ต้องการสร้าง QR</label>
        <select value={memberId} onChange={(event) => setMemberId(event.target.value)} className="mt-2 w-full rounded-2xl border border-white/10 bg-slate-900 px-4 py-3 text-white">
          <option value="">เลือกสมาชิก</option>
          {members.map((member) => <option key={member.id} value={member.id}>{member.memberCode} — {member.fullName ?? `${member.firstName} ${member.lastName}`}</option>)}
        </select>
        <button onClick={issueQr} disabled={!memberId || loading} className="mt-4 rounded-2xl bg-cyan-400 px-5 py-3 font-semibold text-slate-950 disabled:cursor-not-allowed disabled:opacity-50">{loading ? 'กำลังสร้าง...' : 'สร้าง QR ใหม่'}</button>
        <p className="mt-4 text-sm text-slate-400">{message}</p>
      </div>
      {qr && selected && <div className="flex flex-col items-center gap-4 rounded-3xl border border-cyan-400/20 bg-white p-8 text-slate-900"><QRCodeCanvas value={qr.token} size={280} includeMargin /><strong>{selected.fullName ?? `${selected.firstName} ${selected.lastName}`}</strong><span>{selected.memberCode}</span><span className="text-sm">หมดอายุ {new Intl.DateTimeFormat('th-TH', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(qr.expiresAt))}</span><span className="text-xs text-slate-600">ใช้ซ้ำได้จนกว่าจะหมดอายุ · แนะนำไม่ส่งต่อให้คนอื่น</span></div>}
    </section>
  );
}
