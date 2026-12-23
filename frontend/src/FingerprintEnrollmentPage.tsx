import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { getAuthToken, clearAuthToken } from './api';
import {
  DeviceApiError,
  fingerprintDeviceRequest,
  getApiBaseUrl,
} from './fingerprintDevice';

const apiBaseUrl = getApiBaseUrl();
const defaultRequiredScanCount = 4;
const scanCountOptions = [4] as const;

class ApiRequestError extends Error {
  constructor(
    message: string,
    public readonly code?: string,
    public readonly status?: number,
  ) {
    super(message);
    this.name = 'ApiRequestError';
  }
}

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
    throw new ApiRequestError(error?.message ?? `Request failed with status ${response.status}`, error?.code, response.status);
  }

  return payload as T;
}

const DEVICE_LOCK_KEY = 'fitness-fingerprint-device-lock';
const deviceLockChannel =
  typeof window !== 'undefined' && 'BroadcastChannel' in window
    ? new BroadcastChannel('fitness-fingerprint-device-lock')
    : null;

function announceDeviceLock(owner: 'enrollment' | 'released') {
  try {
    if (owner === 'released') window.localStorage.removeItem(DEVICE_LOCK_KEY);
    else window.localStorage.setItem(DEVICE_LOCK_KEY, JSON.stringify({ owner, at: Date.now() }));
  } catch {
    // ignore storage failures
  }
  deviceLockChannel?.postMessage({ type: 'fingerprint-device-lock', owner, at: Date.now() });
}

/** Capture/progress: local ZK9500 bridge on Windows first, else API host. */
async function deviceRequest<T>(path: string, init?: RequestInit): Promise<T> {
  try {
    return await fingerprintDeviceRequest<T>(path, init);
  } catch (error) {
    if (error instanceof DeviceApiError) {
      if (error.code === 'FINGERPRINT_DEVICE_NOT_FOUND') {
        throw new ApiRequestError(
          'ไม่พบเครื่องสแกน ZK9500 — ติดตั้ง/เปิด zk9500-bridge บน Windows ที่เสียบเครื่องสแกน แล้วลองใหม่',
          error.code,
          error.status,
        );
      }
      throw new ApiRequestError(error.message, error.code, error.status);
    }
    throw error;
  }
}

type MemberOption = {
  id: string;
  memberCode: string;
  firstName: string;
  lastName: string;
  phone: string;
  branch: string;
  membership: string;
  status: string;
};

type LiveFingerprintCapture = {
  provider: string;
  capturedAt: string;
  quality: number | null;
  templateSize: number;
  templateType: string;
  imageDataUrl: string;
  imagePath: string;
  templateData: string;
  identifiedMemberId?: string | null;
  identifiedEnrollmentId?: number | null;
  identifiedMemberCode?: string | null;
  identifiedMemberName?: string | null;
  identifiedFingerName?: string | null;
  matchScore?: number | null;
};

type IdentifyTemplate = {
  id: number;
  memberId: string;
  memberCode?: string;
  memberName?: string;
  fingerName?: string;
  templateData: string;
};

type EnrollmentRecord = {
  id: number;
  memberId: string;
  memberCode: string;
  memberName: string;
  fingerName: string;
  templateToken: string;
  templateHash: string;
  qualityScore: number;
  provider: string;
  capturedAt: string;
  enrolledAt: string;
  updatedAt: string;
};

type ListMembersResponse = { data: MemberOption[] };
type ListEnrollmentsResponse = { data: EnrollmentRecord[] };
type EnrollResponse = { data: EnrollmentRecord };

const fingerOptions = [
  'นิ้วที่ 1',
  'นิ้วที่ 2',
  'นิ้วที่ 3',
] as const;

