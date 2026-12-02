const ApiError = require('../utils/ApiError');

const notFound = (req, res, next) => {
  if (req.originalUrl.startsWith('/api')) {
    return next(new ApiError(404, `API route not found: ${req.method} ${req.originalUrl}`));
  }
  return next();
};

// eslint-disable-next-line no-unused-vars
const errorHandler = (err, req, res, next) => {
  let error = err;

  if (err.name === 'ValidationError') {
    const details = Object.values(err.errors).map((item) => ({
      field: item.path,
      message: item.message,
    }));
    error = new ApiError(400, 'Please check the submitted information.', details);
  } else if (err.name === 'CastError') {
    error = new ApiError(400, `Invalid value for ${err.path}.`);
  } else if (err.code === 11000) {
    const field = Object.keys(err.keyValue || {})[0] || 'field';
    error = new ApiError(409, `A record with that ${field} already exists.`);
  } else if (err.type === 'entity.parse.failed') {
    error = new ApiError(400, 'The request body contains invalid JSON.');
  }

  const statusCode = error.statusCode || 500;

  if (statusCode >= 500) {
    console.error('[server error]', err);
  }

  res.status(statusCode).json({
    success: false,
    message: statusCode >= 500 ? 'Something went wrong on the server.' : error.message,
    ...(error.details ? { details: error.details } : {}),
    ...(process.env.NODE_ENV === 'development' && statusCode >= 500
      ? { stack: err.stack }
      : {}),
  });
};

module.exports = { notFound, errorHandler };
