/**
 * Attaches this turn's context (project excerpts and/or a screenshot) to the
 * last user message only. Earlier turns are sent as plain text, so old
 * screenshots are never re-sent.
 */
function attachContext(messages, { projectText = "", imageDataUrl = "" } = {}) {
  if (!projectText && !imageDataUrl) return messages;
  const last = messages[messages.length - 1];
  const parts = [last.content];
  if (projectText) parts.push(`<project_files>\n${projectText}\n</project_files>`);
  if (imageDataUrl) parts.push("(A screenshot of my screen right now is attached.)");
  const text = parts.join("\n\n");
  const content = imageDataUrl
    ? [{ type: "text", text }, { type: "image_url", image_url: { url: imageDataUrl } }]
    : text;
  return [...messages.slice(0, -1), { role: "user", content }];
}

module.exports = { attachContext };
