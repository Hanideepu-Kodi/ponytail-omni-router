/**
 * Parses one line of an OpenAI-compatible SSE stream.
 * Returns the text delta, null at [DONE], or undefined for anything to skip
 * (comments, keep-alives, role-only or usage chunks, reasoning deltas, and
 * lines that are not valid JSON). Throws only when the upstream sends an
 * explicit error event, so one malformed line no longer discards a reply.
 */
function parseOpenAiSseLine(line) {
  if (!line.startsWith("data:")) return undefined;
  const data = line.slice(5).trim();
  if (!data) return undefined;
  if (data === "[DONE]") return null;

  let payload;
  try {
    payload = JSON.parse(data);
  } catch {
    return undefined;
  }

  if (payload?.error) {
    const message = typeof payload.error === "string" ? payload.error : payload.error.message;
    throw new Error(message || "The model stream reported an error.");
  }

  const content = payload?.choices?.[0]?.delta?.content;
  return typeof content === "string" ? content : undefined;
}

module.exports = { parseOpenAiSseLine };
