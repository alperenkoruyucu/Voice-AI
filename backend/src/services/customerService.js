const prisma = require('../config/prisma');
const ServiceError = require('./serviceError');
const parseId = require('./parseId');

function listCustomers(search) {
  return prisma.customer.findMany({
    where: search ? {
      OR: [
        { name: { contains: search, mode: 'insensitive' } },
        { phoneNumber: { contains: search } }
      ]
    } : undefined,
    include: search ? undefined : { addresses: true },
    orderBy: { createdAt: 'desc' }
  });
}

async function getCustomerByPhone(phone) {
  const customer = await prisma.customer.findUnique({
    where: { phoneNumber: phone.trim() },
    include: { addresses: { orderBy: { isDefault: 'desc' } } }
  });
  if (!customer) throw new ServiceError('NOT_FOUND', 'Customer not found with the provided phone number.');
  return customer;
}

function createCustomer({ phoneNumber, name, email, street, city }) {
  return prisma.customer.create({
    data: {
      phoneNumber, name, email,
      addresses: { create: { street, city: city || 'Istanbul', isDefault: true } }
    },
    include: { addresses: true }
  });
}

async function getCustomerById(customerId) {
  const id = parseId(customerId, 'Invalid customer ID format. Must be an integer.');
  const customer = await prisma.customer.findUnique({
    where: { id },
    include: {
      addresses: { orderBy: { isDefault: 'desc' } },
      orders: {
        orderBy: { createdAt: 'desc' },
        omit: { paymentUrl: true },
        include: { items: { include: { menuItem: { select: { name: true } } } } }
      }
    }
  });
  if (!customer) throw new ServiceError('NOT_FOUND', 'Customer not found.');
  return customer;
}

async function updateCustomer(customerId, { name, email }) {
  const id = parseId(customerId, 'Invalid customer ID format.');
  try {
    return await prisma.customer.update({ where: { id }, data: { name, email } });
  } catch (err) {
    if (err.code === 'P2025') throw new ServiceError('NOT_FOUND', 'Customer not found to update.');
    if (err.code === 'P2002') throw new ServiceError('INVALID_INPUT', 'This email is already in use by another customer.');
    throw err;
  }
}

module.exports = { listCustomers, getCustomerByPhone, createCustomer, getCustomerById, updateCustomer };
