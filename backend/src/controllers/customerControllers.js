const customers = require('../services/customerService');

async function getCustomerByPhone(req, res) {
  const { phone, search } = req.query;
  if (search || !phone) return res.json(await customers.listCustomers(search));
  // An unescaped leading '+' is decoded as a space in query parameters.
  return res.json(await customers.getCustomerByPhone(phone.replace(/^ /, '+')));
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
