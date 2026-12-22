import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { getAuthToken, clearAuthToken } from './api';

import { fingerprintDeviceRequest } from './fingerprintDevice';

const apiBaseUrl = (import.meta.env.VITE_API_BASE_URL ?? '/api/v1').replace(/\/$/, '');

async function apiRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${apiBaseUrl}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
      ...(getAuthToken() ? { Authorization: `Bearer ${getAuthToken()}` } : {}),
    },
  });

  const payload = await response.json().catch(() => null);
  if (response.status === 401) {
    clearAuthToken();
    if (!window.location.pathname.startsWith('/login')) window.location.assign('/login');
  }

  if (!response.ok) {
    const error = payload?.error;
    throw new Error(error?.message ?? `Request failed with status ${response.status}`);
  }

  return payload as T;
}

type KioskMember = {
  id: string;
  memberCode: string;
  fullName: string;
  phone: string;
  branch: string;
  status: string;
  lastCheckIn: string;
  membership: string;
};

type CheckInHistoryItem = {
  id: number;
  memberId: string;
  memberCode: string;
  memberName: string;
  branch: string;
  packageName: string | null;
  checkedInAt: string;
  status: string;
  remainingVisitsAfter: number | null;
  remark: string;
};

type CheckInPreview = {
  member: KioskMember;
  currentMembership: null | {
    id: number;
    package: {
      packageCode: string;
      packageName: string;
      sessionLimit: number | null;
      isUnlimited: boolean;
      color: string;
    };
    startDate: string;
    expireDate: string;
    status: string;
    remainingDays: number;
    remainingVisits: number | null;
  };
  eligibility: {
    canCheckIn: boolean;
    reason: string | null;
    remainingVisitsAfter: number | null;
  };
  recentCheckIns: CheckInHistoryItem[];
};

type FingerprintMockScanResult = {
  data: {
    provider: string;
    memberId: string;
    scanCode: string;
    scannedAt: string;
  };
  checkIn: CheckInHistoryItem;
  preview: CheckInPreview;
};

type LiveFingerprintCapture = {
  provider: string;
  capturedAt: string;
  quality: number | null;
  templateSize: number;
  templateType: string;
  templateData: string;
  imagePath: string;
  imageDataUrl: string;
  rawOutput: string[];
};

