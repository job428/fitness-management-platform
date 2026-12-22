export type RegistrationStatus = 'Pending' | 'Approved' | 'Rejected';

export interface LineRegistrationInput {
  lineUserId: string;
  firstName: string;
  lastName: string;
  phone: string;
  gender: 'Male' | 'Female' | 'Other';
  birthDate?: string;
  branch: string;
  packageId: string;
  slipDataUrl: string;
  avatarDataUrl?: string;
}

export interface LineRegistrationRow {
  id: number;
  line_user_id: string;
  first_name: string;
  last_name: string;
  phone: string;
  gender: 'Male' | 'Female' | 'Other';
  birth_date: string | null;
  branch: string;
  package_id: number;
  slip_data_url: string;
  avatar_data_url?: string | null;
  status: RegistrationStatus;
  rejection_reason: string | null;
  member_id: string | null;
  created_at: Date | string;
  reviewed_at: Date | string | null;
}

export interface RegistrationListItem extends LineRegistrationInput {
  id: number;
  packageName: string;
  packagePrice: number;
  status: RegistrationStatus;
  rejectionReason: string;
  memberId: string | null;
  createdAt: string;
  reviewedAt: string | null;
  membershipWarning?: string;
}
