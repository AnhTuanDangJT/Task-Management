const AdminLock = require('../../storage/models/AdminLock');

const FROZEN_MESSAGE = 'Admin is frozen. Unfreeze it on the control page.';

/** If the database cannot be read this throws, so the admin request fails too. */
async function isAdminFrozen() {
  const lock = await AdminLock.findById('admin').lean();
  return Boolean(lock?.frozen);
}

module.exports = { isAdminFrozen, FROZEN_MESSAGE };
