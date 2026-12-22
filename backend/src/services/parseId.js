const ServiceError = require('./serviceError');
const { positiveInt } = require('../validators/common');

function parseId(value, message) {
  const result = positiveInt.safeParse(value);
  if (!result.success) throw new ServiceError('INVALID_INPUT', message);
  return result.data;
}

module.exports = parseId;
