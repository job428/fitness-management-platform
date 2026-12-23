export interface FingerprintScanInput {
  fingerprintToken: string;
  remark?: string;
}

export interface FingerprintIdentity {
  provider: string;
  memberId: string;
  scanCode: string;
  scannedAt: string;
}

export interface FingerprintScanResult {
  identity: FingerprintIdentity;
  memberId: string;
  provider: string;
}

export interface FingerprintIdentityProvider {
  readonly name: string;
  resolveIdentity(input: FingerprintScanInput): Promise<FingerprintIdentity | null>;
}

export interface FingerprintEnrollmentInput {
  memberId: string;
  fingerName: string;
  capture: FingerprintCaptureInput;
}

export interface FingerprintCaptureInput {
  provider: string;
  capturedAt: string;
  quality: number | null;
  templateSize: number;
  templateType: string;
  imagePath: string;
  templateData: string;
  identifiedMemberId?: string | null;
  identifiedEnrollmentId?: number | null;
  matchScore?: number | null;
}

export interface FingerprintEnrollmentCapture {
  provider: string;
  memberId: string;
  fingerName: string;
  templateToken: string;
  templateHash: string;
  qualityScore: number;
  capturedAt: string;
}

export interface FingerprintEnrollmentRecord {
  id: number;
  memberId: string;
  memberCode: string;
  memberName: string;
  fingerName: string;
  templateToken: string;
  templateHash: string;
  templateData: string | null;
  qualityScore: number;
  provider: string;
  capturedAt: string;
  enrolledAt: string;
  updatedAt: string;
}

export interface FingerprintEnrollmentProvider {
  readonly name: string;
  captureEnrollment(input: FingerprintEnrollmentInput): Promise<FingerprintEnrollmentCapture>;
}
