export type MembershipStatus = 'Active' | 'Expired' | 'Cancelled';
export type MembershipSortBy = 'createdAt' | 'startDate' | 'expireDate' | 'remainingDays' | 'memberName' | 'packageName';
export type SortOrder = 'asc' | 'desc';

export interface MembershipListQuery {
  page: number;
  limit: number;
  q?: string;
  memberId?: string;
  status?: MembershipStatus;
  sortBy: MembershipSortBy;
  sortOrder: SortOrder;
}

export interface MembershipMemberSummary {
  id: string;
  memberCode: string;
  fullName: string;
  phone: string;
}

export interface MembershipPackageSummary {
  id: number;
  packageCode: string;
  packageName: string;
  price: number;
  durationDays: number;
  sessionLimit: number | null;
  isUnlimited: boolean;
  color: string;
}

export interface MembershipListItem {
  id: number;
  memberId: string;
  packageId: number;
  member: MembershipMemberSummary;
  package: MembershipPackageSummary;
  startDate: string;
  expireDate: string;
  status: MembershipStatus;
  remainingDays: number;
  remainingVisits: number | null;
  remark: string;
  isDeleted: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface MembershipListResult {
  data: MembershipListItem[];
  meta: {
    page: number;
    limit: number;
    totalItems: number;
    totalPages: number;
    hasNext: boolean;
    hasPrev: boolean;
  };
}

export interface CreateMembershipInput {
  memberId: string;
  packageId: number;
  startDate: string;
  remark?: string;
  status?: MembershipStatus;
}

export interface CreateMembershipRecord {
  memberId: string;
  packageId: number;
  startDate: string;
  expireDate: string;
  status: MembershipStatus;
  remainingDays: number;
  remainingVisits: number | null;
  remark?: string;
}

export interface UpdateMembershipInput extends CreateMembershipInput {}
