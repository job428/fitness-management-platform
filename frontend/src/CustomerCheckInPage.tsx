import { useCallback, useEffect, useRef, useState } from 'react';

import { DeviceApiError, fingerprintDeviceRequest, getApiBaseUrl, probeLocalZk9500Bridge } from './fingerprintDevice';

type CheckInResponse = {
  preview?: {
    member?: { fullName?: string; memberCode?: string; avatarUrl?: string };
    currentMembership?: { package?: { packageName?: string }; remainingVisits?: number | null } | null;
    eligibility?: { canCheckIn?: boolean; reason?: string | null };
  };
  checkIn?: { checkedInAt?: string; status?: string };
  matchScore?: number | null;
};

const apiBaseUrl = getApiBaseUrl();

function formatTime(value?: string) {
  if (!value) return new Intl.DateTimeFormat('th-TH', { timeStyle: 'short' }).format(new Date());
  return new Intl.DateTimeFormat('th-TH', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));
}

let kioskAudioContext: AudioContext | null = null;

function getKioskAudioContext() {
  const AudioContextClass = window.AudioContext || (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioContextClass) return null;
  kioskAudioContext ??= new AudioContextClass();
  return kioskAudioContext;
}

async function enableKioskAudio() {
  const context = getKioskAudioContext();
  if (context?.state === 'suspended') await context.resume();
}

