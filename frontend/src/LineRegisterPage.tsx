import { useEffect, useState, type ChangeEvent } from 'react';
import { closeLiffWindow, getLineUserId } from './line-liff';

const api = '/api/v1';
type Package = { id: number; packageName: string; price: number; durationDays: number; description: string };
type Config = {
  packages: Package[];
  payment: { bankName: string; accountName: string; accountNumber: string; qrCodeUrl: string };
  liffId: string;
};

async function compressImage(
  file: File,
  options: { maxWidth: number; maxBytes: number; minQuality?: number },
): Promise<string> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('อ่านรูปไม่สำเร็จ'));
      img.src = objectUrl;
    });

    let maxWidth = options.maxWidth;
    let quality = 0.72;
    const minQuality = options.minQuality ?? 0.45;
    let best = '';

    for (let attempt = 0; attempt < 8; attempt += 1) {
      const scale = Math.min(1, maxWidth / Math.max(image.width, 1));
      const width = Math.max(1, Math.round(image.width * scale));
      const height = Math.max(1, Math.round(image.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('ไม่สามารถย่อรูปได้');
      ctx.drawImage(image, 0, 0, width, height);
      const dataUrl = canvas.toDataURL('image/jpeg', quality);
      best = dataUrl;
      // data URL expands ~4/3 vs binary; compare decoded-ish length budget
      if (dataUrl.length <= options.maxBytes) return dataUrl;
      if (quality > minQuality) {
        quality = Math.max(minQuality, quality - 0.08);
      } else {
        maxWidth = Math.max(480, Math.round(maxWidth * 0.82));
        quality = Math.max(minQuality, quality - 0.02);
      }
    }

    if (!best) throw new Error('ย่อรูปไม่สำเร็จ');
    if (best.length > options.maxBytes) {
      throw new Error('รูปยังใหญ่เกินไปหลังย่อแล้ว กรุณาเลือกรูปที่ชัดและไม่ใหญ่เกิน');
    }
    return best;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export default function LineRegisterPage() {
  const [config, setConfig] = useState<Config | null>(null);
  const [lineUserId, setLineUserId] = useState('');
  const [slip, setSlip] = useState('');
  const [avatar, setAvatar] = useState('');
  const [form, setForm] = useState({
    firstName: '',
    lastName: '',
    phone: '',
    gender: 'Other',
    birthDate: '',
    branch: 'Main Branch',
    packageId: '',
  });
  const [message, setMessage] = useState('กำลังเชื่อมต่อ LINE...');
  const [loading, setLoading] = useState(false);
  const [submittedData, setSubmittedData] = useState<{
    firstName: string;
    lastName: string;
    phone: string;
    packageName: string;
  } | null>(null);

  useEffect(() => {
    void fetch(`${api}/line-registration/config`)
      .then((r) => r.json())
      .then((p) => {
        setConfig(p.data);
        setForm((f) => ({ ...f, packageId: String(p.data?.packages?.[0]?.id ?? '') }));
      })
      .catch(() => setMessage('โหลดข้อมูลแพ็กเกจไม่สำเร็จ'));
  }, []);

  useEffect(() => {
    if (!config?.liffId) return;
    if (!/^\d{6,}-[A-Za-z0-9_-]+$/.test(config.liffId)) {
      setMessage('กรุณาตั้งค่า LIFF ID หน้าลงทะเบียนให้ถูกต้อง');
      return;
    }
    void getLineUserId(config.liffId)
      .then(setLineUserId)
      .then(() => setMessage('กรอกข้อมูลและแนบสลิปเพื่อสมัครสมาชิก'))
      .catch((e) => setMessage(e instanceof Error ? e.message : 'เชื่อมต่อ LINE ไม่สำเร็จ'));
  }, [config?.liffId]);

  const fileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      setMessage('กำลังย่อรูปสลิป...');
      const compressed = await compressImage(file, { maxWidth: 1280, maxBytes: 900_000 });
      setSlip(compressed);
      setMessage(`ย่อรูปสลิปแล้ว (${Math.round(compressed.length / 1024)} KB) พร้อมส่งสมัคร`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'ย่อรูปสลิปไม่สำเร็จ');
    }
  };

  const avatarChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      setMessage('กำลังย่อรูปสมาชิก...');
      const compressed = await compressImage(file, { maxWidth: 720, maxBytes: 350_000 });
      setAvatar(compressed);
      setMessage(`ย่อรูปสมาชิกแล้ว (${Math.round(compressed.length / 1024)} KB) พร้อมส่งสมัคร`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'ย่อรูปสมาชิกไม่สำเร็จ');
    }
  };

  const submit = async () => {
    setLoading(true);
    setMessage('กำลังส่งข้อมูล...');
    try {
      const r = await fetch(`${api}/line-registration`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...form, lineUserId, slipDataUrl: slip, avatarDataUrl: avatar }),
      });
      const p = await r.json();
      if (!r.ok) throw new Error(p.error?.message ?? 'ส่งข้อมูลไม่สำเร็จ');
      setSubmittedData({
        firstName: form.firstName,
        lastName: form.lastName,
        phone: form.phone,
        packageName: config?.packages.find((item) => String(item.id) === form.packageId)?.packageName ?? '-',
      });
      setMessage('ส่งข้อมูลสำเร็จค่ะ รอแอดมินตรวจสอบการชำระเงิน');
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'ส่งข้อมูลไม่สำเร็จ');
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="min-h-screen bg-slate-950 px-4 py-6 text-white">
      <div className="mx-auto max-w-lg space-y-5">
        <header>
          <p className="text-sm text-cyan-300">FITNESS MEMBERSHIP</p>
          <h1 className="mt-2 text-3xl font-bold">ลงทะเบียนสมาชิก</h1>
          <p className="mt-2 text-sm text-slate-400">สมัครผ่าน LINE OA และรอการยืนยันการชำระเงิน</p>
        </header>

        <section className="space-y-3 rounded-3xl border border-white/10 bg-white/5 p-5">
          <input
            placeholder="ชื่อ"
            value={form.firstName}
            onChange={(e) => setForm({ ...form, firstName: e.target.value })}
            className="w-full rounded-xl bg-slate-900 p-3"
          />
          <input
            placeholder="นามสกุล"
            value={form.lastName}
            onChange={(e) => setForm({ ...form, lastName: e.target.value })}
            className="w-full rounded-xl bg-slate-900 p-3"
          />
          <input
            placeholder="เบอร์โทรศัพท์"
            value={form.phone}
            onChange={(e) => setForm({ ...form, phone: e.target.value })}
            className="w-full rounded-xl bg-slate-900 p-3"
          />
          <select
            value={form.packageId}
            onChange={(e) => setForm({ ...form, packageId: e.target.value })}
            className="w-full rounded-xl bg-slate-900 p-3"
          >
            {config?.packages.map((p) => (
              <option key={p.id} value={p.id}>
                {p.packageName} — {p.price.toLocaleString()} บาท
              </option>
            ))}
          </select>
        </section>

        <section className="space-y-3 rounded-3xl border border-white/10 bg-white/5 p-5">
          <label className="block text-sm">
            รูปสมาชิก (avatar)
            <input type="file" accept="image/*" onChange={avatarChange} className="mt-2 block w-full text-sm" />
          </label>
          {avatar ? <img src={avatar} alt="รูปสมาชิก" className="mt-3 max-h-48 rounded-xl" /> : null}
        </section>

        <section className="rounded-3xl border border-amber-400/30 bg-amber-400/10 p-5">
          <h2 className="font-semibold">ชำระเงิน</h2>
          <p className="mt-2 text-sm">ธนาคาร: {config?.payment.bankName}</p>
          <p className="text-sm">ชื่อบัญชี: {config?.payment.accountName}</p>
          <p className="text-sm">เลขบัญชี: {config?.payment.accountNumber}</p>
          {config?.payment.qrCodeUrl ? (
            <img
              src={config.payment.qrCodeUrl}
              alt="QR ชำระเงิน"
              className="mx-auto mt-3 max-h-56 rounded-xl bg-white p-2"
            />
          ) : null}
          <label className="mt-4 block text-sm">
            อัปโหลดรูปสลิป
            <input type="file" accept="image/*" onChange={fileChange} className="mt-2 block w-full text-sm" />
          </label>
          {slip ? <img src={slip} alt="สลิปที่เลือก" className="mt-3 max-h-48 rounded-xl" /> : null}
        </section>

        <button
          disabled={!lineUserId || !slip || !avatar || loading}
          onClick={submit}
          className="w-full rounded-2xl bg-cyan-400 px-5 py-4 font-bold text-slate-950 disabled:opacity-50"
        >
          {loading ? 'กำลังส่ง...' : 'ส่งสมัครสมาชิก'}
        </button>
        <p className="text-center text-sm text-slate-300">{message}</p>
      </div>

      {submittedData ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4" role="dialog" aria-modal="true">
          <div className="w-full max-w-md rounded-3xl bg-white p-6 text-slate-900 shadow-2xl">
            <div className="text-center">
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-emerald-100 text-3xl">✓</div>
              <h2 className="mt-4 text-2xl font-bold">ส่งข้อมูลสำเร็จ</h2>
              <p className="mt-2 text-sm text-slate-600">กรุณารอแอดมินตรวจสอบและยืนยันการชำระเงิน</p>
            </div>
            <div className="mt-5 space-y-2 rounded-2xl bg-slate-100 p-4 text-sm">
              <p>
                <span className="font-semibold">ชื่อ-นามสกุล:</span> {submittedData.firstName} {submittedData.lastName}
              </p>
              <p>
                <span className="font-semibold">เบอร์โทรศัพท์:</span> {submittedData.phone}
              </p>
              <p>
                <span className="font-semibold">แพ็กเกจ:</span> {submittedData.packageName}
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                closeLiffWindow();
                setSubmittedData(null);
              }}
              className="mt-5 w-full rounded-2xl bg-cyan-400 px-5 py-3 font-bold text-slate-950"
            >
              ปิด
            </button>
          </div>
        </div>
      ) : null}
    </main>
  );
}
