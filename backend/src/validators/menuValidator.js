const { z } = require('zod');
const { positiveInt, partialUpdate } = require('./common');

const price = z.union([z.number(), z.string()])
  .refine(value => /^\d{1,8}(\.\d{1,2})?$/.test(String(value)), {
    message: 'Expected a price with up to eight whole digits and two decimal places.'
  })
  .transform(Number)
  .pipe(z.number().positive());

const createMenuItemSchema = z.object({
  categoryId: positiveInt,
  name: z.string().trim().min(1).max(150),
  price,
  isAvailable: z.boolean().optional()
});

module.exports = { createMenuItemSchema, updateMenuItemSchema: partialUpdate(createMenuItemSchema) };
