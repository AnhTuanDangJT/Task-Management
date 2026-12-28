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

function generateToken(userId) {
  return jwt.sign({ id: userId }, getJwtSecret(), {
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
    const token = generateToken(user._id);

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
      return sendError(res, 'Login failed', 'Invalid email or password', 401);
    }

    const token = generateToken(user._id);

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

    // No email provider configured yet — return link in non-production for local use.
    const payload = { sent: true };
    if (process.env.NODE_ENV !== 'production') {
      payload.resetUrl = resetUrl;
      payload.devNote =
        'Email delivery is not configured. Use resetUrl locally to finish the reset.';
    }

    return sendSuccess(
      res,
      'If that email exists, a reset link is ready.',
      payload
    );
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

    user.passwordHash = await bcrypt.hash(password, 10);
    user.resetPasswordToken = null;
    user.resetPasswordExpires = null;
    await user.save();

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

    if (data.email && data.email.toLowerCase() !== user.email) {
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
      const valid = await bcrypt.compare(data.currentPassword, user.passwordHash);
      if (!valid) {
        return sendError(res, 'Update failed', 'Current password is incorrect', 401);
      }
      user.passwordHash = await bcrypt.hash(data.newPassword, 10);
    }

    await user.save();

    return sendSuccess(res, 'Profile updated', {
      user: formatUserResponse(user),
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

    await Promise.all([
      Task.deleteMany({ userId }),
      ScheduleBlock.deleteMany({ userId }),
      ChatMessage.deleteMany({ userId }),
      Conversation.deleteMany({ userId }),
      UserPreference.deleteMany({ userId }),
      User.deleteOne({ _id: userId }),
    ]);

    return sendSuccess(res, 'Account deleted', { deleted: true });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
