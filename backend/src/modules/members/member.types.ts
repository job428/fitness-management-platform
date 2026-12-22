export type MemberStatus = 'Active' | 'Paused' | 'Expired' | 'Deleted';
export type MemberGender = 'Male' | 'Female' | 'Other';
export type MembershipType = string;

export type MemberSortBy = 'createdAt' | 'fullName' | 'memberCode';
export type SortOrder = 'asc' | 'desc';

export interface MemberListQuery {
  page: number;
  limit: number;
  q?: string;
  status?: MemberStatus;
  membership?: MembershipType;
  gender?: MemberGender;
  createdFrom?: string;
  createdTo?: string;
  sortBy: MemberSortBy;
  sortOrder: SortOrder;
}

export interface MemberListItem {
  id: string;
  memberCode: string;
  firstName: string;
  lastName: string;
  phone: string;
  gender: MemberGender;
  birthDate: string;
  branch: string;
  membership: MembershipType;
  startDate: string;
  notes: string;
  avatarUrl: string;
  status: MemberStatus;
  lastCheckIn: string;
  packageName?: string | null;
  fingerprintCount?: number;
  hasFingerprint?: boolean;
  expiredAt: string;
  isDeleted: boolean;
  fullName: string;
  createdAt: string;
  updatedAt: string;
}

export interface MemberListResult {
  data: MemberListItem[];
  meta: {
    page: number;
    limit: number;
    totalItems: number;
    totalPages: number;
    hasNext: boolean;
    hasPrev: boolean;
  };
}

export interface CreateMemberInput {
  firstName: string;
  lastName: string;
  phone: string;
  gender: MemberGender;
  birthDate: string;
  branch: string;
  membership: MembershipType;
  startDate: string;
  notes?: string;
  avatarUrl?: string;
}

export interface CreateMemberResult extends MemberListItem {}
