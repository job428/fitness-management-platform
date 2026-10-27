import assert from 'node:assert/strict';
import test from 'node:test';

import { parseMemberCreateBody, parseMemberUpdateBody } from '../src/modules/members/member.validation.js';

test('parseMemberCreateBody returns validation errors for missing required fields', () => {
  const result = parseMemberCreateBody({});

  assert.equal(result.value, null);
  assert.deepEqual(
    result.errors.map((error) => error.field).sort(),
    ['birthDate', 'branch', 'firstName', 'gender', 'lastName', 'membership', 'phone', 'startDate'].sort(),
  );
});

test('parseMemberCreateBody accepts a valid payload', () => {
  const result = parseMemberCreateBody({
    firstName: 'Aom',
    lastName: 'Phattaraporn',
    phone: '0812345678',
    gender: 'Female',
    birthDate: '1996-04-10',
    branch: 'Asoke',
    membership: 'Gold 12M',
    startDate: '2026-01-14',
    notes: 'ชอบคลาสโยคะตอนเย็น',
    avatarUrl: '',
  });

  assert.equal(result.errors.length, 0);
  assert.ok(result.value);
  assert.equal(result.value?.firstName, 'Aom');
  assert.equal(result.value?.membership, 'Gold 12M');
});

test('parseMemberUpdateBody accepts the same valid payload shape as create', () => {
  const result = parseMemberUpdateBody({
    firstName: 'Aom',
    lastName: 'Phattaraporn',
    phone: '0812345678',
    gender: 'Female',
    birthDate: '1996-04-10',
    branch: 'Asoke',
    membership: 'Gold 12M',
    startDate: '2026-01-14',
    notes: 'แก้ไขข้อมูล',
    avatarUrl: '',
  });

  assert.equal(result.errors.length, 0);
  assert.ok(result.value);
  assert.equal(result.value?.phone, '0812345678');
});
