import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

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

type BranchBreakdown = {
  branch: string;
  checkIns: number;
};

type HourPoint = {
  hour: number;
  checkIns: number;
};

type ExpiringMembership = {
  membershipId: number;
  memberId: string;
  memberCode: string;
  memberName: string;
  packageName: string;
  expireDate: string;
  daysLeft: number;
};

type ReportOverview = {
  range: { from: string; to: string };
  summary: {
    checkIns: number;
    uniqueMembers: number;
    newMembers: number;
    revenue: number;
    activeMemberships: number;
    expiringSoon: number;
  };
  daily: DailyPoint[];
  packages: PackageBreakdown[];
  branches: BranchBreakdown[];
  peakHours: HourPoint[];
  expiring: ExpiringMembership[];
};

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
        { signal: controller.signal },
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

  return (
    <div className="space-y-6">
      <header className="flex flex-col gap-4 rounded-[2rem] border border-white/10 bg-slate-900/60 p-6 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="text-xs uppercase tracking-[0.35em] text-cyan-300">Reports</p>
          <h1 className="mt-2 text-3xl font-semibold text-white">รายงานและสถิติ</h1>
          <p className="mt-2 text-sm text-slate-400">
            สรุปการเข้าใช้บริการ ยอดขายแพ็กเกจ และสมาชิกใกล้หมดอายุ ตามช่วงวันที่ที่เลือก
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

      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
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
        <StatCard
          label="หมดอายุใน 7 วัน"
          value={summary ? formatNumber(summary.expiringSoon) : '—'}
          unit="คน"
          tone="rose"
        />
      </section>

      <section className="rounded-[1.5rem] border border-white/10 bg-slate-900/50 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold text-white">เช็กอินรายวัน</h2>
          <p className="text-xs text-slate-500">
            {formatThaiDate(range.from)} – {formatThaiDate(range.to)} · สูงสุด {formatNumber(dailyMax)} ครั้ง/วัน
          </p>
        </div>

        {loading ? (
          <p className="mt-6 text-sm text-slate-400">กำลังโหลดข้อมูล...</p>
        ) : !hasDailyActivity ? (
          <p className="mt-6 text-sm text-slate-400">ไม่มีข้อมูลในช่วงวันที่นี้</p>
        ) : (
          <div className="mt-5 flex h-48 items-stretch gap-1 overflow-x-auto pb-2">
            {data?.daily.map((point, index) => {
              const days = data.daily.length;
              const step = Math.ceil(days / 6);
              const showLabel = days <= 14 || index % step === 0 || index === days - 1;
              return (
                <div key={point.date} className="group flex h-full min-w-[10px] flex-1 flex-col items-center justify-end gap-2">
                  <div className="relative flex w-full flex-1 items-end">
                    <div
                      className={`w-full rounded-t-md transition ${
                        point.checkIns > 0 ? 'bg-cyan-400/70 group-hover:bg-cyan-300' : 'bg-transparent'
                      }`}
                      style={{ height: point.checkIns > 0 ? `${Math.max(4, (point.checkIns / dailyMax) * 100)}%` : '0%' }}
                      title={`${point.date} · ${formatNumber(point.checkIns)} ครั้ง`}
                    />
                  </div>
                  <span className="hidden h-3 whitespace-nowrap text-[0.6rem] text-slate-500 sm:block">
                    {showLabel ? formatThaiDate(point.date) : ''}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <div className="grid gap-6 xl:grid-cols-[1.4fr_1fr]">
        <section className="rounded-[1.5rem] border border-white/10 bg-slate-900/50 p-5">
          <h2 className="text-lg font-semibold text-white">ช่วงเวลาที่คนเข้าเยอะ</h2>
          <p className="mt-1 text-xs text-slate-500">
            ช่วงที่หนาแน่นที่สุด {peakHour.checkIns > 0 ? `${peakHour.hour.toString().padStart(2, '0')}:00 น.` : '—'}
          </p>

          <div className="mt-4 flex h-32 items-stretch gap-1">
            {(data?.peakHours ?? []).map((point) => (
              <div key={point.hour} className="flex h-full flex-1 flex-col items-center justify-end gap-1">
                <div className="flex h-full w-full items-end">
                  <div
                    className={`w-full rounded-t ${point.checkIns > 0 ? 'bg-emerald-400/70' : 'bg-transparent'}`}
                    style={{ height: point.checkIns > 0 ? `${Math.max(4, (point.checkIns / hourMax) * 100)}%` : '0%' }}
                    title={`${point.hour}:00 · ${formatNumber(point.checkIns)} ครั้ง`}
                  />
                </div>
                <span className="text-[0.55rem] text-slate-500">{point.hour % 3 === 0 ? point.hour : ''}</span>
              </div>
            ))}
          </div>
        </section>

        <section className="rounded-[1.5rem] border border-white/10 bg-slate-900/50 p-5">
          <h2 className="text-lg font-semibold text-white">สาขา</h2>
          <div className="mt-4 space-y-3">
            {(data?.branches ?? []).length === 0 ? (
              <p className="text-sm text-slate-400">ไม่มีข้อมูล</p>
            ) : (
              data?.branches.map((branch) => {
                const max = Math.max(1, ...(data.branches.map((item) => item.checkIns) ?? [1]));
                return (
                  <div key={branch.branch}>
                    <div className="flex items-center justify-between text-sm">
                      <span className="text-slate-300">{branch.branch}</span>
                      <span className="tabular-nums text-slate-400">{formatNumber(branch.checkIns)} ครั้ง</span>
                    </div>
                    <div className="mt-1 h-2 rounded-full bg-white/5">
                      <div
                        className="h-2 rounded-full bg-cyan-400/70"
                        style={{ width: `${Math.max(3, (branch.checkIns / max) * 100)}%` }}
                      />
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </section>
      </div>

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

      <section className="rounded-[1.5rem] border border-white/10 bg-slate-900/50 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold text-white">สมาชิกใกล้หมดอายุ (14 วัน)</h2>
          <p className="text-xs text-slate-500">เรียงตามวันหมดอายุน้อยที่สุด</p>
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {(data?.expiring ?? []).length === 0 ? (
            <p className="text-sm text-slate-400">ไม่มีสมาชิกที่ใกล้หมดอายุ</p>
          ) : (
            data?.expiring.map((item) => (
              <div key={item.membershipId} className="rounded-2xl border border-white/10 bg-slate-950/40 px-4 py-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-white">{item.memberName}</p>
                    <p className="mt-0.5 text-xs text-slate-500">
                      {item.memberCode} · {item.packageName}
                    </p>
                  </div>
                  <span
                    className={`shrink-0 rounded-full px-2 py-1 text-[0.65rem] ${
                      item.daysLeft <= 3
                        ? 'bg-rose-500/15 text-rose-200'
                        : item.daysLeft <= 7
                          ? 'bg-amber-500/15 text-amber-200'
                          : 'bg-emerald-500/15 text-emerald-200'
                    }`}
                  >
                    {item.daysLeft <= 0 ? 'หมดวันนี้' : `เหลือ ${item.daysLeft} วัน`}
                  </span>
                </div>
                <p className="mt-2 text-xs text-slate-500">หมดอายุ {formatThaiDate(item.expireDate)}</p>
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  );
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
