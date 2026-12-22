const logger = require('../config/logger');
const { ZodError } = require('zod');
const ServiceError = require('../services/serviceError');

const serviceStatus = {
    INVALID_INPUT: 400,
    NOT_FOUND: 404,
    CONFLICT: 409,
    CHECKOUT_INPUT: 422,
    PROVIDER_UNAVAILABLE: 502
};

function errorHandler(err, req, res, next) {
    if (res.headersSent) return next(err);
    if (err.type === 'entity.parse.failed') {
        return res.status(400).json({ error: 'Malformed request body.' });
    }
    if (err.type === 'entity.too.large' || err.type === 'parameters.too.many') {
        return res.status(413).json({ error: 'Request body too large.' });
    }
    if (err instanceof ServiceError && serviceStatus[err.code]) {
        return res.status(serviceStatus[err.code]).json({ error: err.message, ...err.details });
    }

    if (err instanceof ZodError) {
        const formattedErrors = err.issues.map(e => ({
            field: e.path.join('.'),
            message: e.message
        }));
        return res.status(400).json({
            error: 'Input Validation failed',
            details: formattedErrors
        });
    }

    if (err.code === 'P2002') {
        return res.status(400).json({ error: 'A record with this unique attribute already exists'})
    }

    if (err.code === 'P2003') {
        return res.status(409).json({ error: 'Operation conflicts with a related record.' });
    }

    if (err.code === 'P2025') {
        return res.status(404).json({ error: 'Requested resource not found in database.' })
    }

    logger.error(err, '❌ Unhandled Exception:');
    return res.status(500).json({ error: 'Internal server error' });
}

module.exports = errorHandler;