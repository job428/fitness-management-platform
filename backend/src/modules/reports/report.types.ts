export interface DateRange {
  from: string;
  to: string;
}

export interface ReportSummary {
  checkIns: number;
  uniqueMembers: number;
  newMembers: number;
  revenue: number;
  activeMemberships: number;
}

export interface DailyPoint {
  date: string;
  checkIns: number;
  newMembers: number;
  revenue: number;
}

export interface PackageBreakdown {
  packageId: number | null;
  packageName: string;
  count: number;
  revenue: number;
}

export interface HourPoint {
  hour: number;
  checkIns: number;
}

export interface ReportOverview {
  range: DateRange;
  summary: ReportSummary;
  daily: DailyPoint[];
  packages: PackageBreakdown[];
  peakHours: HourPoint[];
}

export type ExportType = 'checkins' | 'members' | 'revenue';
