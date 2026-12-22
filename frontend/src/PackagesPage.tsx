import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { getAuthToken, clearAuthToken } from './api';

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL ?? '/api/v1';

type PackageStatus = 'Active' | 'Inactive';
type ToastTone = 'success' | 'error' | 'info';

type PackageItem = {
  id: number;
  packageCode: string;
  packageName: string;
  price: number;
  durationDays: number;
  sessionLimit: number | null;
  isUnlimited: boolean;
  color: string;
  description: string;
  status: PackageStatus;
  isDeleted: boolean;
  createdAt: string;
  updatedAt: string;
};

type PackageListResponse = {
  data: PackageItem[];
  meta: {
    page: number;
    limit: number;
    totalItems: number;
    totalPages: number;
    hasNext: boolean;
    hasPrev: boolean;
  };
};

type ApiErrorResponse = {
  error?: {
    code?: string;
    message?: string;
    details?: Array<{ field: string; reason: string }>;
  };
};

type ToastItem = {
  id: string;
  tone: ToastTone;
  title: string;
  description: string;
};

type DurationType = 'daily' | 'monthly' | 'yearly';

type PackageFormState = {
  packageName: string;
  packageCode: string;
  price: string;
  durationType: DurationType;
  durationAmount: string; // days / months / years depending on durationType
  durationDays: string; // kept for error mapping compatibility
  sessionLimit: string;
  unlimited: boolean;
  color: string;
  description: string;
  status: PackageStatus;
};

function inferDurationType(durationDays: number): DurationType {
  if (durationDays >= 360) return 'yearly';
  if (durationDays >= 28) return 'monthly';
  return 'daily';
}

function amountFromDurationDays(durationDays: number, durationType: DurationType): string {
  if (durationType === 'yearly') return String(Math.max(1, Math.round(durationDays / 365)));
  if (durationType === 'monthly') return String(Math.max(1, Math.round(durationDays / 30)));
  return String(durationDays);
}

function durationDaysFromAmount(amount: number, durationType: DurationType): number {
  if (durationType === 'yearly') return Math.max(1, Math.round(amount * 365));
  if (durationType === 'monthly') return Math.max(1, Math.round(amount * 30));
  return Math.max(1, Math.round(amount));
}

