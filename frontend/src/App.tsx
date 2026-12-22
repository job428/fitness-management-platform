import { Fragment, useEffect, useMemo, useRef, useState, type ChangeEvent, type ReactNode } from 'react';

import { Link, Navigate, NavLink, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { PackagesPage } from './PackagesPage';
import { MembershipAssignmentPage } from './MembershipAssignmentPage';
import { CheckInPage } from './CheckInPage';
import CheckInKioskPage from './CheckInKioskPage';
import ZktSimplePage from './ZktSimplePage';
import FingerprintEnrollmentPage from './FingerprintEnrollmentPage';
import MemberQrPage from './MemberQrPage';
import LineRegisterPage from './LineRegisterPage';
import LineCheckInPage from './LineCheckInPage';
import LinePaymentReviewPage from './LinePaymentReviewPage';
import SettingsPage from './SettingsPage';
import ReportsPage from './ReportsPage';
import LoginPage from './LoginPage';
import AdminsPage from './AdminsPage';
import { AuthProvider, useAuth } from './auth';
import { clearAuthToken, getAuthToken } from './api';
import { playNotificationChime, unlockNotificationSound } from './notification-sound';
import { fingerprintDeviceRequest } from './fingerprintDevice';

type MemberStatus = 'Active' | 'Paused' | 'Expired' | 'Deleted';

type MemberGender = 'Male' | 'Female' | 'Other';

type DialogMode = 'add' | 'edit' | 'detail' | null;

type Member = {
  id: number;

  memberCode: string;

  firstName: string;

  lastName: string;

  phone: string;

  gender: MemberGender;

  birthDate: string;

  branch: string;

  membership: string;

  startDate: string;

  notes: string;

  avatarUrl: string;

  status: MemberStatus;

  lastCheckIn: string;

  packageName?: string | null;

  expiredAt: string;

  isDeleted?: boolean;

  fullName?: string;

  createdAt?: string;

  updatedAt?: string;
};

type MemberFormValues = {
  memberCode: string;

  firstName: string;

  lastName: string;

  phone: string;

  gender: MemberGender;

  birthDate: string;

  branch: string;

  membership: string;

  startDate: string;

  notes: string;

  avatarUrl: string;
};

type MemberFormErrors = Partial<Record<keyof MemberFormValues, string>>;

type MemberSaveResult =
  | { success: true; createdMemberId?: number }
  | { success: false; message: string; fieldErrors?: MemberFormErrors };

type FingerprintCaptureSample = {
  provider: string;
  capturedAt: string;
  quality: number | null;
  templateSize: number;
  templateType: string;
  templateData: string;
  imageDataUrl: string;
  imagePath: string;
};

function formatCaptureDateTime(value: string): string {
  if (!value) return '-';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat('th-TH', { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}

function ScanProgressDot({ active }: { active: boolean }) {
  return (
    <span
      className={`h-3 w-3 rounded-full transition ${active ? 'bg-cyan-400 shadow-[0_0_0_4px_rgba(34,211,238,0.18)]' : 'bg-white/15'}`}
    />
  );
}

class ApiRequestError extends Error {
  status: number;

  code: string;

  fieldErrors: Array<{ field: string; reason: string }>;

  constructor(
    status: number,
    code: string,
    message: string,
    fieldErrors: Array<{ field: string; reason: string }> = [],
  ) {
    super(message);

    this.status = status;

    this.code = code;

    this.fieldErrors = fieldErrors;
  }
}

const apiBaseUrl = (import.meta.env.VITE_API_BASE_URL ?? '/api/v1').replace(/\/$/, '');

async function apiRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((init?.headers as Record<string, string> | undefined) ?? {}),
  };
  const token = getAuthToken();
  if (token) headers.Authorization = `Bearer ${token}`;

  const response = await fetch(`${apiBaseUrl}${path}`, {
    ...init,
    headers,
  });

  const payload = await response.json().catch(() => null);

  if (response.status === 401) {
    clearAuthToken();
    if (!window.location.pathname.startsWith('/login')) {
      window.location.assign('/login');
    }
  }

  if (!response.ok) {
    const error = payload?.error;

    if (error) {
      throw new ApiRequestError(
        response.status,
        error.code ?? 'REQUEST_ERROR',
        error.message ?? 'Request failed',
        error.details ?? [],
      );
    }

    throw new ApiRequestError(
      response.status,
      'REQUEST_ERROR',
      `Request failed with status ${response.status}`,
    );
  }

  return payload as T;
}

function mapApiErrorsToFormErrors(
  details: Array<{ field: string; reason: string }>,
): MemberFormErrors {
  return details.reduce((acc, error) => {
    if (error.field in acc || error.field in ({} as MemberFormValues)) {
      acc[error.field as keyof MemberFormValues] = error.reason;
    }

    return acc;
  }, {} as MemberFormErrors);
}

type MemberListResponse = {
  data: Member[];

  meta: { page: number; limit: number; total: number; totalPages: number };
};

type MemberCreateResponse = {
  data: Member;
};

async function fetchMembersFromApi(): Promise<Member[]> {
  const response = await apiRequest<MemberListResponse>(
    `/members?page=1&limit=100&sortBy=createdAt&sortOrder=desc&_=${Date.now()}`,
  );

  return response.data;
}

async function createMemberOnApi(values: MemberFormValues): Promise<Member> {
  const payload = {
    firstName: values.firstName,
    lastName: values.lastName,
    phone: values.phone,
    gender: values.gender,
    birthDate: values.birthDate,
    branch: values.branch,
    membership: values.membership,
    startDate: values.startDate,
    notes: values.notes,
    avatarUrl: values.avatarUrl,
  };

  const response = await apiRequest<MemberCreateResponse>('/members', {
    method: 'POST',
    body: JSON.stringify(payload),
  });

  return response.data;
}

async function enrollFingerprintOnApi(
  memberId: number,
  fingerName: string,
  capture: FingerprintCaptureSample,
) {
  const { imageDataUrl: _imageDataUrl, ...capturePayload } = capture;
  const response = await apiRequest<{
    data: {
      id: number;
      memberId: string;
      memberCode: string;
      memberName: string;
      fingerName: string;
    };
  }>('/fingerprints/enrollments', {
    method: 'POST',
    body: JSON.stringify({
      memberId: String(memberId),
      fingerName,
      capture: capturePayload,
    }),
    signal: AbortSignal.timeout(60_000),
  });

  return response.data;
}

async function captureFingerprintSample(
  timeoutMs = 45000,
  enrollCount = 1,
): Promise<FingerprintCaptureSample> {
  const response = await fingerprintDeviceRequest<{ data: FingerprintCaptureSample }>(
    '/fingerprints/device/capture',
    {
      method: 'POST',
      body: JSON.stringify({ timeoutMs, enrollCount }),
    },
  );

  return response.data;
}

function playTone(kind: 'success' | 'error') {
  try {
    const AudioContextCtor =
      window.AudioContext ??
      (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioContextCtor) return;
    const audioContext = new AudioContextCtor();
    const oscillator = audioContext.createOscillator();
    const gainNode = audioContext.createGain();
    oscillator.type = 'sine';
    oscillator.frequency.value = kind === 'success' ? 880 : 220;
    gainNode.gain.value = 0.03;
    oscillator.connect(gainNode);
    gainNode.connect(audioContext.destination);
    oscillator.start();
    oscillator.stop(audioContext.currentTime + 0.18);
    oscillator.onended = () => {
      void audioContext.close();
    };
  } catch {
    // Silent fallback.
  }
}

async function updateMemberOnApi(id: number, values: MemberFormValues): Promise<Member> {
  const payload = {
    firstName: values.firstName,

    lastName: values.lastName,

    phone: values.phone,

    gender: values.gender,

    birthDate: values.birthDate,

    branch: values.branch,

    membership: values.membership,

    startDate: values.startDate,

    notes: values.notes,

    avatarUrl: values.avatarUrl,
  };

  const response = await apiRequest<MemberCreateResponse>(`/members/${id}`, {
    method: 'PUT',

    body: JSON.stringify(payload),
  });

  return response.data;
}

type ToastTone = 'success' | 'warning' | 'danger' | 'info';

type ToastItem = {
  id: string;

  title: string;

  description: string;

  tone: ToastTone;
};

const menuItems = [
  { to: '/', label: 'Dashboard' },

  { to: '/members', label: 'สมาชิก' },

  { to: '/packages', label: 'แพ็กเกจสมาชิก' },
  { to: '/assign-membership', label: 'มอบแพ็กเกจ' },

  { to: '/checkin', label: 'เช็กอิน' },
  { to: '/member-qr', label: 'QR เข้าใช้ฟิตเนส' },

  { to: '/reports', label: 'รายงาน' },

  { to: '/settings', label: 'ตั้งค่า' },
  { to: '/admins', label: 'แอดมิน' },
] as const;

const statusOptions: Array<'All' | MemberStatus> = ['All', 'Active', 'Paused', 'Expired'];

const branchOptions = ['Asoke', 'Rama 9', 'Thonglor', 'Sukhumvit'];

const packageOptions = ['Starter 3M', 'Silver 6M', 'Gold 12M', 'Platinum 12M'];

const genderOptions: MemberGender[] = ['Male', 'Female', 'Other'];

const fingerprintFingerOptions = [
  'Right Thumb',
  'Right Index',
  'Left Thumb',
  'Left Index',
] as const;

const mockMembers: Member[] = [
  {
    id: 1,
    memberCode: 'MBR-2026-0001',
    firstName: 'Aom',
    lastName: 'Phattaraporn',
    phone: '081-234-1001',
    gender: 'Female',
    birthDate: '1996-04-10',
    branch: 'Asoke',
    membership: 'Gold 12M',
    startDate: '2026-01-14',
    notes: 'ชอบคลาสโยคะตอนเย็น',
    avatarUrl: '',
    status: 'Active',
    lastCheckIn: 'Today 08:12',
    expiredAt: '2026-09-18',
  },

  {
    id: 2,
    memberCode: 'MBR-2026-0002',
    firstName: 'Bank',
    lastName: 'Jirapat',
    phone: '081-234-1002',
    gender: 'Male',
    birthDate: '1992-09-02',
    branch: 'Rama 9',
    membership: 'Silver 6M',
    startDate: '2026-02-02',
    notes: 'ขอแจ้งเตือนก่อนหมดอายุ 7 วัน',
    avatarUrl: '',
    status: 'Paused',
    lastCheckIn: '2 days ago',
    expiredAt: '2026-11-02',
  },

  {
    id: 3,
    memberCode: 'MBR-2026-0003',
    firstName: 'Chompoo',
    lastName: 'Siri',
    phone: '081-234-1003',
    gender: 'Female',
    birthDate: '1994-12-14',
    branch: 'Thonglor',
    membership: 'Platinum 12M',
    startDate: '2026-01-05',
    notes: '',
    avatarUrl: '',
    status: 'Active',
    lastCheckIn: 'Today 07:45',
    expiredAt: '2027-01-04',
  },

  {
    id: 4,
    memberCode: 'MBR-2026-0004',
    firstName: 'Dome',
    lastName: 'Krit',
    phone: '081-234-1004',
    gender: 'Male',
    birthDate: '1989-07-19',
    branch: 'Sukhumvit',
    membership: 'Starter 3M',
    startDate: '2025-09-01',
    notes: 'ต่ออายุปลายเดือน',
    avatarUrl: '',
    status: 'Expired',
    lastCheckIn: '11 days ago',
    expiredAt: '2025-12-01',
  },

  {
    id: 5,
    memberCode: 'MBR-2026-0005',
    firstName: 'Earn',
    lastName: 'Nattida',
    phone: '081-234-1005',
    gender: 'Female',
    birthDate: '1998-03-22',
    branch: 'Asoke',
    membership: 'Gold 12M',
    startDate: '2026-02-18',
    notes: '',
    avatarUrl: '',
    status: 'Active',
    lastCheckIn: 'Yesterday 18:21',
    expiredAt: '2026-08-11',
  },

  {
    id: 6,
    memberCode: 'MBR-2026-0006',
    firstName: 'Film',
    lastName: 'Piyawat',
    phone: '081-234-1006',
    gender: 'Male',
    birthDate: '1991-05-05',
    branch: 'Rama 9',
    membership: 'Silver 6M',
    startDate: '2026-01-11',
    notes: '',
    avatarUrl: '',
    status: 'Active',
    lastCheckIn: 'Today 06:55',
    expiredAt: '2026-10-19',
  },

  {
    id: 7,
    memberCode: 'MBR-2026-0007',
    firstName: 'Gift',
    lastName: 'Prapa',
    phone: '081-234-1007',
    gender: 'Female',
    birthDate: '1997-11-09',
    branch: 'Thonglor',
    membership: 'Platinum 12M',
    startDate: '2026-01-28',
    notes: 'ต้องการที่จอดรถ',
    avatarUrl: '',
    status: 'Paused',
    lastCheckIn: '5 days ago',
    expiredAt: '2026-12-08',
  },

  {
    id: 8,
    memberCode: 'MBR-2026-0008',
    firstName: 'Hwan',
    lastName: 'Napat',
    phone: '081-234-1008',
    gender: 'Male',
    birthDate: '1993-01-29',
    branch: 'Sukhumvit',
    membership: 'Starter 3M',
    startDate: '2026-03-01',
    notes: '',
    avatarUrl: '',
    status: 'Active',
    lastCheckIn: 'Today 09:05',
    expiredAt: '2026-08-25',
  },

  {
    id: 9,
    memberCode: 'MBR-2026-0009',
    firstName: 'Ice',
    lastName: 'Kanyaphat',
    phone: '081-234-1009',
    gender: 'Female',
    birthDate: '1995-08-17',
    branch: 'Asoke',
    membership: 'Gold 12M',
    startDate: '2025-11-30',
    notes: '',
    avatarUrl: '',
    status: 'Expired',
    lastCheckIn: '14 days ago',
    expiredAt: '2025-11-30',
  },

  {
    id: 10,
    memberCode: 'MBR-2026-0010',
    firstName: 'Jay',
    lastName: 'Saran',
    phone: '081-234-1010',
    gender: 'Male',
    birthDate: '1990-06-12',
    branch: 'Rama 9',
    membership: 'Silver 6M',
    startDate: '2026-01-20',
    notes: '',
    avatarUrl: '',
    status: 'Active',
    lastCheckIn: 'Today 10:16',
    expiredAt: '2026-12-24',
  },

  {
    id: 11,
    memberCode: 'MBR-2026-0011',
    firstName: 'Kaimook',
    lastName: 'Pim',
    phone: '081-234-1011',
    gender: 'Female',
    birthDate: '1999-10-30',
    branch: 'Thonglor',
    membership: 'Platinum 12M',
    startDate: '2026-02-06',
    notes: 'สมาชิกสายเวท',
    avatarUrl: '',
    status: 'Active',
    lastCheckIn: 'Today 08:50',
    expiredAt: '2027-02-14',
  },

  {
    id: 12,
    memberCode: 'MBR-2026-0012',
    firstName: 'Lina',
    lastName: 'Nicha',
    phone: '081-234-1012',
    gender: 'Female',
    birthDate: '1994-04-18',
    branch: 'Sukhumvit',
    membership: 'Starter 3M',
    startDate: '2026-01-09',
    notes: '',
    avatarUrl: '',
    status: 'Paused',
    lastCheckIn: '3 days ago',
    expiredAt: '2026-09-09',
  },

  {
    id: 13,
    memberCode: 'MBR-2026-0013',
    firstName: 'Mew',
    lastName: 'Waraporn',
    phone: '081-234-1013',
    gender: 'Female',
    birthDate: '1996-02-03',
    branch: 'Asoke',
    membership: 'Gold 12M',
    startDate: '2026-03-05',
    notes: '',
    avatarUrl: '',
    status: 'Active',
    lastCheckIn: 'Yesterday 19:32',
    expiredAt: '2026-07-30',
  },

  {
    id: 14,
    memberCode: 'MBR-2026-0014',
    firstName: 'Non',
    lastName: 'Thanakorn',
    phone: '081-234-1014',
    gender: 'Male',
    birthDate: '1988-11-11',
    branch: 'Rama 9',
    membership: 'Silver 6M',
    startDate: '2025-12-18',
    notes: '',
    avatarUrl: '',
    status: 'Expired',
    lastCheckIn: '18 days ago',
    expiredAt: '2025-12-18',
  },

  {
    id: 15,
    memberCode: 'MBR-2026-0015',
    firstName: 'Om',
    lastName: 'Suparat',
    phone: '081-234-1015',
    gender: 'Male',
    birthDate: '1993-09-01',
    branch: 'Thonglor',
    membership: 'Platinum 12M',
    startDate: '2026-03-10',
    notes: '',
    avatarUrl: '',
    status: 'Active',
    lastCheckIn: 'Today 11:21',
    expiredAt: '2027-03-10',
  },

  {
    id: 16,
    memberCode: 'MBR-2026-0016',
    firstName: 'Ploy',
    lastName: 'Rattana',
    phone: '081-234-1016',
    gender: 'Female',
    birthDate: '1997-06-24',
    branch: 'Sukhumvit',
    membership: 'Starter 3M',
    startDate: '2026-02-02',
    notes: '',
    avatarUrl: '',
    status: 'Active',
    lastCheckIn: 'Today 07:18',
    expiredAt: '2026-09-28',
  },

  {
    id: 17,
    memberCode: 'MBR-2026-0017',
    firstName: 'Q',
    lastName: 'Nattawat',
    phone: '081-234-1017',
    gender: 'Male',
    birthDate: '1991-12-08',
    branch: 'Asoke',
    membership: 'Gold 12M',
    startDate: '2026-01-25',
    notes: '',
    avatarUrl: '',
    status: 'Paused',
    lastCheckIn: '4 days ago',
    expiredAt: '2026-11-11',
  },

  {
    id: 18,
    memberCode: 'MBR-2026-0018',
    firstName: 'Rinny',
    lastName: 'Ploen',
    phone: '081-234-1018',
    gender: 'Female',
    birthDate: '1998-08-08',
    branch: 'Rama 9',
    membership: 'Silver 6M',
    startDate: '2026-01-18',
    notes: '',
    avatarUrl: '',
    status: 'Active',
    lastCheckIn: 'Today 09:41',
    expiredAt: '2026-10-03',
  },

  {
    id: 19,
    memberCode: 'MBR-2026-0019',
    firstName: 'Sunny',
    lastName: 'Chatchai',
    phone: '081-234-1019',
    gender: 'Male',
    birthDate: '1987-02-21',
    branch: 'Thonglor',
    membership: 'Platinum 12M',
    startDate: '2025-10-16',
    notes: '',
    avatarUrl: '',
    status: 'Expired',
    lastCheckIn: '21 days ago',
    expiredAt: '2025-10-16',
  },

  {
    id: 20,
    memberCode: 'MBR-2026-0020',
    firstName: 'Tay',
    lastName: 'Tawan',
    phone: '081-234-1020',
    gender: 'Male',
    birthDate: '1994-03-03',
    branch: 'Sukhumvit',
    membership: 'Starter 3M',
    startDate: '2026-02-11',
    notes: '',
    avatarUrl: '',
    status: 'Active',
    lastCheckIn: 'Today 06:42',
    expiredAt: '2026-08-31',
  },

  {
    id: 21,
    memberCode: 'MBR-2026-0021',
    firstName: 'Upa',
    lastName: 'Pichaya',
    phone: '081-234-1021',
    gender: 'Female',
    birthDate: '1996-12-16',
    branch: 'Asoke',
    membership: 'Gold 12M',
    startDate: '2026-03-18',
    notes: '',
    avatarUrl: '',
    status: 'Active',
    lastCheckIn: 'Yesterday 17:05',
    expiredAt: '2026-12-31',
  },

  {
    id: 22,
    memberCode: 'MBR-2026-0022',
    firstName: 'View',
    lastName: 'Risa',
    phone: '081-234-1022',
    gender: 'Female',
    birthDate: '1992-07-27',
    branch: 'Rama 9',
    membership: 'Silver 6M',
    startDate: '2026-01-02',
    notes: '',
    avatarUrl: '',
    status: 'Paused',
    lastCheckIn: '6 days ago',
    expiredAt: '2026-11-22',
  },

  {
    id: 23,
    memberCode: 'MBR-2026-0023',
    firstName: 'Win',
    lastName: 'Methee',
    phone: '081-234-1023',
    gender: 'Male',
    birthDate: '1990-04-09',
    branch: 'Thonglor',
    membership: 'Platinum 12M',
    startDate: '2026-04-01',
    notes: '',
    avatarUrl: '',
    status: 'Active',
    lastCheckIn: 'Today 10:06',
    expiredAt: '2027-04-01',
  },

  {
    id: 24,
    memberCode: 'MBR-2026-0024',
    firstName: 'Yui',
    lastName: 'Arisa',
    phone: '081-234-1024',
    gender: 'Female',
    birthDate: '1998-11-04',
    branch: 'Sukhumvit',
    membership: 'Starter 3M',
    startDate: '2025-12-27',
    notes: '',
    avatarUrl: '',
    status: 'Expired',
    lastCheckIn: '9 days ago',
    expiredAt: '2025-12-27',
  },
];

function formatFullName(member: Pick<Member, 'firstName' | 'lastName'>) {
  return `${member.firstName} ${member.lastName}`.trim();
}

function generateMemberCode(nextId: number) {
  return `MBR-2026-${String(nextId).padStart(4, '0')}`;
}

function getTodayDateString(): string {
  const today = new Date();
  const offsetMs = today.getTimezoneOffset() * 60_000;
  return new Date(today.getTime() - offsetMs).toISOString().slice(0, 10);
}

function createEmptyForm(nextCode: string): MemberFormValues {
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

function createMemberFormValues(member: Member): MemberFormValues {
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

function replaceMemberInList(members: Member[], memberId: number, updatedMember: Member): Member[] {
  return members.map((member) => (member.id === memberId ? updatedMember : member));
}

function validateMemberForm(values: MemberFormValues) {
  const errors: MemberFormErrors = {};

  if (!values.firstName.trim()) errors.firstName = 'กรุณากรอกชื่อ';

  if (!values.lastName.trim()) errors.lastName = 'กรุณากรอกนามสกุล';

  if (values.phone.trim() && !/^0\d{8,9}$/.test(values.phone.replace(/[-\s]/g, '')))
    errors.phone = 'รูปแบบเบอร์โทรไม่ถูกต้อง';

  if (!values.startDate) errors.startDate = 'กรุณาเลือกวันที่เริ่มสมาชิก';

  if (!values.branch) errors.branch = 'กรุณาเลือกสาขา';

  if (!values.membership) errors.membership = 'กรุณาเลือกแพ็กเกจสมาชิก';

  if (!values.gender) errors.gender = 'กรุณาเลือกเพศ';

  return errors;
}

function AppLayout({ children }: { children: ReactNode }) {
  const location = useLocation();
  const navigate = useNavigate();
  const { admin, logout } = useAuth();
  const [navOpen, setNavOpen] = useState(false);
  const [pendingApprovalCount, setPendingApprovalCount] = useState(0);

  useEffect(() => {
    setNavOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    let cancelled = false;

    const refreshPendingCount = () => {
      void fetch(`${apiBaseUrl}/line-registration?status=Pending`, {
        cache: 'no-store',
        headers: { ...(getAuthToken() ? { Authorization: `Bearer ${getAuthToken()}` } : {}) },
      })
        .then((response) => response.json())
        .then((payload) => {
          if (!cancelled) setPendingApprovalCount(Array.isArray(payload.data) ? payload.data.length : 0);
        })
        .catch(() => {
          if (!cancelled) setPendingApprovalCount(0);
        });
    };

    refreshPendingCount();

    const token = getAuthToken();
    let source: EventSource | null = null;
    try {
      source = new EventSource(
        `${apiBaseUrl}/line-registration/stream${token ? `?access_token=${encodeURIComponent(token)}` : ''}`,
      );
      source.addEventListener('registration', () => refreshPendingCount());
      source.addEventListener('approved', () => refreshPendingCount());
      source.addEventListener('rejected', () => refreshPendingCount());
      source.addEventListener('removed', () => refreshPendingCount());
    } catch {
      source = null;
    }

    const timer = window.setInterval(refreshPendingCount, 30000);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
      source?.close();
    };
  }, [location.pathname, admin?.id]);

  const handleLogout = async () => {
    await logout();
    navigate('/login', { replace: true });
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <div className="flex min-h-screen">
        {navOpen ? (
          <button
            type="button"
            aria-label="ปิดเมนู"
            onClick={() => setNavOpen(false)}
            className="fixed inset-0 z-30 bg-black/60 backdrop-blur-sm lg:hidden"
          />
        ) : null}

        <aside
          className={[
            navOpen ? 'flex' : 'hidden',
            'fixed inset-y-0 left-0 z-40 w-72 flex-col overflow-y-auto border-r border-white/10 bg-slate-950 px-5 py-6 shadow-2xl shadow-black/70',
            'lg:static lg:z-auto lg:flex lg:shadow-none',
          ].join(' ')}
        >
          <button
            type="button"
            onClick={() => setNavOpen(false)}
            className="mb-4 self-end rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs text-slate-300 lg:hidden"
          >
            ปิด ✕
          </button>
          <div className="rounded-3xl border border-cyan-400/20 bg-gradient-to-br from-cyan-500/15 to-slate-900 p-5 shadow-lg shadow-cyan-950/20">
            <p className="text-xs uppercase tracking-[0.35em] text-cyan-300">Fitness Platform</p>

            <h1 className="mt-3 text-2xl font-semibold">Management Hub</h1>

            <p className="mt-2 text-sm leading-6 text-slate-300">
              โครงสร้าง UI สำหรับบริหารฟิตเนสแบบพร้อมขยายในอนาคต
            </p>
          </div>

          <nav className="mt-6 space-y-2">
            {menuItems.map((item) => (
              <Fragment key={item.to}>
                <NavLink
                  to={item.to}

                  end={item.to === '/'}

                  className={({ isActive }) =>
                    [
                      'flex items-center justify-between rounded-2xl px-4 py-3 text-sm font-medium transition',

                      isActive
                        ? 'bg-cyan-400/15 text-cyan-200 ring-1 ring-inset ring-cyan-400/20'
                        : 'text-slate-300 hover:bg-white/5 hover:text-white',
                    ].join(' ')
                  }
                >
                  <span className="flex items-center gap-2">
                    <span>{item.label}</span>
                    {item.to === '/members' && pendingApprovalCount > 0 ? (
                      <span className="inline-flex min-w-5 items-center justify-center rounded-full bg-rose-500 px-1.5 py-0.5 text-[11px] font-semibold leading-none text-white">
                        {pendingApprovalCount > 99 ? '99+' : pendingApprovalCount}
                      </span>
                    ) : null}
                  </span>

                  <span className="text-xs text-slate-500">›</span>
                </NavLink>

                {item.to === '/checkin' && (
                  <a
                    href="/customer-checkin"
                    target="_blank"
                    rel="noreferrer"
                    className="flex items-center justify-between rounded-2xl border border-cyan-400/25 bg-cyan-400/[0.08] px-4 py-3 text-sm font-medium text-cyan-100 transition hover:bg-cyan-400/15"
                  >
                    <span>หน้าจอเช็กอินลูกค้า</span>
                    <span className="text-xs text-cyan-300/70">เปิด ↗</span>
                  </a>
                )}
              </Fragment>
            ))}
          </nav>

          <div className="mt-auto rounded-3xl border border-white/10 bg-white/5 p-4 text-sm text-slate-300">
            <p className="font-medium text-white">สถานะระบบ</p>

            <p className="mt-1 leading-6">
              UI Framework พร้อมต่อยอด API, Database และ Business Logic
            </p>
          </div>
        </aside>

        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-10 border-b border-white/10 bg-slate-950/90 backdrop-blur">
            <div className="flex items-center gap-3 px-4 py-3 sm:gap-4 sm:px-5 sm:py-4 lg:px-8">
              <div className="flex min-w-0 items-center gap-3 lg:hidden">
                <button
                  type="button"
                  aria-label="เปิดเมนู"
                  onClick={() => setNavOpen(true)}
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-white/10 bg-white/5 text-lg text-slate-100 transition hover:bg-white/10"
                >
                  ☰
                </button>
                <div className="min-w-0">
                  <p className="hidden text-xs uppercase tracking-[0.3em] text-cyan-300 sm:block">
                    Fitness Platform
                  </p>

                  <p className="truncate text-sm font-semibold text-white">Management Hub</p>
                </div>
              </div>

              <div className="hidden max-w-xl flex-1 lg:block">
                <label className="relative block">
                  <span className="sr-only">Search</span>

                  <input
                    type="search"

                    placeholder="ค้นหา สมาชิก / แพ็กเกจ / เช็กอิน..."

                    className="w-full rounded-2xl border border-white/10 bg-white/5 px-4 py-3 pl-11 text-sm text-white placeholder:text-slate-500 outline-none transition focus:border-cyan-400/40 focus:bg-white/8"
                  />

                  <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-slate-500">
                    ⌕
                  </span>
                </label>
              </div>

              <div className="ml-auto flex shrink-0 items-center gap-2 sm:gap-3">
                <div className="flex items-center gap-3 rounded-2xl border border-white/10 bg-white/5 px-3 py-2">
                  <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-cyan-400/15 text-cyan-200">
                    {(admin?.displayName || admin?.username || 'A').slice(0, 1).toUpperCase()}
                  </div>

                  <div className="hidden sm:block">
                    <p className="text-sm font-medium text-white">{admin?.displayName || admin?.username || 'Admin'}</p>

                    <p className="text-xs text-slate-400">{admin?.role || 'admin'}</p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => void handleLogout()}
                  className="rounded-2xl border border-rose-400/30 bg-rose-400/10 px-3 py-2 text-xs text-rose-200 transition hover:bg-rose-400/20 sm:px-4 sm:text-sm"
                >
                  ออกจากระบบ
                </button>
              </div>
            </div>
          </header>

          <main className="flex-1 px-5 py-6 lg:px-8 lg:py-8">{children}</main>
        </div>
      </div>
    </div>
  );
}

function PageShell({
  title,

  description,

  children,

  actions,
}: {
  title: string;

  description: string;

  children?: ReactNode;

  actions?: ReactNode;
}) {
  return (
    <section className="space-y-6">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="text-sm uppercase tracking-[0.3em] text-cyan-300">Dashboard Workspace</p>

          <h2 className="mt-2 text-3xl font-semibold tracking-tight text-white">{title}</h2>

          <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-400">{description}</p>
        </div>

        {actions ?? null}
      </div>

      {children}
    </section>
  );
}

function DashboardPage() {
  const stats = [
    { label: 'สมาชิกทั้งหมด', value: '1,284', meta: '+12 วันนี้' },

    { label: 'แพ็กเกจใช้งานอยู่', value: '326', meta: 'ใกล้หมดอายุ 28' },

    { label: 'เช็กอินวันนี้', value: '94', meta: 'สูงกว่าวันก่อน 8%' },

    { label: 'แจ้งเตือนรอส่ง', value: '17', meta: 'ผ่าน LINE / ระบบ' },
  ];

  return (
    <PageShell
      title="Dashboard"

      description="ภาพรวมการใช้งานระบบสำหรับร้านฟิตเนส พร้อมพื้นที่สำหรับสรุปข้อมูลสำคัญในอนาคต"
    >
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {stats.map((stat) => (
          <article
            key={stat.label}
            className="rounded-3xl border border-white/10 bg-white/5 p-5 shadow-lg shadow-black/10"
          >
            <p className="text-sm text-slate-400">{stat.label}</p>

            <p className="mt-3 text-3xl font-semibold text-white">{stat.value}</p>

            <p className="mt-2 text-sm text-cyan-300">{stat.meta}</p>
          </article>
        ))}
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        <article className="xl:col-span-2 rounded-3xl border border-white/10 bg-gradient-to-br from-slate-900 to-slate-950 p-5">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-sm text-slate-400">กิจกรรมล่าสุด</p>

              <h3 className="mt-1 text-xl font-semibold text-white">Activity Timeline</h3>
            </div>

            <span className="rounded-full border border-cyan-400/20 bg-cyan-400/10 px-3 py-1 text-xs text-cyan-200">
              Placeholder
            </span>
          </div>

          <div className="mt-5 space-y-3">
            {[
              'สมาชิกใหม่ลงทะเบียน 4 คน',
              'เช็กอินช่วงเช้า 38 ครั้ง',
              'มีแพ็กเกจใกล้หมดอายุ 11 ราย',
            ].map((item) => (
              <div
                key={item}
                className="rounded-2xl border border-white/10 bg-white/5 px-4 py-3 text-sm text-slate-300"
              >
                {item}
              </div>
            ))}
          </div>
        </article>

        <article className="rounded-3xl border border-white/10 bg-white/5 p-5">
          <p className="text-sm text-slate-400">โฟลว์งาน</p>

          <h3 className="mt-1 text-xl font-semibold text-white">Quick Actions</h3>

          <div className="mt-5 space-y-3">
            {['ค้นหาสมาชิก', 'เปิดแพ็กเกจ', 'บันทึกเช็กอิน', 'ส่งแจ้งเตือน'].map((item) => (
              <div
                key={item}
                className="rounded-2xl border border-white/10 bg-slate-900/70 px-4 py-3 text-sm text-slate-300"
              >
                {item}
              </div>
            ))}
          </div>
        </article>
      </div>
    </PageShell>
  );
}

function PlaceholderPage({ title }: { title: string }) {
  return (
    <PageShell
      title={title}
      description="หน้านี้กำลังพัฒนา เตรียมไว้สำหรับต่อยอดฟีเจอร์จริงใน Sprint ถัดไป"
    >
      <div className="rounded-3xl border border-dashed border-white/15 bg-white/5 px-6 py-16 text-center">
        <p className="text-sm uppercase tracking-[0.3em] text-cyan-300">Coming Soon</p>

        <h3 className="mt-3 text-2xl font-semibold text-white">หน้านี้กำลังพัฒนา</h3>

        <p className="mx-auto mt-3 max-w-2xl text-sm leading-6 text-slate-400">
          โครงหน้าและ Navigation พร้อมแล้ว เหลือเพียงเชื่อมข้อมูลและตรรกะธุรกิจใน Sprint ถัดไป
        </p>
      </div>
    </PageShell>
  );
}

function Badge({
  children,
  tone = 'default',
}: {
  children: ReactNode;
  tone?: 'default' | 'success' | 'warning' | 'danger';
}) {
  const className =
    tone === 'success'
      ? 'border-emerald-400/20 bg-emerald-400/10 text-emerald-200'
      : tone === 'warning'
        ? 'border-amber-400/20 bg-amber-400/10 text-amber-200'
        : tone === 'danger'
          ? 'border-rose-400/20 bg-rose-400/10 text-rose-200'
          : 'border-white/10 bg-white/5 text-slate-200';

  return (
    <span className={`inline-flex rounded-full border px-3 py-1 text-xs font-medium ${className}`}>
      {children}
    </span>
  );
}

function TextField({ className = '', ...props }: React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      {...props}

      className={[
        'w-full rounded-2xl border border-white/10 bg-slate-900/80 px-4 py-3 text-sm text-white outline-none transition',

        'placeholder:text-slate-500 focus:border-cyan-400/40 focus:bg-slate-900',

        className,
      ].join(' ')}
    />
  );
}

