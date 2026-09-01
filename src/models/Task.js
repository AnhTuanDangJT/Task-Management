const mongoose = require('mongoose');

const taskSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    title: {
      type: String,
      required: [true, 'Title is required'],
      trim: true,
    },
    description: {
      type: String,
      trim: true,
      default: '',
    },
    deadlineDate: {
      type: String,
      default: null,
    },
    deadlineTime: {
      type: String,
      default: null,
    },
    estimatedMinutes: {
      type: Number,
      default: null,
      min: 0,
    },
    priority: {
      type: String,
      enum: ['low', 'medium', 'high'],
      default: 'medium',
    },
    status: {
      type: String,
      enum: ['pending', 'in_progress', 'completed'],
      default: 'pending',
    },
    source: {
      type: String,
      enum: ['manual', 'chat'],
      default: 'manual',
    },
  },
  { timestamps: true }
);

module.exports = mongoose.model('Task', taskSchema);