async function playKioskTone(kind: 'success' | 'error') {
  const context = getKioskAudioContext();
  if (!context) return;
  if (context.state === 'suspended') await context.resume();
  const now = context.currentTime;
  const isSuccess = kind === 'success';
  const notes = isSuccess ? [
    { frequency: 1040, duration: 0.72, gap: 0 },
  ] : [
    { frequency: 1040, duration: 0.16, gap: 0.12 },
    { frequency: 1040, duration: 0.16, gap: 0.12 },
    { frequency: 1040, duration: 0.16, gap: 0 },
  ];
  let offset = 0;
  notes.forEach(({ frequency, duration, gap }) => {
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = isSuccess ? 'square' : 'sine';
    oscillator.frequency.value = frequency;
    const start = now + offset;
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(0.42, start + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    oscillator.connect(gain).connect(context.destination);
    oscillator.start(start);
    oscillator.stop(start + duration + 0.02);
    offset += duration + gap;
  });
  // Keep the shared context open so later scans can play tones too.
}

type CheckInApiError = Error & { code?: string };

async function scanFingerprint(signal: AbortSignal): Promise<CheckInResponse> {
  try {
    // Prefer local ZK9500 bridge on this Windows PC (same pattern as enrollment).
    return await fingerprintDeviceRequest<CheckInResponse>('/fingerprints/device/scan', {
      method: 'POST',
      signal,
      // Keep kiosk loops short so enrollment can take the scanner without long waits.
      body: JSON.stringify({ timeoutMs: 12000 }),
    });
  } catch (error) {
    if (error instanceof DeviceApiError) {
      const apiError = new Error(error.message) as CheckInApiError;
      if (error.code) apiError.code = error.code;
      throw apiError;
    }
    throw error;
  }
}

const READY_MESSAGE = 'พร้อมรับ QR หรือวางนิ้วบนเครื่องอ่าน';

export default function CustomerCheckInPage() {
  const [result, setResult] = useState<CheckInResponse | null>(null);
  const [phase, setPhase] = useState<'ready' | 'checking' | 'success' | 'denied'>('ready');
  const [message, setMessage] = useState(READY_MESSAGE);
  // สมาชิกที่สแกนแล้วไม่ผ่าน (แสดงชื่อให้พนักงานรู้ว่าคนไหน)
  const [deniedMember, setDeniedMember] = useState<{ name: string; code: string } | null>(null);
  const [fingerprintOnline, setFingerprintOnline] = useState(false);
  const [fingerprintHasTemplates, setFingerprintHasTemplates] = useState(false);
  const [enrollmentLock, setEnrollmentLock] = useState(false);
  const [qrOnline, setQrOnline] = useState(false);
  const [displayAvatarUrl, setDisplayAvatarUrl] = useState('');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const mountedRef = useRef(true);
  const busyRef = useRef(false);
  const abortRef = useRef<AbortController | null>(null);
  const nextTimerRef = useRef<number | null>(null);
  const resultTimerRef = useRef<number | null>(null);
  const resultProgressTimerRef = useRef<number | null>(null);
  // เก็บว่ากำลังแสดงการ์ดผลเช็กอินอยู่ไหม + เริ่มแสดงเมื่อไร
  const resultShownRef = useRef(false);
  const resultSetAtRef = useRef(0);
  const [resultProgress, setResultProgress] = useState(0);

  const startResultProgress = useCallback(() => {
    if (resultProgressTimerRef.current) window.clearInterval(resultProgressTimerRef.current);
    const startedAt = performance.now();
    const duration = 6500;
    setResultProgress(100);
    resultProgressTimerRef.current = window.setInterval(() => {
      const elapsed = performance.now() - startedAt;
      setResultProgress(Math.max(0, 100 - (elapsed / duration) * 100));
    }, 50);
  }, []);

  // ตั้งเวลาล้างการ์ดผลเช็กอิน แต่ถ้าหน้าจอถูกซ่อนอยู่จะยังไม่ล้าง (กันลูกค้าไม่เห็นผล)
  const armResultTimer = useCallback((delay: number, onElapsed: () => void) => {
    if (resultTimerRef.current) window.clearTimeout(resultTimerRef.current);
    const tick = () => {
      if (document.hidden) {
        resultTimerRef.current = window.setTimeout(tick, 800);
        return;
      }
      onElapsed();
    };
    resultTimerRef.current = window.setTimeout(tick, delay);
  }, []);

  const markResultShown = useCallback(() => {
    resultShownRef.current = true;
    resultSetAtRef.current = Date.now();
  }, []);

  const scheduleScan = useCallback((delay = 350) => {
    if (nextTimerRef.current) window.clearTimeout(nextTimerRef.current);
    nextTimerRef.current = window.setTimeout(() => {
      nextTimerRef.current = null;
      void runScan();
    }, delay);
  }, []);

  const clearResult = useCallback(() => {
    resultShownRef.current = false;
    resultSetAtRef.current = 0;
    if (resultProgressTimerRef.current) window.clearInterval(resultProgressTimerRef.current);
    setResultProgress(0);
    setResult(null);
    setPhase('ready');
    setMessage(READY_MESSAGE);
    setDeniedMember(null);
    setDisplayAvatarUrl('');
    scheduleScan(200);
  }, [scheduleScan]);

  const runScan = useCallback(async () => {
    // จอ kiosk ต้องสแกนได้ตลอด แม้หน้าต่างจะไม่ได้โฟกัส (เช่น แอดมินคลิกไปหน้าต่างอื่น)
    if (!mountedRef.current || busyRef.current) return;
    if (enrollmentLock) { scheduleScan(1500); return; }
    // มีการ์ดผลเช็กอินกำลังแสดงอยู่ (เช่น เพิ่งสแกน QR) -> ไม่ต้องไปกวาดลายนิ้วมือทับ
    if (resultShownRef.current) { scheduleScan(1200); return; }
    busyRef.current = true;
    setPhase('checking');
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const response = await scanFingerprint(controller.signal);
      if (!mountedRef.current) return;
      setResult(response);
      setDisplayAvatarUrl(response.preview?.member?.avatarUrl ?? '');
      const canCheckIn = response.preview?.eligibility?.canCheckIn !== false;
      setPhase(canCheckIn ? 'success' : 'denied');
      void playKioskTone(canCheckIn ? 'success' : 'error');
      setMessage(canCheckIn ? 'เช็กอินสำเร็จ ยินดีต้อนรับค่ะ' : response.preview?.eligibility?.reason ?? 'ไม่สามารถเช็กอินได้');
      // Local Windows bridge check-in won't hit Linux publishScannerEvent — notify admin /checkin monitors.
      void fetch(`${apiBaseUrl}/scanner-events/fingerprint`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          result: canCheckIn ? 'accepted' : 'rejected',
          source: 'customer-checkin-fingerprint',
          matchScore: response.matchScore ?? null,
          message: canCheckIn ? undefined : response.preview?.eligibility?.reason ?? 'ไม่สามารถเช็กอินได้',
          checkIn: {
            record: response.checkIn ?? null,
            preview: response.preview ?? null,
          },
        }),
      }).catch(() => undefined);
      markResultShown();
      startResultProgress();
      armResultTimer(6500, clearResult);
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return;
      const apiError = error as CheckInApiError;
      if (apiError.code === 'NO_FINGERPRINT_TEMPLATES') {
        setFingerprintHasTemplates(false);
        if (mountedRef.current) {
          if (resultShownRef.current) { scheduleScan(8000); return; }
          setResult(null);
          setPhase('ready');
          setMessage('ยังไม่มีลายนิ้วมือในระบบ — ไปลงทะเบียนที่หน้ารายการสมาชิกก่อน');
          scheduleScan(15000);
        }
        return;
      }
      const code = apiError.code ?? '';
            const rawMsg = apiError.message ?? '';
            const isBridgeOffline =
              code === 'ZK_BRIDGE_OFFLINE' ||
              /127\.0\.0\.1:18787|ZK9500 bridge|local network|ยังไม่ต่อ ZK9500/i.test(rawMsg);
            const isSpawnFail =
              code === 'FINGERPRINT_DEVICE_START_FAILED' ||
              /spawn\s+unknown|ZK-E10|Zk9500Poc|เริ่มโปรแกรมสแกนนิ้วไม่สำเร็จ|เครื่องสแกนนิ้วเริ่มไม่สำเร็จ/i.test(
                rawMsg,
              );
            const isTransientCaptureError = [
              'FINGERPRINT_CAPTURE_FAILED',
              'FINGERPRINT_CAPTURE_TIMEOUT',
              'FINGERPRINT_DEVICE_NO_RESULT',
              'FINGERPRINT_DEVICE_START_FAILED',
              'FINGERPRINT_DEVICE_NOT_FOUND',
              'ZK_BRIDGE_OFFLINE',
              'FINGERPRINT_CAPTURE_ABORTED',
            ].includes(code) || isSpawnFail || isBridgeOffline;
            if (isTransientCaptureError) {
              if (mountedRef.current) {
                // ถ้ากำลังโชว์การ์ดผลอยู่ ห้ามลบทิ้ง (อุปกรณ์อ่านนิ้วสะดุดระหว่างนั้นได้)
                if (resultShownRef.current) { scheduleScan(2500); return; }
                setResult(null);
                setPhase('ready');
                setFingerprintOnline(false);
                if (isBridgeOffline) {
                  setMessage('ยังไม่ต่อ ZK9500 bridge (127.0.0.1:18787) — รัน start-bridge บนเครื่องนี้ แล้วอนุญาต Local network ใน Chrome');
                  scheduleScan(8000);
                } else if (isSpawnFail) {
                  setMessage('เครื่องสแกนนิ้วเริ่มไม่สำเร็จ (ZK-E10) — ตรวจ .NET 8 x86 + ZKFinger SDK + เสียบ USB');
                  scheduleScan(8000);
                } else {
                  setMessage(READY_MESSAGE);
                  scheduleScan(5000);
                }
              }
              return;
            }
            if (mountedRef.current) {
              setResult(null);
              setPhase('denied');
              void playKioskTone('error');
              const isNotRecognized = apiError.code === 'FINGERPRINT_NOT_RECOGNIZED';
              const isCheckInDenied = apiError.code === 'CHECKIN_NOT_ALLOWED';
              const isMembershipDbConflict =
                              /Duplicate entry|uq_member_mem|ER_DUP_ENTRY|member_memberships/i.test(rawMsg);
                            setMessage(
                              isNotRecognized
                                ? 'ไม่พบลายนิ้วมือในระบบ — ลองวางนิ้วอีกครั้ง'
                                : isCheckInDenied
                                  ? `ยืนยันตัวตนแล้ว แต่เช็กอินไม่ได้: ${apiError.message}`
                                  : isMembershipDbConflict
                                    ? 'แพ็กเกจสมาชิกในระบบขัดแย้ง (หมดอายุซ้ำ) — รออัปเดตเซิร์ฟเวอร์ หรือติดต่อพนักงาน'
                                    : apiError.message || 'สแกนลายนิ้วมือไม่สำเร็จ — ลองใหม่อีกครั้ง',
                            );
              markResultShown();
              armResultTimer(4500, clearResult);
            }
    } finally {
      busyRef.current = false;
      abortRef.current = null;
    }
  }, [scheduleScan, startResultProgress, armResultTimer, clearResult, markResultShown, enrollmentLock]);

  useEffect(() => {
    let closed = false;
    let stream: EventSource | null = null;
    let retryTimer: number | null = null;

    const loadAvatar = async (memberId?: string, currentAvatar?: string) => {
      if (currentAvatar) {
        setDisplayAvatarUrl(currentAvatar);
        return;
      }
      if (!memberId) {
        setDisplayAvatarUrl('');
        return;
      }
      try {
        const response = await fetch(`${apiBaseUrl}/kiosk/members/${encodeURIComponent(memberId)}/card`, { cache: 'no-store' });
        const payload = await response.json().catch(() => null);
        if (response.ok) setDisplayAvatarUrl(String(payload?.data?.avatarUrl ?? ''));
        else setDisplayAvatarUrl('');
      } catch {
        setDisplayAvatarUrl('');
      }
    };

    const connect = () => {
      if (closed) return;
      stream?.close();
      stream = new EventSource(`${apiBaseUrl}/scanner-events/stream`);
      stream.onopen = () => setQrOnline(true);
      stream.onmessage = (event) => {
        try {
          const payload = JSON.parse(event.data) as {
            result?: string;
            checkIn?: {
              record?: CheckInResponse['checkIn'] & { memberId?: string; avatarUrl?: string };
              preview?: CheckInResponse['preview'];
            };
            error?: { message?: string; member?: { name?: string; code?: string } };
          };
          if (payload.result === 'accepted' && payload.checkIn?.preview && payload.checkIn.record) {
            setResult({ preview: payload.checkIn.preview, checkIn: payload.checkIn.record });
            setPhase('success');
            setMessage('เช็กอินสำเร็จ ยินดีต้อนรับค่ะ');
            void loadAvatar(
              payload.checkIn.record.memberId,
              payload.checkIn.preview.member?.avatarUrl || payload.checkIn.record.avatarUrl || '',
            );
            markResultShown();
            startResultProgress();
            void playKioskTone('success');
            armResultTimer(6500, clearResult);
          } else if (payload.result === 'rejected') {
            setPhase('denied');
            setMessage(payload.error?.message ?? 'QR ไม่ถูกต้องหรือไม่สามารถเช็กอินได้');
            setDeniedMember(payload.error?.member?.name ? { name: payload.error.member.name, code: payload.error.member.code ?? '' } : null);
            setDisplayAvatarUrl('');
            void playKioskTone('error');
            markResultShown();
            armResultTimer(4500, clearResult);
          }
        } catch {
          setPhase('denied');
          setMessage('อ่านผล QR ไม่สำเร็จ กรุณาลองใหม่');
        }
      };
      stream.onerror = () => {
        setQrOnline(false);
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
  }, [armResultTimer, clearResult, markResultShown, startResultProgress]);

  useEffect(() => {
    const resumeScanner = () => {
      if (document.hidden || !mountedRef.current) return;
      if (resultShownRef.current) {
        if (Date.now() - resultSetAtRef.current < 90_000) {
          // กลับมาแสดงผล -> ให้เวลาการ์ดผลเต็มรอบอีกครั้ง
          resultSetAtRef.current = Date.now();
          startResultProgress();
          armResultTimer(6500, clearResult);
        } else {
          clearResult();
          return;
        }
      }
      scheduleScan(250);
    };

    const handleVisibilityChange = () => {
      // ไม่หยุดสแกนตอนซ่อนหน้า — ปล่อยคำขอที่ค้างอยู่ให้รับผลต่อได้ตลอด
      if (!document.hidden) resumeScanner();
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('focus', resumeScanner);
    window.addEventListener('pageshow', resumeScanner);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('focus', resumeScanner);
      window.removeEventListener('pageshow', resumeScanner);
    };
  }, [scheduleScan, startResultProgress, armResultTimer, clearResult]);

  useEffect(() => {
    scheduleScan(250);
    return () => {
      if (nextTimerRef.current) window.clearTimeout(nextTimerRef.current);
    };
  }, [scheduleScan]);

  useEffect(() => {
    void enableKioskAudio().catch(() => {
      // Browser may block autoplay; keep the kiosk UI free of permission prompts.
    });
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    const onFullscreen = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFullscreen);
    return () => {
      mountedRef.current = false;
      abortRef.current?.abort();
      if (nextTimerRef.current) window.clearTimeout(nextTimerRef.current);
      if (resultTimerRef.current) window.clearTimeout(resultTimerRef.current);
      if (resultProgressTimerRef.current) window.clearInterval(resultProgressTimerRef.current);
      document.removeEventListener('fullscreenchange', onFullscreen);
    };
  }, []);

  const closeKiosk = () => {
    window.close();
    window.setTimeout(() => {
      if (!document.hidden) setMessage('กรุณากด Alt + F4 เพื่อปิดหน้า Check-in');
    }, 150);
  };

  const enterFullscreen = async () => {
    try {
      await enableKioskAudio();
      if (!document.fullscreenElement) await document.documentElement.requestFullscreen();
    } catch {
      setMessage('เบราว์เซอร์ไม่อนุญาตโหมดเต็มจอ กรุณากด F11');
    }
  };

  const member = result?.preview?.member;
  const membership = result?.preview?.currentMembership;
  const isSuccess = phase === 'success';
  const isDenied = phase === 'denied';



  useEffect(() => {
    const applyOwner = (owner: unknown) => {
      if (owner === 'enrollment') {
        setEnrollmentLock(true);
        abortRef.current?.abort();
        busyRef.current = false;
      } else if (owner === 'released') {
        setEnrollmentLock(false);
      }
    };

    const readStorageLock = () => {
      try {
        const raw = window.localStorage.getItem('fitness-fingerprint-device-lock');
        if (!raw) {
          setEnrollmentLock(false);
          return;
        }
        const parsed = JSON.parse(raw) as { owner?: string; at?: number };
        // auto-expire stale locks after 3 minutes
        if (parsed.at && Date.now() - parsed.at > 180_000) {
          window.localStorage.removeItem('fitness-fingerprint-device-lock');
          setEnrollmentLock(false);
          return;
        }
        applyOwner(parsed.owner);
      } catch {
        setEnrollmentLock(false);
      }
    };

    readStorageLock();
    const onStorage = (event: StorageEvent) => {
      if (event.key === 'fitness-fingerprint-device-lock') readStorageLock();
    };
    window.addEventListener('storage', onStorage);

    let channel: BroadcastChannel | null = null;
    if ('BroadcastChannel' in window) {
      channel = new BroadcastChannel('fitness-fingerprint-device-lock');
      channel.addEventListener('message', (event: MessageEvent) => applyOwner(event?.data?.owner));
    }

    const timer = window.setInterval(readStorageLock, 2000);
    return () => {
      window.removeEventListener('storage', onStorage);
      window.clearInterval(timer);
      channel?.close();
    };
  }, []);

  useEffect(() => {
    let alive = true;
    const probe = async () => {
      const ok = await probeLocalZk9500Bridge(true);
      let hasTemplates = false;
      try {
        const response = await fetch(`${apiBaseUrl}/fingerprints/device/identify-templates`, { cache: 'no-store' });
        const payload = await response.json().catch(() => null);
        hasTemplates = response.ok && Array.isArray(payload?.data) && payload.data.length > 0;
      } catch {
        hasTemplates = false;
      }
      if (!alive) return;
      setFingerprintOnline(ok);
      setFingerprintHasTemplates(hasTemplates);
    };
    void probe();
    const timer = window.setInterval(() => void probe(), 5000);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, []);

  return (
    <main className={`customer-kiosk ${isSuccess ? 'is-success' : ''} ${isDenied ? 'is-denied' : ''}`}>
      <div className="customer-kiosk__glow customer-kiosk__glow--one" />
      <div className="customer-kiosk__glow customer-kiosk__glow--two" />
      <header className="customer-kiosk__header">
        <div className="customer-kiosk__brand"><span className="customer-kiosk__brand-mark">✦</span><span>FITNESS CLUB</span></div>
        {!isFullscreen && (
          <div className="customer-kiosk__header-actions">
            <button className="customer-kiosk__fullscreen" onClick={enterFullscreen}>เปิดเต็มจอ ↗</button>
            <button className="customer-kiosk__close" onClick={closeKiosk}>ปิดหน้า ×</button>
          </div>
        )}
      </header>

      <section className="customer-kiosk__content" aria-live="polite">
        <div className={`customer-kiosk__orb ${phase}`}><div className="customer-kiosk__orb-core"><span>{isSuccess ? '✓' : isDenied ? '!' : '◌'}</span></div></div>
        <p className="customer-kiosk__eyebrow">{isSuccess ? 'WELCOME BACK' : isDenied ? 'CHECK-IN UNAVAILABLE' : 'READY WHEN YOU ARE'}</p>
        <h1>{message}</h1>
        {isDenied && deniedMember ? (
          <div className="customer-kiosk__result" style={{ maxWidth: 420, margin: '0 auto' }}>
            <div>
              <span>สมาชิกที่สแกน</span>
              <strong>{deniedMember.name}</strong>
              <small>{deniedMember.code}</small>
            </div>
            <div>
              <span>สถานะ</span>
              <strong>ติดต่อพนักงาน</strong>
              <small>แพ็กเกจหมดอายุหรือยังไม่เปิดใช้งาน</small>
            </div>
          </div>
        ) : null}
        {member ? (
          <>
            <div className="customer-kiosk__result">
            <div><span>สมาชิก</span><div className="customer-kiosk__member"><div className="customer-kiosk__member-photo">{(displayAvatarUrl || member.avatarUrl) ? <img src={displayAvatarUrl || member.avatarUrl} alt={member.fullName ?? 'สมาชิก'} /> : <span>👤</span>}</div><strong>{member.fullName ?? 'สมาชิก'}</strong></div><small>{member.memberCode ?? ''}</small></div>
            <div><span>แพ็กเกจ</span><strong>{membership?.package?.packageName ?? 'สมาชิกฟิตเนส'}</strong><small>เข้าใช้ได้ไม่จำกัด</small></div>
            <div><span>เวลา</span><strong>{formatTime(result?.checkIn?.checkedInAt)}</strong><small>{result?.matchScore == null ? 'ยืนยันด้วยลายนิ้วมือ' : `Match ${result.matchScore}`}</small></div>
          </div>
          <div className="customer-kiosk__countdown" aria-label="เวลาที่เหลือก่อนกลับไปสแกน">
            <div className="customer-kiosk__countdown-label"><span>กำลังแสดงผล</span><strong>{Math.ceil((resultProgress / 100) * 6.5)} วินาที</strong></div>
            <div className="customer-kiosk__progress-track"><div className="customer-kiosk__progress-fill" style={{ width: `${resultProgress}%` }} /></div>
          </div>
          </>
          ) : <p className="customer-kiosk__hint">พร้อมรับ QR หรือวางนิ้วบนเครื่องอ่าน<br />ระบบจะเช็กอินอัตโนมัติ ไม่ต้องกดปุ่ม</p>}
      </section>
      <aside className="customer-kiosk__register-qr" aria-label="QR ลงทะเบียนหรือเข้าใช้งาน">
        <div className="customer-kiosk__register-qr-code">
          <img src="/line-login-qr.jpg" alt="QR ลงทะเบียนหรือเข้าใช้งาน" width={280} height={280} />
        </div>
        <div className="customer-kiosk__register-qr-copy">
          <strong>ลงทะเบียน/เข้าใช้งาน</strong>
          <small>สแกนด้วย LINE</small>
        </div>
      </aside>

      <footer className="customer-kiosk__footer">
        <div className="customer-kiosk__status-list">
          <span className={`customer-kiosk__status-item ${fingerprintOnline ? 'is-online' : 'is-offline'}`}>
            <span className="customer-kiosk__status-dot" /> เครื่องอ่านลายนิ้วมือ {enrollmentLock ? 'พักชั่วคราว (กำลังลงทะเบียน)' : fingerprintOnline ? (fingerprintHasTemplates ? 'พร้อม' : 'พร้อม (ยังไม่มีลายนิ้วในระบบ)') : 'ไม่พร้อม'}
          </span>
          <span className={`customer-kiosk__status-item ${qrOnline ? 'is-online' : 'is-offline'}`}>
            <span className="customer-kiosk__status-dot" /> เครื่องอ่าน QR Code {qrOnline ? 'พร้อม' : 'ไม่พร้อม'}
          </span>
        </div>
        <span>{new Date().getFullYear()} Fitness Club</span>
      </footer>
    </main>
  );
}
