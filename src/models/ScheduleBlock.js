const mongoose = require('mongoose');

const scheduleBlockSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    taskId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Task',
      required: true,
      index: true,
    },
    title: {
      type: String,
      required: true,
      trim: true,
    },
    date: {
      type: String,
      required: true,
    },
    startTime: {
      type: String,
      default: null,
    },
    endTime: {
      type: String,
      default: null,
    },
    durationMinutes: {
      type: Number,
      default: null,
      min: 1,
    },
    status: {
      type: String,
      enum: ['scheduled', 'completed', 'missed'],
      default: 'scheduled',
    },
  },
  { timestamps: true }
);

scheduleBlockSchema.index({ userId: 1, date: 1 });

module.exports = mongoose.model('ScheduleBlock', scheduleBlockSchema);
