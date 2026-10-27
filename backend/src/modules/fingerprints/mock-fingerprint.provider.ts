import { createHash } from 'node:crypto';

import type {
  FingerprintEnrollmentCapture,
  FingerprintEnrollmentInput,
  FingerprintEnrollmentProvider,
  FingerprintIdentity,
  FingerprintIdentityProvider,
  FingerprintScanInput,
} from './fingerprint.types.js';

function scoreFromSeed(seed: string): number {
  const hash = createHash('sha256').update(seed).digest();
  const firstByte = hash[0] ?? 0;
  return 70 + (firstByte % 31);
}

function shortToken(seed: string): string {
  return createHash('sha256').update(seed).digest('hex').slice(0, 12).toUpperCase();
}

export class MockFingerprintProvider implements FingerprintIdentityProvider, FingerprintEnrollmentProvider {
  readonly name = 'mock-fingerprint';

  async resolveIdentity(input: FingerprintScanInput): Promise<FingerprintIdentity | null> {
    const fingerprintToken = input.fingerprintToken.trim();
    if (!fingerprintToken) {
      return null;
    }

    return {
      provider: this.name,
      memberId: fingerprintToken,
      scanCode: `MOCK-${fingerprintToken}`,
      scannedAt: new Date().toISOString(),
    };
  }

  async captureEnrollment(input: FingerprintEnrollmentInput): Promise<FingerprintEnrollmentCapture> {
    const memberId = input.memberId.trim();
    const fingerName = input.fingerName.trim();
    const seed = `${memberId}:${fingerName}`;
    const templateToken = `TPL-${memberId}-${fingerName.replace(/\s+/g, '-').toUpperCase()}-${shortToken(seed)}`;

    return {
      provider: this.name,
      memberId,
      fingerName,
      templateToken,
      templateHash: createHash('sha256').update(`${seed}:${templateToken}`).digest('hex'),
      qualityScore: scoreFromSeed(seed),
      capturedAt: new Date().toISOString(),
    };
  }
}
