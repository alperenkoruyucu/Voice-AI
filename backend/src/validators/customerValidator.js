const { z } = require('zod');
const { partialUpdate } = require('./common');

const phoneNumber = z.string().regex(/^\+90[0-9]{10}$/, 'Use +90 followed by ten digits.');
const name = z.string().trim().min(2).max(50);
const email = z.string().trim().max(254).email();
const street = z.string().trim().min(5).max(200);
const city = z.string().trim().min(1).max(50);

const createCustomerSchema = z.object({
  phoneNumber, name: name.optional(), email: email.optional(), street, city: city.optional()
});

const updateCustomerSchema = partialUpdate(z.object({ name: name.nullable(), email: email.nullable() }));
const createAddressSchema = z.object({ street, city: city.optional(), isDefault: z.boolean().optional() });
const updateAddressSchema = partialUpdate(createAddressSchema);

const customerQuerySchema = z.strictObject({
  // An unescaped '+' in a query parameter is decoded as a space.
  phone: z.string().transform(value => value.replace(/^ /, '+')).pipe(phoneNumber).optional(),
  search: z.string().trim().min(1).max(100).optional()
});

module.exports = {
  createCustomerSchema, updateCustomerSchema, customerQuerySchema, createAddressSchema, updateAddressSchema
};