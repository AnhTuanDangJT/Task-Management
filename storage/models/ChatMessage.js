const mongoose = require('mongoose');

const chatMessageSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    conversationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Conversation',
      index: true,
      default: null,
    },
    role: {
      type: String,
      enum: ['user', 'assistant'],
      required: true,
    },
    content: {
      type: String,
      required: true,
    },
    parsedIntent: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
    actionTaken: {
      type: String,
      default: null,
    },
    taskId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Task',
      default: null,
    },
    needsConfirmation: {
      type: Boolean,
      default: false,
    },
    suggestedSlots: {
      type: [mongoose.Schema.Types.Mixed],
      default: [],
    },
    pendingSchedule: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
    // A question the secretary is waiting on, such as "delete this?".
    pendingAction: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
    quickActions: {
      type: [mongoose.Schema.Types.Mixed],
      default: [],
    },
  },
  { timestamps: true }
);

module.exports = mongoose.model('ChatMessage', chatMessageSchema);
