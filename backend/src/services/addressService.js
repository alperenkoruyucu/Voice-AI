const prisma = require('../config/prisma');
const ServiceError = require('./serviceError');
const parseId = require('./parseId');

function clearDefault(tx, customerId) {
  return tx.address.updateMany({
    where: { customerId, isDefault: true },
    data: { isDefault: false }
  });
}

function createAddress(customerId, { street, city, isDefault }) {
  const owner = parseId(customerId, 'Invalid customer ID format.');
  if (!street) throw new ServiceError('INVALID_INPUT', 'Street is required.');

  return prisma.$transaction(async tx => {
    if (isDefault) await clearDefault(tx, owner);
    return tx.address.create({
      data: { customerId: owner, street, city: city || 'Istanbul', isDefault: isDefault || false }
    });
  });
}

function updateAddress(customerId, addressId, { street, city, isDefault }) {
  const message = 'Invalid customer or address ID format.';
  const where = { id: parseId(addressId, message), customerId: parseId(customerId, message) };

  return prisma.$transaction(async tx => {
    const current = await tx.address.findFirst({ where });
    if (!current) throw new ServiceError('NOT_FOUND', 'Address not found.');
    if (isDefault === true && !current.isDefault) await clearDefault(tx, where.customerId);
    return tx.address.update({ where, data: { street, city, isDefault } });
  });
}

async function deleteAddress(customerId, addressId) {
  const message = 'Invalid ID formats.';
  const where = { id: parseId(addressId, message), customerId: parseId(customerId, message) };
  const address = await prisma.address.findFirst({ where });
  if (!address) throw new ServiceError('NOT_FOUND', 'Address not found.');
  if (address.isDefault) {
    throw new ServiceError('INVALID_INPUT', 'Cannot delete the default address. Please set another address as default first.');
  }
  await prisma.address.delete({ where: { ...where, isDefault: false } });
}

module.exports = { createAddress, updateAddress, deleteAddress };
