const mongoose = require('mongoose');

// What the admin typed and how the model understood it. Kept apart from chat history,
// so deleting a conversation does not lose it.
const nluLogSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    conversationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Conversation', default: null },
    text: { type: String, required: true },
    pending: { type: Boolean, default: false }, // was a yes/no question waiting?
    intent: { type: String, required: true },
    confidence: { type: Number, required: true },
    tags: { type: mongoose.Schema.Types.Mixed, default: {} },
    reply: { type: String, default: '' },
    // Filled in by the "That's wrong" button.
    correction: {
      intent: { type: String, default: null },
      note: { type: String, default: '' },
      at: { type: Date, default: null },
    },
  },
  { timestamps: true, minimize: false }
);

module.exports = mongoose.model('NluLog', nluLogSchema);
