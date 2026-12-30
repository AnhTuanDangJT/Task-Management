const AdminLock = require('../../storage/models/AdminLock');
const { sendError } = require('../utils/response.utils');

/** True while the site is closed from the control page. */
async function isInMaintenance() {
  const lock = await AdminLock.findById('admin').lean();
  return Boolean(lock?.maintenance);
}

/** Closes the whole API to everyone, admins included. */
async function maintenanceGate(_req, res, next) {
  try {
    if (await isInMaintenance()) {
      return sendError(res, 'We will be back soon.', 'The site is under maintenance', 503);
    }
    return next();
  } catch (error) {
    return next(error);
  }
}

module.exports = { isInMaintenance, maintenanceGate };
