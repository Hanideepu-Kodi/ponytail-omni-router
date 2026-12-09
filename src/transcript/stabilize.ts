export type StabilizedTranscript = { stable: string; unstable: string };

/**
 * Whisper re-decodes the whole growing audio buffer on every partial pass, so
 * the newest words are the least reliable and can still change on the next
 * pass. Comparing the previous decode's raw text against the latest one and
 * taking their longest common word-prefix is a cheap way to tell which words
 * two consecutive passes already agree on ("stable") from the still-settling
 * tail ("unstable"). A half-formed trailing word (e.g. "wor" vs "world")
 * naturally falls out as unstable since it won't match word-for-word.
 *
 * Callers should pass the previous call's raw partial text (not an
 * accumulated/locked value) as `previousPartial`, and keep the returned
 * `stable` text around to feed back in as `previousPartial` next time.
 */
export function stabilizeTranscript(previousPartial: string, latestPartial: string): StabilizedTranscript {
  const previousWords = previousPartial.trim().split(/\s+/).filter(Boolean);
  const latestWords = latestPartial.trim().split(/\s+/).filter(Boolean);

  let agreeCount = 0;
  while (
    agreeCount < previousWords.length
    && agreeCount < latestWords.length
    && previousWords[agreeCount] === latestWords[agreeCount]
  ) {
    agreeCount += 1;
  }

  const stableWords = latestWords.slice(0, agreeCount);
  const unstableWords = latestWords.slice(agreeCount);
  return { stable: stableWords.join(" "), unstable: unstableWords.join(" ") };
}
