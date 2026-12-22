import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getAuthToken, clearAuthToken } from './api';

function authHeaders(extra: HeadersInit = {}): HeadersInit {
  const token = getAuthToken();
  return { ...extra, ...(token ? { Authorization: `Bearer ${token}` } : {}) };
}

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL ?? '/api/v1').replace(/\/$/, '');

type DailyPoint = {
  date: string;
  checkIns: number;
  newMembers: number;
  revenue: number;
};

type PackageBreakdown = {
  packageId: number | null;
  packageName: string;
  count: number;
  revenue: number;
};

type HourPoint = {
  hour: number;
  checkIns: number;
};

type ReportOverview = {
  range: { from: string; to: string };
  summary: {
    checkIns: number;
    uniqueMembers: number;
    newMembers: number;
    revenue: number;
    activeMemberships: number;
  };
  daily: DailyPoint[];
  packages: PackageBreakdown[];
  peakHours: HourPoint[];
};

type FinanceEntryType = 'income' | 'expense';

type FinanceEntry = {
  id: number;
  type: FinanceEntryType;
  category: string;
  title: string;
  amount: number;
  entryDate: string;
  note: string | null;
  createdAt: string;
};

type FinancePayload = {
  range: { from: string; to: string };
  summary: { income: number; expense: number; profit: number; entryCount: number };
  entries: FinanceEntry[];
};

const INCOME_CATEGORIES = ['ค่าสมัคร', 'ค่าแพ็กเกจ', 'ขายสินค้า', 'ค่าอาหารเสริม', 'อื่น ๆ'];
const EXPENSE_CATEGORIES = ['ค่าน้ำค่าไฟ', 'ค่าเช่า', 'เงินเดือน', 'อุปกรณ์', 'ซ่อมบำรุง', 'การตลาด', 'อื่น ๆ'];

type ExportType = 'checkins' | 'members' | 'revenue';

type PresetKey = '7d' | '30d' | 'month' | 'lastMonth' | 'custom';

const EXPORTS: Array<{ type: ExportType; label: string }> = [
  { type: 'checkins', label: 'เช็กอิน' },
  { type: 'members', label: 'สมาชิก' },
  { type: 'revenue', label: 'รายได้' },
];

