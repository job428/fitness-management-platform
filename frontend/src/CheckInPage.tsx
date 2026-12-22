import { useEffect, useMemo, useRef, useState } from 'react';
import { getAuthToken, clearAuthToken } from './api';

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

type CheckInItem = {
  id: number;
  memberId: string;
  memberCode: string;
  memberName: string;
  branch: string;
  packageName: string | null;
  checkedInAt: string;
  status: string;
  remainingVisitsAfter: number | null;
  avatarUrl?: string;
};

type CheckInListResponse = {
  data: CheckInItem[];
};

type ScanEvent = {
  result?: 'accepted' | 'rejected';
  source?: string;
  checkIn?: {
    record: CheckInItem;
    preview: {
      member: { id: string; memberCode: string; fullName: string; branch: string; avatarUrl?: string };
      currentMembership: null | {
        package: { packageName: string; isUnlimited: boolean };
        remainingVisits: number | null;
        expireDate: string;
      };
      eligibility: { canCheckIn: boolean; reason: string | null };
    };
    qr?: { duplicate?: boolean };
  };
  error?: { code?: string; message?: string };
};

type ScanState = 'idle' | 'accepted' | 'rejected';

function formatTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat('th-TH', { hour: '2-digit', minute: '2-digit' }).format(date);
}

function startOfToday(): number {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
}

