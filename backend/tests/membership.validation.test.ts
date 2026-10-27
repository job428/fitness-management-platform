import assert from 'node:assert/strict';
import test from 'node:test';

import { parseMembershipBody, parseMembershipListQuery } from '../src/modules/memberships/membership.validation.js';

test('parseMembershipBody validates required fields', () => {
  const result = parseMembershipBody({});

  assert.equal(result.value, null);
  assert.deepEqual(result.errors.map((error) => error.field).sort(), ['memberId', 'packageId', 'startDate'].sort());
});

test('parseMembershipBody accepts a valid payload', () => {
  const result = parseMembershipBody({
    memberId: 'MBR-2026-0001',
    packageId: 2,
    startDate: '2026-05-14',
    remark: 'test',
  });

  assert.equal(result.errors.length, 0);
  assert.ok(result.value);
  assert.equal(result.value?.status, 'Active');
});

test('parseMembershipListQuery parses member and pagination filters', () => {
  const result = parseMembershipListQuery({ page: '2', limit: '10', memberId: '7', status: 'Active', q: 'VIP' });

  assert.equal(result.errors.length, 0);
  assert.ok(result.value);
  assert.equal(result.value?.page, 2);
  assert.equal(result.value?.memberId, 7);
});