function formatDateTime(value: string): string {
  if (!value) return '-';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat('th-TH', { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}

function InfoCard({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="text-xs font-semibold uppercase tracking-[0.2em] text-slate-500">{label}</div>
      <div className="mt-1 text-sm font-medium text-slate-900">{value || '-'}</div>
    </div>
  );
}

function CheckInKioskPage() {
  const scanInputRef = useRef<HTMLInputElement>(null);
  const [fingerprintToken, setFingerprintToken] = useState('');
  const [preview, setPreview] = useState<CheckInPreview | null>(null);
  const [scanResult, setScanResult] = useState<FingerprintMockScanResult['data'] | null>(null);
  const [captureResult, setCaptureResult] = useState<LiveFingerprintCapture | null>(null);
  const [loading, setLoading] = useState(false);
  const [captureLoading, setCaptureLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const resetTimerRef = useRef<number | null>(null);
  const autoScanTimerRef = useRef<number | null>(null);
  const liveRetryTimerRef = useRef<number | null>(null);
  const captureAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    scanInputRef.current?.focus();
  }, []);

  useEffect(() => {
    if (!error && !success) return;
    const timeout = window.setTimeout(() => {
      setError('');
      setSuccess('');
    }, 8000);
    return () => window.clearTimeout(timeout);
  }, [error, success]);

  useEffect(() => {
    const targetFingerprintToken = fingerprintToken.trim();
    if (!targetFingerprintToken || loading || submitting) {
      if (autoScanTimerRef.current) {
        window.clearTimeout(autoScanTimerRef.current);
        autoScanTimerRef.current = null;
      }
      return;
    }

    if (autoScanTimerRef.current) {
      window.clearTimeout(autoScanTimerRef.current);
    }

    autoScanTimerRef.current = window.setTimeout(() => {
      autoScanTimerRef.current = null;
      void handleScan();
    }, 450);

    return () => {
      if (autoScanTimerRef.current) {
        window.clearTimeout(autoScanTimerRef.current);
        autoScanTimerRef.current = null;
      }
    };
  }, [fingerprintToken, loading, submitting]);

  useEffect(
    () => () => {
      captureAbortRef.current?.abort();
      if (resetTimerRef.current) {
        window.clearTimeout(resetTimerRef.current);
      }
      if (autoScanTimerRef.current) {
        window.clearTimeout(autoScanTimerRef.current);
      }
      if (liveRetryTimerRef.current) {
        window.clearTimeout(liveRetryTimerRef.current);
      }
    },
    [],
  );

  const stopLiveCapture = useCallback(() => {
    captureAbortRef.current?.abort();
    captureAbortRef.current = null;
    setCaptureLoading(false);
  }, []);

  const handleLiveCapture = useCallback(async () => {
    if (captureAbortRef.current) {
      return;
    }

    const abortController = new AbortController();
    captureAbortRef.current = abortController;
    setCaptureLoading(true);
    setError('');
    setSuccess('');

    try {
      const response = await fingerprintDeviceRequest<{ data: LiveFingerprintCapture }>('/fingerprints/device/capture', {
        method: 'POST',
        signal: abortController.signal,
      });
      setCaptureResult(response.data);
      setSuccess('จับภาพลายนิ้วมือสำเร็จ');
      playTone('success');
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return;
      }
      setCaptureResult(null);
      setError(err instanceof Error ? err.message : 'ไม่สามารถจับภาพลายนิ้วมือได้');
      playTone('error');
    } finally {
      if (captureAbortRef.current === abortController) {
        captureAbortRef.current = null;
      }
      setCaptureLoading(false);
    }
  }, []);

  const handleLiveIdentify = useCallback(async () => {
    if (captureAbortRef.current) return;
    const abortController = new AbortController();
    captureAbortRef.current = abortController;
    setCaptureLoading(true);
    setError('');
    setSuccess('');
    try {
      const response = await fingerprintDeviceRequest<FingerprintMockScanResult & { matchScore: number | null }>('/fingerprints/device/scan', { method: 'POST', signal: abortController.signal });
      setScanResult(response.data);
      setPreview(response.preview);
      setSuccess(`ยืนยันตัวตนสำเร็จ${response.matchScore == null ? '' : ` (คะแนน ${response.matchScore})`}`);
      playTone('success');
      if (resetTimerRef.current) window.clearTimeout(resetTimerRef.current);
      resetTimerRef.current = window.setTimeout(() => {
        resetKiosk();
        void handleLiveIdentify();
      }, 7000);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setError(err instanceof Error ? err.message : 'ไม่สามารถยืนยันตัวตนได้');
      playTone('error');
      if (liveRetryTimerRef.current) window.clearTimeout(liveRetryTimerRef.current);
      liveRetryTimerRef.current = window.setTimeout(() => {
        liveRetryTimerRef.current = null;
        void handleLiveIdentify();
      }, 1500);
    } finally {
      if (captureAbortRef.current === abortController) captureAbortRef.current = null;
      setCaptureLoading(false);
    }
  }, []);

  useEffect(() => {
    const initialTimer = window.setTimeout(() => {
      void handleLiveIdentify();
    }, 500);
    return () => window.clearTimeout(initialTimer);
  }, [handleLiveIdentify]);

  const toggleLiveCapture = useCallback(() => {
    if (captureLoading) {
      stopLiveCapture();
      return;
    }

    void handleLiveCapture();
  }, [captureLoading, handleLiveCapture, stopLiveCapture]);

  function resetKiosk() {
    if (resetTimerRef.current) {
      window.clearTimeout(resetTimerRef.current);
      resetTimerRef.current = null;
    }
    if (autoScanTimerRef.current) {
      window.clearTimeout(autoScanTimerRef.current);
      autoScanTimerRef.current = null;
    }
    setFingerprintToken('');
    setPreview(null);
    setScanResult(null);
    setError('');
    setSuccess('');
    setLoading(false);
    setSubmitting(false);
    scanInputRef.current?.focus();
  }

  function playTone(kind: 'success' | 'error') {
    try {
      const AudioContextCtor = window.AudioContext ?? (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioContextCtor) return;
      const audioContext = new AudioContextCtor();
      const oscillator = audioContext.createOscillator();
      const gainNode = audioContext.createGain();
      oscillator.type = 'sine';
      oscillator.frequency.value = kind === 'success' ? 880 : 220;
      gainNode.gain.value = 0.03;
      oscillator.connect(gainNode);
      gainNode.connect(audioContext.destination);
      oscillator.start();
      oscillator.stop(audioContext.currentTime + 0.18);
      oscillator.onended = () => {
        void audioContext.close();
      };
    } catch {
      // Silent fallback.
    }
  }

  async function handleScan() {
    const targetFingerprintToken = fingerprintToken.trim();
    if (!targetFingerprintToken) {
      setError('กรุณาสแกนหรือกรอก Fingerprint Token ก่อน');
      scanInputRef.current?.focus();
      return;
    }

    if (autoScanTimerRef.current) {
      window.clearTimeout(autoScanTimerRef.current);
      autoScanTimerRef.current = null;
    }

    setSubmitting(true);
    setLoading(true);
    setError('');
    setSuccess('');

    try {
      const response = await apiRequest<FingerprintMockScanResult>('/fingerprints/scan', {
        method: 'POST',
        body: JSON.stringify({ fingerprintToken: targetFingerprintToken }),
      });

      setPreview(response.preview);
      setScanResult(response.data);
      setSuccess(`สแกนสำเร็จ: ${response.preview.member.fullName}`);
      playTone('success');
      if (resetTimerRef.current) {
        window.clearTimeout(resetTimerRef.current);
      }
      resetTimerRef.current = window.setTimeout(resetKiosk, 10000);
    } catch (err) {
      setPreview(null);
      setScanResult(null);
      setError(err instanceof Error ? err.message : 'Fingerprint scan ไม่สำเร็จ');
      playTone('error');
    } finally {
      setLoading(false);
      setSubmitting(false);
      scanInputRef.current?.focus();
      scanInputRef.current?.select();
    }
  }

  return (
    <div className="min-h-screen bg-slate-950 px-4 py-6 text-slate-100 sm:px-6 lg:px-8">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-6">
        <div className="rounded-[2rem] border border-cyan-400/20 bg-gradient-to-br from-cyan-500/15 via-slate-900 to-slate-950 p-6 shadow-2xl shadow-cyan-950/20">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
            <div className="max-w-3xl">
              <p className="text-xs uppercase tracking-[0.35em] text-cyan-300">Feature 4.1</p>
              <h1 className="mt-3 text-3xl font-semibold text-white sm:text-4xl">เช็คอินอัตโนมัติ</h1>
              <p className="mt-3 max-w-2xl text-sm leading-6 text-slate-300 sm:text-base">
                หน้าเว็บสำหรับทดสอบเครื่องอ่าน ZKT แบบสด แสดงภาพลายนิ้วมือจริงจากเครื่อง และยังจำลองการสแกนด้วย Fingerprint Token ได้ในหน้าเดียว
              </p>
            </div>
            <div className="flex flex-wrap gap-3">
              <a
                href="http://127.0.0.1:5173/customer-checkin"
                target="_blank"
                rel="noreferrer"
                className="rounded-2xl bg-emerald-400 px-4 py-3 text-sm font-bold text-emerald-950 transition hover:bg-emerald-300"
              >
                เปิดหน้าสำหรับลูกค้า ↗
              </a>
              <Link
                to="/checkin/manual"
                className="rounded-2xl border border-white/10 bg-white/5 px-4 py-3 text-sm font-semibold text-white transition hover:bg-white/10"
              >
                กลับหน้าปกติ
              </Link>
              <button
                type="button"
                onClick={() => {
                  setFingerprintToken('');
                  setPreview(null);
                  setScanResult(null);
                  setCaptureResult(null);
                  setError('');
                  setSuccess('');
                  scanInputRef.current?.focus();
                }}
                className="rounded-2xl bg-cyan-500 px-4 py-3 text-sm font-semibold text-slate-950 transition hover:bg-cyan-400"
              >
                ล้างหน้าจอ
              </button>
            </div>
          </div>
        </div>

        {error ? <p className="rounded-2xl border border-rose-400/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">{error}</p> : null}
        {success ? <p className="rounded-2xl border border-emerald-400/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200">{success}</p> : null}

        <div className="grid gap-6 xl:grid-cols-[1fr_1.15fr]">
          <section className="rounded-[2rem] bg-white p-6 text-slate-900 shadow-xl shadow-slate-950/20 ring-1 ring-slate-200">
            <div className="space-y-3">
              <h2 className="text-xl font-bold">สแกนลายนิ้วมือสด</h2>
              <p className="text-sm text-slate-500">กดปุ่มเพื่อให้เครื่อง ZKT จับนิ้วจริง แล้วหน้าเว็บจะโชว์ภาพลายนิ้วมือและรายละเอียดการจับภาพทันที</p>
            </div>

            <div className="mt-5 rounded-3xl border border-cyan-100 bg-cyan-50 p-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <div className="text-sm font-semibold text-cyan-950">โหมดจับภาพจริง</div>
                  <div className="text-sm text-cyan-900/70">ใช้ปุ่มนี้เพื่อเปิดหรือปิดเครื่องสแกนโดยตรง</div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={toggleLiveCapture}
                    disabled={loading || submitting}
                    className="rounded-3xl bg-cyan-600 px-4 py-3 text-sm font-semibold text-white transition hover:bg-cyan-500 disabled:cursor-not-allowed disabled:bg-cyan-300"
                  >
                    {captureLoading ? 'ปิดเครื่องสแกน' : 'เปิดเครื่องสแกน'}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleLiveIdentify()}
                    disabled={captureLoading || loading || submitting}
                    className="rounded-3xl bg-emerald-600 px-4 py-3 text-sm font-semibold text-white transition hover:bg-emerald-500 disabled:cursor-not-allowed disabled:bg-emerald-300"
                  >
                    ยืนยันตัวตนและเช็กอิน
                  </button>
                </div>
              </div>

              {captureResult ? (
                <div className="mt-4 space-y-4">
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
                      <InfoCard label="จับภาพเมื่อ" value={formatDateTime(captureResult.capturedAt)} />
                      <InfoCard label="คุณภาพ" value={captureResult.quality == null ? '-' : String(captureResult.quality)} />
                      <InfoCard label="ขนาดเทมเพลต" value={String(captureResult.templateSize)} />
                      <InfoCard label="ชนิดเทมเพลต" value={captureResult.templateType} />
                      <InfoCard label="ไฟล์ภาพ" value={captureResult.imagePath} />
                    </div>
                  </div>

                  <div className="rounded-3xl border border-cyan-200 bg-cyan-50 p-4 text-sm text-cyan-950">
                    <div className="font-semibold">ข้อมูลที่สแกนได้</div>
                    <div className="mt-3 grid gap-3 sm:grid-cols-2">
                      <InfoCard label="สถานะ" value="จับภาพสำเร็จ" />
                      <InfoCard label="เสียง" value="ตี๊ดแล้ว" />
                      <InfoCard label="คุณภาพภาพ" value={captureResult.quality == null ? '-' : String(captureResult.quality)} />
                      <InfoCard label="เวลา" value={formatDateTime(captureResult.capturedAt)} />
                    </div>
                    {captureResult.rawOutput.length ? (
                      <div className="mt-4 rounded-2xl bg-white/70 p-3 ring-1 ring-cyan-100">
                        <div className="text-xs font-semibold uppercase tracking-[0.2em] text-cyan-700">Raw output</div>
                        <ul className="mt-2 space-y-1 text-xs leading-5 text-slate-700">
                          {captureResult.rawOutput.map((line, index) => (
                            <li key={`${index}-${line}`} className="break-words">
                              {line}
                            </li>
                          ))}
                        </ul>
                      </div>
                    ) : null}
                  </div>
                </div>
              ) : null}
            </div>

            <form
              className="mt-5 space-y-4"
              onSubmit={(event) => {
                event.preventDefault();
                void handleScan();
              }}
            >
              <label className="block space-y-2 text-sm font-medium text-slate-700">
                Fingerprint Token
                <input
                  ref={scanInputRef}
                  value={fingerprintToken}
                  onChange={(event) => setFingerprintToken(event.target.value)}
                  placeholder="เช่น 1, 12, 105"
                  autoComplete="off"
                  inputMode="text"
                  className="w-full rounded-3xl border border-slate-300 px-5 py-4 text-lg outline-none transition focus:border-cyan-500"
                />
              </label>

              <button
                type="submit"
                disabled={loading || submitting}
                className="w-full rounded-3xl bg-slate-950 px-5 py-4 text-lg font-semibold text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:bg-slate-400"
              >
                {loading ? 'กำลังสแกน...' : 'สแกนสมาชิก'}
              </button>
            </form>

            <div className="mt-6 grid gap-3 sm:grid-cols-2">
              <InfoCard label="โหมด" value="Kiosk" />
              <InfoCard label="สถานะระบบ" value={loading ? 'กำลังประมวลผล' : 'พร้อมใช้งาน'} />
            </div>

            <div className="mt-6 rounded-3xl border border-dashed border-slate-300 bg-slate-50 p-5">
            <div className="text-sm font-semibold text-slate-900">วิธีใช้งานเร็ว</div>
            <ul className="mt-3 space-y-2 text-sm leading-6 text-slate-600">
              <li>• กดปุ่มจับภาพเพื่อดึงลายนิ้วมือจริงจากเครื่อง ZK9500</li>
              <li>• ถ้าต้องการทดสอบแบบจำลอง ยังกรอก Fingerprint Token ได้ด้านล่าง</li>
              <li>• ระบบจะคืนผลทันที พร้อมข้อมูลแพ็กเกจและประวัติล่าสุด</li>
            </ul>
            </div>
</section>

          <section className="rounded-[2rem] bg-slate-900 p-6 text-white shadow-xl shadow-slate-950/20 ring-1 ring-white/10">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <h2 className="text-xl font-bold">ผลล่าสุด</h2>
                <p className="text-sm text-slate-400">ข้อมูลสมาชิกและสถานะสิทธิ์เช็กอิน</p>
              </div>
              <div className="rounded-full border border-white/10 bg-white/5 px-3 py-1 text-xs font-semibold uppercase tracking-[0.2em] text-cyan-200">
                {preview ? (preview.eligibility.canCheckIn ? 'พร้อมเช็กอิน' : 'ไม่พร้อมเช็กอิน') : 'รอการสแกน'}
              </div>
            </div>

            {!preview ? (
              <div className="mt-6 rounded-3xl border border-dashed border-white/15 bg-white/5 p-8 text-center text-slate-300">
                กดจับภาพด้านซ้ายเพื่อให้เห็นลายนิ้วมือจริงบนเว็บ
              </div>
            ) : (
              <div className="mt-6 space-y-6">
                <div className="grid gap-4 sm:grid-cols-2">
                  <InfoCard label="ชื่อสมาชิก" value={preview.member.fullName} />
                  <InfoCard label="รหัสสมาชิก" value={preview.member.memberCode} />
                  <InfoCard label="เบอร์โทร" value={preview.member.phone} />
                  <InfoCard label="สาขา" value={preview.member.branch} />
                  <InfoCard label="สถานะ" value={preview.member.status} />
                  <InfoCard label="เช็กอินล่าสุด" value={formatDateTime(preview.member.lastCheckIn)} />
                </div>

                <div className="rounded-3xl border border-white/10 bg-white/5 p-4">
                  <h3 className="font-semibold">แพ็กเกจปัจจุบัน</h3>
                  {preview.currentMembership ? (
                    <div className="mt-3 grid gap-3 sm:grid-cols-2">
                      <InfoCard label="แพ็กเกจ" value={preview.currentMembership.package.packageName} />
                      <InfoCard label="รหัสแพ็กเกจ" value={preview.currentMembership.package.packageCode} />
                      <InfoCard label="สถานะ" value={preview.currentMembership.status} />
                      <InfoCard label="วันหมดอายุ" value={formatDateTime(preview.currentMembership.expireDate)} />
                      <InfoCard
                        label="การเข้าใช้"
                        value="เข้าใช้ได้ไม่จำกัด"
                      />
                      <InfoCard label="ตรวจสอบสิทธิ์" value={preview.eligibility.canCheckIn ? 'ผ่าน' : preview.eligibility.reason ?? '-'} />
                    </div>
                  ) : (
                    <p className="mt-3 text-sm text-slate-300">ไม่มีแพ็กเกจปัจจุบัน</p>
                  )}
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <InfoCard label="Provider" value={scanResult ? scanResult.provider : '-'} />
                  <InfoCard label="Member ID" value={scanResult ? scanResult.memberId : '-'} />
                  <InfoCard label="Scan Code" value={scanResult ? scanResult.scanCode : '-'} />
                  <InfoCard label="Scanned At" value={scanResult ? formatDateTime(scanResult.scannedAt) : '-'} />
                </div>

                <div className="rounded-3xl border border-white/10 bg-white/5 p-4">
                  <h3 className="font-semibold">ประวัติเช็กอินล่าสุด</h3>
                  <div className="mt-3 space-y-3">
                    {preview.recentCheckIns.length ? (
                      preview.recentCheckIns.map((item) => (
                        <div key={item.id} className="rounded-2xl bg-slate-950/60 px-4 py-3 ring-1 ring-white/5">
                          <div className="flex items-center justify-between gap-3">
                            <div>
                              <div className="font-medium">{formatDateTime(item.checkedInAt)}</div>
                              <div className="text-sm text-slate-400">
                                {item.packageName ?? 'ไม่มีแพ็กเกจ'} · {item.branch}
                              </div>
                            </div>
                            <span className="text-xs font-semibold text-emerald-300">{item.status}</span>
                          </div>
                        </div>
                      ))
                    ) : (
                      <p className="text-sm text-slate-400">ยังไม่มีประวัติ</p>
                    )}
                  </div>
                </div>
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}

export { CheckInKioskPage };
export default CheckInKioskPage;