export function CheckInPage() {
  const [state, setState] = useState<ScanState>('idle');
  const [current, setCurrent] = useState<CheckInItem | null>(null);
  const [currentAvatar, setCurrentAvatar] = useState('');
  const [currentUnlimited, setCurrentUnlimited] = useState(false);
  const [currentRemaining, setCurrentRemaining] = useState<number | null>(null);
  const [message, setMessage] = useState('');
  const [todayItems, setTodayItems] = useState<CheckInItem[]>([]);
  const [connected, setConnected] = useState(false);
  const [lastActivity, setLastActivity] = useState<Date | null>(null);
  const [now, setNow] = useState(new Date());
  const seenIds = useRef<Set<number>>(new Set());

  const todayCount = todayItems.length;
  const uniqueMembers = useMemo(() => new Set(todayItems.map((item) => item.memberId)).size, [todayItems]);
  const lastScanLabel = lastActivity ? formatTime(lastActivity.toISOString()) : 'N/A';

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const response = await apiRequest<CheckInListResponse>('/checkins?page=1&limit=100');
        if (cancelled) return;
        const today = response.data.filter((item) => new Date(item.checkedInAt).getTime() >= startOfToday());
        today.forEach((item) => seenIds.current.add(item.id));
        setTodayItems(today);
      } catch {
        if (!cancelled) setMessage('โหลดประวัติเช็กอินวันนี้ไม่สำเร็จ');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let closed = false;
    let stream: EventSource | null = null;
    let retryTimer: number | null = null;

    const handleMessage = (event: MessageEvent<string>) => {
      try {
        const payload = JSON.parse(event.data) as ScanEvent;
        setLastActivity(new Date());

        if (payload.result === 'accepted' && payload.checkIn?.record) {
          const item = payload.checkIn.record;
          setCurrent(item);
          const incomingAvatar = payload.checkIn.preview?.member?.avatarUrl || item.avatarUrl || '';
          setCurrentAvatar(incomingAvatar);
          if (!incomingAvatar && item.memberId) {
            void apiRequest<{ data: { avatarUrl?: string } }>(`/members/${encodeURIComponent(item.memberId)}`)
              .then((response) => {
                if (response.data?.avatarUrl) setCurrentAvatar(response.data.avatarUrl);
              })
              .catch(() => undefined);
          }
          setCurrentUnlimited(Boolean(payload.checkIn.preview?.currentMembership?.package?.isUnlimited));
          setCurrentRemaining(
            item.remainingVisitsAfter ?? payload.checkIn.preview?.currentMembership?.remainingVisits ?? null,
          );
          setState('accepted');
          setMessage('');
          if (!seenIds.current.has(item.id)) {
            seenIds.current.add(item.id);
            setTodayItems((prev) => [item, ...prev]);
          }
          return;
        }

        if (payload.result === 'rejected') {
          setState('rejected');
          setCurrent(null);
          setMessage(payload.error?.message ?? 'ไม่พบสิทธิ์เข้าใช้ หรือ QR หมดอายุ');
        }
      } catch {
        setMessage('อ่านผลการสแกนไม่สำเร็จ');
      }
    };

    const connect = () => {
      if (closed) return;
      stream?.close();
      stream = new EventSource(`${apiBaseUrl}/scanner-events/stream`);
      stream.onopen = () => setConnected(true);
      stream.onmessage = handleMessage;
      stream.onerror = () => {
        setConnected(false);
        stream?.close();
        stream = null;
        if (closed) return;
        if (retryTimer != null) window.clearTimeout(retryTimer);
        retryTimer = window.setTimeout(connect, 1500);
      };
    };

    connect();

    return () => {
      closed = true;
      if (retryTimer != null) window.clearTimeout(retryTimer);
      stream?.close();
    };
  }, []);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="text-sm uppercase tracking-[0.3em] text-cyan-300">Scan Monitor</p>
          <h2 className="mt-2 text-3xl font-semibold tracking-tight text-white">เช็กอินสมาชิก</h2>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-400">
            จอสำหรับแอดมิน — แสดงผลการสแกนจากเครื่องสแกนแบบเรียลไทม์ ไม่ต้องกดอะไร
          </p>
          <a
            href="/customer-checkin"
            target="_blank"
            rel="noreferrer"
            className="mt-3 inline-flex items-center gap-2 rounded-2xl border border-cyan-400/40 bg-cyan-400/10 px-4 py-2 text-sm font-medium text-cyan-100 transition hover:bg-cyan-400/20"
          >
            เปิดหน้าจอลูกค้า ↗
          </a>
        </div>
        <div className="flex flex-wrap items-center gap-2 sm:gap-3">
          <div className="rounded-2xl border border-white/10 bg-white/5 px-4 py-3 text-right">
            <p className="text-[0.65rem] uppercase tracking-[0.25em] text-slate-500">เวลาปัจจุบัน</p>
            <p className="mt-1 text-xl font-semibold tabular-nums text-white">
              {new Intl.DateTimeFormat('th-TH', { hour: '2-digit', minute: '2-digit', second: '2-digit' }).format(now)}
            </p>
          </div>
          <div className="flex items-center gap-2 rounded-2xl border border-white/10 bg-white/5 px-4 py-3">
            <span className={`h-2.5 w-2.5 rounded-full ${connected ? 'bg-emerald-400 shadow-[0_0_12px_rgba(52,211,153,0.8)]' : 'bg-rose-400'}`} />
            <span className="text-sm text-slate-300">{connected ? 'เชื่อมต่อเครื่องสแกน' : 'ขาดการเชื่อมต่อ'}</span>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4">
        <StatCard label="เช็กอินวันนี้" value={`${todayCount}`} unit="ครั้ง" tone="cyan" />
        <StatCard label="สมาชิกที่มา" value={`${uniqueMembers}`} unit="คน" tone="emerald" />
        <div className="col-span-2 sm:col-span-1">
          <StatCard label="สแกนล่าสุด" value={lastScanLabel} unit={lastActivity ? 'น.' : ''} tone="slate" />
        </div>
      </div>

      <div className="grid gap-6 xl:grid-cols-[1.5fr_1fr]">
        <section className="flex min-h-[22rem] flex-col justify-center rounded-[1.75rem] border border-white/10 bg-slate-900/60 p-8 shadow-2xl shadow-black/30">
          {state === 'idle' ? (
            <div className="flex flex-col items-center text-center">
              <div className="relative flex h-24 w-24 items-center justify-center rounded-full border border-cyan-400/30 bg-cyan-400/10">
                <span className="absolute inset-0 animate-ping rounded-full border border-cyan-400/20" />
                <FingerprintIcon className="h-12 w-12 text-cyan-300" />
              </div>
              <h3 className="mt-6 text-2xl font-semibold text-white">พร้อมรับการสแกน</h3>
              <p className="mt-2 text-sm text-slate-400">แตะบัตร QR หรือลายนิ้วมือที่เครื่องสแกนได้เลย</p>
            </div>
          ) : null}

          {state === 'accepted' && current ? (
            <div className="rounded-[1.5rem] border border-emerald-400/30 bg-emerald-400/10 p-6">
              <div className="flex items-center gap-3">
                <span className="flex h-11 w-11 items-center justify-center rounded-full bg-emerald-400 text-slate-950">
                  <CheckIcon className="h-6 w-6" />
                </span>
                <div>
                  <p className="text-xs uppercase tracking-[0.25em] text-emerald-300">Check-in success</p>
                  <p className="text-lg font-semibold text-white">เช็กอินสำเร็จ</p>
                </div>
                <span className="ml-auto text-sm tabular-nums text-emerald-200">{formatTime(current.checkedInAt)}</span>
              </div>

              <div className="mt-6 flex flex-col items-center gap-5 sm:flex-row sm:items-center">
                <MemberAvatar name={current.memberName} src={currentAvatar} size="xl" />
                <div className="min-w-0 text-center sm:text-left">
                  <p className="break-words text-3xl font-semibold leading-tight text-white">{current.memberName}</p>
                  <p className="mt-1 break-words text-sm text-emerald-100/80">
                    {current.memberCode} · สาขา {current.branch}
                  </p>
                </div>
              </div>

              <div className="mt-6 grid gap-3 sm:grid-cols-2">
                <DetailBox label="แพ็กเกจ" value={current.packageName ?? 'ไม่มีแพ็กเกจ'} />
                <DetailBox
                  label="เหลือวันใช้งาน"
                  value={
                    currentUnlimited
                      ? 'ไม่จำกัด'
                      : currentRemaining !== null
                        ? `${currentRemaining} วัน`
                        : '—'
                  }
                />
              </div>
            </div>
          ) : null}

          {state === 'rejected' ? (
            <div className="rounded-[1.5rem] border border-rose-400/30 bg-rose-500/10 p-6">
              <div className="flex items-center gap-3">
                <span className="flex h-11 w-11 items-center justify-center rounded-full bg-rose-400 text-slate-950">
                  <CloseIcon className="h-6 w-6" />
                </span>
                <div>
                  <p className="text-xs uppercase tracking-[0.25em] text-rose-300">Check-in rejected</p>
                  <p className="text-lg font-semibold text-white">เช็กอินไม่สำเร็จ</p>
                </div>
                <span className="ml-auto text-sm tabular-nums text-rose-200">{lastScanLabel}</span>
              </div>
              <p className="mt-6 text-base leading-7 text-rose-100">{message}</p>
              <p className="mt-3 text-sm text-rose-200/70">ให้สมาชิกติดต่อเจ้าหน้าที่หน้าเคาน์เตอร์</p>
            </div>
          ) : null}
        </section>

        <section className="rounded-[1.75rem] border border-white/10 bg-slate-900/60 p-6 shadow-2xl shadow-black/30">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-lg font-semibold text-white">วันนี้</h3>
              <p className="text-sm text-slate-400">รายการล่าสุด {todayItems.length ? `${todayItems.length} รายการ` : ''}</p>
            </div>
            <span className="rounded-full border border-white/10 bg-white/5 px-3 py-1 text-xs text-slate-300">
              {todayCount} ครั้ง
            </span>
          </div>

          <div className="mt-5 space-y-2">
            {todayItems.length === 0 ? (
              <p className="rounded-2xl border border-dashed border-white/10 px-4 py-8 text-center text-sm text-slate-500">
                ยังไม่มีการเช็กอินวันนี้
              </p>
            ) : (
              todayItems.slice(0, 8).map((item) => (
                <div key={item.id} className="flex items-center gap-3 rounded-2xl border border-white/5 bg-white/[0.03] px-4 py-3">
                  <MemberAvatar name={item.memberName} src={item.avatarUrl} />
                  <span className="text-sm font-semibold tabular-nums text-cyan-300">{formatTime(item.checkedInAt)}</span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-white">{item.memberName}</p>
                    <p className="truncate text-xs text-slate-500">
                      {item.memberCode} · {item.packageName ?? 'ไม่มีแพ็กเกจ'}
                    </p>
                  </div>
                  <span className="shrink-0 text-xs text-slate-400">
                    {item.remainingVisitsAfter !== null ? `เหลือ ${item.remainingVisitsAfter}` : ''}
                  </span>
                </div>
              ))
            )}
          </div>
        </section>
      </div>
    </div>
  );
}

