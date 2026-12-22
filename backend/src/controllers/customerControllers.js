const customers = require('../services/customerService');
const { customerQuerySchema } = require('../validators/customerValidator');

async function getCustomerByPhone(req, res) {
  const { phone, search } = customerQuerySchema.parse(req.query);
  if (search || !phone) return res.json(await customers.listCustomers(search));
  return res.json(await customers.getCustomerByPhone(phone));
}

async function createCustomer(req, res) {
  const customer = await customers.createCustomer(req.body);
  return res.status(201).json(customer);
}

async function getCustomerById(req, res) {
  return res.json(await customers.getCustomerById(req.params.id));
}

async function updateCustomer(req, res) {
  return res.json(await customers.updateCustomer(req.params.id, req.body ?? {}));
}

module.exports = { getCustomerByPhone, createCustomer, getCustomerById, updateCustomer };
