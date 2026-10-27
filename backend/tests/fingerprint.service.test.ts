import assert from 'node:assert/strict';
import test from 'node:test';

import { FingerprintService } from '../src/modules/fingerprints/fingerprint.service.js';
import { MockFingerprintProvider } from '../src/modules/fingerprints/mock-fingerprint.provider.js';

class CustomProvider {
  readonly name = 'custom-mock';

  async resolveIdentity(input: { fingerprintToken: string }) {
    return {
      provider: this.name,
      memberId: input.fingerprintToken,
      scanCode: `SCAN-${input.fingerprintToken}`,
      scannedAt: '2026-05-14T10:00:00.000Z',
    };
  }
}

test('MockFingerprintProvider maps fingerprintToken to a simulated identity', async () => {
  const provider = new MockFingerprintProvider();
  const identity = await provider.resolveIdentity({ fingerprintToken: 'M-001' });

  assert.equal(identity?.provider, 'mock-fingerprint');
  assert.equal(identity?.memberId, 'M-001');
  assert.equal(identity?.scanCode, 'MOCK-M-001');
});

test('FingerprintService resolves identity, checks eligibility, and check-ins', async () => {
  const checkInService = {
    ensureReady: async () => undefined,
    checkIn: async (input: { memberId: string }) => ({
      record: { memberId: input.memberId, membershipId: null, memberCode: 'MBR-12', memberName: 'Aom Doe', phone: '0812345678', branch: 'Asoke', packageCode: null, packageName: null, checkedInAt: '2026-05-14 10:00:00', status: 'CheckedIn', remainingVisitsAfter: null },
      preview: { member: { id: '12', fullName: 'Aom' }, currentMembership: null, recentCheckIns: [] },
    }),
  };
  const memberService = {
    getMemberById: async (id: string) => ({ id, firstName: 'Aom', lastName: 'Doe' }),
  };
  const service = new FingerprintService(new CustomProvider() as any, checkInService as any, memberService as any);

  const result = await service.scanAndCheckIn({ fingerprintToken: '12' });

  assert.equal(result.scan.provider, 'custom-mock');
  assert.equal(result.scan.memberId, '12');
  assert.equal(result.checkIn.record.memberId, '12');
});
