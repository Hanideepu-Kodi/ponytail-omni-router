function parseOpenAiSseLine(line) {
  if (!line.startsWith("data:")) return undefined;
  const data = line.slice(5).trim();
  if (!data) return undefined;
  if (data === "[DONE]") return null;

  const content = JSON.parse(data)?.choices?.[0]?.delta?.content;
  return typeof content === "string" ? content : undefined;
}

module.exports = { parseOpenAiSseLine };
