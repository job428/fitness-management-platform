import { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';

const apiBaseUrl = (import.meta.env.VITE_API_BASE_URL ?? '/api/v1').replace(/\/$/, '');

function SunmiTestPage() {
  const inputRef = useRef<HTMLInputElement>(null);
  const qrCanvasRef = useRef<HTMLCanvasElement>(null);
  const scanBufferRef = useRef('');
  const lastKeyAtRef = useRef(0);
  const [qrText, setQrText] = useState('MBR-2026-0012');
  const [value, setValue] = useState('');
  const [lastScan, setLastScan] = useState('');
  const [scanCount, setScanCount] = useState(0);
  const [lastScannedAt, setLastScannedAt] = useState('');

  const focusScanner = () => inputRef.current?.focus();

  useEffect(() => {
    const text = qrText.trim();
    if (!text || !qrCanvasRef.current) return;
    void QRCode.toCanvas(qrCanvasRef.current, text, {
      width: 280,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: { dark: '#0f172a', light: '#ffffff' },
    });
  }, [qrText]);

  useEffect(() => {
    const stream = new EventSource(`${apiBaseUrl}/scanner-events/stream`);
    stream.onmessage = (event) => {
      try {
        const payload = JSON.parse(event.data) as { value?: string };
        if (payload.value) acceptScan(payload.value);
      } catch {
        // Ignore malformed bridge events.
      }
    };
    return () => stream.close();
  }, []);

  useEffect(() => {
    const handleGlobalScannerInput = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const isEditable = target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA' || target?.isContentEditable;
      if (isEditable) return;

      const now = performance.now();
      if (now - lastKeyAtRef.current > 120) {
        scanBufferRef.current = '';
      }
      lastKeyAtRef.current = now;

      if (event.key === 'Enter') {
        const scannedValue = scanBufferRef.current;
        scanBufferRef.current = '';
        if (scannedValue) {
          event.preventDefault();
          acceptScan(scannedValue);
        }
        return;
      }

      if (event.key.length === 1) {
        scanBufferRef.current += event.key;
      }
    };

    window.addEventListener('keydown', handleGlobalScannerInput);
    return () => window.removeEventListener('keydown', handleGlobalScannerInput);
  });

  useEffect(() => {
    focusScanner();
    const keepFocused = () => focusScanner();
    window.addEventListener('click', keepFocused);
    return () => window.removeEventListener('click', keepFocused);
  }, []);

  function acceptScan(rawValue: string) {
    const scannedValue = rawValue.trim();
    if (!scannedValue) return;
    setLastScan(scannedValue);
    setScanCount((count) => count + 1);
    setLastScannedAt(new Date().toLocaleString('th-TH'));
    setValue('');
    window.setTimeout(focusScanner, 0);
  }

  return (
    <main className="min-h-screen bg-slate-950 px-4 py-8 text-slate-100 sm:px-8">
      <div className="mx-auto max-w-4xl">
        <div className="rounded-[2rem] border border-cyan-400/20 bg-gradient-to-br from-cyan-500/15 via-slate-900 to-slate-950 p-8 shadow-2xl">
          <p className="text-xs font-semibold uppercase tracking-[0.35em] text-cyan-300">Sunmi USB test</p>
          <h1 className="mt-3 text-4xl font-semibold text-white">ทดสอบเครื่องสแกน QR Sunmi</h1>
          <p className="mt-4 text-slate-300">
            เสียบ USB แล้วสแกน QR ได้เลย หน้านี้รองรับเครื่องที่ส่งข้อมูลแบบคีย์บอร์ด (Keyboard Wedge) และจบข้อมูลด้วยปุ่ม Enter
          </p>

          <div className="mt-8 grid gap-6 rounded-3xl border border-violet-400/30 bg-violet-400/10 p-6 lg:grid-cols-[1fr_auto] lg:items-center">
            <div>
              <div className="font-semibold text-violet-200">สร้าง QR Code สำหรับทดสอบ</div>
              <p className="mt-2 text-sm text-slate-300">กรอกข้อความหรือรหัสสมาชิก แล้วใช้ Sunmi ยิง QR ด้านขวา</p>
              <input
                value={qrText}
                onChange={(event) => setQrText(event.target.value)}
                className="mt-4 w-full rounded-2xl border border-violet-300/30 bg-slate-950/80 px-4 py-3 text-white outline-none focus:ring-2 focus:ring-violet-300"
                placeholder="เช่น MBR-2026-0012"
                aria-label="ข้อความสำหรับสร้าง QR Code"
              />
            </div>
            <div className="rounded-2xl bg-white p-3 text-center">
              <canvas ref={qrCanvasRef} aria-label="QR Code สำหรับทดสอบ Sunmi" />
            </div>
          </div>

          <div className="mt-8 rounded-3xl border border-emerald-400/30 bg-emerald-400/10 p-6">
            <div className="flex items-center gap-3 text-emerald-300">
              <span className="h-3 w-3 animate-pulse rounded-full bg-emerald-400" />
              <span className="font-semibold">พร้อมรับข้อมูลจากเครื่องสแกน — ไม่ต้องโฟกัสช่อง</span>
            </div>
            <input
              ref={inputRef}
              value={value}
              onChange={(event) => setValue(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  acceptScan(value);
                }
              }}
              autoFocus
              aria-label="ช่องรับข้อมูลจากเครื่องสแกน QR"
              className="mt-5 w-full rounded-2xl border border-cyan-300/30 bg-slate-950/80 px-5 py-4 text-lg text-white outline-none ring-cyan-300 focus:ring-2"
              placeholder="คลิกหน้านี้ แล้วสแกน QR..."
            />
          </div>

          <div className="mt-6 grid gap-4 sm:grid-cols-3">
            <div className="rounded-2xl border border-white/10 bg-white/5 p-5">
              <div className="text-xs uppercase tracking-wider text-slate-400">จำนวนครั้ง</div>
              <div className="mt-2 text-3xl font-semibold text-white">{scanCount}</div>
            </div>
            <div className="rounded-2xl border border-white/10 bg-white/5 p-5 sm:col-span-2">
              <div className="text-xs uppercase tracking-wider text-slate-400">เวลาที่สแกนล่าสุด</div>
              <div className="mt-2 text-lg font-medium text-white">{lastScannedAt || 'ยังไม่มีข้อมูล'}</div>
            </div>
          </div>

          <div className="mt-6 rounded-2xl border border-white/10 bg-black/20 p-5">
            <div className="text-xs uppercase tracking-wider text-slate-400">ข้อมูล QR ล่าสุด</div>
            <pre className="mt-3 min-h-24 whitespace-pre-wrap break-all rounded-xl bg-slate-950 p-4 text-sm text-cyan-200">
              {lastScan || 'ยังไม่มีข้อมูล — รอสแกน QR จาก Sunmi'}
            </pre>
          </div>

          <button
            type="button"
            onClick={focusScanner}
            className="mt-6 rounded-2xl bg-cyan-400 px-5 py-3 font-bold text-cyan-950 hover:bg-cyan-300"
          >
            โฟกัสช่องสแกนอีกครั้ง
          </button>
        </div>
      </div>
    </main>
  );
}

export default SunmiTestPage;
