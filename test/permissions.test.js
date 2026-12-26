import test from 'node:test';
import assert from 'node:assert/strict';
import { permissionsForRole } from '../src/middleware/auth.js';

test('super administrator receives full permission sentinel', () => {
  assert.deepEqual(permissionsForRole('super-admin'), ['*']);
});

test('product manager cannot access payment settings or administrator management', () => {
  const granted = permissionsForRole('product-manager');
  assert.ok(granted.includes('products.create'));
  assert.ok(!granted.includes('payments.manage'));
  assert.ok(!granted.includes('users.manage'));
});

test('marketing manager can edit ads but cannot manage administrators', () => {
  const granted = permissionsForRole('marketing-manager');
  assert.ok(granted.includes('ads.edit'));
  assert.ok(!granted.includes('users.manage'));
});

test('enquiry manager can process enquiries and booking requests, but not products', () => {
  const granted = permissionsForRole('enquiry-manager');
  assert.ok(granted.includes('enquiries.manage'));
  assert.ok(granted.includes('bookings.manage'));
  assert.ok(granted.includes('orders.manage'));
  assert.ok(!granted.includes('products.edit'));
  assert.ok(!granted.includes('payments.view'));
});

test('unassigned administrator receives no implicit permissions', () => {
  assert.deepEqual(permissionsForRole('administrator'), []);
  assert.deepEqual(permissionsForRole('unknown-role'), []);
});