function SelectField({ className = '', ...props }: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      {...props}

      className={[
        'w-full rounded-2xl border border-white/10 bg-slate-900/80 px-4 py-3 text-sm text-white outline-none transition',

        'focus:border-cyan-400/40 focus:bg-slate-900',

        className,
      ].join(' ')}
    />
  );
}

function TextAreaField({
  className = '',
  ...props
}: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <textarea
      {...props}

      className={[
        'w-full rounded-2xl border border-white/10 bg-slate-900/80 px-4 py-3 text-sm text-white outline-none transition',

        'placeholder:text-slate-500 focus:border-cyan-400/40 focus:bg-slate-900',

        className,
      ].join(' ')}
    />
  );
}

function ActionButton({
  children,

  variant = 'default',

  className = '',

  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'default' | 'primary' | 'ghost' | 'danger';
}) {
  const variantClass =
    variant === 'primary'
      ? 'bg-cyan-400 text-slate-950 hover:bg-cyan-300'
      : variant === 'danger'
        ? 'border border-rose-400/20 bg-rose-400/10 text-rose-200 hover:bg-rose-400/20'
        : variant === 'ghost'
          ? 'border border-white/10 bg-white/5 text-slate-200 hover:bg-white/10'
          : 'border border-white/10 bg-slate-900/70 text-slate-200 hover:bg-slate-900';

  return (
    <button
      {...props}

      className={[
        'rounded-2xl px-4 py-3 text-sm font-medium transition disabled:cursor-not-allowed disabled:opacity-50',

        variantClass,

        className,
      ].join(' ')}
    >
      {children}
    </button>
  );
}

