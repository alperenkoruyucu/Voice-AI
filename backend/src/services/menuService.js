const prisma = require('../config/prisma');
const logger = require('../config/logger');
const parseId = require('./parseId');
const ServiceError = require('./serviceError');
const { createMenuItemSchema, updateMenuItemSchema } = require('../validators/menuValidator');

function getFullMenu() {
  return prisma.menuCategory.findMany({
    include: { items: { orderBy: { id: 'asc' } } },
    orderBy: { id: 'asc' }
  });
}

function getAvailableItems(ids) {
  return prisma.menuItem.findMany({
    where: { id: { in: ids }, isAvailable: true },
    select: { id: true, price: true }
  });
}

async function getMenuItemById(itemId) {
  const id = parseId(itemId, 'Invalid item ID format.');
  const item = await prisma.menuItem.findUnique({ where: { id }, include: { category: true } });
  if (!item) throw new ServiceError('NOT_FOUND', 'Menu item not found.');
  return item;
}

async function createMenuItem(input) {
  const data = createMenuItemSchema.parse(input);
  const category = await prisma.menuCategory.findUnique({ where: { id: data.categoryId } });
  if (!category) throw new ServiceError('NOT_FOUND', 'Target category does not exist.');
  return prisma.menuItem.create({ data });
}

async function updateMenuItem(itemId, input) {
  const id = parseId(itemId, 'Invalid item ID format.');
  const data = updateMenuItemSchema.parse(input);
  try {
    return await prisma.menuItem.update({ where: { id }, data });
  } catch (err) {
    if (err.code === 'P2025') throw new ServiceError('NOT_FOUND', 'Menu item not found to update.');
    if (err.code === 'P2003') throw new ServiceError('NOT_FOUND', 'Target category does not exist.');
    throw err;
  }
}

async function deleteMenuItem(itemId) {
  const id = parseId(itemId, 'Invalid item ID format.');
  const item = await prisma.menuItem.findUnique({ where: { id } });
  if (!item) throw new ServiceError('NOT_FOUND', 'Menu item not found.');

  const active = await prisma.orderItem.count({
    where: { menuItemId: id, order: { status: { in: ['RECEIVED', 'PREPARING', 'DELIVERING'] } } }
  });
  if (!active) {
    try {
      await prisma.menuItem.delete({ where: { id } });
      return null;
    } catch (err) {
      // An existing order line must keep its menu reference, even after delivery.
      if (err.code !== 'P2003') throw err;
    }
  }

  const disabled = await prisma.menuItem.update({ where: { id }, data: { isAvailable: false } });
  logger.warn({ itemId: id }, 'Menu item retained for existing orders');
  return {
    message: active
      ? 'Item is currently part of an active order. Soft-deleted (is_available set to false) instead of hard deletion.'
      : 'Item exists in historical completed orders. Soft-deleted to preserve accounting records.',
    item: disabled
  };
}

module.exports = { getFullMenu, getAvailableItems, getMenuItemById, createMenuItem, updateMenuItem, deleteMenuItem };
