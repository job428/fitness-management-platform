import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { getAuthToken, clearAuthToken } from './api';

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL ?? '/api/v1').replace(/\/$/, '');

type ToastTone = 'success' | 'error' | 'info';

type ToastItem = {
  id: string;
  tone: ToastTone;
  title: string;
  description: string;
};

type MemberOption = {
  id: string;
  memberCode: string;
  fullName: string;
  phone: string;
  status: string;
};

type PackageOption = {
  id: number;
  packageCode: string;
  packageName: string;
  price: number;
  durationDays: number;
  sessionLimit: number | null;
  isUnlimited: boolean;
  color: string;
  status: string;
};

type MembershipStatus = 'Active' | 'Expired' | 'Cancelled';

type MembershipItem = {
  id: number;
  memberId: string;
  packageId: number;
  member: { id: number; memberCode: string; fullName: string; phone: string };
  package: { id: number; packageCode: string; packageName: string; price: number; durationDays: number; sessionLimit: number | null; isUnlimited: boolean; color: string };
  startDate: string;
  expireDate: string;
  status: MembershipStatus;
  remainingDays: number;
  remainingVisits: number | null;
  remark: string;
  isDeleted: boolean;
  createdAt: string;
  updatedAt: string;
};

type ApiErrorResponse = {
  error?: {
    code?: string;
    message?: string;
    details?: Array<{ field: string; reason: string }>;
  };
};

type PagedResponse<T> = {
  data: T[];
  meta: {
    page: number;
    limit: number;
    totalItems: number;
    totalPages: number;
    hasNext: boolean;
    hasPrev: boolean;
  };
};

type CurrentMembershipResponse = {
  data: MembershipItem | null;
};

async function apiRequest<T>(path: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers ?? {}),
      ...(getAuthToken() ? { Authorization: `Bearer ${getAuthToken()}` } : {}),
    },
    ...options,
  });

  const text = await response.text();
  const data = text ? (JSON.parse(text) as unknown as T & ApiErrorResponse) : (null as unknown as T & ApiErrorResponse);

  if (response.status === 401) {
    clearAuthToken();
    if (!window.location.pathname.startsWith('/login')) window.location.assign('/login');
  }

  if (!response.ok) {
    const message = data?.error?.message ?? `Request failed with status ${response.status}`;
    const error = new Error(message) as Error & { error?: ApiErrorResponse['error'] | undefined };
    error.error = data?.error;
    throw error;
  }

  return data as T;
}

function formatCurrency(value: number): string {
  return new Intl.NumberFormat('th-TH', { style: 'currency', currency: 'THB', maximumFractionDigits: 0 }).format(value);
}

