const { z } = require('zod');

// Accept decimal strings from routes/forms, but never coerce arrays, booleans or partial IDs.
const positiveInt = z.union([z.number(), z.string().regex(/^\d+$/).transform(Number)])
  .pipe(z.int().positive().max(2147483647));

function partialUpdate(schema) {
  return schema.partial().refine(data => Object.keys(data).length > 0, {
    message: 'At least one editable field is required.'
  });
}

module.exports = { positiveInt, partialUpdate };