function MemberAvatar({
  name,
  src,
  size = 'sm',
}: {
  name: string;
  src?: string | undefined;
  size?: 'sm' | 'lg' | 'xl';
}) {
  const [failed, setFailed] = useState(false);
  const showImage = Boolean(src) && !failed;
  const box =
    size === 'xl'
      ? 'h-36 w-36 rounded-[2rem] text-5xl sm:h-44 sm:w-44'
      : size === 'lg'
        ? 'h-20 w-20 rounded-3xl text-2xl'
        : 'h-11 w-11 rounded-full text-sm';

  return (
    <span
      className={`relative flex shrink-0 items-center justify-center overflow-hidden border border-white/10 bg-slate-800/80 font-semibold text-slate-300 ${box}`}
      aria-label={name}
    >
      {showImage ? (
        <img
          src={src}
          alt={name}
          loading="lazy"
          onError={() => setFailed(true)}
          className="h-full w-full object-cover"
        />
      ) : (
        <span aria-hidden="true">{(name || '?').trim().charAt(0)}</span>
      )}
    </span>
  );
}

function StatCard({ label, value, unit, tone }: { label: string; value: string; unit: string; tone: 'cyan' | 'emerald' | 'slate' }) {
  const toneClass =
    tone === 'cyan' ? 'text-cyan-300' : tone === 'emerald' ? 'text-emerald-300' : 'text-white';
  return (
    <div className="rounded-[1.5rem] border border-white/10 bg-slate-900/60 px-4 py-3 sm:px-5 sm:py-4">
      <p className="text-[0.65rem] uppercase tracking-[0.25em] text-slate-500 sm:text-xs">{label}</p>
      <p className="mt-2 flex items-baseline gap-2">
        <span className={`text-2xl font-semibold tabular-nums sm:text-3xl ${toneClass}`}>{value}</span>
        <span className="text-sm text-slate-500">{unit}</span>
      </p>
    </div>
  );
}

