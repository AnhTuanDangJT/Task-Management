function sendSuccess(res, message, data = {}, status = 200) {
  return res.status(status).json({ success: true, message, data });
}

function sendError(res, message, error = null, status = 400) {
  const body = { success: false, message };
  if (error) body.error = error;
  return res.status(status).json(body);
}

module.exports = { sendSuccess, sendError };
