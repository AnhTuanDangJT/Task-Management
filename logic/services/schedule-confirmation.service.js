/**
 * Detect when the user is confirming or rejecting a pending schedule proposal.
 */
function parseScheduleConfirmation(content, conversationContext) {
  const lastMsg = conversationContext?.lastAssistantMessage;
  const pending = lastMsg?.pendingSchedule;

  if (!pending || pending.status !== 'pending') {
    return null;
  }

  const text = content.trim().toLowerCase();

  if (/^(no|not now|cancel|skip|reject|decline|never mind|nevermind)\b/.test(text)) {
    return { action: 'reject', messageId: lastMsg._id.toString() };
  }

  const optionMatch = text.match(
    /(?:option|pick|choose|book|schedule|use|take)\s*(?:#|number\s*)?(\d+)\b|^(\d+)$/
  );
  if (optionMatch) {
    const slotIndex = parseInt(optionMatch[1] || optionMatch[2], 10) - 1;
    if (slotIndex >= 0) {
      return { action: 'confirm', messageId: lastMsg._id.toString(), slotIndex };
    }
  }

  if (/^(yes|confirm|book it|looks good|schedule it|approve|sounds good|go ahead)\b/.test(text)) {
    if (pending.kind === 'blocks') {
      return { action: 'confirm', messageId: lastMsg._id.toString() };
    }
    if (pending.kind === 'slot' && pending.slots?.length === 1) {
      return { action: 'confirm', messageId: lastMsg._id.toString(), slotIndex: 0 };
    }
  }

  return null;
}

module.exports = {
  parseScheduleConfirmation,
};
