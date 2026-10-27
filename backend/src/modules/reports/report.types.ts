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
  expiringSoon: number;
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

export interface BranchBreakdown {
  branch: string;
  checkIns: number;
}

export interface HourPoint {
  hour: number;
  checkIns: number;
}

export interface ExpiringMembership {
  membershipId: number;
  memberId: string;
  memberCode: string;
  memberName: string;
  packageName: string;
  expireDate: string;
  daysLeft: number;
}

export interface ReportOverview {
  range: DateRange;
  summary: ReportSummary;
  daily: DailyPoint[];
  packages: PackageBreakdown[];
  branches: BranchBreakdown[];
  peakHours: HourPoint[];
  expiring: ExpiringMembership[];
}

export type ExportType = 'checkins' | 'members' | 'revenue';