function createToastId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function MembershipAssignmentPage() {
  const [members, setMembers] = useState<MemberOption[]>([]);
  const [packages, setPackages] = useState<PackageOption[]>([]);
  const [selectedMemberId, setSelectedMemberId] = useState<string>('');
  const [selectedPackageId, setSelectedPackageId] = useState<string>('');
  const [startDate, setStartDate] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [remark, setRemark] = useState('');
  const [currentMembership, setCurrentMembership] = useState<MembershipItem | null>(null);
  const [history, setHistory] = useState<MembershipItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [saveLoading, setSaveLoading] = useState(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const selectedMember = useMemo(() => members.find((member) => String(member.id) === selectedMemberId) ?? null, [members, selectedMemberId]);
  const selectedPackage = useMemo(() => packages.find((pkg) => String(pkg.id) === selectedPackageId) ?? null, [packages, selectedPackageId]);

  useEffect(() => {
    void loadInitialData();
  }, []);

  useEffect(() => {
    if (!selectedMemberId) {
      setCurrentMembership(null);
      setHistory([]);
      return;
    }

    void loadMemberMemberships(selectedMemberId);
  }, [selectedMemberId]);

  function addToast(tone: ToastTone, title: string, description: string): void {
    const id = createToastId();
    setToasts((current) => [...current, { id, tone, title, description }]);
    window.setTimeout(() => {
      setToasts((current) => current.filter((toast) => toast.id !== id));
    }, 3500);
  }

  async function loadInitialData(): Promise<void> {
    setLoading(true);
    try {
      const [membersResponse, packagesResponse] = await Promise.all([
        apiRequest<PagedResponse<MemberOption>>('/members?page=1&limit=100&sortBy=fullName&sortOrder=asc'),
        apiRequest<PagedResponse<PackageOption>>('/packages?page=1&limit=100&status=Active&sortBy=packageName&sortOrder=asc'),
      ]);
      setMembers(membersResponse.data);
      setPackages(packagesResponse.data);
      if (!selectedMemberId && membersResponse.data[0]) {
        setSelectedMemberId(String(membersResponse.data[0].id));
      }
      if (!selectedPackageId && packagesResponse.data[0]) {
        setSelectedPackageId(String(packagesResponse.data[0].id));
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'โหลดข้อมูลเริ่มต้นไม่สำเร็จ';
      addToast('error', 'โหลดข้อมูลไม่สำเร็จ', message);
    } finally {
      setLoading(false);
    }
  }

  async function loadMemberMemberships(memberId: string): Promise<void> {
    try {
      const [currentResponse, historyResponse] = await Promise.all([
        apiRequest<CurrentMembershipResponse>(`/members/${memberId}/memberships/current`),
        apiRequest<PagedResponse<MembershipItem>>(`/memberships?memberId=${memberId}&page=1&limit=20&sortBy=createdAt&sortOrder=desc`),
      ]);
      setCurrentMembership(currentResponse.data);
      setHistory(historyResponse.data);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'โหลดประวัติแพ็กเกจไม่สำเร็จ';
      addToast('error', 'โหลดประวัติไม่สำเร็จ', message);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();

    if (!selectedMemberId || !selectedPackageId) {
      addToast('error', 'ข้อมูลไม่ครบ', 'กรุณาเลือกสมาชิกและแพ็กเกจก่อนบันทึก');
      return;
    }

    if (currentMembership) {
      const confirmed = window.confirm(`สมาชิกคนนี้มีแพ็กเกจ Active อยู่แล้ว (${currentMembership.package.packageName}) ต้องการสร้างรายการใหม่ต่อหรือไม่?`);
      if (!confirmed) return;
    }

    setSaveLoading(true);
    try {
      await apiRequest<{ data: MembershipItem }>('/memberships', {
        method: 'POST',
        body: JSON.stringify({
          memberId: selectedMemberId,
          packageId: Number(selectedPackageId),
          startDate,
          remark: remark.trim() || undefined,
        }),
      });
      addToast('success', 'มอบแพ็กเกจสำเร็จ', 'บันทึกข้อมูลลง MySQL เรียบร้อยแล้ว');
      await loadMemberMemberships(selectedMemberId);
    } catch (error) {
      const apiError = error as Error & ApiErrorResponse;
      const code = apiError.error?.code;
      if (code === 'ACTIVE_MEMBERSHIP_EXISTS') {
        addToast('error', 'สร้างไม่สำเร็จ', 'สมาชิกคนนี้มี Active Membership อยู่แล้ว');
        return;
      }
      if (code === 'VALIDATION_ERROR' && apiError.error?.details?.length) {
        addToast('error', 'สร้างไม่สำเร็จ', apiError.error.message ?? 'กรุณาตรวจสอบข้อมูล');
        return;
      }
      addToast('error', 'สร้างไม่สำเร็จ', apiError.message || 'เกิดข้อผิดพลาดระหว่างบันทึกข้อมูล');
    } finally {
      setSaveLoading(false);
    }
  }

  const currentText = currentMembership
    ? `${currentMembership.package.packageName} • หมดอายุ ${currentMembership.expireDate} • เหลือ ${currentMembership.remainingDays} วัน`
    : 'ยังไม่มีแพ็กเกจปัจจุบัน';

  return (
    <div className="min-h-screen bg-slate-950 text-slate-50">
      <div className="mx-auto flex max-w-7xl flex-col gap-6 px-4 py-6 sm:px-6 lg:px-8">
        <section className="rounded-3xl border border-slate-800 bg-slate-900/70 p-6 shadow-2xl shadow-black/30">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
            <div>
              <p className="text-sm font-medium uppercase tracking-[0.3em] text-cyan-300">Membership Management</p>
              <h1 className="mt-2 text-3xl font-bold">มอบแพ็กเกจให้สมาชิก</h1>
              <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-300">
                เลือกสมาชิก เลือกแพ็กเกจ และกำหนดวันเริ่มใช้งาน ระบบจะคำนวณวันหมดอายุและวันคงเหลือให้อัตโนมัติ
              </p>
            </div>
            <div className="rounded-2xl border border-cyan-500/30 bg-cyan-500/10 px-4 py-3 text-sm text-cyan-200">
              {currentText}
            </div>
          </div>
        </section>

        <section className="grid gap-6 xl:grid-cols-[1.1fr_0.9fr]">
          <form onSubmit={handleSubmit} className="rounded-3xl border border-slate-800 bg-slate-900/70 p-6 shadow-2xl shadow-black/30">
            <h2 className="text-xl font-semibold">Assign Package</h2>
            <p className="mt-1 text-sm text-slate-400">เลือกสมาชิกและแพ็กเกจเพื่อสร้าง Membership ใหม่</p>

            <div className="mt-6 grid gap-4 md:grid-cols-2">
              <label className="block">
                <span className="mb-2 block text-sm font-medium text-slate-300">สมาชิก</span>
                <select
                  value={selectedMemberId}
                  onChange={(event) => setSelectedMemberId(event.target.value)}
                  className="w-full rounded-2xl border border-slate-700 bg-slate-950/60 px-4 py-3 text-sm outline-none transition focus:border-cyan-400"
                >
                  <option value="">-- เลือกสมาชิก --</option>
                  {members.map((member) => (
                    <option key={member.id} value={member.id}>
                      {member.memberCode} • {member.fullName}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block">
                <span className="mb-2 block text-sm font-medium text-slate-300">แพ็กเกจ</span>
                <select
                  value={selectedPackageId}
                  onChange={(event) => setSelectedPackageId(event.target.value)}
                  className="w-full rounded-2xl border border-slate-700 bg-slate-950/60 px-4 py-3 text-sm outline-none transition focus:border-cyan-400"
                >
                  <option value="">-- เลือกแพ็กเกจ --</option>
                  {packages.map((pkg) => (
                    <option key={pkg.id} value={pkg.id}>
                      {pkg.packageCode} • {pkg.packageName}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block">
                <span className="mb-2 block text-sm font-medium text-slate-300">วันที่เริ่มใช้งาน</span>
                <input
                  type="date"
                  value={startDate}
                  onChange={(event) => setStartDate(event.target.value)}
                  className="w-full rounded-2xl border border-slate-700 bg-slate-950/60 px-4 py-3 text-sm outline-none transition focus:border-cyan-400"
                />
              </label>

              <label className="block md:col-span-2">
                <span className="mb-2 block text-sm font-medium text-slate-300">หมายเหตุ</span>
                <textarea
                  value={remark}
                  onChange={(event) => setRemark(event.target.value)}
                  rows={4}
                  placeholder="หมายเหตุเพิ่มเติม เช่น โปรโมชันพิเศษ / ต่ออายุ / จัดการหลังบ้าน"
                  className="w-full rounded-2xl border border-slate-700 bg-slate-950/60 px-4 py-3 text-sm outline-none transition placeholder:text-slate-500 focus:border-cyan-400"
                />
              </label>
            </div>

            <div className="mt-6 flex flex-wrap gap-3">
              <button
                type="submit"
                disabled={loading || saveLoading}
                className="rounded-2xl bg-cyan-500 px-5 py-3 text-sm font-semibold text-slate-950 transition hover:bg-cyan-400 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {saveLoading ? 'กำลังบันทึก...' : 'มอบแพ็กเกจ'}
              </button>
              <button
                type="button"
                onClick={() => selectedMemberId && void loadMemberMemberships(selectedMemberId)}
                className="rounded-2xl border border-slate-700 px-5 py-3 text-sm font-semibold text-slate-300 transition hover:bg-slate-800"
              >
                รีเฟรชข้อมูล
              </button>
            </div>
          </form>

          <div className="flex flex-col gap-6">
            <section className="rounded-3xl border border-slate-800 bg-slate-900/70 p-6 shadow-2xl shadow-black/30">
              <h2 className="text-xl font-semibold">แพ็กเกจปัจจุบัน</h2>
              <div className="mt-4 rounded-2xl border border-slate-800 bg-slate-950/60 p-4 text-sm text-slate-300">
                {currentMembership ? (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-3">
                      <strong className="text-white">{currentMembership.package.packageName}</strong>
                      <span className="rounded-full bg-emerald-500/15 px-3 py-1 text-xs font-semibold text-emerald-300">{currentMembership.status}</span>
                    </div>
                    <p>หมดอายุ: {currentMembership.expireDate}</p>
                    <p>เหลือ {currentMembership.remainingDays} วัน</p>
                    <p>เหลือสิทธิ์ใช้: {currentMembership.remainingVisits == null ? 'Unlimited' : `${currentMembership.remainingVisits} ครั้ง`}</p>
                    <p className="text-slate-400">{currentMembership.remark || 'ไม่มีหมายเหตุ'}</p>
                  </div>
                ) : (
                  <p className="text-slate-400">{selectedMember ? 'ยังไม่มีแพ็กเกจปัจจุบันสำหรับสมาชิกนี้' : 'กรุณาเลือกสมาชิก'}</p>
                )}
              </div>
            </section>

            <section className="rounded-3xl border border-slate-800 bg-slate-900/70 p-6 shadow-2xl shadow-black/30">
              <h2 className="text-xl font-semibold">ข้อมูลสมาชิกที่เลือก</h2>
              <div className="mt-4 rounded-2xl border border-slate-800 bg-slate-950/60 p-4 text-sm text-slate-300">
                {selectedMember ? (
                  <div className="space-y-2">
                    <p className="font-semibold text-white">{selectedMember.fullName}</p>
                    <p>{selectedMember.memberCode}</p>
                    <p>{selectedMember.phone}</p>
                    <p>สถานะ: {selectedMember.status}</p>
                  </div>
                ) : (
                  <p className="text-slate-400">ยังไม่ได้เลือกสมาชิก</p>
                )}
              </div>
            </section>
          </div>
        </section>

        <section className="rounded-3xl border border-slate-800 bg-slate-900/70 p-6 shadow-2xl shadow-black/30">
          <div className="flex items-center justify-between gap-4">
            <div>
              <h2 className="text-xl font-semibold">ประวัติแพ็กเกจของสมาชิก</h2>
              <p className="text-sm text-slate-400">แสดงรายการ Membership ทั้งหมดของสมาชิกที่เลือก</p>
            </div>
          </div>

          <div className="mt-4 overflow-hidden rounded-2xl border border-slate-800">
            <div className="hidden grid-cols-[1.2fr_1fr_0.8fr_0.8fr_0.8fr_0.7fr] gap-3 border-b border-slate-800 bg-slate-950/80 px-4 py-3 text-xs font-semibold uppercase tracking-[0.2em] text-slate-400 md:grid">
              <div>แพ็กเกจ</div>
              <div>ช่วงเวลา</div>
              <div>วันหมดอายุ</div>
              <div>เหลือวัน</div>
              <div>สถานะ</div>
              <div>หมายเหตุ</div>
            </div>
            <div className="divide-y divide-slate-800 bg-slate-950/40">
              {history.length === 0 ? (
                <div className="px-4 py-12 text-center text-sm text-slate-400">ยังไม่มีประวัติแพ็กเกจ</div>
              ) : null}
              {history.map((item) => (
                <div key={item.id} className="grid gap-3 px-4 py-4 md:grid-cols-[1.2fr_1fr_0.8fr_0.8fr_0.8fr_0.7fr] md:items-center">
                  <div>
                    <p className="font-semibold text-white">{item.package.packageName}</p>
                    <p className="text-xs text-slate-400">{item.package.packageCode}</p>
                  </div>
                  <div className="text-sm text-slate-300">{item.startDate}</div>
                  <div className="text-sm text-slate-300">{item.expireDate}</div>
                  <div className="text-sm text-slate-300">{item.remainingDays} วัน</div>
                  <div>
                    <span className={`inline-flex rounded-full px-3 py-1 text-xs font-semibold ${item.status === 'Active' ? 'bg-emerald-500/15 text-emerald-300' : item.status === 'Expired' ? 'bg-rose-500/15 text-rose-300' : 'bg-amber-500/15 text-amber-300'}`}>
                      {item.status}
                    </span>
                  </div>
                  <div className="text-sm text-slate-400">{item.remark || '—'}</div>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          <StatCard title="สมาชิกทั้งหมด" value={members.length.toString()} description={loading ? 'กำลังโหลด...' : 'เลือกสมาชิกเพื่อมอบแพ็กเกจ'} />
          <StatCard title="แพ็กเกจ Active" value={packages.length.toString()} description="ใช้เป็นตัวเลือกในการ Assign" />
          <StatCard title="ประวัติที่แสดง" value={history.length.toString()} description="ประวัติของสมาชิกที่เลือก" />
          <StatCard title="แพ็กเกจปัจจุบัน" value={currentMembership ? '1' : '0'} description="สมาชิกถือครองอยู่ตอนนี้" />
        </section>
      </div>

      <ToastStack toasts={toasts} />
    </div>
  );
}

function StatCard({ title, value, description }: { title: string; value: string; description: string }) {
  return (
    <div className="rounded-3xl border border-slate-800 bg-slate-900/70 p-5 shadow-2xl shadow-black/30">
      <p className="text-sm text-slate-400">{title}</p>
      <p className="mt-2 text-3xl font-bold text-white">{value}</p>
      <p className="mt-1 text-xs text-slate-500">{description}</p>
    </div>
  );
}

function ToastStack({ toasts }: { toasts: ToastItem[] }) {
  return (
    <div className="fixed bottom-4 right-4 z-50 flex w-[min(92vw,22rem)] flex-col gap-3">
      {toasts.map((toast) => (
        <div
          key={toast.id}
          className={`rounded-2xl border px-4 py-3 shadow-2xl backdrop-blur ${toast.tone === 'success' ? 'border-emerald-500/30 bg-emerald-500/10' : toast.tone === 'error' ? 'border-rose-500/30 bg-rose-500/10' : 'border-cyan-500/30 bg-cyan-500/10'}`}
        >
          <p className="text-sm font-semibold text-white">{toast.title}</p>
          <p className="mt-1 text-xs text-slate-300">{toast.description}</p>
        </div>
      ))}
    </div>
  );
}
