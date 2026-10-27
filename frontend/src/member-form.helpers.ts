export type MemberGender = 'Male' | 'Female' | 'Other';
export type MembershipType = 'Starter 3M' | 'Silver 6M' | 'Gold 12M' | 'Platinum 12M';

export interface MemberFormValues {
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
}

export interface MemberLike {
  id: number;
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
}

function getTodayDateString(): string {
  const today = new Date();
  const offsetMs = today.getTimezoneOffset() * 60_000;
  return new Date(today.getTime() - offsetMs).toISOString().slice(0, 10);
}

export function createEmptyForm(nextCode: string): MemberFormValues {
  return {
    memberCode: nextCode,
    firstName: '',
    lastName: '',
    phone: '',
    gender: 'Female',
    birthDate: '',
    branch: 'Asoke',
    membership: 'Gold 12M',
    startDate: getTodayDateString(),
    notes: '',
    avatarUrl: '',
  };
}

export function createMemberFormValues(member: MemberLike): MemberFormValues {
  return {
    memberCode: member.memberCode,
    firstName: member.firstName,
    lastName: member.lastName,
    phone: member.phone,
    gender: member.gender,
    birthDate: member.birthDate,
    branch: member.branch,
    membership: member.membership,
    startDate: member.startDate,
    notes: member.notes,
    avatarUrl: member.avatarUrl,
  };
}

export function replaceMemberInList<T extends MemberLike>(members: T[], memberId: number, updatedMember: T): T[] {
  return members.map((member) => (member.id === memberId ? updatedMember : member));
}