function toIsoDay(date: Date): string {
  const year = date.getFullYear();
  const month = `${date.getMonth() + 1}`.padStart(2, '0');
  const day = `${date.getDate()}`.padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function shiftDays(iso: string, days: number): string {
  const date = new Date(`${iso}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function resolvePreset(preset: PresetKey): { from: string; to: string } {
  const today = new Date();
  const todayIso = toIsoDay(today);

  if (preset === '7d') return { from: shiftDays(todayIso, -6), to: todayIso };
  if (preset === '30d') return { from: shiftDays(todayIso, -29), to: todayIso };
  if (preset === 'month') {
    return { from: toIsoDay(new Date(today.getFullYear(), today.getMonth(), 1)), to: todayIso };
  }
  if (preset === 'lastMonth') {
    const first = new Date(today.getFullYear(), today.getMonth() - 1, 1);
    const last = new Date(today.getFullYear(), today.getMonth(), 0);
    return { from: toIsoDay(first), to: toIsoDay(last) };
  }
  return { from: shiftDays(todayIso, -29), to: todayIso };
}

function formatThaiDate(iso: string): string {
  const date = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat('th-TH', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(date);
}

function formatNumber(value: number): string {
  return new Intl.NumberFormat('th-TH').format(value);
}

function formatMoney(value: number): string {
  return new Intl.NumberFormat('th-TH', { maximumFractionDigits: 0 }).format(value);
}

export default function ReportsPage() {
  const [preset, setPreset] = useState<PresetKey>('30d');
  const [range, setRange] = useState(() => resolvePreset('30d'));
  const [data, setData] = useState<ReportOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [exporting, setExporting] = useState<ExportType | null>(null);
  const requestRef = useRef<AbortController | null>(null);

  const load = useCallback(async (nextRange: { from: string; to: string }) => {
    requestRef.current?.abort();
    const controller = new AbortController();
    requestRef.current = controller;
    setLoading(true);
    setError(null);

    try {
      const response = await fetch(
        `${API_BASE_URL}/reports/overview?from=${encodeURIComponent(nextRange.from)}&to=${encodeURIComponent(nextRange.to)}`,
        { signal: controller.signal, headers: authHeaders() },
      );
      const payload = (await response.json()) as { data?: ReportOverview; error?: { message?: string } };

      if (!response.ok || !payload.data) {
        throw new Error(payload.error?.message ?? 'โหลดรายงานไม่สำเร็จ');
      }

      setData(payload.data);
    } catch (caught) {
      if ((caught as Error).name === 'AbortError') return;
      setError(caught instanceof Error ? caught.message : 'โหลดรายงานไม่สำเร็จ');
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(range);
    return () => requestRef.current?.abort();
  }, [range, load]);

  const handlePreset = (next: PresetKey) => {
    setPreset(next);
    if (next !== 'custom') setRange(resolvePreset(next));
  };

  const handleExport = async (type: ExportType) => {
    setExporting(type);
    try {
      const response = await fetch(
        `${API_BASE_URL}/reports/export?type=${type}&from=${encodeURIComponent(range.from)}&to=${encodeURIComponent(range.to)}`,
        { headers: authHeaders() },
      );

      if (!response.ok) {
        const payload = (await response.json().catch(() => null)) as { error?: { message?: string } } | null;
        throw new Error(payload?.error?.message ?? 'ส่งออกรายงานไม่สำเร็จ');
      }

      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `report-${type}-${range.from}_${range.to}.csv`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'ส่งออกรายงานไม่สำเร็จ');
    } finally {
      setExporting(null);
    }
  };

  const dailyMax = useMemo(() => Math.max(1, ...(data?.daily ?? []).map((point) => point.checkIns)), [data]);
  const hourMax = useMemo(() => Math.max(1, ...(data?.peakHours ?? []).map((point) => point.checkIns)), [data]);
  const peakHour = useMemo(() => {
    const points = data?.peakHours ?? [];
    return points.reduce((best, point) => (point.checkIns > best.checkIns ? point : best), { hour: 0, checkIns: 0 });
  }, [data]);

  const summary = data?.summary;
  const hasDailyActivity = (data?.daily ?? []).some((point) => point.checkIns > 0 || point.newMembers > 0);

  const [finance, setFinance] = useState<FinancePayload | null>(null);
  const [financeLoading, setFinanceLoading] = useState(true);
  const [formOpen, setFormOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [draft, setDraft] = useState({
    type: 'income' as FinanceEntryType,
    category: 'ค่าสมัคร',
    title: '',
    amount: '',
    date: toIsoDay(new Date()),
    note: '',
  });

  const loadFinance = useCallback(async () => {
    setFinanceLoading(true);
    try {
      const response = await fetch(`${API_BASE_URL}/finance?from=${range.from}&to=${range.to}`, { headers: authHeaders() });
      const payload = await response.json();
      if (!response.ok) {
        throw new Error(payload?.error?.message ?? 'โหลดข้อมูลรายรับ-รายจ่ายไม่สำเร็จ');
      }
      setFinance(payload.data as FinancePayload);
    } catch (caught) {
      setFinance(null);
      setError(caught instanceof Error ? caught.message : 'โหลดข้อมูลรายรับ-รายจ่ายไม่สำเร็จ');
    } finally {
      setFinanceLoading(false);
    }
  }, [range.from, range.to]);

  useEffect(() => {
    void loadFinance();
  }, [loadFinance]);

  const openForm = (type: FinanceEntryType) => {
    setFormError(null);
    setDraft({
      type,
      category: type === 'income' ? 'ค่าสมัคร' : 'ค่าน้ำค่าไฟ',
      title: '',
      amount: '',
      date: range.to,
      note: '',
    });
    setFormOpen(true);
  };

  const closeForm = () => {
    setFormOpen(false);
    setFormError(null);
  };

  useEffect(() => {
    if (!formOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setFormOpen(false);
        setFormError(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [formOpen]);

  const handleSaveEntry = async () => {
    setFormError(null);
    const amount = Number(draft.amount);
    if (!draft.title.trim()) {
      setFormError('กรุณาระบุชื่อรายการ');
      return;
    }
    if (!Number.isFinite(amount) || amount <= 0) {
      setFormError('จำนวนเงินต้องมากกว่า 0');
      return;
    }

    setSaving(true);
    try {
      const response = await fetch(`${API_BASE_URL}/finance`, { method: 'POST', headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          type: draft.type,
          category: draft.category,
          title: draft.title.trim(),
          amount: Math.round(amount),
          date: draft.date,
          note: draft.note.trim() || undefined,
        }),
      });
      const payload = await response.json();
      if (!response.ok) {
        throw new Error(payload?.error?.message ?? 'บันทึกรายการไม่สำเร็จ');
      }

      setFormOpen(false);
      setDraft((prev) => ({ ...prev, title: '', amount: '', note: '' }));
      await loadFinance();
    } catch (caught) {
      setFormError(caught instanceof Error ? caught.message : 'บันทึกรายการไม่สำเร็จ');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteEntry = async (entry: FinanceEntry) => {
    setDeletingId(entry.id);
    try {
      const response = await fetch(`${API_BASE_URL}/finance/${entry.id}`, { method: 'DELETE', headers: authHeaders() });
      if (!response.ok) {
        const payload = await response.json().catch(() => null);
        throw new Error(payload?.error?.message ?? 'ลบรายการไม่สำเร็จ');
      }
      setFinance((prev) =>
        prev ? { ...prev, entries: prev.entries.filter((item) => item.id !== entry.id) } : prev,
      );
      await loadFinance();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'ลบรายการไม่สำเร็จ');
    } finally {
      setDeletingId(null);
    }
  };

  const manualIncome = finance?.summary.income ?? 0;
  const manualExpense = finance?.summary.expense ?? 0;
  const packageRevenue = summary?.revenue ?? 0;
  const totalIncome = packageRevenue + manualIncome;
  const netProfit = totalIncome - manualExpense;

  const dailyTotal = (data?.daily ?? []).reduce((sum, point) => sum + point.checkIns, 0);
  const dailyAverage = (data?.daily ?? []).length > 0 ? dailyTotal / (data?.daily ?? []).length : 0;
  const dayLabelIndexes = pickAxisIndexes((data?.daily ?? []).length, 6);
  const hourLabelIndexes = pickAxisIndexes((data?.peakHours ?? []).length, 8);

  return (
    <div className="space-y-6">
      <header className="flex flex-col gap-4 rounded-[2rem] border border-white/10 bg-slate-900/60 p-6 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="text-xs uppercase tracking-[0.35em] text-cyan-300">Reports</p>
          <h1 className="mt-2 text-3xl font-semibold text-white">รายงานและสถิติ</h1>
          <p className="mt-2 text-sm text-slate-400">
            สรุปการเข้าใช้บริการ ยอดขายแพ็กเกจ และช่วงเวลาที่คนเข้าเยอะ ตามช่วงวันที่ที่เลือก
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {[
            { key: '7d' as PresetKey, label: '7 วัน' },
            { key: '30d' as PresetKey, label: '30 วัน' },
            { key: 'month' as PresetKey, label: 'เดือนนี้' },
            { key: 'lastMonth' as PresetKey, label: 'เดือนก่อน' },
          ].map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={() => handlePreset(item.key)}
              className={`rounded-2xl border px-4 py-2 text-sm transition ${
                preset === item.key
                  ? 'border-cyan-400/60 bg-cyan-400/15 text-cyan-100'
                  : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </header>

      <section className="flex flex-col gap-3 rounded-[1.5rem] border border-white/10 bg-slate-900/40 p-4 sm:flex-row sm:items-center">
        <label className="flex items-center gap-2 text-sm text-slate-300">
          <span className="text-xs uppercase tracking-[0.2em] text-slate-500">จาก</span>
          <input
            type="date"
            value={range.from}
            onChange={(event) => {
              setPreset('custom');
              setRange((prev) => ({ ...prev, from: event.target.value }));
            }}
            className="rounded-xl border border-white/10 bg-slate-950/60 px-3 py-2 text-sm text-white outline-none focus:border-cyan-400/60"
          />
        </label>
        <label className="flex items-center gap-2 text-sm text-slate-300">
          <span className="text-xs uppercase tracking-[0.2em] text-slate-500">ถึง</span>
          <input
            type="date"
            value={range.to}
            onChange={(event) => {
              setPreset('custom');
              setRange((prev) => ({ ...prev, to: event.target.value }));
            }}
            className="rounded-xl border border-white/10 bg-slate-950/60 px-3 py-2 text-sm text-white outline-none focus:border-cyan-400/60"
          />
        </label>

        <div className="flex flex-wrap items-center gap-2 sm:ml-auto">
          <span className="text-xs uppercase tracking-[0.2em] text-slate-500">ส่งออก CSV</span>
          {EXPORTS.map((item) => (
            <button
              key={item.type}
              type="button"
              onClick={() => void handleExport(item.type)}
              disabled={exporting !== null}
              className="rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs text-slate-200 transition hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {exporting === item.type ? 'กำลังสร้าง...' : item.label}
            </button>
          ))}
        </div>
      </section>

      {error ? (
        <div className="rounded-2xl border border-rose-400/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">{error}</div>
      ) : null}

      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
        <StatCard label="เช็กอินทั้งหมด" value={summary ? formatNumber(summary.checkIns) : '—'} unit="ครั้ง" tone="cyan" />
        <StatCard
          label="สมาชิกที่มาใช้บริการ"
          value={summary ? formatNumber(summary.uniqueMembers) : '—'}
          unit="คน"
          tone="emerald"
        />
        <StatCard label="สมาชิกใหม่" value={summary ? formatNumber(summary.newMembers) : '—'} unit="คน" tone="violet" />
        <StatCard label="รายได้จากแพ็กเกจ" value={summary ? formatMoney(summary.revenue) : '—'} unit="บาท" tone="amber" />
        <StatCard
          label="สมาชิกที่ยังใช้งานอยู่"
          value={summary ? formatNumber(summary.activeMemberships) : '—'}
          unit="คน"
          tone="slate"
        />
      </section>

      <section className="rounded-[1.5rem] border border-white/10 bg-slate-900/50 p-5 sm:p-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h2 className="text-lg font-semibold text-white">รายรับ–รายจ่าย</h2>
            <p className="mt-1 text-xs text-slate-500">
              รายรับรวม = รายได้จากแพ็กเกจ + รายรับที่บันทึกเอง
            </p>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => openForm('income')}
              className="rounded-2xl border border-emerald-400/40 bg-emerald-400/10 px-4 py-2 text-sm text-emerald-100 transition hover:bg-emerald-400/20"
            >
              + รายรับ
            </button>
            <button
              type="button"
              onClick={() => openForm('expense')}
              className="rounded-2xl border border-rose-400/40 bg-rose-400/10 px-4 py-2 text-sm text-rose-100 transition hover:bg-rose-400/20"
            >
              + รายจ่าย
            </button>
          </div>
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          <div className="rounded-2xl border border-emerald-400/20 bg-emerald-400/[0.07] px-4 py-3">
            <p className="text-[0.65rem] uppercase tracking-[0.25em] text-emerald-200/70">รายรับรวม</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums text-emerald-100">฿{formatMoney(totalIncome)}</p>
            <p className="mt-1 text-[0.7rem] text-slate-400">
              แพ็กเกจ ฿{formatMoney(packageRevenue)} · บันทึกเอง ฿{formatMoney(manualIncome)}
            </p>
          </div>
          <div className="rounded-2xl border border-rose-400/20 bg-rose-400/[0.07] px-4 py-3">
            <p className="text-[0.65rem] uppercase tracking-[0.25em] text-rose-200/70">รายจ่าย</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums text-rose-100">฿{formatMoney(manualExpense)}</p>
            <p className="mt-1 text-[0.7rem] text-slate-400">รวม {formatNumber(finance?.summary.entryCount ?? 0)} รายการ (รับ+จ่าย)</p>
          </div>
          <div className="rounded-2xl border border-white/10 bg-white/[0.04] px-4 py-3">
            <p className="text-[0.65rem] uppercase tracking-[0.25em] text-slate-400">กำไรสุทธิ</p>
            <p
              className={`mt-1 text-2xl font-semibold tabular-nums ${
                netProfit >= 0 ? 'text-cyan-100' : 'text-amber-200'
              }`}
            >
              ฿{formatMoney(netProfit)}
            </p>
            <p className="mt-1 text-[0.7rem] text-slate-400">รายรับรวม − รายจ่าย</p>
          </div>
        </div>

        <div className="mt-4 space-y-2 sm:hidden">
          {financeLoading ? (
            <p className="py-2 text-sm text-slate-400">กำลังโหลดรายการ...</p>
          ) : (finance?.entries ?? []).length === 0 ? (
            <p className="py-2 text-sm text-slate-400">ยังไม่มีรายการที่บันทึกเองในช่วงนี้</p>
          ) : (
            (finance?.entries ?? []).map((entry) => (
              <div key={entry.id} className="rounded-2xl border border-white/10 bg-slate-950/40 px-4 py-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-white">{entry.title}</p>
                    <p className="mt-0.5 text-xs text-slate-500">
                      {formatThaiDate(entry.entryDate)} · {entry.category}
                    </p>
                    {entry.note && <p className="mt-1 text-xs text-slate-500">{entry.note}</p>}
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-2">
                    <span
                      className={`text-sm font-semibold tabular-nums ${
                        entry.type === 'income' ? 'text-emerald-200' : 'text-rose-200'
                      }`}
                    >
                      {entry.type === 'income' ? '+' : '−'}฿{formatMoney(entry.amount)}
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleDeleteEntry(entry)}
                      disabled={deletingId === entry.id}
                      className="rounded-xl border border-white/10 px-3 py-1 text-xs text-slate-400 transition hover:border-rose-400/40 hover:text-rose-200 disabled:opacity-40"
                    >
                      {deletingId === entry.id ? '...' : 'ลบ'}
                    </button>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>

        <div className="mt-4 hidden overflow-x-auto sm:block">
          {financeLoading ? (
            <p className="py-4 text-sm text-slate-400">กำลังโหลดรายการ...</p>
          ) : (finance?.entries ?? []).length === 0 ? (
            <p className="py-4 text-sm text-slate-400">ยังไม่มีรายการที่บันทึกเองในช่วงนี้</p>
          ) : (
            <table className="w-full min-w-[560px] text-left text-sm">
              <thead className="text-xs uppercase tracking-[0.2em] text-slate-500">
                <tr>
                  <th className="pb-3 font-normal">วันที่</th>
                  <th className="pb-3 font-normal">รายการ</th>
                  <th className="pb-3 font-normal">หมวดหมู่</th>
                  <th className="pb-3 text-right font-normal">จำนวน (บาท)</th>
                  <th className="pb-3" />
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {(finance?.entries ?? []).map((entry) => (
                  <tr key={entry.id}>
                    <td className="py-3 text-slate-400">{formatThaiDate(entry.entryDate)}</td>
                    <td className="py-3">
                      <span className="text-slate-200">{entry.title}</span>
                      {entry.note && <p className="text-xs text-slate-500">{entry.note}</p>}
                    </td>
                    <td className="py-3 text-slate-400">{entry.category}</td>
                    <td
                      className={`py-3 text-right tabular-nums ${
                        entry.type === 'income' ? 'text-emerald-200' : 'text-rose-200'
                      }`}
                    >
                      {entry.type === 'income' ? '+' : '−'}฿{formatMoney(entry.amount)}
                    </td>
                    <td className="py-3 text-right">
                      <button
                        type="button"
                        onClick={() => void handleDeleteEntry(entry)}
                        disabled={deletingId === entry.id}
                        className="rounded-xl border border-white/10 px-3 py-1 text-xs text-slate-400 transition hover:border-rose-400/40 hover:text-rose-200 disabled:opacity-40"
                      >
                        {deletingId === entry.id ? '...' : 'ลบ'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>

      <section className="rounded-[1.5rem] border border-white/10 bg-slate-900/50 p-5 sm:p-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h2 className="text-lg font-semibold text-white">เช็กอินรายวัน</h2>
            <p className="mt-1 text-xs text-slate-500">
              {formatThaiDate(range.from)} – {formatThaiDate(range.to)}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="rounded-full bg-cyan-400/10 px-3 py-1 font-medium text-cyan-200">
              รวม {formatNumber(dailyTotal)} ครั้ง
            </span>
            <span className="rounded-full bg-white/5 px-3 py-1 text-slate-300">
              เฉลี่ย {dailyAverage.toFixed(1)} ครั้ง/วัน
            </span>
            <span className="rounded-full bg-white/5 px-3 py-1 text-slate-400">
              สูงสุด {formatNumber(dailyMax)}
            </span>
          </div>
        </div>

        {loading ? (
          <p className="mt-8 text-sm text-slate-400">กำลังโหลดข้อมูล...</p>
        ) : !hasDailyActivity ? (
          <p className="mt-8 text-sm text-slate-400">ไม่มีข้อมูลในช่วงวันที่นี้</p>
        ) : (
          <div className="mt-6 flex gap-2 sm:gap-3">
            <div className="flex h-40 flex-col justify-between pb-1 text-right text-[0.6rem] tabular-nums text-slate-600 sm:h-52">
              <span>{formatNumber(dailyMax)}</span>
              <span>{formatNumber(Math.round(dailyMax / 2))}</span>
              <span>0</span>
            </div>

            <div className="min-w-0 flex-1">
              <div className="relative h-40 sm:h-52">
                <div className="pointer-events-none absolute inset-0 flex flex-col justify-between">
                  <span className="h-px w-full bg-white/[0.07]" />
                  <span className="h-px w-full bg-white/[0.05]" />
                  <span className="h-px w-full bg-white/10" />
                </div>

                <div className="relative flex h-full items-end gap-[3px] sm:gap-1">
                  {(data?.daily ?? []).map((point) => {
                    const ratio = dailyMax > 0 ? point.checkIns / dailyMax : 0;
                    const isPeak = dailyMax > 0 && point.checkIns === dailyMax;
                    return (
                      <div key={point.date} className="group relative flex h-full min-w-0 flex-1 items-end">
                        <div className="absolute inset-x-0 bottom-0 top-0 rounded-sm bg-white/[0.025]" />
                        <div
                          className={`relative w-full rounded-t-[4px] transition-all duration-300 ${
                            point.checkIns === 0
                              ? 'h-[3px] bg-slate-700/70'
                              : `bg-gradient-to-t ${
                                  isPeak
                                    ? 'from-cyan-500/40 via-cyan-400/75 to-cyan-200'
                                    : 'from-emerald-600/30 via-cyan-500/60 to-cyan-300/90'
                                } group-hover:to-white`
                          }`}
                          style={point.checkIns > 0 ? { height: `${Math.max(4, ratio * 100)}%` } : undefined}
                          title={`${formatThaiDate(point.date)} · ${formatNumber(point.checkIns)} ครั้ง`}
                        />
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="relative mt-2 h-4">
                {(data?.daily ?? []).map((point, index) =>
                  dayLabelIndexes.includes(index) ? (
                    <span
                      key={point.date}
                      className="absolute top-0 whitespace-nowrap text-[0.6rem] text-slate-500"
                      style={labelPosition(index, (data?.daily ?? []).length)}
                    >
                      {formatThaiDate(point.date)}
                    </span>
                  ) : null,
                )}
              </div>
            </div>
          </div>
        )}
      </section>

      <section className="rounded-[1.5rem] border border-white/10 bg-slate-900/50 p-5 sm:p-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h2 className="text-lg font-semibold text-white">ช่วงเวลาที่คนเข้าเยอะ</h2>
            <p className="mt-1 text-xs text-slate-500">นับจากเวลาเช็กอินจริง ตลอดช่วงวันที่เลือก</p>
          </div>
          <span className="w-fit rounded-full bg-emerald-400/10 px-3 py-1 text-xs font-medium text-emerald-200">
            พีค {peakHour.checkIns > 0 ? `${peakHour.hour.toString().padStart(2, '0')}:00 น. · ${formatNumber(peakHour.checkIns)} ครั้ง` : '—'}
          </span>
        </div>

        <div className="mt-6">
          <div className="relative h-36 sm:h-44">
            <div className="pointer-events-none absolute inset-0 flex flex-col justify-between">
              <span className="h-px w-full bg-white/[0.06]" />
              <span className="h-px w-full bg-white/[0.05]" />
              <span className="h-px w-full bg-white/10" />
            </div>

            <div className="relative flex h-full items-end gap-[2px] sm:gap-1">
              {(data?.peakHours ?? []).map((point) => {
                const ratio = hourMax > 0 ? point.checkIns / hourMax : 0;
                const isPeak = point.checkIns === peakHour.checkIns && point.checkIns > 0;
                return (
                  <div key={point.hour} className="group relative flex h-full min-w-0 flex-1 items-end">
                    <div className="absolute inset-x-0 bottom-0 top-0 rounded-sm bg-white/[0.02]" />
                    <div
                      className={`relative w-full rounded-t-[3px] transition-all duration-300 ${
                        point.checkIns === 0
                          ? 'h-[3px] bg-slate-700/70'
                          : `bg-gradient-to-t ${
                              isPeak
                                ? 'from-emerald-500/50 via-emerald-400/75 to-emerald-200'
                                : 'from-emerald-700/25 via-emerald-500/55 to-emerald-300/80'
                            } group-hover:to-white`
                      }`}
                      style={point.checkIns > 0 ? { height: `${Math.max(4, ratio * 100)}%` } : undefined}
                      title={`${point.hour.toString().padStart(2, '0')}:00 น. · ${formatNumber(point.checkIns)} ครั้ง`}
                    />
                  </div>
                );
              })}
            </div>
          </div>

          <div className="relative mt-2 h-4">
            {(data?.peakHours ?? []).map((point, index) =>
              hourLabelIndexes.includes(index) ? (
                <span
                  key={point.hour}
                  className={`absolute top-0 whitespace-nowrap text-[0.6rem] tabular-nums ${
                    point.hour === peakHour.hour && peakHour.checkIns > 0 ? 'text-emerald-200' : 'text-slate-500'
                  }`}
                  style={labelPosition(index, (data?.peakHours ?? []).length)}
                >
                  {point.hour.toString().padStart(2, '0')}
                </span>
              ) : null,
            )}
          </div>
        </div>
      </section>

      <section className="rounded-[1.5rem] border border-white/10 bg-slate-900/50 p-5">
        <h2 className="text-lg font-semibold text-white">แพ็กเกจที่ขายได้ในช่วงนี้</h2>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[520px] text-left text-sm">
            <thead className="text-xs uppercase tracking-[0.2em] text-slate-500">
              <tr>
                <th className="pb-3 font-normal">แพ็กเกจ</th>
                <th className="pb-3 text-right font-normal">จำนวน</th>
                <th className="pb-3 text-right font-normal">รายได้ (บาท)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {(data?.packages ?? []).length === 0 ? (
                <tr>
                  <td colSpan={3} className="py-4 text-slate-400">
                    ยังไม่มีการขายแพ็กเกจในช่วงนี้
                  </td>
                </tr>
              ) : (
                data?.packages.map((item) => (
                  <tr key={`${item.packageId ?? 'none'}-${item.packageName}`}>
                    <td className="py-3 text-slate-200">{item.packageName}</td>
                    <td className="py-3 text-right tabular-nums text-slate-300">{formatNumber(item.count)}</td>
                    <td className="py-3 text-right tabular-nums text-cyan-200">{formatMoney(item.revenue)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {formOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/70 backdrop-blur-sm sm:items-center sm:p-6"
          role="dialog"
          aria-modal="true"
          aria-label={draft.type === 'income' ? 'บันทึกรายรับ' : 'บันทึกรายจ่าย'}
          onClick={closeForm}
        >
          <div
            className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-t-[1.75rem] border border-white/10 bg-slate-900 p-5 shadow-2xl sm:rounded-[1.75rem] sm:p-6 [scrollbar-width:thin]"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <h3 className="text-lg font-semibold text-white">
                  {draft.type === 'income' ? 'บันทึกรายรับ' : 'บันทึกรายจ่าย'}
                </h3>
                <p className="mt-1 text-xs text-slate-500">
                  {draft.type === 'income'
                    ? 'เช่น ค่าสมัคร ค่าแพ็กเกจ หรือขายสินค้า'
                    : 'เช่น ค่าไฟ ค่าเช่า เงินเดือน หรือซื้ออุปกรณ์'}
                </p>
              </div>
              <button
                type="button"
                onClick={closeForm}
                aria-label="ปิด"
                className="-mr-1 -mt-1 rounded-full border border-white/10 bg-white/5 px-3 py-1 text-sm text-slate-400 transition hover:bg-white/10 hover:text-white"
              >
                ✕
              </button>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-2 rounded-2xl border border-white/10 bg-slate-950/40 p-1">
              {(['income', 'expense'] as FinanceEntryType[]).map((type) => (
                <button
                  key={type}
                  type="button"
                  onClick={() =>
                    setDraft((prev) => ({
                      ...prev,
                      type,
                      category: (type === 'income' ? INCOME_CATEGORIES[0] : EXPENSE_CATEGORIES[0]) ?? 'อื่น ๆ',
                    }))
                  }
                  className={`rounded-xl px-4 py-2 text-sm font-medium transition ${
                    draft.type === type
                      ? type === 'income'
                        ? 'bg-emerald-400/20 text-emerald-100 ring-1 ring-emerald-400/50'
                        : 'bg-rose-400/20 text-rose-100 ring-1 ring-rose-400/50'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {type === 'income' ? 'รายรับ' : 'รายจ่าย'}
                </button>
              ))}
            </div>

            <label className="mt-4 flex flex-col gap-1.5 text-xs text-slate-400">
              จำนวนเงิน (บาท)
              <div className="flex items-center gap-2 rounded-2xl border border-white/10 bg-slate-950/60 px-4 py-2.5 focus-within:border-cyan-400/60">
                <span className="text-2xl text-slate-500">฿</span>
                <input
                  value={draft.amount}
                  onChange={(event) => setDraft((prev) => ({ ...prev, amount: event.target.value }))}
                  inputMode="numeric"
                  placeholder="0"
                  autoFocus
                  className="w-full bg-transparent text-2xl font-semibold tabular-nums text-white outline-none placeholder:text-slate-600"
                />
              </div>
            </label>

            <label className="mt-4 flex flex-col gap-1.5 text-xs text-slate-400">
              ชื่อรายการ
              <input
                value={draft.title}
                onChange={(event) => setDraft((prev) => ({ ...prev, title: event.target.value }))}
                placeholder={draft.type === 'income' ? 'เช่น ค่าสมัครสมาชิกใหม่' : 'เช่น ค่าไฟเดือนตุลา'}
                className="rounded-xl border border-white/10 bg-slate-950/60 px-3 py-2.5 text-sm text-white outline-none focus:border-cyan-400/60"
              />
            </label>

            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <label className="flex flex-col gap-1.5 text-xs text-slate-400">
                หมวดหมู่
                <select
                  value={draft.category}
                  onChange={(event) => setDraft((prev) => ({ ...prev, category: event.target.value }))}
                  className="rounded-xl border border-white/10 bg-slate-950/60 px-3 py-2.5 text-sm text-white outline-none focus:border-cyan-400/60"
                >
                  {(draft.type === 'income' ? INCOME_CATEGORIES : EXPENSE_CATEGORIES).map((category) => (
                    <option key={category} value={category}>
                      {category}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1.5 text-xs text-slate-400">
                วันที่
                <input
                  type="date"
                  value={draft.date}
                  onChange={(event) => setDraft((prev) => ({ ...prev, date: event.target.value }))}
                  className="rounded-xl border border-white/10 bg-slate-950/60 px-3 py-2.5 text-sm text-white outline-none focus:border-cyan-400/60"
                />
              </label>
            </div>

            <label className="mt-4 flex flex-col gap-1.5 text-xs text-slate-400">
              หมายเหตุ (ไม่บังคับ)
              <input
                value={draft.note}
                onChange={(event) => setDraft((prev) => ({ ...prev, note: event.target.value }))}
                placeholder="รายละเอียดเพิ่มเติม"
                className="rounded-xl border border-white/10 bg-slate-950/60 px-3 py-2.5 text-sm text-white outline-none focus:border-cyan-400/60"
              />
            </label>

            {formError && <p className="mt-3 text-sm text-rose-300">{formError}</p>}

            <div className="mt-5 flex gap-2">
              <button
                type="button"
                onClick={() => void handleSaveEntry()}
                disabled={saving}
                className={`flex-1 rounded-2xl px-4 py-3 text-sm font-semibold ring-1 transition disabled:opacity-50 ${
                  draft.type === 'income'
                    ? 'bg-emerald-400/20 text-emerald-100 ring-emerald-400/50 hover:bg-emerald-400/30'
                    : 'bg-rose-400/20 text-rose-100 ring-rose-400/50 hover:bg-rose-400/30'
                }`}
              >
                {saving ? 'กำลังบันทึก...' : draft.type === 'income' ? 'บันทึกรายรับ' : 'บันทึกรายจ่าย'}
              </button>
              <button
                type="button"
                onClick={closeForm}
                className="rounded-2xl border border-white/10 bg-white/5 px-4 py-3 text-sm text-slate-300 transition hover:bg-white/10"
              >
                ยกเลิก
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function pickAxisIndexes(count: number, maxLabels: number): number[] {
  if (count <= 0) return [];
  if (count <= maxLabels) return Array.from({ length: count }, (_, index) => index);
  const step = Math.ceil(count / (maxLabels - 1));
  const indexes: number[] = [];
  for (let index = 0; index < count; index += step) {
    indexes.push(index);
  }
  if (indexes[indexes.length - 1] !== count - 1) {
    indexes.push(count - 1);
  }
  return indexes;
}

function labelPosition(index: number, count: number): { left: string; transform: string } {
  const percent = ((index + 0.5) / Math.max(1, count)) * 100;
  const transform = percent < 10 ? 'translateX(-30%)' : percent > 90 ? 'translateX(-70%)' : 'translateX(-50%)';
  return { left: `${percent}%`, transform };
}

function StatCard({
  label,
  value,
  unit,
  tone,
}: {
  label: string;
  value: string;
  unit: string;
  tone: 'cyan' | 'emerald' | 'violet' | 'amber' | 'slate' | 'rose';
}) {
  const toneClass =
    tone === 'cyan'
      ? 'text-cyan-200'
      : tone === 'emerald'
        ? 'text-emerald-200'
        : tone === 'violet'
          ? 'text-violet-200'
          : tone === 'amber'
            ? 'text-amber-200'
            : tone === 'rose'
              ? 'text-rose-200'
              : 'text-white';

  return (
    <div className="rounded-[1.5rem] border border-white/10 bg-slate-900/60 px-4 py-3 sm:px-5 sm:py-4">
      <p className="text-[0.65rem] uppercase tracking-[0.25em] text-slate-500 sm:text-xs">{label}</p>
      <p className="mt-2 flex items-baseline gap-2">
        <span className={`text-2xl font-semibold tabular-nums sm:text-3xl ${toneClass}`}>{value}</span>
        <span className="text-xs text-slate-500">{unit}</span>
      </p>
    </div>
  );
}