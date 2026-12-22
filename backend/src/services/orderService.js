const prisma = require('../config/prisma');
const logger = require('../config/logger');
const menu = require('./menuService');
const parseId = require('./parseId');
const ServiceError = require('./serviceError');

const transitions = {
  RECEIVED: ['PREPARING', 'CANCELLED'],
  PREPARING: ['DELIVERING', 'CANCELLED'],
  DELIVERING: ['COMPLETED'],
  COMPLETED: [],
  CANCELLED: []
};
const customerSummary = { select: { name: true, phoneNumber: true } };

function requireItems(items) {
  if (!Array.isArray(items) || !items.length) {
    throw new ServiceError('INVALID_INPUT', 'Order must contain at least one item.');
  }
}

// A quote does not create an order. Always reprice at confirmation using the current menu.
async function quoteOrder(items) {
  requireItems(items);
  const unavailable = 'One or more requested menu items are unavailable or do not exist.';
  const ids = items.map(item => parseId(item?.menuItemId, unavailable));
  const distinctIds = [...new Set(ids)];
  const available = await menu.getAvailableItems(distinctIds);
  const prices = new Map(available.map(item => [item.id, item.price]));
  if (prices.size !== distinctIds.length) throw new ServiceError('INVALID_INPUT', unavailable);

  const lines = items.map((item, index) => {
    const menuItemId = ids[index];
    const quantity = parseInt(item.quantity, 10);
    if (Number.isNaN(quantity) || quantity <= 0) {
      throw new ServiceError('INVALID_INPUT', 'Item quantities must be positive integers.');
    }
    const unitPrice = prices.get(menuItemId);
    return { menuItemId, quantity, unitPrice, subtotal: unitPrice * quantity };
  });
  return { items: lines, totalAmount: lines.reduce((sum, line) => sum + line.subtotal, 0) };
}

async function createOrder({ customerId, addressId, items }) {
  requireItems(items);
  const customer = parseId(customerId, 'Invalid customer ID format.');
  const address = parseId(addressId, 'Invalid address ID format.');
  // The address foreign key also establishes that the customer exists.
  const owned = await prisma.address.findFirst({
    where: { id: address, customerId: customer }, select: { id: true }
  });
  if (!owned) throw new ServiceError('NOT_FOUND', 'Customer or specified Address not found.');

  const quote = await quoteOrder(items);
  return prisma.order.create({
    data: {
      customerId: customer, addressId: address, status: 'RECEIVED',
      totalAmount: quote.totalAmount, items: { create: quote.items }
    },
    include: { items: true, customer: customerSummary, address: true }
  });
}

async function getOrders({ page, limit, status, date } = {}) {
  const currentPage = parseInt(page, 10) || 1;
  const itemsPerPage = parseInt(limit, 10) || 10;
  const where = {};
  if (status) where.status = status.toUpperCase();
  if (date) {
    where.createdAt = {
      gte: new Date(`${date}T00:00:00.000Z`),
      lte: new Date(`${date}T23:59:59.999Z`)
    };
  }
  const [data, totalItems] = await prisma.$transaction([
    prisma.order.findMany({
      where,
      omit: { paymentUrl: true },
      skip: (currentPage - 1) * itemsPerPage,
      take: itemsPerPage,
      orderBy: { createdAt: 'desc' },
      include: { customer: customerSummary }
    }),
    prisma.order.count({ where })
  ]);
  return {
    data,
    meta: { totalItems, currentPage, itemsPerPage, totalPages: Math.ceil(totalItems / itemsPerPage) }
  };
}

async function getOrderById(orderId) {
  const id = parseId(orderId, 'Invalid order ID.');
  const order = await prisma.order.findUnique({
    where: { id },
    omit: { paymentUrl: true },
    include: {
      customer: true, address: true,
      items: { include: { menuItem: { select: { name: true } } } }
    }
  });
  if (!order) throw new ServiceError('NOT_FOUND', 'Order not found.');
  return order;
}

async function updateOrderStatus(orderId, status) {
  const required = 'Order ID and target status are required.';
  const id = parseId(orderId, required);
  if (!status || typeof status !== 'string') throw new ServiceError('INVALID_INPUT', required);
  const order = await prisma.order.findUnique({ where: { id }, select: { status: true } });
  if (!order) throw new ServiceError('NOT_FOUND', 'Order not found.');

  const target = status.toUpperCase();
  const allowed = transitions[order.status];
  if (!allowed.includes(target)) {
    throw new ServiceError('INVALID_INPUT',
      `Invalid status transition. Cannot change order from '${order.status}' to '${target}'. Allowed transitions from current state: [${allowed.join(', ')}]`);
  }
  try {
    const updated = await prisma.order.update({
      where: { id, status: order.status },
      omit: { paymentUrl: true },
      data: { status: target }
    });
    logger.info(`Order #${id} transitioned: ${order.status} -> ${target}`);
    return updated;
  } catch (err) {
    if (err.code === 'P2025') throw new ServiceError('CONFLICT', 'Sipariş durumu değişti. Lütfen yenileyin.');
    throw err;
  }
}

async function getDashboardStats() {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const [todayOrderCount, pendingOrderCount, revenue] = await Promise.all([
    prisma.order.count({ where: { createdAt: { gte: today } } }),
    prisma.order.count({ where: { status: 'RECEIVED' } }),
    prisma.order.aggregate({ _sum: { totalAmount: true }, where: { status: { not: 'CANCELLED' } } })
  ]);
  return { todayOrderCount, pendingOrderCount, totalRevenue: Number(revenue._sum.totalAmount ?? 0) };
}

module.exports = { quoteOrder, createOrder, getOrders, getOrderById, updateOrderStatus, getDashboardStats };
