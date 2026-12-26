import test from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import Order from '../src/models/Order.js';

test('quote order records product snapshots without requiring a made-up price', async () => {
  const order = new Order({
    reference: 'RG-TEST-1',
    customerName: 'Test customer',
    phone: '+254700000000',
    items: [{ product: new mongoose.Types.ObjectId(), slug: 'barber-chair', name: 'Barber chair', quantity: 1, unitPrice: null, priceOnRequest: true }]
  });
  await assert.doesNotReject(() => order.validate());
  assert.equal(order.items[0].priceOnRequest, true);
  assert.equal(order.status, 'new');
});

test('quote order rejects zero-quantity line items', async () => {
  const order = new Order({
    reference: 'RG-TEST-2',
    customerName: 'Test customer',
    phone: '+254700000000',
    items: [{ product: new mongoose.Types.ObjectId(), slug: 'barber-chair', name: 'Barber chair', quantity: 0, priceOnRequest: true }]
  });
  await assert.rejects(() => order.validate());
});
