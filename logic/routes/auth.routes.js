const express = require('express');
const bcrypt = require('bcrypt');
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const { z } = require('zod');
const User = require('../../storage/models/User');
const Task = require('../../storage/models/Task');
const ScheduleBlock = require('../../storage/models/ScheduleBlock');
const UserPreference = require('../../storage/models/UserPreference');
const ChatMessage = require('../../storage/models/ChatMessage');
const Conversation = require('../../storage/models/Conversation');
const auth = require('../middleware/auth');
const { logAdminAction } = require('../services/admin-log.service');
const { isAdminFrozen, FROZEN_MESSAGE } = require('../services/admin-lock.service');
const { authLimiter } = require('../middleware/rateLimit');
const { sendSuccess, sendError } = require('../utils/response.utils');

const router = express.Router();

const registerSchema = z.object({
  name: z.string().min(1, 'Name is required').trim(),
  email: z.string().email('Invalid email'),
  password: z.string().min(8, 'Password must be at least 8 characters'),
});

const loginSchema = z.object({
  email: z.string().email('Invalid email'),
  password: z.string().min(1, 'Password is required'),
});

const forgotSchema = z.object({
  email: z.string().email('Invalid email'),
});

const resetSchema = z.object({
  token: z.string().min(1),
  password: z.string().min(8, 'Password must be at least 8 characters'),
});

const updateProfileSchema = z
  .object({
    name: z.string().min(1, 'Name is required').trim().optional(),
    email: z.string().email('Invalid email').optional(),
    currentPassword: z.string().min(1).optional(),
    newPassword: z.string().min(8, 'Password must be at least 8 characters').optional(),
    onboardingCompleted: z.boolean().optional(),
  })
  .superRefine((data, ctx) => {
    if (data.newPassword && !data.currentPassword) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Current password is required to set a new password',
        path: ['currentPassword'],
      });
    }
  });

function getJwtSecret() {
  const secret = process.env.JWT_SECRET?.trim();
  if (!secret) {
    throw new Error('JWT_SECRET is not defined in environment variables');
  }
  return secret;
}

function generateToken(user) {
  return jwt.sign({ id: user._id, v: user.sessionVersion || 0 }, getJwtSecret(), {
    expiresIn: process.env.JWT_EXPIRES_IN || '7d',
  });
}