function formatDateTime(value: string): string {
  if (!value) return '-';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat('th-TH', { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}

function qualityLabel(score: number): string {
  if (score >= 90) return 'Excellent';
  if (score >= 82) return 'Good';
  if (score >= 75) return 'Fair';
  return 'Needs retry';
}

function InfoCard({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl border border-white/10 bg-white/5 p-4 text-slate-100 shadow-lg shadow-black/20 backdrop-blur">
      <div className="text-[11px] font-semibold uppercase tracking-[0.25em] text-slate-400">{label}</div>
      <div className="mt-2 text-sm font-medium text-white">{value || '-'}</div>
    </div>
  );
}

function ScanProgressDot({ active }: { active: boolean }) {
  return <span className={`h-3 w-3 rounded-full transition ${active ? 'bg-cyan-400 shadow-[0_0_0_4px_rgba(34,211,238,0.18)]' : 'bg-white/15'}`} />;
}

function StatusPill({ tone, children }: { tone: 'info' | 'success' | 'error'; children: ReactNode }) {
  const toneClasses =
    tone === 'success'
      ? 'border-emerald-400/30 bg-emerald-500/10 text-emerald-200'
      : tone === 'error'
        ? 'border-rose-400/30 bg-rose-500/10 text-rose-200'
        : 'border-cyan-400/30 bg-cyan-500/10 text-cyan-200';

  return <span className={`inline-flex items-center rounded-full border px-3 py-1 text-xs font-semibold ${toneClasses}`}>{children}</span>;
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

function SampleCard({ sample, index }: { sample: LiveFingerprintCapture; index: number }) {
  const score = sample.quality ?? 0;
  return (
    <article className="overflow-hidden rounded-3xl border border-white/10 bg-white/5 shadow-lg shadow-black/15 backdrop-blur">
      <div className="flex flex-col gap-4 p-4 sm:flex-row">
        <div className="w-full max-w-[172px] overflow-hidden rounded-2xl border border-white/10 bg-slate-950/80 p-2">
          <img src={sample.imageDataUrl} alt={`Fingerprint sample ${index + 1}`} className="h-36 w-full rounded-xl object-contain" />
        </div>
        <div className="flex-1 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-semibold text-white">ตัวอย่างที่ {index + 1}</h3>
            <StatusPill tone="info">{sample.quality == null ? 'No quality' : `${score} · ${qualityLabel(score)}`}</StatusPill>
          </div>
          <p className="text-sm text-slate-300">ผู้ให้บริการ: {sample.provider}</p>
          <p className="text-xs text-slate-400">จับภาพเมื่อ: {formatDateTime(sample.capturedAt)}</p>
          <p className="text-xs text-slate-400">
            เทมเพลต: {sample.templateType} · {sample.templateSize} bytes
          </p>
          <p className="break-all text-xs text-slate-400">ไฟล์ภาพ: {sample.imagePath}</p>
        </div>
      </div>
    </article>
  );
}

export function FingerprintEnrollmentPage() {
  const [searchParams] = useSearchParams();
  const requestedMemberId = searchParams.get('memberId') ?? '';

  const [members, setMembers] = useState<MemberOption[]>([]);
  const [selectedMemberId, setSelectedMemberId] = useState('');
  const [selectedFinger, setSelectedFinger] = useState<(typeof fingerOptions)[number]>(fingerOptions[0]);
  const activeFingerRef = useRef<(typeof fingerOptions)[number]>(fingerOptions[0]);
  const [requiredScanCount, setRequiredScanCount] = useState<number>(defaultRequiredScanCount);
  const [enrollmentStep, setEnrollmentStep] = useState<'info' | 'scan'>('info');
  const [enrollments, setEnrollments] = useState<EnrollmentRecord[]>([]);
  const [latestRecord, setLatestRecord] = useState<EnrollmentRecord | null>(null);
  const [scanSamples, setScanSamples] = useState<LiveFingerprintCapture[]>([]);
  const [loadingMembers, setLoadingMembers] = useState(false);
  const [loadingEnrollments, setLoadingEnrollments] = useState(false);
  const [scanLoading, setScanLoading] = useState(false);
  const [liveProgressCount, setLiveProgressCount] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    return () => {
      announceDeviceLock('released');
    };
  }, []);

  const selectedMember = useMemo(
    () => members.find((member) => member.id === selectedMemberId) ?? null,
    [members, selectedMemberId],
  );

  const averageQuality = useMemo(() => {
    if (scanSamples.length === 0) return null;
    const scores = scanSamples.map((sample) => sample.quality ?? 0);
    const sum = scores.reduce((acc, score) => acc + score, 0);
    return Math.round(sum / scores.length);
  }, [scanSamples]);

  const bestSample = useMemo(() => {
    if (scanSamples.length === 0) return null;
    return scanSamples.reduce<LiveFingerprintCapture | null>((best, sample) => {
      if (!best) return sample;
      const bestScore = best.quality ?? -1;
      const sampleScore = sample.quality ?? -1;
      return sampleScore > bestScore ? sample : best;
    }, null);
  }, [scanSamples]);

  const latestSample = scanSamples.at(-1) ?? null;
  const readyToEnroll = scanSamples.length >= 1;
  const displayedScanCount = readyToEnroll ? requiredScanCount : scanLoading ? liveProgressCount : scanSamples.length;
  const scanProgress = readyToEnroll ? 100 : Math.round((displayedScanCount / requiredScanCount) * 100);
  const scannerStatus = scanLoading
    ? `กำลังอ่านสแกน ${Math.min(scanSamples.length + 1, requiredScanCount)}/${requiredScanCount}`
    : readyToEnroll
      ? 'ครบแล้ว พร้อมบันทึก'
      : scanSamples.length > 0
        ? 'แตะนิ้วต่อได้เลย'
        : 'รอเริ่มสแกน';

  useEffect(() => {
    let alive = true;

    async function loadMembers() {
      setLoadingMembers(true);
      try {
        const response = await apiRequest<ListMembersResponse>('/members?page=1&limit=100&sortBy=createdAt&sortOrder=desc');
        if (!alive) return;
        setMembers(response.data);
        setSelectedMemberId((current) => {
          if (current) return current;
          if (requestedMemberId && response.data.some((member) => member.id === requestedMemberId)) {
            return requestedMemberId;
          }
          return response.data[0]?.id || '';
        });
      } catch (err) {
        if (!alive) return;
        setError(err instanceof Error ? err.message : 'ไม่สามารถโหลดรายชื่อสมาชิกได้');
      } finally {
        if (alive) setLoadingMembers(false);
      }
    }

    void loadMembers();
    return () => {
      alive = false;
    };
  }, [requestedMemberId]);

  useEffect(() => {
    if (!selectedMemberId) {
      setEnrollments([]);
      return;
    }

    let alive = true;
    async function loadEnrollments() {
      setLoadingEnrollments(true);
      try {
        const response = await apiRequest<ListEnrollmentsResponse>(`/fingerprints/enrollments?memberId=${encodeURIComponent(selectedMemberId)}`);
        if (!alive) return;
        setEnrollments(response.data);
      } catch (err) {
        if (!alive) return;
        setError(err instanceof Error ? err.message : 'ไม่สามารถโหลดข้อมูลลายนิ้วมือได้');
      } finally {
        if (alive) setLoadingEnrollments(false);
      }
    }

    void loadEnrollments();
    return () => {
      alive = false;
    };
  }, [selectedMemberId]);

  useEffect(() => {
    setScanSamples([]);
    setLatestRecord(null);
    setMessage('');
    setError('');
    setRequiredScanCount(defaultRequiredScanCount);
    setEnrollmentStep('info');
    announceDeviceLock('released');
  }, [selectedMemberId, requestedMemberId]);

  useEffect(() => {
    if (!error && !message) return;
    const timeout = window.setTimeout(() => {
      setError('');
      setMessage('');
    }, 8000);
    return () => window.clearTimeout(timeout);
  }, [error, message]);

  useEffect(() => {
    if (enrollmentStep !== 'scan' || !selectedMemberId || scanLoading || submitting || readyToEnroll) return;

    const nextCaptureTimer = window.setTimeout(() => {
      void handleCaptureSample();
    }, scanSamples.length === 0 ? 250 : 900);

    return () => window.clearTimeout(nextCaptureTimer);
  }, [enrollmentStep, selectedMemberId, scanLoading, submitting, readyToEnroll, scanSamples.length]);

  useEffect(() => {
    if (!scanLoading) return;
    let alive = true;
    const poll = async () => {
      try {
        const response = await deviceRequest<{ data: { completed: number } }>('/fingerprints/device/progress');
        if (alive) setLiveProgressCount(response.data.completed);
      } catch {
        // The capture request remains the source of truth if progress polling is unavailable.
      }
    };
    void poll();
    const timer = window.setInterval(() => void poll(), 250);
    return () => { alive = false; window.clearInterval(timer); };
  }, [scanLoading]);

  function handleOpenScanFlow() {
    if (!selectedMemberId) {
      setError('กรุณาเลือกสมาชิกก่อน');
      return;
    }

    activeFingerRef.current = selectedFinger;
    setError('');
    setMessage('');
    setLatestRecord(null);
    setScanSamples([]);
    announceDeviceLock('enrollment');
    setEnrollmentStep('scan');
  }

  function handleCloseScanFlow() {
    setEnrollmentStep('info');
    setScanSamples([]);
    setMessage('');
    setError('');
    announceDeviceLock('released');
  }

  async function handleEnroll(samples: LiveFingerprintCapture[] = scanSamples) {
    if (!selectedMemberId) {
      setError('กรุณาเลือกสมาชิกก่อน');
      return;
    }

    if (samples.length < 1) {
      setError('ยังไม่มีตัวอย่างลายนิ้วมือให้บันทึก');
      return;
    }

    const capture = samples.reduce<LiveFingerprintCapture | null>((best, sample) => {
      if (!best) return sample;
      const bestScore = best.quality ?? -1;
      const sampleScore = sample.quality ?? -1;
      return sampleScore > bestScore ? sample : best;
    }, null);

    if (!capture) {
      setError('ยังไม่มีตัวอย่างลายนิ้วมือให้บันทึก');
      return;
    }

    const selectedFingerName = activeFingerRef.current || selectedFinger;
    const matchedMemberId = capture.identifiedMemberId || null;
    const hasIdentifyHit = Boolean(matchedMemberId) || (capture.identifiedEnrollmentId != null && capture.identifiedEnrollmentId > 0);
    // Any SDK identify hit counts as duplicate (do not require high score threshold).
    if (hasIdentifyHit && matchedMemberId && matchedMemberId !== selectedMemberId) {
      const who = capture.identifiedMemberName
        ? `${capture.identifiedMemberName}${capture.identifiedMemberCode ? ` (${capture.identifiedMemberCode})` : ''}${capture.identifiedFingerName ? ` · ${capture.identifiedFingerName}` : ''}`
        : matchedMemberId;
      setError(`ลายนิ้วมือนี้มีในระบบแล้ว — ลงทะเบียนกับ ${who}`);
      setEnrollmentStep('info');
      announceDeviceLock('released');
      return;
    }
    if (
      hasIdentifyHit &&
      matchedMemberId === selectedMemberId &&
      capture.identifiedFingerName &&
      capture.identifiedFingerName !== selectedFingerName
    ) {
      setError(`ลายนิ้วมือนี้ถูกลงทะเบียนเป็น ${capture.identifiedFingerName} ของสมาชิกคนนี้อยู่แล้ว`);
      setEnrollmentStep('info');
      announceDeviceLock('released');
      return;
    }

    setSubmitting(true);
    setError('');
    setMessage('');

    try {
      const { imageDataUrl: _imageDataUrl, ...capturePayload } = capture;
      const response = await apiRequest<EnrollResponse>('/fingerprints/enrollments', {
        method: 'POST',
        body: JSON.stringify({
          memberId: selectedMemberId,
          fingerName: selectedFingerName,
          capture: {
            ...capturePayload,
            identifiedMemberId: capture.identifiedMemberId ?? null,
            identifiedEnrollmentId: capture.identifiedEnrollmentId ?? null,
            matchScore: capture.matchScore ?? null,
          },
        }),
      });

      setLatestRecord(response.data);
      setScanSamples([]);
      setEnrollmentStep('info');
      announceDeviceLock('released');
      setMessage(`ลงทะเบียนสำเร็จ: ${response.data.memberName} · ${response.data.fingerName}`);
      const refreshed = await apiRequest<ListEnrollmentsResponse>(`/fingerprints/enrollments?memberId=${encodeURIComponent(selectedMemberId)}`);
      setEnrollments(refreshed.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ลงทะเบียนลายนิ้วมือไม่สำเร็จ');
    } finally {
      setSubmitting(false);
    }
  }

  function mapIdentifyMetadata(captured: LiveFingerprintCapture, templates: IdentifyTemplate[]): LiveFingerprintCapture {
    const next = { ...captured };
    if (!(next.identifiedMemberId || next.identifiedEnrollmentId)) return next;
    const matched =
      templates.find((item) => String(item.id) === String(next.identifiedEnrollmentId ?? next.identifiedMemberId)) ||
      templates.find((item) => item.memberId === next.identifiedMemberId);
    if (!matched) return next;
    next.identifiedEnrollmentId = matched.id;
    next.identifiedMemberId = matched.memberId;
    next.identifiedMemberCode = matched.memberCode ?? null;
    next.identifiedMemberName = matched.memberName ?? null;
    next.identifiedFingerName = matched.fingerName ?? null;
    return next;
  }

  function getDuplicateError(
    captured: LiveFingerprintCapture,
    memberId: string,
    fingerName: string,
  ): string | null {
    if (captured.identifiedMemberId && captured.identifiedMemberId !== memberId) {
      const who = captured.identifiedMemberName
        ? `${captured.identifiedMemberName}${captured.identifiedMemberCode ? ` (${captured.identifiedMemberCode})` : ''}${captured.identifiedFingerName ? ` · ${captured.identifiedFingerName}` : ''}`
        : captured.identifiedMemberId;
      return `ลายนิ้วมือนี้มีในระบบแล้ว — ลงทะเบียนกับ ${who}`;
    }
    if (
      captured.identifiedMemberId === memberId &&
      captured.identifiedFingerName &&
      captured.identifiedFingerName !== fingerName
    ) {
      return `ลายนิ้วมือนี้ถูกลงทะเบียนเป็น ${captured.identifiedFingerName} ของสมาชิกคนนี้อยู่แล้ว`;
    }
    return null;
  }

  async function handleCaptureSample() {
    if (!selectedMemberId) {
      setError('กรุณาเลือกสมาชิกก่อน');
      return;
    }

    if (scanSamples.length >= 1) {
      setMessage('เก็บครบแล้วค่ะ');
      return;
    }

    setScanLoading(true);
    setLiveProgressCount(0);
    setError('');
    const selectedFingerName = activeFingerRef.current || selectedFinger;
    setMessage(`กำลังลงทะเบียน ${selectedFingerName} — วางนิ้วต่อเนื่อง ${requiredScanCount} ครั้งค่ะ...`);

    try {
      let templates: IdentifyTemplate[] = [];
      try {
        const templateResponse = await apiRequest<{ data: IdentifyTemplate[] }>('/fingerprints/device/identify-templates');
        templates = Array.isArray(templateResponse.data) ? templateResponse.data : [];
      } catch {
        templates = [];
      }

      const templatePayload = templates.map((item) => ({
        id: item.id,
        memberId: item.memberId,
        memberCode: item.memberCode,
        memberName: item.memberName,
        fingerName: item.fingerName,
        templateData: item.templateData,
      }));

      // 1) One BeginEnroll session for smooth 4-sample progress bar.
      const enrollResponse = await deviceRequest<{ data: LiveFingerprintCapture }>('/fingerprints/device/capture', {
        method: 'POST',
        body: JSON.stringify({
          timeoutMs: 120000,
          enrollCount: requiredScanCount,
          templates: templatePayload,
        }),
      });
      let enrolled = mapIdentifyMetadata(enrollResponse.data, templates);
      setLiveProgressCount(requiredScanCount);

      let duplicateError = getDuplicateError(enrolled, selectedMemberId, selectedFingerName);
      if (duplicateError) {
        playTone('error');
        setError(duplicateError);
        setEnrollmentStep('info');
        announceDeviceLock('released');
        return;
      }

      // 2) Reliable duplicate check: one BeginCapture identify (same path as check-in).
      // BeginEnroll often misses identify on current PoC; this final press catches duplicates.
      if (templates.length > 0) {
        setMessage('ครบ 4 ครั้งแล้ว — วางนิ้วอีก 1 ครั้งเพื่อตรวจว่าซ้ำในระบบหรือไม่');
        const verifyResponse = await deviceRequest<{ data: LiveFingerprintCapture }>('/fingerprints/device/capture', {
          method: 'POST',
          body: JSON.stringify({
            timeoutMs: 45000,
            enrollCount: 1,
            templates: templatePayload,
          }),
        });
        const verified = mapIdentifyMetadata(verifyResponse.data, templates);
        duplicateError = getDuplicateError(verified, selectedMemberId, selectedFingerName);
        if (duplicateError) {
          playTone('error');
          setError(duplicateError);
          setEnrollmentStep('info');
          announceDeviceLock('released');
          return;
        }
        // Keep identify metadata from verify on the enrolled template we will save.
        enrolled = {
          ...enrolled,
          identifiedMemberId: verified.identifiedMemberId ?? enrolled.identifiedMemberId ?? null,
          identifiedEnrollmentId: verified.identifiedEnrollmentId ?? enrolled.identifiedEnrollmentId ?? null,
          identifiedMemberCode: verified.identifiedMemberCode ?? enrolled.identifiedMemberCode ?? null,
          identifiedMemberName: verified.identifiedMemberName ?? enrolled.identifiedMemberName ?? null,
          identifiedFingerName: verified.identifiedFingerName ?? enrolled.identifiedFingerName ?? null,
          matchScore: verified.matchScore ?? enrolled.matchScore ?? null,
        };
      }

      setScanSamples([enrolled]);
      playTone('success');
      setMessage('ตรวจลายนิ้วซ้ำผ่านแล้ว กำลังบันทึกลงระบบ...');
      await handleEnroll([enrolled]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ไม่สามารถจับภาพลายนิ้วมือได้');
    } finally {
      setScanLoading(false);
    }
  }

  function handleResetScanSession() {
    setScanSamples([]);
    setLatestRecord(null);
    setMessage('');
    setError('');
    setEnrollmentStep('info');
    announceDeviceLock('released');
  }

  async function handleDelete(enrollmentId: number) {
    setSubmitting(true);
    setError('');
    setMessage('');
    try {
      await apiRequest<{ data: EnrollmentRecord }>(`/fingerprints/enrollments/${enrollmentId}`, {
        method: 'DELETE',
      });
      const refreshed = await apiRequest<ListEnrollmentsResponse>(`/fingerprints/enrollments?memberId=${encodeURIComponent(selectedMemberId)}`);
      setEnrollments(refreshed.data);
      setMessage('ลบรายการลายนิ้วมือแล้ว สามารถลงทะเบียนใหม่ได้ทันที');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ลบลายนิ้วมือไม่สำเร็จ');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-[radial-gradient(circle_at_top,_rgba(34,211,238,0.14),_transparent_40%),linear-gradient(180deg,#020617_0%,#0f172a_46%,#020617_100%)] px-4 py-6 text-slate-100 sm:px-6 lg:px-8">
      <div className="mx-auto flex w-full max-w-7xl flex-col gap-6">
        <section className="overflow-hidden rounded-[2.5rem] border border-white/10 bg-slate-950/80 p-6 shadow-2xl shadow-cyan-950/30 backdrop-blur">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
            <div>
              <p className="text-xs uppercase tracking-[0.35em] text-cyan-300">Fingerprint Enrollment</p>
              <h1 className="mt-3 text-3xl font-semibold text-white sm:text-4xl">ลงทะเบียนลายนิ้วมือแบบ 2 ขั้น</h1>
              <p className="mt-3 max-w-2xl text-sm leading-6 text-slate-300 sm:text-base">
                กรอกข้อมูลเบื้องต้นให้เรียบร้อยก่อน แล้วกด *ถัดไป* เพื่อเปิดโมเดอให้วางนิ้ว 5–10 ครั้งเหมือน flow บน iPhone ค่ะ
              </p>
            </div>
            <Link
              to="/members"
              className="inline-flex items-center justify-center rounded-2xl border border-white/10 bg-white/5 px-4 py-3 text-sm font-medium text-slate-100 transition hover:bg-white/10"
            >
              ← กลับไปหน้าสมาชิก
            </Link>
          </div>

          <div className="mt-6 grid gap-4 md:grid-cols-4">
            <InfoCard label="สมาชิกที่เลือก" value={selectedMember ? `${selectedMember.firstName} ${selectedMember.lastName}` : 'ยังไม่ได้เลือก'} />
            <InfoCard label="รหัสสมาชิก" value={selectedMember?.memberCode ?? '-'} />
            <InfoCard label="แพ็กเกจ" value={selectedMember?.membership ?? '-'} />
            <InfoCard label="สถานะ" value={selectedMember?.status ?? '-'} />
          </div>
        </section>

        {(error || message) && (
          <div className="space-y-3">
            {error ? <div className="rounded-2xl border border-rose-400/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">{error}</div> : null}
            {message ? <div className="rounded-2xl border border-emerald-400/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200">{message}</div> : null}
          </div>
        )}

        <div className="grid gap-6 xl:grid-cols-[1.08fr_0.92fr]">
          <section className="rounded-[2.5rem] border border-white/10 bg-slate-950/80 p-6 shadow-2xl shadow-black/25 backdrop-blur">
            <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
              <div>
                <h2 className="text-xl font-semibold text-white">กรอบข้อมูลเบื้องต้น</h2>
                <p className="mt-1 text-sm text-slate-300">เลือกสมาชิก เลือกนิ้ว แล้วสแกน 4 ครั้ง — ครบแล้วระบบจะเช็คลายนิ้วซ้ำก่อนบันทึก</p>
              </div>
              <div className="text-xs text-slate-400">{loadingMembers ? 'กำลังโหลดสมาชิก...' : `${members.length} สมาชิก`}</div>
            </div>

            <div className="mt-6 grid gap-4 md:grid-cols-2">
              <label className="block">
                <span className="mb-2 block text-sm font-medium text-slate-300">เลือกสมาชิก</span>
                <select
                  value={selectedMemberId}
                  onChange={(event) => setSelectedMemberId(event.target.value)}
                  className="w-full rounded-2xl border border-white/10 bg-slate-950/80 px-4 py-3 text-sm text-white outline-none transition focus:border-cyan-400"
                >
                  <option value="">-- เลือกสมาชิก --</option>
                  {members.map((member) => (
                    <option key={member.id} value={member.id}>
                      {member.memberCode} · {member.firstName} {member.lastName}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block">
                <span className="mb-2 block text-sm font-medium text-slate-300">เลือกนิ้ว</span>
                <select
                  value={selectedFinger}
                  disabled={enrollmentStep === 'scan' || scanLoading || submitting}
                  onChange={(event) => setSelectedFinger(event.target.value as (typeof fingerOptions)[number])}
                  className="w-full rounded-2xl border border-white/10 bg-slate-950/80 px-4 py-3 text-sm text-white outline-none transition focus:border-cyan-400 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {fingerOptions.map((finger) => (
                    <option key={finger} value={finger}>
                      {finger}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block md:col-span-2">
                <span className="mb-2 block text-sm font-medium text-slate-300">จำนวนรอบสแกน</span>
                <select
                  value={requiredScanCount}
                  onChange={(event) => setRequiredScanCount(Number(event.target.value))}
                  disabled={enrollmentStep === 'scan' || scanLoading || submitting}
                  className="w-full rounded-2xl border border-white/10 bg-slate-950/80 px-4 py-3 text-sm text-white outline-none transition focus:border-cyan-400 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {scanCountOptions.map((count) => (
                    <option key={count} value={count}>
                      {count} ครั้ง
                    </option>
                  ))}
                </select>
                <p className="mt-2 text-xs text-slate-400">สแกน 4 ครั้งต่อเนื่อง แล้ววางอีก 1 ครั้งเพื่อตรวจลายนิ้วซ้ำก่อนบันทึก</p>
              </label>
            </div>

            <div className="mt-6 rounded-[1.75rem] border border-white/10 bg-white/5 p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-semibold text-white">พร้อมเริ่ม flow</p>
                  <p className="mt-1 text-sm text-slate-300">กดถัดไปเพื่อเปิดโมเดอวางนิ้วต่อเนื่อง</p>
                </div>
                <StatusPill tone="info">{i18nScanStatus(enrollmentStep, selectedMemberId)}</StatusPill>
              </div>

              <div className="mt-4 flex flex-wrap gap-3">
                <button
                  type="button"
                  onClick={handleOpenScanFlow}
                  disabled={submitting || loadingMembers}
                  className="rounded-2xl bg-cyan-500 px-5 py-3 text-sm font-semibold text-slate-950 transition hover:bg-cyan-400 disabled:cursor-not-allowed disabled:bg-slate-700 disabled:text-slate-400"
                >
                  ถัดไป
                </button>
                <button
                  type="button"
                  onClick={handleResetScanSession}
                  className="rounded-2xl border border-white/10 bg-white/5 px-5 py-3 text-sm font-semibold text-white transition hover:bg-white/10"
                >
                  เริ่มใหม่
                </button>
              </div>
            </div>
          </section>

          <section className="rounded-[2.5rem] border border-white/10 bg-slate-950/80 p-6 shadow-2xl shadow-black/25 backdrop-blur">
            <div className="flex items-center justify-between gap-4">
              <div>
                <h2 className="text-xl font-semibold text-white">รายการที่บันทึกแล้ว</h2>
                <p className="mt-1 text-sm text-slate-300">ดูรายการที่ลงทะเบียนไว้ของสมาชิกคนนี้</p>
              </div>
              <div className="text-xs text-slate-400">{loadingEnrollments ? 'กำลังโหลด...' : `${enrollments.length} รายการ`}</div>
            </div>

            <div className="mt-6 space-y-3">
              {enrollments.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-white/10 bg-white/5 px-4 py-8 text-center text-sm text-slate-300">
                  {selectedMember ? 'ยังไม่มีลายนิ้วมือที่ลงทะเบียนสำหรับสมาชิกคนนี้' : 'เลือกสมาชิกเพื่อดูรายการลายนิ้วมือ'}
                </div>
              ) : (
                enrollments.map((enrollment) => (
                  <article key={enrollment.id} className="rounded-2xl border border-white/10 bg-white/5 p-4">
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="font-semibold text-white">{enrollment.fingerName}</h3>
                          <StatusPill tone="info">{enrollment.qualityScore} · {qualityLabel(enrollment.qualityScore)}</StatusPill>
                        </div>
                        <p className="mt-1 text-sm text-slate-300">Member: {enrollment.memberName} · {enrollment.memberCode}</p>
                        <p className="mt-1 text-xs text-slate-400">Template: {enrollment.templateToken}</p>
                        <p className="mt-1 text-xs text-slate-400">Captured: {formatDateTime(enrollment.capturedAt)}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleDelete(enrollment.id)}
                        disabled={submitting}
                        className="rounded-2xl border border-rose-400/30 bg-rose-500/10 px-4 py-2 text-sm font-medium text-rose-200 transition hover:bg-rose-500/20 disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        ลบและลงทะเบียนใหม่
                      </button>
                    </div>
                  </article>
                ))
              )}
            </div>

            {latestRecord ? (
              <section className="mt-6 rounded-[2rem] border border-emerald-400/20 bg-emerald-500/10 p-5">
                <h2 className="text-lg font-semibold text-white">ผลการลงทะเบียนล่าสุด</h2>
                <div className="mt-4 grid gap-4 md:grid-cols-4">
                  <InfoCard label="สมาชิก" value={latestRecord.memberName} />
                  <InfoCard label="นิ้ว" value={latestRecord.fingerName} />
                  <InfoCard label="คุณภาพ" value={`${latestRecord.qualityScore} / 100`} />
                  <InfoCard label="เวลา" value={formatDateTime(latestRecord.enrolledAt)} />
                </div>
              </section>
            ) : null}
          </section>
        </div>

        <div className="space-y-4 rounded-[2.5rem] border border-white/10 bg-slate-950/80 p-6 shadow-2xl shadow-black/25 backdrop-blur">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
            <div>
              <h2 className="text-xl font-semibold text-white">ตัวอย่างล่าสุด</h2>
              <p className="mt-1 text-sm text-slate-300">ตัวอย่างที่จับได้ก่อนจะรวมเป็นชุดลงทะเบียน</p>
            </div>
            <div className="text-xs text-slate-400">{scanSamples.length} / {requiredScanCount}</div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <InfoCard label="จำนวนตัวอย่าง" value={`${scanSamples.length} / ${requiredScanCount}`} />
            <InfoCard label="คุณภาพเฉลี่ย" value={averageQuality == null ? '-' : `${averageQuality} / 100`} />
            <InfoCard label="ตัวอย่างที่ดีที่สุด" value={bestSample?.quality == null ? '-' : `${bestSample.quality} / 100 · ${qualityLabel(bestSample.quality)}`} />
          </div>

          <div className="space-y-4">
            {scanSamples.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-white/10 bg-white/5 px-4 py-8 text-center text-sm text-slate-300">
                ยังไม่มีตัวอย่างลายนิ้วมือ กดถัดไปเพื่อเปิดโมเดอค่ะ
              </div>
            ) : (
              scanSamples.map((sample, index) => <SampleCard key={`${sample.capturedAt}-${index}`} sample={sample} index={index} />)
            )}
          </div>
        </div>
      </div>

      {enrollmentStep === 'scan' ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/90 px-4 py-6 backdrop-blur-md">
          <div className="w-full max-w-4xl overflow-hidden rounded-[2rem] border border-cyan-400/20 bg-slate-950 shadow-2xl shadow-black/60">
            <div className="flex flex-col gap-4 border-b border-white/10 px-6 py-5 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <p className="text-xs uppercase tracking-[0.35em] text-cyan-300">Fingerprint Scan Modal</p>
                <h2 className="mt-2 text-2xl font-semibold text-white">กรุณาวางนิ้วต่อเนื่อง {requiredScanCount} ครั้ง</h2>
                <p className="mt-2 text-sm text-slate-300">เหมือน flow บน iPhone: วางนิ้ว → ยกออก → วางใหม่ จนครบ แล้วระบบจะบันทึกให้เองค่ะ</p>
              </div>
              <button
                type="button"
                onClick={handleCloseScanFlow}
                className="rounded-2xl border border-white/10 bg-white/5 px-4 py-2 text-sm font-medium text-slate-100 transition hover:bg-white/10"
              >
                ปิด
              </button>
            </div>

            <div className="grid gap-6 p-6 lg:grid-cols-[1.1fr_0.9fr]">
              <div className="rounded-[2rem] border border-white/10 bg-[radial-gradient(circle_at_top,_rgba(34,211,238,0.16),_transparent_42%),linear-gradient(180deg,#0f172a_0%,#020617_100%)] p-5">
                <div className="flex items-center justify-between gap-3 text-xs text-slate-300">
                  <span>{selectedMember ? `${selectedMember.memberCode} · ${selectedMember.firstName} ${selectedMember.lastName}` : 'ยังไม่ได้เลือกสมาชิก'}</span>
                  <StatusPill tone={scanLoading ? 'info' : readyToEnroll ? 'success' : 'info'}>{scannerStatus}</StatusPill>
                </div>

                <div className="mt-4 flex min-h-[22rem] items-center justify-center rounded-[2rem] border border-cyan-400/20 bg-slate-950/70 p-5">
                  {latestSample ? (
                    <div className="flex w-full flex-col items-center gap-3">
                      <img src={latestSample.imageDataUrl} alt="Latest fingerprint sample" className="max-h-72 w-full rounded-2xl object-contain" />
                      <div className="flex flex-wrap items-center justify-center gap-2 text-xs text-slate-300">
                        <span className="rounded-full border border-white/10 bg-white/5 px-3 py-1">Provider: {latestSample.provider}</span>
                        <span className="rounded-full border border-white/10 bg-white/5 px-3 py-1">Quality: {latestSample.quality ?? '-'}</span>
                        <span className="rounded-full border border-white/10 bg-white/5 px-3 py-1">{formatDateTime(latestSample.capturedAt)}</span>
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-col items-center gap-4 text-center">
                      <div className="relative flex h-40 w-40 items-center justify-center">
                        <span className="absolute inset-0 rounded-full bg-cyan-400/10 blur-2xl animate-pulse" />
                        <div className="absolute inset-3 rounded-full border border-cyan-300/30" />
                        <div className="absolute inset-8 rounded-full border border-cyan-300/25" />
                        <div className="absolute inset-14 rounded-full border border-cyan-300/20" />
                        <div className="relative flex h-24 w-24 items-center justify-center rounded-full border border-cyan-300/40 bg-cyan-500/10 text-4xl text-cyan-200">⌁</div>
                      </div>
                      <div>
                        <p className="text-base font-semibold text-white">พร้อมรับลายนิ้วมือจากเครื่องสแกน</p>
                        <p className="mt-1 text-sm text-slate-400">ระบบจะเริ่มรับนิ้วและวนเก็บตัวอย่างต่อให้อัตโนมัติ กรุณาวางนิ้วแล้วรอยกออกตามข้อความ</p>
                      </div>
                    </div>
                  )}
                </div>

                <div className="mt-4 flex items-center justify-between gap-3 text-xs text-slate-400">
                  <span>ตัวอย่าง {displayedScanCount}/{requiredScanCount}</span>
                  <span>คุณภาพเฉลี่ย {averageQuality == null ? '-' : `${averageQuality} / 100`}</span>
                </div>
                <div className="mt-3 flex items-center gap-2">
                  {Array.from({ length: requiredScanCount }, (_, index) => (
                    <ScanProgressDot key={index} active={index < scanSamples.length} />
                  ))}
                </div>
                <div className="mt-4 h-2 overflow-hidden rounded-full bg-white/10">
                  <div className="h-full rounded-full bg-cyan-400 transition-all duration-300" style={{ width: `${scanProgress}%` }} />
                </div>

                <div className="mt-5 flex flex-wrap gap-3">
                  <button
                    type="button"
                    onClick={() => void handleCaptureSample()}
                    disabled={scanLoading || submitting || !selectedMemberId}
                    className="rounded-2xl bg-cyan-500 px-5 py-3 text-sm font-semibold text-slate-950 transition hover:bg-cyan-400 disabled:cursor-not-allowed disabled:bg-slate-700 disabled:text-slate-400"
                  >
                    {scanLoading
                      ? `กำลังสแกนครั้งที่ ${Math.min(Math.max(displayedScanCount + 1, 1), requiredScanCount)}/${requiredScanCount}...`
                      : scanSamples.length === 0
                        ? `วางนิ้วครั้งที่ 1/${requiredScanCount}`
                        : scanSamples.length < requiredScanCount
                          ? `วางนิ้วครั้งถัดไป ${scanSamples.length + 1}/${requiredScanCount}`
                          : 'กำลังบันทึก...'}
                  </button>
                  <button
                    type="button"
                    onClick={handleResetScanSession}
                    className="rounded-2xl border border-white/10 bg-white/5 px-5 py-3 text-sm font-semibold text-white transition hover:bg-white/10"
                  >
                    เริ่มใหม่
                  </button>
                </div>
              </div>

              <div className="space-y-4">
                <div className="rounded-[2rem] border border-white/10 bg-white/5 p-5">
                  <h3 className="text-lg font-semibold text-white">สรุปข้อมูลก่อนบันทึก</h3>
                  <div className="mt-4 grid gap-3 sm:grid-cols-2">
                    <InfoCard label="สมาชิก" value={selectedMember ? `${selectedMember.firstName} ${selectedMember.lastName}` : '-'} />
                    <InfoCard label="นิ้ว" value={selectedFinger} />
                    <InfoCard label="จำนวนรอบ" value={`${requiredScanCount} ครั้ง`} />
                    <InfoCard label="สถานะ" value={scannerStatus} />
                  </div>
                </div>

                <div className="rounded-[2rem] border border-white/10 bg-white/5 p-5">
                  <h3 className="text-lg font-semibold text-white">คำแนะนำ</h3>
                  <ul className="mt-3 space-y-2 text-sm leading-6 text-slate-300">
                    <li>• วางนิ้วเดิมให้ครบ 4 ครั้ง แล้ววางอีก 1 ครั้งเพื่อตรวจว่าซ้ำในระบบหรือไม่</li>
                    <li>• ยกนิ้วออกก่อนแตะรอบถัดไป</li>
                    <li>• ครบรอบแล้วระบบจะบันทึกให้เองอัตโนมัติ</li>
                  </ul>
                </div>

                <div className="rounded-[2rem] border border-white/10 bg-white/5 p-5">
                  <h3 className="text-lg font-semibold text-white">ตัวอย่างล่าสุด</h3>
                  <div className="mt-3 space-y-3">
                    {scanSamples.length === 0 ? (
                      <p className="text-sm text-slate-400">ยังไม่มีตัวอย่าง</p>
                    ) : (
                      scanSamples.map((sample, index) => (
                        <div key={`${sample.capturedAt}-${index}`} className="rounded-2xl border border-white/10 bg-slate-950/60 p-3 text-sm text-slate-300">
                          <div className="flex items-center justify-between gap-2">
                            <span>ตัวอย่าง {index + 1}</span>
                            <span>{sample.quality ?? '-'}</span>
                          </div>
                          <div className="mt-1 text-xs text-slate-400">{formatDateTime(sample.capturedAt)}</div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function i18nScanStatus(step: 'info' | 'scan', memberId: string): string {
  if (!memberId) return 'รอเลือกสมาชิก';
  return step === 'scan' ? 'กำลังสแกน' : 'พร้อมเปิดโมเดอ';
}

// Keep the default export so App.tsx can import this page consistently in dev and build.
export default FingerprintEnrollmentPage;