function Modal({
  title,

  description,

  onClose,

  children,

  maxWidthClass = 'max-w-3xl',
}: {
  title: string;

  description: string;

  onClose: () => void;

  children: ReactNode;

  maxWidthClass?: string;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-950/70 px-4 py-6 backdrop-blur-sm sm:items-center sm:py-8">
      <div
        className={[
          'max-h-[calc(100vh-3rem)] w-full overflow-y-auto rounded-[1.75rem] border border-white/10 bg-slate-950 shadow-2xl shadow-black/40',
          maxWidthClass,
        ].join(' ')}
      >
        <div className="flex items-start justify-between gap-4 border-b border-white/10 px-5 py-5 sm:px-6">
          <div>
            <h3 className="text-xl font-semibold text-white">{title}</h3>

            <p className="mt-1 text-sm text-slate-400">{description}</p>
          </div>

          <button
            type="button"

            onClick={onClose}

            className="rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm text-slate-200 transition hover:bg-white/10"
          >
            ปิด
          </button>
        </div>

        <div className="p-5 sm:p-6">{children}</div>
      </div>
    </div>
  );
}

function ToastStack({
  toasts,
  onDismiss,
}: {
  toasts: ToastItem[];
  onDismiss: (id: string) => void;
}) {
  if (toasts.length === 0) return null;

  const toneClasses: Record<ToastTone, string> = {
    success: 'border-emerald-400/20 bg-emerald-400/10 text-emerald-100',

    warning: 'border-amber-400/20 bg-amber-400/10 text-amber-100',

    danger: 'border-rose-400/20 bg-rose-400/10 text-rose-100',

    info: 'border-cyan-400/20 bg-cyan-400/10 text-cyan-100',
  };

  return (
    <div className="fixed right-4 top-4 z-[60] flex w-[min(92vw,22rem)] flex-col gap-3">
      {toasts.map((toast) => (
        <div
          key={toast.id}
          className={`rounded-3xl border px-4 py-4 shadow-2xl shadow-black/30 backdrop-blur ${toneClasses[toast.tone]}`}
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-sm font-semibold">{toast.title}</p>

              <p className="mt-1 text-sm leading-6 opacity-90">{toast.description}</p>
            </div>

            <button
              type="button"
              onClick={() => onDismiss(toast.id)}
              className="rounded-xl px-2 py-1 text-xs font-medium opacity-80 hover:opacity-100"
            >
              ปิด
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}

function Pagination({
  currentPage,
  totalPages,
  onPageChange,
}: {
  currentPage: number;
  totalPages: number;
  onPageChange: (page: number) => void;
}) {
  const pages = useMemo(() => {
    const items: number[] = [];

    const start = Math.max(1, currentPage - 1);

    const end = Math.min(totalPages, currentPage + 1);

    for (let page = start; page <= end; page += 1) items.push(page);

    return items;
  }, [currentPage, totalPages]);

  return (
    <div className="flex flex-col gap-3 border-t border-white/10 px-6 py-4 sm:flex-row sm:items-center sm:justify-between">
      <p className="text-sm text-slate-400">
        Page {currentPage} of {totalPages}
      </p>

      <div className="flex flex-wrap gap-2">
        <ActionButton
          variant="ghost"
          onClick={() => onPageChange(Math.max(1, currentPage - 1))}
          disabled={currentPage === 1}
        >
          Previous
        </ActionButton>

        {pages.map((page) => (
          <ActionButton
            key={page}
            variant={page === currentPage ? 'primary' : 'ghost'}
            onClick={() => onPageChange(page)}
          >
            {page}
          </ActionButton>
        ))}

        <ActionButton
          variant="ghost"
          onClick={() => onPageChange(Math.min(totalPages, currentPage + 1))}
          disabled={currentPage === totalPages}
        >
          Next
        </ActionButton>
      </div>
    </div>
  );
}

function InfoCard({
  label,
  value,
  className = '',
}: {
  label: string;
  value: ReactNode;
  className?: string;
}) {
  return (
    <div className={['rounded-2xl border border-white/10 bg-white/5 p-4', className].join(' ')}>
      <p className="text-xs uppercase tracking-[0.3em] text-slate-500">{label}</p>

      <div className="mt-3 text-sm text-white">{value}</div>
    </div>
  );
}

function MemberAvatar({ src, name }: { src: string; name: string }) {
  const initials = name

    .split(' ')

    .map((part) => part[0])

    .filter(Boolean)

    .join('')

    .slice(0, 2)

    .toUpperCase();

  if (src) {
    return <img src={src} alt={name} className="h-full w-full object-cover" />;
  }

  return <span className="text-sm font-semibold text-cyan-200">{initials || 'M'}</span>;
}

async function compressImageToDataUrl(file: File, maxEdge = 720, maxBytes = 350_000): Promise<string> {
  const sourceUrl = URL.createObjectURL(file);
  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const element = new Image();
      element.onload = () => resolve(element);
      element.onerror = () => reject(new Error('อ่านไฟล์รูปไม่สำเร็จ'));
      element.src = sourceUrl;
    });

    let edge = maxEdge;
    let quality = 0.78;
    let best = '';
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const scale = Math.min(1, edge / Math.max(image.naturalWidth, image.naturalHeight, 1));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
      canvas.getContext('2d')?.drawImage(image, 0, 0, canvas.width, canvas.height);
      const dataUrl = canvas.toDataURL('image/jpeg', quality);
      best = dataUrl;
      if (dataUrl.length <= maxBytes) return dataUrl;
      if (quality > 0.45) quality = Math.max(0.45, quality - 0.08);
      else edge = Math.max(360, Math.round(edge * 0.82));
    }
    if (!best) throw new Error('ย่อรูปไม่สำเร็จ');
    return best;
  } finally {
    URL.revokeObjectURL(sourceUrl);
  }
}

