const addresses = require('../services/addressService');

async function createAddress(req, res) {
  const address = await addresses.createAddress(req.params.id, req.body ?? {});
  return res.status(201).json(address);
}

async function updateAddress(req, res) {
  const { id, addressId } = req.params;
  return res.json(await addresses.updateAddress(id, addressId, req.body ?? {}));
}

async function deleteAddress(req, res) {
  await addresses.deleteAddress(req.params.id, req.params.addressId);
  return res.status(204).end();
}

module.exports = { createAddress, updateAddress, deleteAddress };
