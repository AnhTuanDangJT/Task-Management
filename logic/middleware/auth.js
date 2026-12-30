const jwt = require('jsonwebtoken');
const User = require('../../storage/models/User');
const { sendError } = require('../utils/response.utils');

async function auth(req, res, next) {
  try {
    const header = req.headers.authorization;
    if (!header || !header.startsWith('Bearer ')) {
      return sendError(res, 'Authentication required', 'No token provided', 401);
    }

    const token = header.split(' ')[1];
    const secret = process.env.JWT_SECRET?.trim();
    if (!secret) {
      return sendError(res, 'Server misconfigured', 'JWT secret not configured', 500);
    }

    const decoded = jwt.verify(token, secret);

    const user = await User.findById(decoded.id).select('-passwordHash');
    if (!user) {
      return sendError(res, 'Authentication failed', 'User not found', 401);
    }

    if ((decoded.v || 0) !== (user.sessionVersion || 0)) {
      return sendError(res, 'Authentication failed', 'Please log in again', 401);
    }

    req.user = {
      id: user._id.toString(),
      email: user.email,
      name: user.name,
      role: user.role || 'user',
    };

    next();
  } catch (error) {
    return sendError(res, 'Authentication failed', error.message, 401);
  }
}

module.exports = auth;