function DetailBox({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl border border-white/10 bg-slate-950/40 px-4 py-3">
      <p className="text-[0.65rem] uppercase tracking-[0.2em] text-emerald-200/70">{label}</p>
      <p className="mt-1 text-sm font-medium text-white">{value}</p>
    </div>
  );
}

function FingerprintIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6} className={className} aria-hidden="true">
      <path d="M12 4c-3.9 0-7 3.1-7 7v1.5" strokeLinecap="round" />
      <path d="M19 11.5V11c0-3.9-3.1-7-7-7" strokeLinecap="round" />
      <path d="M8.5 12v-1a3.5 3.5 0 1 1 7 0v2.5c0 2.2.6 4.2 1.6 5.9" strokeLinecap="round" />
      <path d="M12 9.5a1.5 1.5 0 0 1 1.5 1.5v3a11 11 0 0 0 1.2 4.6" strokeLinecap="round" />
      <path d="M5.6 16.5A10.9 10.9 0 0 1 5 13v-2" strokeLinecap="round" />
      <path d="M9.4 20.4A13 13 0 0 1 8.5 16v-3.5" strokeLinecap="round" />
    </svg>
  );
}

function CheckIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.4} className={className} aria-hidden="true">
      <path d="M4.5 12.5l4.5 4.5L19.5 6.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function CloseIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.4} className={className} aria-hidden="true">
      <path d="M6 6l12 12M18 6L6 18" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}