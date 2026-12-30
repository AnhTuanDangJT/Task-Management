const AdminAction = require('../../storage/models/AdminAction');

/** Records what an admin account did. A failed record never stops the request itself. */
async function logAdminAction(req, actor, action, detail = '') {
  try {
    await AdminAction.create({
      actorId: actor._id || actor.id,
      actorEmail: actor.email,
      action,
      detail,
      ip: req.ip || '',
    });
  } catch (error) {
    console.error('[admin-log]', error.message);
  }
}

module.exports = { logAdminAction };
