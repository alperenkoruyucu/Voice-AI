const prisma = require('../config/prisma');
const logger = require('../config/logger');
const menu = require('./menuService');
const parseId = require('./parseId');
const ServiceError = require('./serviceError');
const { itemsSchema, createOrderSchema, orderQuerySchema, idempotencyKey } = require('../validators/orderValidator');

const transitions = {
  RECEIVED: ['PREPARING', 'CANCELLED'],
  PREPARING: ['DELIVERING', 'CANCELLED'],
  DELIVERING: ['COMPLETED'],
  COMPLETED: [],
  CANCELLED: []
};
const customerSummary = { select: { name: true, phoneNumber: true } };
const orderResponse = {
  omit: { paymentUrl: true },
  include: { items: { orderBy: { id: 'asc' } }, customer: customerSummary, address: true }
};

async function quoteOrder(items) {
  return priceItems(itemsSchema.parse(items));
}

// A quote does not create an order. Always reprice at confirmation using the current menu.
async function priceItems(items) {
  const distinctIds = [...new Set(items.map(item => item.menuItemId))];
  const available = await menu.getAvailableItems(distinctIds);
  const prices = new Map(available.map(item => [item.id, item.price]));
  if (prices.size !== distinctIds.length) {
    throw new ServiceError('INVALID_INPUT', 'One or more requested menu items are unavailable or do not exist.');
  }
  const lines = items.map(({ menuItemId, quantity }) => {
    const unitPrice = prices.get(menuItemId);
    return { menuItemId, quantity, unitPrice, subtotal: unitPrice * quantity };
  });
  return { items: lines, totalAmount: lines.reduce((sum, line) => sum + line.subtotal, 0) };
}

function basketSignature(items) {
  // Order of lines is immaterial, but preserve separate lines for the same product.
  return items.map(({ menuItemId, quantity }) => `${menuItemId}:${quantity}`).sort().join(',');
}

async function findConfirmation(key, input) {
  const confirmation = await prisma.orderConfirmation.findUnique({
    where: { key }, select: { order: orderResponse }
  });
  if (!confirmation) return null;
  const { order } = confirmation;
  if (order.customerId !== input.customerId || order.addressId !== input.addressId ||
      basketSignature(order.items) !== basketSignature(input.items)) {
    throw new ServiceError('CONFLICT', 'This idempotency key was already used for a different order.');
  }
  return { order, replayed: true };
}

async function submitOrder(input, headerKey) {
  const data = createOrderSchema.parse(input);
  const { customerId, addressId, items } = data;
  const key = headerKey === undefined ? data.idempotencyKey : idempotencyKey.parse(headerKey);
  if (data.idempotencyKey && key !== data.idempotencyKey) {
    throw new ServiceError('INVALID_INPUT', 'Idempotency keys in the header and body must match.');
  }
  if (key) {
    // A confirmed order must still replay after prices or availability change.
    const existing = await findConfirmation(key, data);
    if (existing) return existing;
  }

  // The address foreign key also establishes that the customer exists.
  const owned = await prisma.address.findFirst({
    where: { id: addressId, customerId }, select: { id: true }
  });
  if (!owned) throw new ServiceError('NOT_FOUND', 'Customer or specified Address not found.');

  const quote = await priceItems(items);
  try {
    // Prisma commits the order, lines and unique confirmation in one nested write.
    const order = await prisma.order.create({
      data: {
        customerId, addressId, status: 'RECEIVED',
        totalAmount: quote.totalAmount, items: { create: quote.items },
        ...(key && { confirmation: { create: { key } } })
      },
      ...orderResponse
    });
    return { order, replayed: false };
  } catch (err) {
    if (key && err.code === 'P2002') {
      // A concurrent request won the key; our entire nested write was rolled back.
      const winner = await findConfirmation(key, data);
      if (winner) return winner;
    }
    throw err;
  }
}

async function createOrder(input) {
  return (await submitOrder(input)).order;
}

async function getOrders(query = {}) {
  const { page: currentPage, limit: itemsPerPage, status, date } = orderQuerySchema.parse(query);
  const where = {};
  if (status) where.status = status;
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

module.exports = { quoteOrder, createOrder, submitOrder, getOrders, getOrderById, updateOrderStatus, getDashboardStats };
