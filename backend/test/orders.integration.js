const { test } = require('node:test');
const assert = require('node:assert/strict');
const integrationApp = require('./integrationApp');

test('Restaurant API contracts', async t => {
  const { prisma, api, authorization } = await integrationApp(t);
  async function request(method, path, expected, body) {
    const response = await fetch(api + path, {
      method, headers: { authorization, 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    assert.equal(response.status, expected, `${method} ${path}`);
    if (expected !== 204) return response.json();
    assert.equal(await response.text(), '');
  }

  const customer = await request('POST', '/customers', 201, {
    name: 'Test Customer', street: 'Test Street', phoneNumber: '+905550000001'
  });
  const customerPath = `/customers/${customer.id}`;
  const addressId = customer.addresses[0].id;
  const category = await prisma.menuCategory.create({ data: { name: 'Dinner' } });
  const menuItem = { name: 'Pizza', price: 120, categoryId: category.id };
  const item = await request('POST', '/menu/items', 201, menuItem);
  const itemPath = `/menu/items/${item.id}`;
  const basket = {
    customerId: customer.id, addressId,
    items: [{ menuItemId: item.id, quantity: 2, unitPrice: 1 }], totalAmount: 2
  };

  await t.test('customer lookup, search, updates and default address protection', async () => {
    const found = await request('GET', '/customers?phone=%2B905550000001', 200);
    assert.equal(found.id, customer.id);
    assert.equal((await request('GET', '/customers?phone=+905550000001', 200)).id, customer.id);
    assert.equal(found.addresses[0].isDefault, true);
    assert.equal((await request('GET', '/customers?search=test', 200))[0].id, customer.id);
    const updated = await request('PUT', customerPath, 200, { name: 'Updated' });
    assert.equal(updated.name, 'Updated');
    const path = `${customerPath}/addresses`;
    await request('DELETE', `${path}/${addressId}`, 400);
    const other = await request('POST', path, 201, { street: 'Another street' });
    await request('DELETE', `${path}/${other.id}`, 204);
  });

  await t.test('unavailable items and invalid quantities cannot create orders', async () => {
    const invalid = await request('POST', '/orders', 400, { ...basket, items: [{ menuItemId: item.id, quantity: 0 }] });
    assert.deepEqual(invalid, { error: 'Item quantities must be positive integers.' });
    await request('POST', '/orders', 404, { ...basket, customerId: customer.id + 100 });
    await request('PUT', itemPath, 200, { isAvailable: false });
    await request('POST', '/orders', 400, basket);
    await request('PUT', itemPath, 200, { isAvailable: true });
    assert.equal(await prisma.order.count(), 0);
  });

  const order = await request('POST', '/orders', 201, basket);
  const path = `/orders/${order.id}`;
  await t.test('price snapshots, pagination, dashboard and private checkout URL', async () => {
    assert.equal(order.totalAmount, 240);
    assert.equal(order.items[0].unitPrice, 120);
    await request('PUT', itemPath, 200, { price: 150 });
    await prisma.order.update({ where: { id: order.id }, data: { paymentUrl: 'https://example.org/private' } });
    const detail = await request('GET', path, 200);
    assert.equal(detail.items[0].subtotal, 240);
    assert.equal(detail.items[0].menuItem.name, 'Pizza');
    const list = await request('GET', '/orders?status=received&limit=1', 200);
    assert.deepEqual(list.meta, { currentPage: 1, itemsPerPage: 1, totalItems: 1, totalPages: 1 });
    const history = await request('GET', customerPath, 200);
    for (const record of [list.data[0], detail, history.orders[0]]) {
      assert.equal(record.id, order.id);
      assert.equal('paymentUrl' in record, false);
    }
    assert.equal((await request('GET', '/orders/stats', 200)).pendingOrderCount, 1);
  });

  await t.test('only valid transitions advance orders; referenced menu items are retained', async () => {
    const transition = (status, code) => request('PATCH', `${path}/status`, code, { status });
    await transition('COMPLETED', 400);
    const active = await request('DELETE', itemPath, 200);
    assert.equal(active.item.isAvailable, false);
    for (const status of ['PREPARING', 'DELIVERING', 'COMPLETED']) {
      const result = await transition(status, 200);
      assert.equal(result.status, status);
      assert.equal('paymentUrl' in result, false);
    }
    await transition('CANCELLED', 400);
    assert.equal((await request('DELETE', itemPath, 200)).item.id, item.id);
    const unused = await request('POST', '/menu/items', 201, { ...menuItem, name: 'Unused' });
    await request('DELETE', `/menu/items/${unused.id}`, 204);
    await request('GET', `/menu/items/${unused.id}`, 404);
  });

  await t.test('address edits are scoped to the customer and transfer the default atomically', async () => {
    const address = await request('POST', `${customerPath}/addresses`, 201, { street: 'New street' });
    await request('PUT', `/customers/${customer.id + 100}/addresses/${address.id}`, 404, { isDefault: true });
    const edited = await request('PUT', `${customerPath}/addresses/${address.id}`, 200, { isDefault: true });
    assert.equal(edited.street, 'New street');
    const { addresses } = await request('GET', customerPath, 200);
    assert.deepEqual(addresses.filter(a => a.isDefault).map(a => a.id), [address.id]);
  });
});
