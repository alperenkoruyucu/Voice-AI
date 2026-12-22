const orders = require('../services/orderService');

async function createOrder(req, res) {
  const { order, replayed } = await orders.submitOrder(req.body, req.get('Idempotency-Key'));
  if (replayed) res.set('Idempotency-Replayed', 'true');
  return res.status(replayed ? 200 : 201).json(order);
}

async function getOrders(req, res) {
  return res.json(await orders.getOrders(req.query));
}

async function getOrderById(req, res) {
  return res.json(await orders.getOrderById(req.params.id));
}

async function updateOrderStatus(req, res) {
  return res.json(await orders.updateOrderStatus(req.params.id, req.body?.status));
}

async function getDashboardStats(req, res) {
  return res.json(await orders.getDashboardStats());
}

module.exports = { createOrder, getOrders, getOrderById, updateOrderStatus, getDashboardStats };
