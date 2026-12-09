const MAX_MESSAGES = 40;
const MAX_MESSAGE_CHARACTERS = 20_000;
const MAX_TOTAL_CHARACTERS = 80_000;
const ALLOWED_ROLES = new Set(["user", "assistant"]);

/**
 * Validates the conversation the renderer sends. The renderer may only send
 * user/assistant turns; the system prompt is always added by the main process.
 * Returns a clean copy or throws a user-facing error.
 */
function validateConversation(messages) {
  if (!Array.isArray(messages) || messages.length === 0) {
    throw new Error("Enter a message before asking the agent.");
  }
  if (messages.length > MAX_MESSAGES) throw new Error("The conversation is too long. Start a new chat.");

  let total = 0;
  const clean = messages.map((message) => {
    if (!message || typeof message !== "object") throw new Error("Invalid conversation message.");
    const { role, content } = message;
    if (!ALLOWED_ROLES.has(role)) throw new Error("Invalid conversation role.");
    if (typeof content !== "string" || !content.trim()) throw new Error("Conversation messages cannot be empty.");
    if (content.length > MAX_MESSAGE_CHARACTERS) throw new Error("Message is too long.");
    total += content.length;
    return { role, content };
  });

  if (total > MAX_TOTAL_CHARACTERS) throw new Error("The conversation is too long. Start a new chat.");
  if (clean[clean.length - 1].role !== "user") throw new Error("The last message must come from the user.");
  return clean;
}

module.exports = { MAX_MESSAGES, validateConversation };
