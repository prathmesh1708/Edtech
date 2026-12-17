export const notFound = (req, res, next) => {
  const error = new Error(`Not Found - ${req.originalUrl}`);
  res.status(404);
  next(error);
};

// Errors caused by the request itself (a malformed id, a failed validation, a value
// that must be unique, unparseable JSON) are for the client to fix, so they get a 4xx
// with a readable message instead of a 500.
const clientError = (err) => {
  if (err?.name === 'CastError') {
    return { status: 400, message: err.path === '_id' ? 'Invalid id' : `Invalid value for ${err.path}` };
  }
  if (err?.name === 'ValidationError') {
    const messages = Object.values(err.errors || {}).map((e) => e.message);
    return { status: 400, message: messages.join(' ') || err.message };
  }
  if (err?.code === 11000) {
    const field = Object.keys(err.keyValue || err.keyPattern || {})[0];
    return { status: 409, message: field ? `That ${field} is already in use.` : 'That record already exists.' };
  }
  // body-parser marks its own errors: 400 for bad JSON, 413 for a body over the limit.
  const status = err?.status ?? err?.statusCode;
  if (Number.isInteger(status) && status >= 400 && status < 500) {
    return { status, message: err.type === 'entity.parse.failed' ? 'Malformed JSON in request body' : err.message };
  }
  return null;
};

export const errorHandler = (err, req, res, next) => {
  let statusCode = res.statusCode >= 400 ? res.statusCode : 500;
  let { message } = err;
  if (statusCode === 500) {
    const mapped = clientError(err);
    if (mapped) ({ status: statusCode, message } = mapped);
  }
  if (statusCode >= 500) {
    console.error(`[${req.method} ${req.originalUrl}] ${err.name}: ${err.message}`);
    if (process.env.NODE_ENV !== 'production') console.error(err.stack);
  }
  res.status(statusCode);
  res.json({
    message,
    stack: process.env.NODE_ENV === 'production' ? null : err.stack,
  });
};
