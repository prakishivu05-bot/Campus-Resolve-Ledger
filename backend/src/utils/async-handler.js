/**
 * Express middleware wrapper to catch asynchronous errors and forward them to the global error handler.
 * @param {Function} fn - Asynchronous route handler or middleware.
 * @returns {Function} Express route handler.
 */
export const asyncHandler = (fn) => (req, res, next) => {
  Promise.resolve(fn(req, res, next)).catch(next);
};
