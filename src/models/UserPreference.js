const mongoose = require('mongoose');

const busyBlockSchema = new mongoose.Schema(
  {
    type: {
      type: String,
      enum: ['recurring', 'dated'],
      required: true,
    },
    dayOfWeek: {
      type: Number,
      min: 0,
      max: 6,
    },
    date: {
      type: String,
    },
    startTime: {
      type: String,
      required: true,
    },
    endTime: {
      type: String,
      required: true,
    },
    label: {
      type: String,
      default: '',
    },
  },
  { _id: true }
);

const userPreferenceSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      unique: true,
      index: true,
    },
    wakeUpTime: {
      type: String,
      default: '07:00',
    },
    sleepTime: {
      type: String,
      default: '23:00',
    },
    preferredWorkStart: {
      type: String,
      default: '09:00',
    },
    preferredWorkEnd: {
      type: String,
      default: '20:00',
    },
    maxTaskHoursPerDay: {
      type: Number,
      default: 5,
      min: 1,
      max: 16,
    },
    breakDurationMinutes: {
      type: Number,
      default: 15,
      min: 0,
    },
    timezone: {
      type: String,
      default: 'America/Montreal',
    },
    busyBlocks: {
      type: [busyBlockSchema],
      default: [],
    },
  },
  { timestamps: true }
);

const DEFAULT_PREFERENCES = {
  wakeUpTime: '07:00',
  sleepTime: '23:00',
  preferredWorkStart: '09:00',
  preferredWorkEnd: '20:00',
  maxTaskHoursPerDay: 5,
  breakDurationMinutes: 15,
  timezone: 'America/Montreal',
  busyBlocks: [],
};

userPreferenceSchema.statics.getOrCreate = async function (userId) {
  let prefs = await this.findOne({ userId });
  if (!prefs) {
    prefs = await this.create({ userId, ...DEFAULT_PREFERENCES });
  }
  return prefs;
};

module.exports = mongoose.model('UserPreference', userPreferenceSchema);
module.exports.DEFAULT_PREFERENCES = DEFAULT_PREFERENCES;
