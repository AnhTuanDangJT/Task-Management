const User = require('../../storage/models/User');
const Task = require('../../storage/models/Task');
const ScheduleBlock = require('../../storage/models/ScheduleBlock');
const UserPreference = require('../../storage/models/UserPreference');
const ChatMessage = require('../../storage/models/ChatMessage');
const Conversation = require('../../storage/models/Conversation');
const NluFailure = require('../../storage/models/NluFailure');

/** Removes an account and everything it owns. Returns the removed user, or null. */
async function deleteUserAndData(userId) {
  const user = await User.findByIdAndDelete(userId);
  if (!user) return null;
  await Promise.all(
    [Task, ScheduleBlock, UserPreference, ChatMessage, Conversation, NluFailure].map((model) =>
      model.deleteMany({ userId })
    )
  );
  return user;
}

module.exports = { deleteUserAndData };
