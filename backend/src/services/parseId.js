const ServiceError = require('./serviceError');

function parseId(value, message) {
  const id = Number.parseInt(value, 10);
  if (Number.isNaN(id)) throw new ServiceError('INVALID_INPUT', message);
  return id;
}

module.exports = parseId;