function FilePicker({
  previewUrl,

  onChange,

  onRemove,
}: {
  previewUrl: string;

  onChange: (event: ChangeEvent<HTMLInputElement>) => void | Promise<void>;

  onRemove: () => void;
}) {
  const inputRef = useRef<HTMLInputElement | null>(null);

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-4 rounded-3xl border border-dashed border-white/15 bg-white/5 p-4">
        <div className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-white/10 bg-slate-900/80">
          {previewUrl ? (
            <img src={previewUrl} alt="Member preview" className="h-full w-full object-cover" />
          ) : (
            <span className="text-xs text-slate-500">Preview</span>
          )}
        </div>

        <div className="min-w-0 flex-1 space-y-2">
          <p className="text-sm font-medium text-white">อัปโหลดรูปสมาชิก</p>

          <p className="text-xs leading-5 text-slate-400">
            รองรับการ Preview เพื่อให้พนักงานตรวจสอบรูปก่อนใช้งานจริง
          </p>

          <div className="flex flex-wrap gap-2">
            <ActionButton type="button" variant="ghost" onClick={() => inputRef.current?.click()}>
              เลือกรูป
            </ActionButton>

            {previewUrl ? (
              <ActionButton type="button" variant="ghost" onClick={onRemove}>
                ลบรูป
              </ActionButton>
            ) : null}
          </div>
        </div>
      </div>

      <input ref={inputRef} type="file" accept="image/*" className="hidden" onChange={onChange} />
    </div>
  );
}