function formatUserResponse(user) {
  return {
    id: user._id,
    name: user.name,
    email: user.email,
    role: user.role || 'user',
    // Legacy accounts without the field are treated as already onboarded.
    onboardingCompleted: user.onboardingCompleted !== false,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
}

router.post('/register', authLimiter, async (req, res, next) => {
  try {
    const { name, email, password } = registerSchema.parse(req.body);

    const existing = await User.findOne({ email });
    if (existing) {
      return sendError(res, 'Registration failed', 'Email already in use', 409);
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const user = await User.create({
      name,
      email,
      passwordHash,
      onboardingCompleted: false,
    });
    await UserPreference.getOrCreate(user._id);
    const token = generateToken(user);

    return sendSuccess(
      res,
      'Registration successful',
      {
        token,
        user: formatUserResponse(user),
      },
      201
    );
  } catch (error) {
    next(error);
  }
});

router.post('/login', authLimiter, async (req, res, next) => {
  try {
    const { email, password } = loginSchema.parse(req.body);

    const user = await User.findOne({ email: email.toLowerCase().trim() }).select('+passwordHash');
    if (!user) {
      return sendError(res, 'Login failed', 'Invalid email or password', 401);
    }

    const valid = await bcrypt.compare(password, user.passwordHash);
    if (!valid) {
      if (user.role === 'admin') await logAdminAction(req, user, 'Failed sign-in (wrong password)');
      return sendError(res, 'Login failed', 'Invalid email or password', 401);
    }

    if (user.role === 'admin') await logAdminAction(req, user, 'Signed in');

    const token = generateToken(user);

    return sendSuccess(res, 'Login successful', {
      token,
      user: formatUserResponse(user),
    });
  } catch (error) {
    next(error);
  }
});

router.post('/forgot-password', authLimiter, async (req, res, next) => {
  try {
    const { email } = forgotSchema.parse(req.body);
    const user = await User.findOne({ email: email.toLowerCase() });

    // Always succeed to avoid email enumeration.
    if (!user) {
      return sendSuccess(res, 'If that email exists, a reset link is ready.', {
        sent: true,
      });
    }

    const rawToken = crypto.randomBytes(32).toString('hex');
    const hashed = crypto.createHash('sha256').update(rawToken).digest('hex');
    user.resetPasswordToken = hashed;
    user.resetPasswordExpires = new Date(Date.now() + 60 * 60 * 1000);
    await user.save();

    const frontendUrl = (process.env.FRONTEND_URL || 'http://localhost:3000').replace(
      /\/$/,
      ''
    );
    const resetUrl = `${frontendUrl}/reset-password?token=${rawToken}`;

    // No email provider yet. The link goes only to the server's own log, never to whoever asked.
    if (process.env.NODE_ENV !== 'production') {
      console.log(`Password reset link for ${user.email}: ${resetUrl}`);
    }
    if (user.role === 'admin') await logAdminAction(req, user, 'Password reset requested');

    return sendSuccess(res, 'If that email exists, a reset link is ready.', { sent: true });
  } catch (error) {
    next(error);
  }
});

router.post('/reset-password', authLimiter, async (req, res, next) => {
  try {
    const { token, password } = resetSchema.parse(req.body);
    const hashed = crypto.createHash('sha256').update(token).digest('hex');

    const user = await User.findOne({
      resetPasswordToken: hashed,
      resetPasswordExpires: { $gt: new Date() },
    }).select('+passwordHash +resetPasswordToken +resetPasswordExpires');

    if (!user) {
      return sendError(
        res,
        'Reset failed',
        'Reset link is invalid or has expired',
        400
      );
    }

    if (user.role === 'admin' && (await isAdminFrozen())) {
      return sendError(res, FROZEN_MESSAGE, FROZEN_MESSAGE, 403);
    }

    user.passwordHash = await bcrypt.hash(password, 10);
    user.resetPasswordToken = null;
    user.resetPasswordExpires = null;
    user.sessionVersion = (user.sessionVersion || 0) + 1;
    await user.save();
    if (user.role === 'admin') await logAdminAction(req, user, 'Password reset');

    return sendSuccess(res, 'Password updated. You can sign in now.', {
      reset: true,
    });
  } catch (error) {
    next(error);
  }
});

router.get('/me', auth, async (req, res, next) => {
  try {
    const user = await User.findById(req.user.id).select('-passwordHash');
    if (!user) {
      return sendError(res, 'User not found', 'User not found', 404);
    }

    return sendSuccess(res, 'Profile retrieved', {
      user: formatUserResponse(user),
    });
  } catch (error) {
    next(error);
  }
});

router.put('/me', auth, async (req, res, next) => {
  try {
    const data = updateProfileSchema.parse(req.body);
    const user = await User.findById(req.user.id).select('+passwordHash');

    if (!user) {
      return sendError(res, 'User not found', 'User not found', 404);
    }

    const emailChanged = Boolean(data.email) && data.email.toLowerCase() !== user.email;
    const credentialsChanged = emailChanged || Boolean(data.newPassword);
    const oldEmail = user.email;

    if (credentialsChanged && user.role === 'admin' && (await isAdminFrozen())) {
      return sendError(res, FROZEN_MESSAGE, FROZEN_MESSAGE, 403);
    }

    // Changing how the account is signed into needs the password, not only an open session.
    if (credentialsChanged) {
      const valid = data.currentPassword
        && (await bcrypt.compare(data.currentPassword, user.passwordHash));
      if (!valid) {
        return sendError(res, 'Enter your current password to change your email or password', 'Current password is missing or incorrect', 400);
      }
    }

    if (emailChanged) {
      const existing = await User.findOne({ email: data.email.toLowerCase() });
      if (existing) {
        return sendError(res, 'Update failed', 'Email already in use', 409);
      }
      user.email = data.email;
    }

    if (data.name) {
      user.name = data.name;
    }

    if (typeof data.onboardingCompleted === 'boolean') {
      user.onboardingCompleted = data.onboardingCompleted;
    }

    if (data.newPassword) {
      user.passwordHash = await bcrypt.hash(data.newPassword, 10);
    }

    if (credentialsChanged) {
      user.sessionVersion = (user.sessionVersion || 0) + 1;
      // A reset link sent to the old address must stop working too.
      user.resetPasswordToken = null;
      user.resetPasswordExpires = null;
    }

    await user.save();

    if (credentialsChanged && user.role === 'admin') {
      if (emailChanged) await logAdminAction(req, user, 'Email changed', `${oldEmail} to ${user.email}`);
      if (data.newPassword) await logAdminAction(req, user, 'Password changed');
    }

    // This device gets a fresh login; every other one is signed out.
    return sendSuccess(res, 'Profile updated', {
      user: formatUserResponse(user),
      ...(credentialsChanged && { token: generateToken(user) }),
    });
  } catch (error) {
    next(error);
  }
});

router.delete('/me', auth, async (req, res, next) => {
  try {
    const userId = req.user.id;
    const user = await User.findById(userId).select('+passwordHash');
    if (!user) {
      return sendError(res, 'User not found', 'User not found', 404);
    }

    const { password } = z
      .object({ password: z.string().min(1, 'Password is required') })
      .parse(req.body);

    const valid = await bcrypt.compare(password, user.passwordHash);
    if (!valid) {
      return sendError(res, 'Delete failed', 'Password is incorrect', 401);
    }
    if (user.role === 'admin' && (await isAdminFrozen())) {
      return sendError(res, FROZEN_MESSAGE, FROZEN_MESSAGE, 403);
    }

    await Promise.all([
      Task.deleteMany({ userId }),
      ScheduleBlock.deleteMany({ userId }),
      ChatMessage.deleteMany({ userId }),
      Conversation.deleteMany({ userId }),
      UserPreference.deleteMany({ userId }),
      User.deleteOne({ _id: userId }),
    ]);
    if (user.role === 'admin') await logAdminAction(req, user, 'Deleted own account');

    return sendSuccess(res, 'Account deleted', { deleted: true });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
