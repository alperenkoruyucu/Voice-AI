const { z } = require('zod');
const { OrderStatus } = require('@prisma/client');
const { positiveInt } = require('./common');

const status = z.string().toUpperCase().pipe(z.enum(OrderStatus));
const idempotencyKey = z.string().min(1).max(128).regex(/^[A-Za-z0-9._:-]+$/);

// Strip client-supplied prices and totals before pricing or comparing retries.
const itemsSchema = z.array(z.object({
  menuItemId: positiveInt,
  quantity: positiveInt.pipe(z.number().max(999))
})).min(1).max(100);

const createOrderSchema = z.object({
  customerId: positiveInt,
  addressId: positiveInt,
  items: itemsSchema,
  idempotencyKey: idempotencyKey.optional()
});

const orderQuerySchema = z.strictObject({
  page: positiveInt.default(1),
  limit: positiveInt.pipe(z.number().max(100)).default(10),
  status: status.optional(),
  date: z.iso.date().optional()
}).refine(({ page, limit }) => (page - 1) * limit <= 2147483647, {
  path: ['page'], message: 'Page offset is too large.'
});

const orderStatusSchema = z.strictObject({ status });

module.exports = { itemsSchema, createOrderSchema, orderQuerySchema, orderStatusSchema, idempotencyKey };
