export function httpError(status, message, { expose = status < 500 } = {}) {
  const error = new Error(message);
  error.status = status;
  error.expose = expose;
  return error;
}
