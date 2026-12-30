const User = require('../../storage/models/User');
const { sendError } = require('../utils/response.utils');
const { isAdminFrozen, FROZEN_MESSAGE } = require('../services/admin-lock.service');

/**
 * Require an authenticated admin user.
 * Use after the normal auth middleware.
 */
async function requireAdmin(req, res, next) {
  try {
    const user = await User.findById(req.user.id).select('role');
    if (!user || user.role !== 'admin') {
      return sendError(res, 'Forbidden', 'Admin access required', 403);
    }
    if (await isAdminFrozen()) {
      return sendError(res, FROZEN_MESSAGE, FROZEN_MESSAGE, 403);
    }
    req.user.role = 'admin';
    return next();
  } catch (error) {
    return next(error);
  }
}

module.exports = requireAdmin;
