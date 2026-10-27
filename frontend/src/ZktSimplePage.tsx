import { useCallback, useRef, useState } from 'react';

type LiveFingerprintCapture = {
  provider: string;
  capturedAt: string;
  quality: number | null;
  templateSize: number;
  templateType: string;
  imageDataUrl: string;
  imagePath: string;
};

const apiBaseUrl = (import.meta.env.VITE_API_BASE_URL ?? '/api/v1').replace(/\/$/, '');

async function apiRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${apiBaseUrl}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
  });

  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(payload?.error?.message ?? `Request failed with status ${response.status}`);
  }

  return payload as T;
}

export function ZktSimplePage() {
  const [captureLoading, setCaptureLoading] = useState(false);
  const [captureResult, setCaptureResult] = useState<LiveFingerprintCapture | null>(null);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const captureAbortRef = useRef<AbortController | null>(null);

  const stopLiveCapture = useCallback(() => {
    captureAbortRef.current?.abort();
    captureAbortRef.current = null;
    setCaptureLoading(false);
  }, []);

  const startLiveCapture = useCallback(async () => {
    if (captureAbortRef.current) {
      return;
    }

    const abortController = new AbortController();
    captureAbortRef.current = abortController;
    setCaptureLoading(true);
    setError('');
    setSuccess('');

    try {
      const response = await apiRequest<{ data: LiveFingerprintCapture }>('/fingerprints/device/capture', {
        method: 'POST',
        signal: abortController.signal,
      });
      setCaptureResult(response.data);
      setSuccess('จับภาพลายนิ้วมือสำเร็จ');
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return;
      }
      setCaptureResult(null);
      setError(err instanceof Error ? err.message : 'ไม่สามารถจับภาพลายนิ้วมือได้');
    } finally {
      if (captureAbortRef.current === abortController) {
        captureAbortRef.current = null;
      }
      setCaptureLoading(false);
    }
  }, []);

  const toggleScanner = useCallback(() => {
    if (captureLoading) {
      stopLiveCapture();
      return;
    }

    void startLiveCapture();
  }, [captureLoading, startLiveCapture, stopLiveCapture]);

  return (
    <main className="min-h-screen bg-slate-950 px-6 py-10 text-slate-100">
      <section className="mx-auto max-w-4xl space-y-6 rounded-3xl border border-white/10 bg-white/5 p-6 shadow-2xl shadow-black/20">
        <div className="space-y-2">
          <p className="text-xs uppercase tracking-[0.35em] text-cyan-300">ZKT Test</p>
          <h1 className="text-3xl font-bold">เครื่องสแกนนิ้ว</h1>
          <p className="text-sm text-slate-300">ใช้ปุ่มด้านล่างเพื่อเปิดหรือปิดเครื่องสแกนโดยตรง</p>
        </div>

        <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-cyan-400/20 bg-cyan-500/10 p-4">
          <div>
            <div className="text-sm font-semibold text-cyan-100">สถานะเครื่อง</div>
            <div className="text-sm text-cyan-100/70">
              {captureLoading ? 'กำลังรอวางนิ้วบนเครื่องสแกน...' : 'ปิดอยู่'}
            </div>
            {captureLoading ? (
              <div className="mt-1 text-xs text-cyan-100/60">ถ้าวางนิ้วแล้ว ระบบจะดึงภาพและเทมเพลตกลับมาให้อัตโนมัติ</div>
            ) : null}
          </div>
          <button
            type="button"
            onClick={toggleScanner}
            className="ml-auto rounded-2xl bg-cyan-600 px-5 py-3 text-sm font-semibold text-white transition hover:bg-cyan-500 disabled:cursor-not-allowed disabled:bg-cyan-300"
          >
            {captureLoading ? 'ปิดเครื่องสแกน' : 'เปิดเครื่องสแกน'}
          </button>
        </div>

        {error ? (
          <div className="rounded-2xl border border-rose-400/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">{error}</div>
        ) : null}

        {success ? (
          <div className="rounded-2xl border border-emerald-400/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200">{success}</div>
        ) : null}

        {captureResult ? (
          <div className="grid gap-4 lg:grid-cols-[220px_1fr]">
            <div className="overflow-hidden rounded-3xl border border-cyan-200 bg-white p-3 shadow-sm">
              <img
                src={captureResult.imageDataUrl}
                alt="Fingerprint capture preview"
                className="h-full w-full rounded-2xl object-contain"
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <InfoCard label="ผู้ให้บริการ" value={captureResult.provider} />
              <InfoCard label="จับภาพเมื่อ" value={new Date(captureResult.capturedAt).toLocaleString()} />
              <InfoCard label="คุณภาพ" value={captureResult.quality == null ? '-' : String(captureResult.quality)} />
              <InfoCard label="ขนาดเทมเพลต" value={String(captureResult.templateSize)} />
              <InfoCard label="ชนิดเทมเพลต" value={captureResult.templateType} />
              <InfoCard label="ไฟล์ภาพ" value={captureResult.imagePath} />
            </div>
          </div>
        ) : null}
      </section>
    </main>
  );
}

function InfoCard({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl border border-white/10 bg-slate-900/70 p-4">
      <div className="text-xs uppercase tracking-[0.25em] text-slate-500">{label}</div>
      <div className="mt-2 text-sm text-white">{value}</div>
    </div>
  );
}

export default ZktSimplePage;
