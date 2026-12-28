const express = require('express');
const { z } = require('zod');
const UserPreference = require('../../storage/models/UserPreference');
const auth = require('../middleware/auth');
const { sendSuccess } = require('../utils/response.utils');

const router = express.Router();

const timeRegex = /^([01]\d|2[0-3]):[0-5]\d$/;

const busyBlockSchema = z
  .object({
    type: z.enum(['recurring', 'dated']),
    dayOfWeek: z.number().min(0).max(6).optional(),
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    startTime: z.string().regex(timeRegex),
    endTime: z.string().regex(timeRegex),
    label: z.string().optional(),
  })
  .superRefine((data, ctx) => {
    if (data.type === 'recurring' && data.dayOfWeek === undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'dayOfWeek is required for recurring busy blocks',
        path: ['dayOfWeek'],
      });
    }
    if (data.type === 'dated' && !data.date) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'date is required for dated busy blocks',
        path: ['date'],
      });
    }
  });

const preferenceSchema = z.object({
  wakeUpTime: z.string().regex(timeRegex).optional(),
  sleepTime: z.string().regex(timeRegex).optional(),
  preferredWorkStart: z.string().regex(timeRegex).optional(),
  preferredWorkEnd: z.string().regex(timeRegex).optional(),
  maxTaskHoursPerDay: z.number().min(1).max(16).optional(),
  breakDurationMinutes: z.number().min(0).optional(),
  timezone: z.string().min(1).optional(),
  busyBlocks: z.array(busyBlockSchema).optional(),
});

router.get('/', auth, async (req, res, next) => {
  try {
    const preferences = await UserPreference.getOrCreate(req.user.id);
    return sendSuccess(res, 'Preferences retrieved', { preferences });
  } catch (error) {
    next(error);
  }
});

router.put('/', auth, async (req, res, next) => {
  try {
    const data = preferenceSchema.parse(req.body);

    const preferences = await UserPreference.findOneAndUpdate(
      { userId: req.user.id },
      { $set: data, userId: req.user.id },
      { new: true, upsert: true, runValidators: true }
    );

    return sendSuccess(res, 'Preferences updated', { preferences });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