function MemberDialog({
  mode,

  member,

  nextMemberCode,

  onClose,

  onSave,
}: {
  mode: 'add' | 'edit';

  member?: Member | null;

  nextMemberCode: string;

  onClose: () => void;

  onSave: (values: MemberFormValues) => Promise<MemberSaveResult>;
}) {
  const [values, setValues] = useState<MemberFormValues>(() =>
    member
      ? {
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
        }
      : createEmptyForm(nextMemberCode),
  );

  const [errors, setErrors] = useState<MemberFormErrors>({});

  const [touched, setTouched] = useState<Record<keyof MemberFormValues, boolean>>({
    memberCode: false,
    firstName: false,
    lastName: false,
    phone: false,
    gender: false,
    birthDate: false,
    branch: false,
    membership: false,
    startDate: false,
    notes: false,
    avatarUrl: false,
  });

  const [submitError, setSubmitError] = useState<string | null>(null);

  const [isSubmitting, setIsSubmitting] = useState(false);

  const [savedMemberId, setSavedMemberId] = useState<number | null>(null);

  const [fingerName, setFingerName] = useState<string>(fingerprintFingerOptions[0]);

  const [isEnrolling, setIsEnrolling] = useState(false);

  const [enrollError, setEnrollError] = useState<string | null>(null);

  const [enrollStatus, setEnrollStatus] = useState<string | null>(null);

  const [fingerprintStep, setFingerprintStep] = useState<'form' | 'scan'>('form');

  const [requiredScanCount, setRequiredScanCount] = useState<number>(4);

  const [fingerprintSamples, setFingerprintSamples] = useState<FingerprintCaptureSample[]>([]);

  const [scanLoading, setScanLoading] = useState(false);
  const [liveProgressCount, setLiveProgressCount] = useState(0);

  const autoScanStartedRef = useRef<number | null>(null);

  const isFingerprintStep = mode === 'add' && savedMemberId != null;

  const latestFingerprintSample = fingerprintSamples.at(-1) ?? null;

  const displayedFingerprintCount = scanLoading ? liveProgressCount : fingerprintSamples.length;
  const scanProgress = Math.min(
    100,
    Math.round((displayedFingerprintCount / requiredScanCount) * 100),
  );

  const readyForEnrollment = fingerprintSamples.length >= requiredScanCount;
  const averageFingerprintQuality =
    fingerprintSamples.length === 0
      ? null
      : Math.round(
          fingerprintSamples.reduce((sum, sample) => sum + (sample.quality ?? 0), 0) /
            fingerprintSamples.length,
        );

  useEffect(() => {
    if (member) {
      setValues(createMemberFormValues(member));
    } else {
      setValues(createEmptyForm(nextMemberCode));
    }
    setErrors({});
    setSubmitError(null);
    setSavedMemberId(null);
    setFingerName(fingerprintFingerOptions[0]);
    setIsEnrolling(false);
    setEnrollError(null);
    setEnrollStatus(null);
    setFingerprintStep('form');
    setRequiredScanCount(4);
    setFingerprintSamples([]);
    setScanLoading(false);
    setLiveProgressCount(0);
    autoScanStartedRef.current = null;
  }, [member, mode]);

  const setField = <K extends keyof MemberFormValues>(
    field: K,
    fieldValue: MemberFormValues[K],
  ) => {
    setValues((current) => ({ ...current, [field]: fieldValue }));
    setTouched((current) => ({ ...current, [field]: true }));
  };

  const showError = (field: keyof MemberFormValues) => touched[field] && errors[field];

  const handleBackToMemberForm = () => {
    setFingerprintStep('form');
    setSavedMemberId(null);
    setIsEnrolling(false);
    setEnrollError(null);
    setEnrollStatus(null);
    setFingerprintSamples([]);
    setScanLoading(false);
    setLiveProgressCount(0);
    autoScanStartedRef.current = null;
  };

  useEffect(() => {
    if (
      mode !== 'add' ||
      fingerprintStep !== 'scan' ||
      savedMemberId == null ||
      autoScanStartedRef.current === savedMemberId
    ) {
      return;
    }

    autoScanStartedRef.current = savedMemberId;
    void handleCaptureFingerprint();
  }, [fingerprintStep, mode, savedMemberId]);

  useEffect(() => {
    if (!scanLoading) return;
    let alive = true;
    const pollProgress = async () => {
      try {
        const response = await fingerprintDeviceRequest<{ data: { completed: number } }>(
          '/fingerprints/device/progress',
        );
        if (alive) setLiveProgressCount(response.data.completed);
      } catch {
        // Capture request remains authoritative.
      }
    };
    void pollProgress();
    const timer = window.setInterval(() => void pollProgress(), 250);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [scanLoading]);

  const handleEnrollFingerprint = async (
    samples: FingerprintCaptureSample[] = fingerprintSamples,
  ) => {
    if (savedMemberId == null) return;

    const capture = samples.reduce<FingerprintCaptureSample | null>((best, sample) => {
      if (!best) return sample;
      const bestScore = best.quality ?? -1;
      const sampleScore = sample.quality ?? -1;
      return sampleScore > bestScore ? sample : best;
    }, null);

    if (!capture) {
      setEnrollError('ยังไม่มีตัวอย่างลายนิ้วมือให้บันทึก');
      return;
    }

    setIsEnrolling(true);
    setEnrollError(null);
    setEnrollStatus(null);

    try {
      const enrolled = await enrollFingerprintOnApi(savedMemberId, fingerName, capture);
      setFingerprintSamples([]);
      setFingerprintStep('form');
      setEnrollStatus(`ลงทะเบียน ${enrolled.memberName} ด้วย ${enrolled.fingerName} เรียบร้อยแล้ว`);
    } catch (error) {
      setEnrollError(
        error instanceof ApiRequestError ? error.message : 'ไม่สามารถลงทะเบียนลายนิ้วมือได้',
      );
    } finally {
      setIsEnrolling(false);
    }
  };

  const handleCaptureFingerprint = async () => {
    if (savedMemberId == null || scanLoading || isEnrolling) return;

    if (fingerprintSamples.length >= 1) {
      setEnrollStatus('เก็บครบแล้ว กำลังลงทะเบียนให้เลยค่ะ');
      await handleEnrollFingerprint(fingerprintSamples);
      return;
    }

    setScanLoading(true);
    setLiveProgressCount(0);
    setEnrollError(null);

    try {
      setEnrollStatus(
        `กำลังเปิดเครื่องสแกนและเก็บลายนิ้วมือ ${requiredScanCount} ครั้งต่อเนื่องค่ะ...`,
      );
      const sample = await captureFingerprintSample(90_000, requiredScanCount);
      setFingerprintSamples([sample]);
      playTone('success');
      setEnrollStatus(`ครบ ${requiredScanCount} ครั้งแล้ว กำลังบันทึกลงระบบ...`);
      await handleEnrollFingerprint([sample]);
    } catch (error) {
      setEnrollError(error instanceof Error ? error.message : 'ไม่สามารถจับภาพลายนิ้วมือได้');
    } finally {
      setScanLoading(false);
    }
  };

  const handleFinishFingerprintFlow = () => {
    onClose();
  };

  return (
    <form
      className="grid gap-5"

      onSubmit={async (event) => {
        event.preventDefault();

        const nextErrors = validateMemberForm(values);

        setErrors(nextErrors);

        setTouched((current) =>
          Object.keys(current).reduce(
            (acc, key) => {
              acc[key as keyof MemberFormValues] = true;

              return acc;
            },
            {} as Record<keyof MemberFormValues, boolean>,
          ),
        );

        if (Object.keys(nextErrors).length > 0) {
          return;
        }

        setIsSubmitting(true);

        setSubmitError(null);

        try {
          const result = await onSave(values);

          if (result.success) {
            if (mode === 'add' && result.createdMemberId != null) {
              setSavedMemberId(result.createdMemberId);
              setFingerprintStep('scan');
              setFingerprintSamples([]);
              setScanLoading(false);
              setEnrollError(null);
              setEnrollStatus('สมาชิกพร้อมแล้ว วางนิ้วเพื่อเริ่มสแกนได้เลย');
              return;
            }

            onClose();
            return;
          }

          if (result.fieldErrors) {
            setErrors((current) => ({ ...current, ...result.fieldErrors }));
          }

          setSubmitError(result.message);
        } finally {
          setIsSubmitting(false);
        }
      }}
    >
      <div className={isFingerprintStep ? 'hidden' : 'grid gap-5 xl:grid-cols-[260px_1fr]'}>
        <FilePicker
          previewUrl={values.avatarUrl}

          onChange={async (event) => {
            const file = event.target.files?.[0];
            if (!file) return;
            try {
              const preview = await compressImageToDataUrl(file);
              setValues((current) => ({ ...current, avatarUrl: preview }));
              setTouched((current) => ({ ...current, avatarUrl: true }));
            } catch (error) {
              setSubmitError(error instanceof Error ? error.message : 'อ่านไฟล์รูปไม่สำเร็จ');
            }
          }}

          onRemove={() => setValues((current) => ({ ...current, avatarUrl: '' }))}
        />

        <div className="grid gap-4 md:grid-cols-2">
          <div className="space-y-2 md:col-span-2">
            <span className="text-sm text-slate-300">รหัสสมาชิก</span>

            <TextField
              value={values.memberCode}
              readOnly
              className="cursor-not-allowed opacity-80"
            />

            <p className="text-xs text-slate-500">รหัสสำหรับแสดงผลก่อนบันทึก</p>
          </div>

          <label className="space-y-2">
            <span className="text-sm text-slate-300">ชื่อ</span>

            <TextField
              value={values.firstName}
              onChange={(event) => setField('firstName', event.target.value)}
              placeholder="ชื่อ"
            />

            {showError('firstName') ? (
              <p className="text-xs text-rose-300">{errors.firstName}</p>
            ) : null}
          </label>

          <label className="space-y-2">
            <span className="text-sm text-slate-300">นามสกุล</span>

            <TextField
              value={values.lastName}
              onChange={(event) => setField('lastName', event.target.value)}
              placeholder="นามสกุล"
            />

            {showError('lastName') ? (
              <p className="text-xs text-rose-300">{errors.lastName}</p>
            ) : null}
          </label>

          <label className="space-y-2">
            <span className="text-sm text-slate-300">
              เบอร์โทร <span className="text-slate-500">(ไม่บังคับ)</span>
            </span>

            <TextField
              value={values.phone}
              onChange={(event) => setField('phone', event.target.value)}
              placeholder="0812345678"
            />

            {showError('phone') ? <p className="text-xs text-rose-300">{errors.phone}</p> : null}
          </label>

          <label className="space-y-2">
            <span className="text-sm text-slate-300">เพศ</span>

            <SelectField
              value={values.gender}
              onChange={(event) => setField('gender', event.target.value as MemberGender)}
            >
              {genderOptions.map((option) => (
                <option key={option} value={option}>
                  {option === 'Male' ? 'ชาย' : option === 'Female' ? 'หญิง' : 'อื่น ๆ'}
                </option>
              ))}
            </SelectField>

            {showError('gender') ? <p className="text-xs text-rose-300">{errors.gender}</p> : null}
          </label>

          <label className="space-y-2">
            <span className="text-sm text-slate-300">
              วันเกิด <span className="text-slate-500">(ไม่บังคับ)</span>
            </span>

            <TextField
              type="date"
              value={values.birthDate}
              onChange={(event) => setField('birthDate', event.target.value)}
            />

            {showError('birthDate') ? (
              <p className="text-xs text-rose-300">{errors.birthDate}</p>
            ) : null}
          </label>

          <label className="space-y-2">
            <span className="text-sm text-slate-300">สาขา</span>

            <SelectField
              value={values.branch}
              onChange={(event) => setField('branch', event.target.value)}
            >
              {branchOptions.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </SelectField>

            {showError('branch') ? <p className="text-xs text-rose-300">{errors.branch}</p> : null}
          </label>

          <label className="space-y-2">
            <span className="text-sm text-slate-300">แพ็กเกจสมาชิก</span>

            <SelectField
              value={values.membership}
              onChange={(event) => setField('membership', event.target.value)}
            >
              {packageOptions.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </SelectField>

            {showError('membership') ? (
              <p className="text-xs text-rose-300">{errors.membership}</p>
            ) : null}
          </label>

          <label className="space-y-2">
            <span className="text-sm text-slate-300">วันที่เริ่มสมาชิก</span>

            <TextField
              type="date"
              value={values.startDate}
              onChange={(event) => setField('startDate', event.target.value)}
            />

            {showError('startDate') ? (
              <p className="text-xs text-rose-300">{errors.startDate}</p>
            ) : null}
          </label>

          <div className="md:col-span-2 space-y-2">
            <span className="text-sm text-slate-300">หมายเหตุ</span>

            <TextAreaField
              rows={4}

              value={values.notes}

              onChange={(event) => setField('notes', event.target.value)}

              placeholder="หมายเหตุเพิ่มเติม เช่น ตารางฝึก หรือความต้องการพิเศษ"
            />
          </div>
        </div>
      </div>

      {submitError ? (
        <div className="rounded-2xl border border-rose-400/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
          {submitError}
        </div>
      ) : null}

      {isFingerprintStep ? (
        <section className="rounded-3xl border border-cyan-400/30 bg-gradient-to-br from-slate-950 via-slate-900 to-cyan-950 px-5 py-5 text-sm text-slate-100 shadow-2xl shadow-cyan-950/30">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-xs uppercase tracking-[0.3em] text-cyan-200/80">ขั้นตอนถัดไป</p>
              <p className="mt-1 text-lg font-semibold text-white">
                กรุณาวางนิ้ว {requiredScanCount} ครั้ง
              </p>
              <p className="mt-1 text-slate-200/80">
                เหมือน flow ของ iPhone: วางนิ้ว → ยกออก → วางใหม่ จนครบแล้วระบบจะบันทึกให้เองค่ะ
              </p>
            </div>
            <div className="rounded-full border border-cyan-200/20 px-3 py-1 text-xs text-cyan-50/80">
              รหัสสมาชิก {values.memberCode}
            </div>
          </div>

          <div className="mt-5 grid gap-5 lg:grid-cols-[1.06fr_0.94fr]">
            <div className="rounded-[2rem] border border-white/10 bg-slate-950/70 p-5">
              <div className="flex items-center justify-between gap-3 text-xs text-slate-300">
                <span>
                  {values.firstName} {values.lastName}
                </span>
                <span className="rounded-full border border-cyan-200/20 bg-cyan-500/10 px-3 py-1 text-cyan-100">
                  {fingerprintStep === 'scan' ? 'กำลังสแกน' : 'พร้อมเริ่ม'}
                </span>
              </div>

              <div className="mt-4 flex min-h-[18rem] items-center justify-center rounded-[1.75rem] border border-cyan-400/20 bg-[radial-gradient(circle_at_top,_rgba(34,211,238,0.18),_transparent_38%),linear-gradient(180deg,#0f172a_0%,#020617_100%)] p-5">
                {latestFingerprintSample ? (
                  <div className="flex w-full flex-col items-center gap-3">
                    <img
                      src={latestFingerprintSample.imageDataUrl}
                      alt="Latest fingerprint sample"
                      className="max-h-64 w-full rounded-2xl object-contain"
                    />
                    <div className="flex flex-wrap items-center justify-center gap-2 text-xs text-slate-300">
                      <span className="rounded-full border border-white/10 bg-white/5 px-3 py-1">
                        Provider: {latestFingerprintSample.provider}
                      </span>
                      <span className="rounded-full border border-white/10 bg-white/5 px-3 py-1">
                        Quality: {latestFingerprintSample.quality ?? '-'}
                      </span>
                      <span className="rounded-full border border-white/10 bg-white/5 px-3 py-1">
                        {formatCaptureDateTime(latestFingerprintSample.capturedAt)}
                      </span>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-col items-center gap-4 text-center">
                    <div className="relative flex h-40 w-40 items-center justify-center">
                      <span className="absolute inset-0 rounded-full bg-cyan-400/10 blur-2xl animate-pulse" />
                      <div className="absolute inset-3 rounded-full border border-cyan-300/30" />
                      <div className="absolute inset-8 rounded-full border border-cyan-300/25" />
                      <div className="absolute inset-14 rounded-full border border-cyan-300/20" />
                      <div className="relative flex h-24 w-24 items-center justify-center rounded-full border border-cyan-300/40 bg-cyan-500/10 text-4xl text-cyan-200">
                        ⌁
                      </div>
                    </div>
                    <div>
                      <p className="text-base font-semibold text-white">
                        พร้อมรับลายนิ้วมือจากเครื่องสแกน
                      </p>
                      <p className="mt-1 text-sm text-slate-400">
                        วางนิ้วบนเครื่องจริงตามจำนวนรอบที่กำหนด ระบบจะสแกนต่อให้อัตโนมัติ
                      </p>
                    </div>
                  </div>
                )}
              </div>

              <div className="mt-4 flex items-center justify-between gap-3 text-xs text-slate-400">
                <span>
                  ตัวอย่าง {displayedFingerprintCount}/{requiredScanCount}
                </span>
                <span>
                  คุณภาพเฉลี่ย{' '}
                  {averageFingerprintQuality == null ? '-' : `${averageFingerprintQuality} / 100`}
                </span>
              </div>
              <div className="mt-3 flex items-center gap-2">
                {Array.from({ length: requiredScanCount }, (_, index) => (
                  <ScanProgressDot key={index} active={index < displayedFingerprintCount} />
                ))}
              </div>
              <div className="mt-4 h-2 overflow-hidden rounded-full bg-white/10">
                <div
                  className="h-full rounded-full bg-cyan-400 transition-all duration-300"
                  style={{ width: `${scanProgress}%` }}
                />
              </div>

              <div className="mt-5 flex flex-wrap gap-3">
                <div className="rounded-2xl bg-cyan-500 px-5 py-3 text-sm font-semibold text-slate-950">
                  {scanLoading
                    ? `กำลังสแกนอัตโนมัติครั้งที่ ${Math.min(displayedFingerprintCount + 1, requiredScanCount)}/${requiredScanCount}...`
                    : readyForEnrollment && !isEnrolling
                      ? 'ครบแล้ว กำลังลงทะเบียน...'
                      : 'ระบบพร้อมสแกนอัตโนมัติ'}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setFingerprintSamples([]);
                    setEnrollError(null);
                    setEnrollStatus('เริ่มสแกนใหม่ได้เลยค่ะ');
                    autoScanStartedRef.current = null;
                    void handleCaptureFingerprint();
                  }}
                  disabled={scanLoading || isEnrolling}
                  className="rounded-2xl border border-white/10 bg-white/5 px-5 py-3 text-sm font-semibold text-white transition hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  เริ่มใหม่
                </button>
              </div>

              {enrollError || enrollStatus ? (
                <div className="mt-4 space-y-3">
                  {enrollError ? (
                    <div className="rounded-2xl border border-rose-400/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
                      {enrollError}
                    </div>
                  ) : null}
                  {enrollStatus ? (
                    <div className="rounded-2xl border border-emerald-400/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200">
                      {enrollStatus}
                    </div>
                  ) : null}
                </div>
              ) : null}
            </div>

            <div className="space-y-4 rounded-[2rem] border border-white/10 bg-white/5 p-5">
              <div>
                <h3 className="text-lg font-semibold text-white">สรุปขั้นตอน</h3>
                <p className="mt-1 text-sm text-slate-300">
                  เริ่มจากข้อมูลสมาชิก แล้วค่อยเก็บตัวอย่างลายนิ้วมือให้ครบทีละรอบ
                </p>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <InfoCard label="สมาชิก" value={`${values.firstName} ${values.lastName}`} />
                <InfoCard label="รหัส" value={values.memberCode} />
                <InfoCard label="จำนวนรอบ" value={`${requiredScanCount} ครั้ง`} />
                <InfoCard
                  label="สถานะ"
                  value={readyForEnrollment ? 'พร้อมบันทึก' : 'กำลังเก็บตัวอย่าง'}
                />
              </div>

              <label className="space-y-2">
                <span className="text-sm text-slate-300">จำนวนครั้งที่ต้องวางนิ้ว</span>
                <SelectField
                  value={requiredScanCount}
                  onChange={(event) => setRequiredScanCount(Number(event.target.value))}
                >
                  {[5, 6, 7, 8, 9, 10].map((count) => (
                    <option key={count} value={count}>
                      {count} ครั้ง
                    </option>
                  ))}
                </SelectField>
              </label>

              <label className="space-y-2">
                <span className="text-sm text-slate-300">นิ้วที่จะลงทะเบียน</span>
                <SelectField
                  value={fingerName}
                  onChange={(event) => setFingerName(event.target.value)}
                >
                  {fingerprintFingerOptions.map((finger) => (
                    <option key={finger} value={finger}>
                      {finger}
                    </option>
                  ))}
                </SelectField>
              </label>

              <div className="rounded-[1.5rem] border border-white/10 bg-slate-950/50 p-4">
                <h4 className="text-sm font-semibold text-white">คำแนะนำ</h4>
                <ul className="mt-2 space-y-2 text-sm leading-6 text-slate-300">
                  <li>• วางนิ้วเดิมซ้ำตามจำนวนรอบที่เลือก</li>
                  <li>• ยกนิ้วออกก่อนแตะรอบถัดไป</li>
                  <li>• ครบรอบแล้วระบบจะลงทะเบียนให้เองโดยอัตโนมัติ</li>
                </ul>
              </div>

              <div className="rounded-[1.5rem] border border-white/10 bg-slate-950/50 p-4 text-xs text-slate-400">
                <div className="flex items-center justify-between gap-3">
                  <span>ขั้นตอนปัจจุบัน</span>
                  <span className="rounded-full border border-white/10 bg-white/5 px-3 py-1 text-slate-200">
                    {fingerprintStep === 'scan' ? 'สแกนลายนิ้วมือ' : 'ข้อมูลเบื้องต้น'}
                  </span>
                </div>
                <div className="mt-2">ถ้าต้องแก้ข้อมูล ให้กด “ย้อนกลับไปแก้ข้อมูล” ด้านล่าง</div>
              </div>
            </div>
          </div>
        </section>
      ) : null}

      <div className="flex flex-wrap justify-end gap-3 pt-1">
        {isFingerprintStep ? (
          <>
            <ActionButton
              type="button"
              variant="ghost"
              onClick={handleBackToMemberForm}
              disabled={isEnrolling || scanLoading}
            >
              ย้อนกลับไปแก้ข้อมูล
            </ActionButton>
            <ActionButton
              type="button"
              variant="primary"
              onClick={handleFinishFingerprintFlow}
              disabled={isEnrolling || scanLoading}
            >
              เสร็จสิ้น
            </ActionButton>
          </>
        ) : (
          <>
            <ActionButton type="button" variant="ghost" onClick={onClose} disabled={isSubmitting}>
              ปิด
            </ActionButton>
            <ActionButton type="submit" variant="primary" disabled={isSubmitting}>
              {isSubmitting ? 'กำลังบันทึก...' : mode === 'add' ? 'ถัดไป' : 'บันทึกการแก้ไข'}
            </ActionButton>
          </>
        )}
      </div>
    </form>
  );
}

function MembersPage() {
  const navigate = useNavigate();
  const [members, setMembers] = useState<Member[]>([]);

  const [search, setSearch] = useState('');

  const [statusFilter, setStatusFilter] = useState<'All' | MemberStatus>('All');

  const [currentPage, setCurrentPage] = useState(1);

  const [isLoading, setIsLoading] = useState(true);

  const [loadError, setLoadError] = useState<string | null>(null);

  const [dialogMode, setDialogMode] = useState<DialogMode>(null);

  const [selectedMember, setSelectedMember] = useState<Member | null>(null);

  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [pendingRegistrations, setPendingRegistrations] = useState<
    Array<{
      id: number;
      firstName: string;
      lastName: string;
      phone: string;
      packageName: string;
      packagePrice: number;
      slipDataUrl: string;
    }>
  >([]);
  const [selectedPending, setSelectedPending] = useState<
    (typeof pendingRegistrations)[number] | null
  >(null);
  const [pendingActionLoading, setPendingActionLoading] = useState(false);
  const [pendingRemoving, setPendingRemoving] = useState(false);
  const [pendingActionMessage, setPendingActionMessage] = useState('');

  const pageSize = 8;

  const loadMembers = async () => {
    setIsLoading(true);

    setLoadError(null);

    try {
      const data = await fetchMembersFromApi();

      setMembers(data);
    } catch (error) {
      setMembers([]);

      setLoadError(
        error instanceof ApiRequestError
          ? error.message
          : 'ไม่สามารถโหลดข้อมูลสมาชิกจาก Backend ได้',
      );
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    void loadMembers();
  }, []);

  useEffect(() => {
    setCurrentPage(1);

    void fetch(`${apiBaseUrl}/line-registration?status=Pending`, {
      cache: 'no-store',
      headers: { ...(getAuthToken() ? { Authorization: `Bearer ${getAuthToken()}` } : {}) },
    })
      .then((response) => response.json())
      .then((payload) => setPendingRegistrations(payload.data ?? []))
      .catch(() => setPendingRegistrations([]));
  }, [search, statusFilter]);

  const visibleMembers = useMemo(() => members.filter((member) => !member.isDeleted), [members]);

  const filteredMembers = useMemo(() => {
    const query = search.trim().toLowerCase();

    return visibleMembers.filter((member) => {
      const matchesSearch =
        !query ||
        [
          member.memberCode,
          formatFullName(member),
          member.phone,
          member.membership,
          member.branch,
          member.status,
        ].some((field) => field.toLowerCase().includes(query));

      const matchesStatus = statusFilter === 'All' || member.status === statusFilter;

      return matchesSearch && matchesStatus;
    });
  }, [visibleMembers, search, statusFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredMembers.length / pageSize));

  const pagedMembers = filteredMembers.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  const visibleActiveCount = visibleMembers.filter((member) => member.status === 'Active').length;

  const visiblePausedCount = visibleMembers.filter((member) => member.status === 'Paused').length;

  const visibleExpiredCount = visibleMembers.filter((member) => member.status === 'Expired').length;

  const nextMemberCode = useMemo(
    () => generateMemberCode((Math.max(0, ...members.map((item) => item.id)) || 0) + 1),
    [members],
  );

  useEffect(() => {
    setCurrentPage((page) => Math.min(page, totalPages));
  }, [totalPages]);

  const openAdd = () => {
    setSelectedMember(null);

    setDialogMode('add');
  };

  const openDetail = (member: Member) => {
    setSelectedMember(member);

    setDialogMode('detail');
  };

  const openEdit = (member: Member) => {
    setSelectedMember(member);

    setDialogMode('edit');
  };

  const closeDialog = () => {
    setDialogMode(null);

    setSelectedMember(null);
  };

  const pushToast = (tone: ToastTone, title: string, description: string) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

    setToasts((current) => [...current, { id, tone, title, description }]);

    window.setTimeout(() => {
      setToasts((current) => current.filter((toast) => toast.id !== id));
    }, 3200);
  };

  // แจ้งเตือนเรียลไทม์: ลูกค้าสมัครผ่าน LINE แล้วเด้ง toast + เสียงเตือน + รีเฟรชรายการทันที
  useEffect(() => {
    const refreshPending = () => {
      void fetch(`${apiBaseUrl}/line-registration?status=Pending`, {
        cache: 'no-store',
        headers: { ...(getAuthToken() ? { Authorization: `Bearer ${getAuthToken()}` } : {}) },
      })
        .then((response) => response.json())
        .then((payload) => setPendingRegistrations(payload.data ?? []))
        .catch(() => undefined);
    };
    const readField = (raw: string, field: 'name' | 'package'): string => {
      try {
        const parsed = JSON.parse(raw) as {
          firstName?: string;
          lastName?: string;
          packageName?: string;
        };
        return field === 'package'
          ? (parsed.packageName ?? '')
          : `${parsed.firstName ?? ''} ${parsed.lastName ?? ''}`.trim();
      } catch {
        return '';
      }
    };

    let source: EventSource | null = null;
    try {
      const token = getAuthToken();
      source = new EventSource(
        `${apiBaseUrl}/line-registration/stream${token ? `?access_token=${encodeURIComponent(token)}` : ''}`,
      );
    } catch {
      return undefined;
    }

    source.addEventListener('registration', (event) => {
      const data = String((event as MessageEvent).data ?? '');
      pushToast(
        'warning',
        'มีลูกค้าสมัครใหม่!',
        `${readField(data, 'name') || 'ลูกค้าใหม่'} สมัคร ${readField(data, 'package') || 'แพ็กเกจ'} — รอตรวจสอบสลิป`,
      );
      playNotificationChime();
      void loadMembers();
      refreshPending();
    });
    source.addEventListener('approved', () => {
      void loadMembers();
      refreshPending();
    });
    source.addEventListener('rejected', () => {
      refreshPending();
    });
    source.addEventListener('removed', () => {
      refreshPending();
    });

    return () => {
      source?.close();
    };
  }, []);

  // เบราว์เซอร์บล็อกเสียงก่อนมีการคลิก -> ปลดล็อกเสียงเตือนที่ interaction แรก
  useEffect(() => {
    const unlock = () => unlockNotificationSound();
    window.addEventListener('pointerdown', unlock, { once: true });
    window.addEventListener('keydown', unlock, { once: true });
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, []);

  const dismissToast = (id: string) => {
    setToasts((current) => current.filter((toast) => toast.id !== id));
  };

  const saveMember = async (values: MemberFormValues): Promise<MemberSaveResult> => {
    if (dialogMode === 'edit' && selectedMember) {
      try {
        const updated = await updateMemberOnApi(selectedMember.id, values);
        setMembers((current) => replaceMemberInList(current, selectedMember.id, updated));
        pushToast(
          'success',
          'แก้ไขสำเร็จ',
          `อัปเดตข้อมูล ${updated.firstName} ${updated.lastName} เรียบร้อย`,
        );
        return { success: true };
      } catch (error) {
        if (error instanceof ApiRequestError) {
          const fieldErrors = mapApiErrorsToFormErrors(error.fieldErrors);
          const result: MemberSaveResult = {
            success: false,
            message: error.message,
          };
          if (Object.keys(fieldErrors).length > 0) {
            result.fieldErrors = fieldErrors;
          }
          return result;
        }
        return {
          success: false,
          message: 'ไม่สามารถบันทึกการแก้ไขสมาชิกได้',
        };
      }
    }

    try {
      const created = await createMemberOnApi(values);
      setMembers((current) => [created, ...current]);
      pushToast(
        'success',
        'เพิ่มสำเร็จ',
        `เพิ่มสมาชิก ${created.firstName} ${created.lastName} เรียบร้อย`,
      );
      return { success: true, createdMemberId: created.id };
    } catch (error) {
      if (error instanceof ApiRequestError) {
        const fieldErrors = mapApiErrorsToFormErrors(error.fieldErrors);
        const result: MemberSaveResult = {
          success: false,
          message: error.message,
        };
        if (Object.keys(fieldErrors).length > 0) {
          result.fieldErrors = fieldErrors;
        }
        return result;
      }
      return {
        success: false,
        message: 'ไม่สามารถบันทึกสมาชิกใหม่ได้',
      };
    }
  };

  const deleteMember = async (member: Member) => {
    if (!window.confirm(`ต้องการลบสมาชิก ${formatFullName(member)} ใช่ไหม?`)) return;
    try {
      const result = await apiRequest<
        MemberCreateResponse & {
          lineRichMenuReset?: { ok: boolean; lineUserId: string; message: string };
          releasedLineRegistrations?: number;
        }
      >(`/members/${member.id}`, { method: 'DELETE' });
      // Remove from the local list immediately so the UI refreshes even if
      // the follow-up GET is briefly served from a stale browser/proxy cache.
      setMembers((current) => current.filter((item) => String(item.id) !== String(member.id)));
      pushToast('success', 'ลบสำเร็จ', `ลบ ${formatFullName(member)} แล้ว`);
      const lineReset = result?.lineRichMenuReset;
      if (lineReset?.ok) {
        pushToast('info', 'คืน Rich Menu แล้ว', lineReset.message);
      } else if (lineReset) {
        pushToast('warning', 'เปลี่ยน Rich Menu ไม่สำเร็จ', lineReset.message);
      }
      if (result?.releasedLineRegistrations) {
        pushToast('info', 'ปลดล็อก LINE แล้ว', 'คนนี้ลงทะเบียนผ่าน LINE ใหม่ได้อีกครั้ง');
      }
      closeDialog();
      window.setTimeout(() => window.location.reload(), lineReset && !lineReset.ok ? 3000 : 600);
    } catch (error) {
      pushToast(
        'danger',
        'ลบไม่สำเร็จ',
        error instanceof Error ? error.message : 'ไม่สามารถลบสมาชิกได้',
      );
    }
  };

  const statusTone = (status: MemberStatus) =>
    status === 'Active' ? 'success' : status === 'Paused' ? 'warning' : 'danger';

  return (
    <PageShell
      title="จัดการสมาชิก"

      description="เชื่อม Backend จริงสำหรับการเพิ่มสมาชิกและโหลดข้อมูลจาก MySQL"

      actions={
        <div className="flex flex-wrap gap-3">
          <ActionButton variant="ghost">Export</ActionButton>

          <ActionButton variant="primary" onClick={openAdd}>
            + เพิ่มสมาชิก
          </ActionButton>
        </div>
      }
    >
      {loadError ? (
        <div className="mb-4 rounded-2xl border border-amber-400/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-100">
          {loadError}
        </div>
      ) : null}

      <div className="grid gap-4 xl:grid-cols-4">
        

        <article className="rounded-3xl border border-white/10 bg-white/5 p-5">
          <p className="text-sm text-slate-400">สมาชิกทั้งหมด</p>
          <p className="mt-2 text-3xl font-semibold text-white">{visibleMembers.length}</p>

          <p className="mt-2 text-sm text-slate-400">ข้อมูลจาก MySQL</p>
        </article>

        <article className="rounded-3xl border border-white/10 bg-white/5 p-5">
          <p className="text-sm text-slate-400">แอ็กทีฟ</p>

          <p className="mt-2 text-3xl font-semibold text-white">{visibleActiveCount}</p>

          <p className="mt-2 text-sm text-emerald-300">พร้อมใช้งาน</p>
        </article>

        <article className="rounded-3xl border border-white/10 bg-white/5 p-5">
          <p className="text-sm text-slate-400">พักสถานะ</p>

          <p className="mt-2 text-3xl font-semibold text-white">{visiblePausedCount}</p>

          <p className="mt-2 text-sm text-amber-300">รอการต่ออายุ</p>
        </article>

        <article className="rounded-3xl border border-white/10 bg-white/5 p-5">
          <p className="text-sm text-slate-400">หมดอายุ</p>

          <p className="mt-2 text-3xl font-semibold text-white">{visibleExpiredCount}</p>

          <p className="mt-2 text-sm text-rose-300">ต้องติดตาม</p>
        </article>
      </div>

      {pendingRegistrations.length > 0 ? (
        <article className="overflow-hidden rounded-[1.75rem] border border-cyan-400/20 bg-slate-950/70 shadow-2xl shadow-black/10">
          <div className="border-b border-white/10 p-5">
            <h3 className="text-xl font-semibold text-white">รายการสมาชิกที่ยังไม่ได้อนุมัติ</h3>
            <p className="mt-1 text-sm text-slate-400">
              สมาชิกที่สมัครผ่าน LINE LIFF และรอตรวจสอบสลิป
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="min-w-full text-left">
              <thead className="bg-white/5 text-xs uppercase tracking-wider text-slate-400">
                <tr>
                  <th className="px-5 py-4">ชื่อสมาชิก</th>
                  <th className="px-5 py-4">เบอร์โทร</th>
                  <th className="px-5 py-4">แพ็กเกจ</th>
                  <th className="px-5 py-4">ราคา</th>
                  <th className="px-5 py-4 text-right">การทำงาน</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/10">
                {pendingRegistrations.map((item) => (
                  <tr key={item.id} className="text-sm text-slate-300">
                    <td className="px-5 py-4 font-medium text-white">
                      {item.firstName} {item.lastName}
                    </td>
                    <td className="px-5 py-4">{item.phone}</td>
                    <td className="px-5 py-4">{item.packageName}</td>
                    <td className="px-5 py-4">{item.packagePrice.toLocaleString()} บาท</td>
                    <td className="px-5 py-4 text-right">
                      <ActionButton variant="ghost" onClick={() => setSelectedPending(item)}>
                        ดูสลิป
                      </ActionButton>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </article>
      ) : null}

<article className="overflow-hidden rounded-[1.75rem] border border-white/10 bg-slate-950/70 shadow-2xl shadow-black/10">
        <div className="grid gap-4 border-b border-white/10 p-5 lg:grid-cols-[1fr_220px]">
          <label className="space-y-2">
            <span className="text-sm text-slate-400">ค้นหาสมาชิก</span>

            <div className="relative">
              <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-slate-500">
                ⌕
              </span>

              <TextField
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="ค้นหาชื่อ รหัส เบอร์โทร แพ็กเกจ สาขา..."
                className="pl-11"
              />
            </div>
          </label>

          <label className="space-y-2">
            <span className="text-sm text-slate-400">Filter สถานะสมาชิก</span>

            <SelectField
              value={statusFilter}
              onChange={(event) => setStatusFilter(event.target.value as 'All' | MemberStatus)}
            >
              {statusOptions.map((option) => (
                <option key={option} value={option}>
                  {option === 'All' ? 'ทั้งหมด' : option}
                </option>
              ))}
            </SelectField>
          </label>
        </div>

        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-white/10">
            <thead className="bg-white/5">
              <tr className="text-left text-xs uppercase tracking-[0.25em] text-slate-400">
                <th className="px-5 py-4 font-medium">ชื่อสมาชิก</th>

                <th className="px-5 py-4 font-medium">แพ็กเกจ</th>

                <th className="px-5 py-4 font-medium">สาขา</th>

                <th className="px-5 py-4 font-medium">สถานะ</th>

                <th className="px-5 py-4 font-medium">เช็กอินล่าสุด</th>

                <th className="px-5 py-4 font-medium text-right">การทำงาน</th>
              </tr>
            </thead>

            <tbody className="divide-y divide-white/10">
              {isLoading ? (
                Array.from({ length: 6 }).map((_, index) => (
                  <tr key={index} className="animate-pulse">
                    <td className="px-5 py-5" colSpan={6}>
                      <div className="grid grid-cols-[2fr_1fr_1fr_1fr_1fr_140px] gap-4">
                        {Array.from({ length: 6 }).map((__, col) => (
                          <div key={col} className="h-4 rounded-full bg-white/10" />
                        ))}
                      </div>
                    </td>
                  </tr>
                ))
              ) : pagedMembers.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-5 py-16">
                    <div className="mx-auto max-w-md rounded-3xl border border-dashed border-white/15 bg-white/5 px-6 py-12 text-center">
                      <p className="text-sm uppercase tracking-[0.3em] text-cyan-300">
                        Empty State
                      </p>

                      <h3 className="mt-3 text-2xl font-semibold text-white">ไม่พบข้อมูลสมาชิก</h3>

                      <p className="mt-3 text-sm leading-6 text-slate-400">
                        ลองปรับคำค้นหา หรือเปลี่ยนตัวกรองสถานะเพื่อดูข้อมูลที่ตรงเงื่อนไขมากขึ้น
                      </p>

                      <div className="mt-6 flex justify-center gap-3">
                        <ActionButton
                          variant="ghost"

                          onClick={() => {
                            setSearch('');

                            setStatusFilter('All');
                          }}
                        >
                          ล้างตัวกรอง
                        </ActionButton>

                        <ActionButton variant="primary" onClick={openAdd}>
                          เพิ่มสมาชิก
                        </ActionButton>
                      </div>
                    </div>
                  </td>
                </tr>
              ) : (
                pagedMembers.map((member) => (
                  <tr key={member.id} className="transition hover:bg-white/5">
                    <td className="px-5 py-4">
                      <div className="flex items-center gap-3">
                        <div className="flex h-11 w-11 items-center justify-center overflow-hidden rounded-2xl border border-white/10 bg-cyan-400/10">
                          <MemberAvatar src={member.avatarUrl} name={formatFullName(member)} />
                        </div>

                        <div className="space-y-1">
                          <p className="font-medium text-white">{formatFullName(member)}</p>

                          <p className="text-xs text-cyan-300">{member.memberCode}</p>

                          <p className="text-sm text-slate-400">{member.phone}</p>
                        </div>
                      </div>
                    </td>

                    <td className="px-5 py-4 text-sm text-slate-300">
                      {member.packageName ?? member.membership}
                    </td>

                    <td className="px-5 py-4 text-sm text-slate-300">{member.branch}</td>

                    <td className="px-5 py-4">
                      <Badge tone={statusTone(member.status)}>{member.status}</Badge>
                    </td>

                    <td className="px-5 py-4 text-sm text-slate-300">{member.lastCheckIn}</td>

                    <td className="px-5 py-4 text-right">
                      <div className="flex flex-wrap justify-end gap-2">
                        <ActionButton variant="ghost" onClick={() => openDetail(member)}>
                          ดูรายละเอียด
                        </ActionButton>

                        <ActionButton variant="ghost" onClick={() => openEdit(member)}>
                          แก้ไข
                        </ActionButton>

                        <ActionButton
                          variant="primary"
                          onClick={() =>
                            navigate(
                              `/fingerprints/enrollment?memberId=${encodeURIComponent(String(member.id))}`,
                            )
                          }
                        >
                          ลงทะเบียนลายนิ้วมือ
                        </ActionButton>

                        <ActionButton variant="danger" onClick={() => deleteMember(member)}>
                          ลบ
                        </ActionButton>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {!isLoading && filteredMembers.length > 0 ? (
          <Pagination
            currentPage={currentPage}
            totalPages={totalPages}
            onPageChange={setCurrentPage}
          />
        ) : null}
      </article>

      {selectedPending ? (
        <Modal
          title="ตรวจสอบสมาชิกที่สมัครผ่าน LINE"
          description="ตรวจข้อมูลและสลิปก่อนอนุมัติสมาชิก"
          onClose={() => setSelectedPending(null)}
        >
          <div className="space-y-4">
            <div className="grid gap-3 md:grid-cols-2">
              <InfoCard
                label="ชื่อสมาชิก"
                value={`${selectedPending.firstName} ${selectedPending.lastName}`}
              />
              <InfoCard label="เบอร์โทร" value={selectedPending.phone} />
              <InfoCard
                label="แพ็กเกจ"
                value={`${selectedPending.packageName} · ${selectedPending.packagePrice.toLocaleString()} บาท`}
              />
            </div>
            <img
              src={selectedPending.slipDataUrl}
              alt="สลิปโอนเงินของสมาชิก"
              className="max-h-[55vh] w-full rounded-2xl bg-white object-contain"
            />
            {pendingActionMessage ? (
              <p className="rounded-xl border border-amber-400/30 bg-amber-400/10 px-4 py-3 text-sm text-amber-100">
                {pendingActionMessage}
              </p>
            ) : null}
            <div className="flex justify-end gap-3">
              <ActionButton
                variant="danger"
                className="mr-auto"
                onClick={async () => {
                  const target = selectedPending;
                  if (!window.confirm(`ลบรายการของ ${target.firstName} ${target.lastName} ใช่ไหม?`))
                    return;
                  setPendingRemoving(true);
                  setPendingActionMessage('กำลังลบรายการ...');
                  try {
                    const response = await fetch(`${apiBaseUrl}/line-registration/${target.id}`, {
                      method: 'DELETE',
                      headers: { ...(getAuthToken() ? { Authorization: `Bearer ${getAuthToken()}` } : {}) },
                    });
                    const payload = await response.json().catch(() => ({}));
                    if (!response.ok)
                      throw new Error(payload.error?.message ?? `ลบไม่สำเร็จ (${response.status})`);
                    setPendingRegistrations((items) =>
                      items.filter((item) => item.id !== target.id),
                    );
                    setPendingActionMessage('');
                    setSelectedPending(null);
                    pushToast('success', 'ลบรายการแล้ว', `${target.firstName} ${target.lastName}`);
                  } catch (error) {
                    setPendingActionMessage(
                      error instanceof Error ? error.message : 'ลบรายการไม่สำเร็จ',
                    );
                  } finally {
                    setPendingRemoving(false);
                  }
                }}
                disabled={pendingActionLoading || pendingRemoving}
              >
                {pendingRemoving ? 'กำลังลบ...' : 'ลบ'}
              </ActionButton>
              <ActionButton variant="ghost" onClick={() => setSelectedPending(null)}>
                ปิด
              </ActionButton>
              <ActionButton
                variant="primary"
                onClick={async () => {
                  setPendingActionLoading(true);
                  setPendingActionMessage('กำลังอนุมัติสมาชิกและเปลี่ยน Rich Menu...');
                  try {
                    const response = await fetch(
                      `${apiBaseUrl}/line-registration/${selectedPending.id}/approve`,
                      {
                        method: 'POST',
                        headers: { ...(getAuthToken() ? { Authorization: `Bearer ${getAuthToken()}` } : {}) },
                      },
                    );
                    const payload = await response.json().catch(() => ({}));
                    if (!response.ok)
                      throw new Error(
                        payload.error?.message ?? `อนุมัติไม่สำเร็จ (${response.status})`,
                      );
                    setPendingRegistrations((items) =>
                      items.filter((item) => item.id !== selectedPending.id),
                    );
                    const approvedMemberId = String(payload.data?.memberId ?? '');
                    setSelectedPending(null);
                    setPendingActionMessage('');
                    if (payload.data?.membershipWarning)
                      pushToast('warning', 'อนุมัติแล้ว', payload.data.membershipWarning);
                    else pushToast('success', 'อนุมัติสมาชิกแล้ว', 'ต่อไป: ลงทะเบียนลายนิ้วมือ');
                    if (approvedMemberId) {
                      // อนุมัติเสร็จ -> พาไปลงทะเบียนลายนิ้วมือของสมาชิกคนนั้นทันที
                      navigate(
                        `/fingerprints/enrollment?memberId=${encodeURIComponent(approvedMemberId)}`,
                      );
                    }
                  } catch (error) {
                    setPendingActionMessage(
                      error instanceof Error ? error.message : 'อนุมัติสมาชิกไม่สำเร็จ',
                    );
                  } finally {
                    setPendingActionLoading(false);
                  }
                }}
                disabled={pendingActionLoading || pendingRemoving}
              >
                {pendingActionLoading ? 'กำลังอนุมัติ...' : 'อนุมัติสมาชิก'}
              </ActionButton>
            </div>
          </div>
        </Modal>
      ) : null}

      {dialogMode === 'detail' && selectedMember ? (
        <Modal title="รายละเอียดสมาชิก" description="ข้อมูลจาก Backend" onClose={closeDialog}>
          <div className="grid gap-4 md:grid-cols-2">
            <InfoCard
              label="รูปสมาชิก"
              value={
                <div className="flex items-center gap-3">
                  <div className="flex h-14 w-14 items-center justify-center overflow-hidden rounded-2xl border border-white/10 bg-cyan-400/10">
                    <MemberAvatar
                      src={selectedMember.avatarUrl}
                      name={formatFullName(selectedMember)}
                    />
                  </div>
                  <span>{selectedMember.avatarUrl ? 'มีรูปแล้ว' : 'ยังไม่มีรูป'}</span>
                </div>
              }
            />

            <InfoCard label="รหัสสมาชิก" value={selectedMember.memberCode} />

            <InfoCard label="ชื่อ" value={selectedMember.firstName} />

            <InfoCard label="นามสกุล" value={selectedMember.lastName} />

            <InfoCard label="เบอร์โทร" value={selectedMember.phone} />

            <InfoCard label="เพศ" value={selectedMember.gender} />

            <InfoCard label="วันเกิด" value={selectedMember.birthDate} />

            <InfoCard label="สาขา" value={selectedMember.branch} />

            <InfoCard
              label="แพ็กเกจ"
              value={selectedMember.packageName ?? selectedMember.membership}
            />

            <InfoCard label="วันที่เริ่มสมาชิก" value={selectedMember.startDate} />

            <InfoCard
              label="สถานะ"
              value={
                <Badge tone={statusTone(selectedMember.status)}>{selectedMember.status}</Badge>
              }
            />

            <InfoCard label="หมดอายุ" value={selectedMember.expiredAt} />

            <InfoCard
              label="หมายเหตุ"
              value={selectedMember.notes || '-'}
              className="md:col-span-2"
            />
          </div>

          <div className="mt-6 flex flex-wrap justify-end gap-3">
            <ActionButton variant="ghost" onClick={closeDialog}>
              ปิด
            </ActionButton>

            <ActionButton variant="primary" onClick={() => openEdit(selectedMember)}>
              แก้ไข
            </ActionButton>

            <ActionButton
              variant="primary"
              onClick={() => {
                closeDialog();
                navigate(
                  `/fingerprints/enrollment?memberId=${encodeURIComponent(String(selectedMember.id))}`,
                );
              }}
            >
              ลงทะเบียนลายนิ้วมือ
            </ActionButton>

            <ActionButton variant="danger" onClick={() => deleteMember(selectedMember)}>
              ลบ
            </ActionButton>
          </div>
        </Modal>
      ) : null}

      {(dialogMode === 'edit' || dialogMode === 'add') &&
      (dialogMode === 'edit' ? selectedMember : true) ? (
        <Modal
          title={dialogMode === 'add' ? 'เพิ่มสมาชิก' : 'แก้ไขสมาชิก'}

          description={
            dialogMode === 'add' ? 'บันทึกสมาชิกใหม่เข้าสู่ MySQL' : 'แก้ไขข้อมูลสมาชิกแบบชั่วคราว'
          }

          onClose={closeDialog}

          maxWidthClass="max-w-5xl"
        >
          <MemberDialog
            mode={dialogMode}
            member={selectedMember}
            nextMemberCode={nextMemberCode}
            onClose={closeDialog}
            onSave={saveMember}
          />
        </Modal>
      ) : null}
    </PageShell>
  );
}

function RequireAuth({ children }: { children: ReactNode }) {
  const { admin, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-950 text-slate-300">
        กำลังตรวจสอบสิทธิ์เข้าใช้งาน...
      </div>
    );
  }

  if (!admin) {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  }

  return <>{children}</>;
}

function AppRoutes() {
  const location = useLocation();
  if (location.pathname.startsWith('/liff/')) {
    return (
      <Routes>
        <Route path="/liff/register" element={<LineRegisterPage />} />
        <Route path="/liff/checkin" element={<LineCheckInPage />} />
        <Route path="*" element={<Navigate to="/liff/register" replace />} />
      </Routes>
    );
  }

  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route
        path="/*"
        element={
          <RequireAuth>
            <AppLayout>
              <Routes>
                <Route path="/" element={<DashboardPage />} />
                <Route path="/members" element={<MembersPage />} />
                <Route path="/packages" element={<PackagesPage />} />
                <Route path="/assign-membership" element={<MembershipAssignmentPage />} />
                <Route path="/checkin" element={<CheckInPage />} />
                <Route path="/checkin/manual" element={<CheckInPage />} />
                <Route path="/checkin/kiosk" element={<CheckInKioskPage />} />
                <Route path="/zkt-test" element={<ZktSimplePage />} />
                <Route path="/fingerprints/enrollment" element={<FingerprintEnrollmentPage />} />
                <Route path="/member-qr" element={<MemberQrPage />} />
                <Route path="/line-payments" element={<LinePaymentReviewPage />} />
                <Route path="/reports" element={<ReportsPage />} />
                <Route path="/settings" element={<SettingsPage />} />
                <Route path="/admins" element={<AdminsPage />} />
                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
            </AppLayout>
          </RequireAuth>
        }
      />
    </Routes>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <AppRoutes />
    </AuthProvider>
  );
}