const defaultFormState: PackageFormState = {
  packageName: '',
  packageCode: '',
  price: '',
  durationType: 'daily',
  durationAmount: '',
  durationDays: '',
  sessionLimit: '',
  unlimited: true,
  color: '#2563eb',
  description: '',
  status: 'Active',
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

function formatSessionLimit(item: PackageItem): string {
  return item.isUnlimited || item.sessionLimit == null ? 'ไม่จำกัดวัน' : `${item.sessionLimit} วัน`;
}

function createToastId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function PackagesPage() {
  const [packages, setPackages] = useState<PackageItem[]>([]);
  const [page, setPage] = useState(1);
  const [limit] = useState(10);
  const [totalPages, setTotalPages] = useState(0);
  const [totalItems, setTotalItems] = useState(0);
  const [searchDraft, setSearchDraft] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<'All' | PackageStatus>('All');
  const [loading, setLoading] = useState(false);
  const [saveLoading, setSaveLoading] = useState(false);
  const [deleteLoadingId, setDeleteLoadingId] = useState<number | null>(null);
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingPackageId, setEditingPackageId] = useState<number | null>(null);
  const [form, setForm] = useState<PackageFormState>(defaultFormState);
  const [formErrors, setFormErrors] = useState<Partial<Record<keyof PackageFormState, string>>>({});
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const pageLabel = useMemo(() => {
    if (totalItems === 0) return '0 รายการ';
    const from = (page - 1) * limit + 1;
    const to = Math.min(page * limit, totalItems);
    return `${from}-${to} จาก ${totalItems} รายการ`;
  }, [limit, page, totalItems]);

  useEffect(() => {
    void loadPackages();
  }, [page, searchTerm, statusFilter]);

  useEffect(() => {
    return () => {
      toasts.forEach((toast) => clearTimeout(Number(toast.id.split('-')[0])));
    };
  }, [toasts]);

  async function loadPackages(): Promise<void> {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      params.set('page', String(page));
      params.set('limit', String(limit));
      if (searchTerm.trim()) params.set('q', searchTerm.trim());
      if (statusFilter !== 'All') params.set('status', statusFilter);

      const result = await apiRequest<PackageListResponse>(`/packages?${params.toString()}`);
      setPackages(result.data);
      setTotalItems(result.meta.totalItems);
      setTotalPages(result.meta.totalPages);

      if (result.meta.totalPages > 0 && page > result.meta.totalPages) {
        setPage(result.meta.totalPages);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'โหลดรายการแพ็กเกจไม่สำเร็จ';
      addToast('error', 'โหลดข้อมูลไม่สำเร็จ', message);
    } finally {
      setLoading(false);
    }
  }

  function addToast(tone: ToastTone, title: string, description: string): void {
    const id = createToastId();
    setToasts((current) => [...current, { id, tone, title, description }]);
    window.setTimeout(() => {
      setToasts((current) => current.filter((toast) => toast.id !== id));
    }, 3500);
  }

  function openCreateForm(): void {
    setEditingPackageId(null);
    setForm({ ...defaultFormState });
    setFormErrors({});
    setIsFormOpen(true);
  }

  function openEditForm(item: PackageItem): void {
    const durationType = inferDurationType(item.durationDays);
    setEditingPackageId(item.id);
    setForm({
      packageName: item.packageName,
      packageCode: item.packageCode,
      price: String(item.price),
      durationType,
      durationAmount: amountFromDurationDays(item.durationDays, durationType),
      durationDays: String(item.durationDays),
      sessionLimit: item.sessionLimit == null ? '' : String(item.sessionLimit),
      unlimited: item.isUnlimited,
      color: item.color,
      description: item.description,
      status: item.status,
    });
    setFormErrors({});
    setIsFormOpen(true);
  }

  function closeForm(): void {
    if (saveLoading) return;
    setIsFormOpen(false);
    setEditingPackageId(null);
    setFormErrors({});
  }

  function updateField<K extends keyof PackageFormState>(field: K, value: PackageFormState[K]): void {
    setForm((current) => ({ ...current, [field]: value }));
    setFormErrors((current) => ({ ...current, [field]: undefined }));
  }

  function applySearch(): void {
    setPage(1);
    setSearchTerm(searchDraft.trim());
  }

  function resetSearch(): void {
    setSearchDraft('');
    setSearchTerm('');
    setStatusFilter('All');
    setPage(1);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setSaveLoading(true);
    setFormErrors({});

    const amount = Number(form.durationAmount);
    if (!Number.isFinite(amount) || amount < 1) {
      const label =
        form.durationType === 'yearly' ? 'จำนวนปี' : form.durationType === 'monthly' ? 'จำนวนเดือน' : 'จำนวนวัน';
      setFormErrors({ durationDays: `กรุณากรอก${label}อย่างน้อย 1` });
      setSaveLoading(false);
      addToast('error', 'บันทึกไม่สำเร็จ', `กรุณากรอก${label}`);
      return;
    }
    const durationDays = durationDaysFromAmount(amount, form.durationType);

    const payload = {
      packageName: form.packageName.trim(),
      price: Number(form.price),
      durationDays,
      sessionLimit: form.unlimited ? null : Number(form.sessionLimit),
      color: form.color,
      description: form.description.trim() || undefined,
      status: form.status,
    };

    try {
      const path = editingPackageId ? `/packages/${editingPackageId}` : '/packages';
      const method = editingPackageId ? 'PUT' : 'POST';
      await apiRequest<{ data: PackageItem }>(path, {
        method,
        body: JSON.stringify(payload),
      });
      addToast('success', editingPackageId ? 'อัปเดตแพ็กเกจแล้ว' : 'สร้างแพ็กเกจแล้ว', 'ข้อมูลถูกบันทึกลงฐานข้อมูลเรียบร้อย');
      setIsFormOpen(false);
      await loadPackages();
    } catch (error) {
      const apiError = error as Error & ApiErrorResponse;
      if (apiError.error?.code === 'VALIDATION_ERROR' && apiError.error.details?.length) {
        const nextErrors: Partial<Record<keyof PackageFormState, string>> = {};
        apiError.error.details.forEach((detail) => {
          if (detail.field in defaultFormState) {
            nextErrors[detail.field as keyof PackageFormState] = detail.reason;
          }
        });
        setFormErrors(nextErrors);
        addToast('error', 'บันทึกไม่สำเร็จ', 'กรุณาตรวจสอบข้อมูลในฟอร์ม');
        return;
      }

      addToast('error', 'บันทึกไม่สำเร็จ', apiError.message || 'เกิดข้อผิดพลาดระหว่างบันทึกข้อมูล');
    } finally {
      setSaveLoading(false);
    }
  }

  async function handleDelete(item: PackageItem): Promise<void> {
    if (!window.confirm(`ต้องการลบแพ็กเกจ ${item.packageName} ใช่ไหม?`)) return;

    setDeleteLoadingId(item.id);
    try {
      await apiRequest<{ data: { id: number; deleted: true } }>(`/packages/${item.id}`, {
        method: 'DELETE',
      });
      addToast('success', 'ลบแพ็กเกจแล้ว', `${item.packageName} ถูกย้ายไปสถานะลบแบบ Soft Delete`);
      await loadPackages();
    } catch (error) {
      const message = error instanceof Error ? error.message : 'ลบแพ็กเกจไม่สำเร็จ';
      addToast('error', 'ลบไม่สำเร็จ', message);
    } finally {
      setDeleteLoadingId(null);
    }
  }

  return (
    <div className="min-h-screen bg-slate-950 text-slate-50">
      <div className="mx-auto flex max-w-7xl flex-col gap-6 px-4 py-6 sm:px-6 lg:px-8">
        <section className="rounded-3xl border border-slate-800 bg-slate-900/70 p-6 shadow-2xl shadow-black/30">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
            <div>
              <p className="text-sm font-medium uppercase tracking-[0.3em] text-cyan-300">Membership Management</p>
              <h1 className="mt-2 text-3xl font-bold">แพ็กเกจสมาชิก</h1>
              <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-300">
                จัดการแพ็กเกจสมาชิกจริง เชื่อมข้อมูลจาก MySQL พร้อมค้นหา, pagination, และ soft delete
              </p>
            </div>

            <button
              type="button"
              onClick={openCreateForm}
              className="rounded-2xl bg-cyan-500 px-4 py-3 text-sm font-semibold text-slate-950 transition hover:bg-cyan-400"
            >
              + เพิ่มแพ็กเกจใหม่
            </button>
          </div>

          <div className="mt-6 grid gap-4 lg:grid-cols-[1.6fr_0.8fr_auto]">
            <div>
              <label className="mb-2 block text-sm font-medium text-slate-300">ค้นหา</label>
              <input
                value={searchDraft}
                onChange={(event) => setSearchDraft(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    applySearch();
                  }
                }}
                placeholder="ค้นหาชื่อแพ็กเกจ หรือคำอธิบาย"
                className="w-full rounded-2xl border border-slate-700 bg-slate-950/60 px-4 py-3 text-sm outline-none transition placeholder:text-slate-500 focus:border-cyan-400"
              />
            </div>

            <div>
              <label className="mb-2 block text-sm font-medium text-slate-300">สถานะ</label>
              <select
                value={statusFilter}
                onChange={(event) => {
                  setStatusFilter(event.target.value as 'All' | PackageStatus);
                  setPage(1);
                }}
                className="w-full rounded-2xl border border-slate-700 bg-slate-950/60 px-4 py-3 text-sm outline-none transition focus:border-cyan-400"
              >
                <option value="All">ทั้งหมด</option>
                <option value="Active">Active</option>
                <option value="Inactive">Inactive</option>
              </select>
            </div>

            <div className="flex items-end gap-2">
              <button
                type="button"
                onClick={applySearch}
                className="rounded-2xl border border-cyan-400 px-4 py-3 text-sm font-semibold text-cyan-300 transition hover:bg-cyan-400 hover:text-slate-950"
              >
                ค้นหา
              </button>
              <button
                type="button"
                onClick={resetSearch}
                className="rounded-2xl border border-slate-700 px-4 py-3 text-sm font-semibold text-slate-300 transition hover:bg-slate-800"
              >
                ล้าง
              </button>
            </div>
          </div>
        </section>

        <section className="rounded-3xl border border-slate-800 bg-slate-900/70 p-6 shadow-2xl shadow-black/30">
          <div className="flex flex-col gap-2 border-b border-slate-800 pb-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-xl font-semibold">รายการแพ็กเกจ</h2>
              <p className="text-sm text-slate-400">{pageLabel}</p>
            </div>
            <div className="text-sm text-slate-400">
              {loading ? 'กำลังโหลดข้อมูล...' : `${packages.length} รายการในหน้านี้`}
            </div>
          </div>

          <div className="mt-4 overflow-hidden rounded-2xl border border-slate-800">
            <div className="hidden grid-cols-[1.6fr_0.7fr_0.8fr_0.8fr_0.8fr_auto] gap-3 border-b border-slate-800 bg-slate-950/80 px-4 py-3 text-xs font-semibold uppercase tracking-[0.2em] text-slate-400 md:grid">
              <div>แพ็กเกจ</div>
              <div>ราคา</div>
              <div>จำนวนวัน</div>
              <div>วันใช้งาน</div>
              <div>สถานะ</div>
              <div>จัดการ</div>
            </div>

            <div className="divide-y divide-slate-800 bg-slate-950/40">
              {!loading && packages.length === 0 ? (
                <div className="px-4 py-12 text-center text-sm text-slate-400">ยังไม่มีแพ็กเกจ หรือไม่พบผลลัพธ์จากคำค้นหา</div>
              ) : null}

              {packages.map((item) => (
                <div key={item.id} className="grid gap-3 px-4 py-4 md:grid-cols-[1.6fr_0.7fr_0.8fr_0.8fr_0.8fr_auto] md:items-center">
                  <div>
                    <div className="flex items-center gap-3">
                      <span className="h-4 w-4 rounded-full border border-white/20" style={{ backgroundColor: item.color }} />
                      <div>
                        <p className="font-semibold text-white">{item.packageName}</p>
                        <p className="text-xs text-slate-400">{item.description || '—'}</p>
                      </div>
                    </div>
                  </div>
                  <div className="text-sm text-slate-200">{formatCurrency(item.price)}</div>
                  <div className="text-sm text-slate-200">{item.durationDays} วัน</div>
                  <div className="text-sm text-slate-200">{formatSessionLimit(item)}</div>
                  <div>
                    <span
                      className={`inline-flex rounded-full px-3 py-1 text-xs font-semibold ${
                        item.status === 'Active' ? 'bg-emerald-500/15 text-emerald-300' : 'bg-amber-500/15 text-amber-300'
                      }`}
                    >
                      {item.status}
                    </span>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => openEditForm(item)}
                      className="rounded-xl border border-cyan-400 px-3 py-2 text-xs font-semibold text-cyan-300 transition hover:bg-cyan-400 hover:text-slate-950"
                    >
                      แก้ไข
                    </button>
                    <button
                      type="button"
                      disabled={deleteLoadingId === item.id}
                      onClick={() => void handleDelete(item)}
                      className="rounded-xl border border-rose-400 px-3 py-2 text-xs font-semibold text-rose-300 transition hover:bg-rose-400 hover:text-slate-950 disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      {deleteLoadingId === item.id ? 'กำลังลบ...' : 'ลบ'}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm text-slate-400">
              หน้า {page} จาก {Math.max(totalPages, 1)}
            </p>

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((current) => Math.max(1, current - 1))}
                className="rounded-xl border border-slate-700 px-4 py-2 text-sm font-medium text-slate-300 transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-40"
              >
                ก่อนหน้า
              </button>
              <button
                type="button"
                disabled={page >= totalPages || totalPages === 0}
                onClick={() => setPage((current) => current + 1)}
                className="rounded-xl border border-slate-700 px-4 py-2 text-sm font-medium text-slate-300 transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-40"
              >
                ถัดไป
              </button>
            </div>
          </div>
        </section>
      </div>

      {isFormOpen ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 px-4 py-6 backdrop-blur-sm">
          <div className="max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-3xl border border-slate-800 bg-slate-950 p-6 shadow-2xl shadow-black/50">
            <div className="flex items-start justify-between gap-4 border-b border-slate-800 pb-4">
              <div>
                <p className="text-sm uppercase tracking-[0.2em] text-cyan-300">Membership Package</p>
                <h3 className="mt-1 text-2xl font-bold">{editingPackageId ? 'แก้ไขแพ็กเกจ' : 'สร้างแพ็กเกจใหม่'}</h3>
              </div>
              <button
                type="button"
                onClick={closeForm}
                className="rounded-xl border border-slate-700 px-3 py-2 text-sm text-slate-300 transition hover:bg-slate-800"
              >
                ปิด
              </button>
            </div>

            <form className="mt-5 grid gap-4" onSubmit={(event) => void handleSubmit(event)}>
              <Field label="ชื่อแพ็กเกจ" error={formErrors.packageName}>
                <input
                  value={form.packageName}
                  onChange={(event) => updateField('packageName', event.target.value)}
                  className="w-full rounded-2xl border border-slate-700 bg-slate-900 px-4 py-3 text-sm outline-none focus:border-cyan-400"
                />
              </Field>

              <div className="grid gap-4 md:grid-cols-2">
                <Field label="ราคา" error={formErrors.price}>
                  <input
                    type="number"
                    min="0"
                    value={form.price}
                    onChange={(event) => updateField('price', event.target.value)}
                    className="w-full rounded-2xl border border-slate-700 bg-slate-900 px-4 py-3 text-sm outline-none focus:border-cyan-400"
                  />
                </Field>
                <Field label="สถานะ" error={formErrors.status}>
                  <select
                    value={form.status}
                    onChange={(event) => updateField('status', event.target.value as PackageStatus)}
                    className="w-full rounded-2xl border border-slate-700 bg-slate-900 px-4 py-3 text-sm outline-none focus:border-cyan-400"
                  >
                    <option value="Active">Active</option>
                    <option value="Inactive">Inactive</option>
                  </select>
                </Field>
              </div>

              <Field label="ประเภทระยะเวลา" error={formErrors.durationDays}>
                <div className="grid gap-2 sm:grid-cols-3">
                  {(
                    [
                      { value: 'daily', label: 'รายวัน' },
                      { value: 'monthly', label: 'รายเดือน' },
                      { value: 'yearly', label: 'รายปี' },
                    ] as const
                  ).map((option) => {
                    const active = form.durationType === option.value;
                    return (
                      <button
                        key={option.value}
                        type="button"
                        onClick={() => {
                          setForm((current) => ({
                            ...current,
                            durationType: option.value,
                            durationAmount: current.durationAmount || (option.value === 'daily' ? '' : '1'),
                          }));
                          setFormErrors((current) => {
                            const next = { ...current };
                            delete next.durationDays;
                            return next;
                          });
                        }}
                        className={`rounded-2xl border px-4 py-3 text-sm font-semibold transition ${
                          active
                            ? 'border-cyan-400 bg-cyan-500/15 text-cyan-200'
                            : 'border-slate-700 bg-slate-900 text-slate-300 hover:border-slate-500'
                        }`}
                      >
                        {option.label}
                      </button>
                    );
                  })}
                </div>
              </Field>

              <Field
                label={
                  form.durationType === 'yearly'
                    ? 'จำนวนปี'
                    : form.durationType === 'monthly'
                      ? 'จำนวนเดือน'
                      : 'จำนวนวัน'
                }
                error={formErrors.durationDays}
              >
                <input
                  type="number"
                  min="1"
                  value={form.durationAmount}
                  onChange={(event) => updateField('durationAmount', event.target.value)}
                  placeholder={
                    form.durationType === 'yearly' ? 'เช่น 1' : form.durationType === 'monthly' ? 'เช่น 1' : 'เช่น 7'
                  }
                  className="w-full rounded-2xl border border-slate-700 bg-slate-900 px-4 py-3 text-sm outline-none focus:border-cyan-400"
                />
                <p className="mt-2 text-xs text-slate-400">
                  วันเริ่ม-สิ้นสุดจะคิดตอนมอบแพ็กเกจให้สมาชิก จากวันที่สมัคร/เริ่มใช้งาน
                </p>
              </Field>

              <div className="grid gap-4 md:grid-cols-[1fr_0.9fr]">
                <Field label="จำนวนวันใช้งาน" error={formErrors.sessionLimit}>
                  <div className="space-y-3 rounded-2xl border border-slate-700 bg-slate-900 px-4 py-3">
                    <label className="flex items-center gap-2 text-sm text-slate-200">
                      <input
                        type="checkbox"
                        checked={form.unlimited}
                        onChange={(event) =>
                          setForm((current) => ({
                            ...current,
                            unlimited: event.target.checked,
                            sessionLimit: event.target.checked ? '' : current.sessionLimit,
                          }))
                        }
                      />
                      ไม่จำกัดวันใช้งาน
                    </label>
                    <input
                      type="number"
                      min="1"
                      disabled={form.unlimited}
                      value={form.sessionLimit}
                      onChange={(event) => updateField('sessionLimit', event.target.value)}
                      placeholder="เช่น 7"
                      className="w-full rounded-2xl border border-slate-700 bg-slate-950 px-4 py-3 text-sm outline-none disabled:cursor-not-allowed disabled:opacity-50 focus:border-cyan-400"
                    />
                    <p className="text-xs text-slate-400">
                      กรอก 7 = มาใช้ได้ 7 วัน (วันไหนก็ได้) สแกนวันเดียวกันนับเป็น 1 วัน
                    </p>
                  </div>
                </Field>
                <Field label="สีของแพ็กเกจ" error={formErrors.color}>
                  <div className="flex items-center gap-3 rounded-2xl border border-slate-700 bg-slate-900 px-4 py-3">
                    <input
                      type="color"
                      value={form.color}
                      onChange={(event) => updateField('color', event.target.value)}
                      className="h-12 w-16 rounded-xl border border-slate-700 bg-transparent p-1"
                    />
                    <div className="flex-1">
                      <input
                        value={form.color}
                        onChange={(event) => updateField('color', event.target.value)}
                        className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm uppercase outline-none focus:border-cyan-400"
                      />
                    </div>
                  </div>
                </Field>
              </div>

              <Field label="คำอธิบาย" error={formErrors.description}>
                <textarea
                  rows={4}
                  value={form.description}
                  onChange={(event) => updateField('description', event.target.value)}
                  className="w-full rounded-2xl border border-slate-700 bg-slate-900 px-4 py-3 text-sm outline-none focus:border-cyan-400"
                />
              </Field>

              <div className="flex flex-col gap-3 border-t border-slate-800 pt-4 sm:flex-row sm:items-center sm:justify-end">
                <button
                  type="button"
                  onClick={closeForm}
                  className="rounded-2xl border border-slate-700 px-5 py-3 text-sm font-semibold text-slate-300 transition hover:bg-slate-800"
                >
                  ยกเลิก
                </button>
                <button
                  type="submit"
                  disabled={saveLoading}
                  className="rounded-2xl bg-cyan-500 px-5 py-3 text-sm font-semibold text-slate-950 transition hover:bg-cyan-400 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {saveLoading ? 'กำลังบันทึก...' : 'บันทึกข้อมูล'}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      <div className="fixed right-4 top-4 z-[60] flex w-[min(100%-2rem,24rem)] flex-col gap-3">
        {toasts.map((toast) => (
          <div
            key={toast.id}
            className={`rounded-2xl border px-4 py-4 shadow-2xl shadow-black/30 ${
              toast.tone === 'success'
                ? 'border-emerald-400/30 bg-emerald-500/15'
                : toast.tone === 'error'
                  ? 'border-rose-400/30 bg-rose-500/15'
                  : 'border-cyan-400/30 bg-cyan-500/15'
            }`}
          >
            <p className="text-sm font-semibold">{toast.title}</p>
            <p className="mt-1 text-sm leading-6 text-slate-200">{toast.description}</p>
          </div>
        ))}
      </div>
    </div>
  );
}

function Field({
  label,
  error,
  children,
}: {
  label: string;
  error?: string | undefined;
  children: ReactNode;
}) {
  return (
    <label className="block">
      <span className="mb-2 block text-sm font-medium text-slate-300">{label}</span>
      {children}
      {error ? <span className="mt-2 block text-xs text-rose-300">{error}</span> : null}
    </label>
  );
}
