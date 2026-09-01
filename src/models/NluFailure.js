const mongoose = require('mongoose');

/**
 * Unrecognized / partial NLU parses captured for later labeling and model training.
 */
const nluFailureSchema = new mongoose.Schema(
  {
    text: {
      type: String,
      required: true,
      trim: true,
      maxlength: 500,
    },
    intent: {
      type: String,
      enum: ['unknown', 'clarify'],
      required: true,
      index: true,
    },
    confidence: {
      type: Number,
      default: null,
    },
    missingSlots: {
      type: [String],
      default: [],
    },
    clarifyReason: {
      type: String,
      default: null,
    },
    source: {
      type: String,
      default: null,
    },
    slots: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
      index: true,
    },
    conversationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Conversation',
      default: null,
    },
    status: {
      type: String,
      enum: ['pending', 'labeled', 'ignored'],
      default: 'pending',
      index: true,
    },
    /** Heuristic intent suggestion at log time */
    suggestedIntent: {
      type: String,
      default: null,
    },
    /** Admin- or LLM-confirmed intent used for training */
    labeledIntent: {
      type: String,
      default: null,
    },
    labeledSlots: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
    llmSuggestion: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
  },
  { timestamps: true }
);

nluFailureSchema.index({ createdAt: -1 });
nluFailureSchema.index({ status: 1, createdAt: -1 });

module.exports = mongoose.model('NluFailure', nluFailureSchema);
