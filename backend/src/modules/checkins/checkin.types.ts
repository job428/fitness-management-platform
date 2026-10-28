export interface CheckInSearchQuery {
  q?: string;
  memberId?: string;
  page: number;
  limit: number;
}

export interface CheckInMemberSummary {
  id: string;
  memberCode: string;
  fullName: string;
  phone: string;
  branch: string;
  status: string;
  lastCheckIn: string;
  membership: string;
  avatarUrl: string;
}

export interface CheckInCurrentMembershipSummary {
  id: number;
  memberId: string;
  packageId: number;
  package: {
    id: number;
    packageCode: string;
    packageName: string;
    price: number;
    durationDays: number;
    sessionLimit: number | null;
    isUnlimited: boolean;
    color: string;
  };
  startDate: string;
  expireDate: string;
  status: 'Active' | 'Expired' | 'Cancelled';
  remainingDays: number;
  remainingVisits: number | null;
  remark: string;
  createdAt: string;
  updatedAt: string;
}

export interface CheckInEligibility {
  canCheckIn: boolean;
  reason: string | null;
  remainingVisitsAfter: number | null;
}

export interface CheckInHistoryItem {
  id: number;
  memberId: string;
  membershipId: number | null;
  memberCode: string;
  memberName: string;
  phone: string;
  branch: string;
  packageCode: string | null;
  packageName: string | null;
  checkedInAt: string;
  status: 'CheckedIn';
  remainingVisitsAfter: number | null;
  avatarUrl: string;
  remark: string;
  createdAt: string;
  updatedAt: string;
}

export interface CheckInPreviewResult {
  member: CheckInMemberSummary;
  currentMembership: CheckInCurrentMembershipSummary | null;
  eligibility: CheckInEligibility;
  recentCheckIns: CheckInHistoryItem[];
}

export interface CheckInRecord {
  memberId: string;
  membershipId: number | null;
  memberCode: string;
  memberName: string;
  phone: string;
  branch: string;
  packageCode: string | null;
  packageName: string | null;
  checkedInAt: string;
  status: 'CheckedIn';
  remainingVisitsAfter: number | null;
  remark?: string;
}

export interface CreateCheckInInput {
  memberId: string;
  remark?: string;
}

export interface CheckInListResult {
  data: CheckInHistoryItem[];
  meta: {
    page: number;
    limit: number;
    totalItems: number;
    totalPages: number;
    hasNext: boolean;
    hasPrev: boolean;
  };
}
