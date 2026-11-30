// Finding a comment's lines again after the file changed on disk: the quoted lines are looked
// for in the new text, nearest to where they were. Pure.
import { MAX_QUOTE_LINES } from "./drafts.js";

// target: { from, to (1-based), quote: the lines as they were, joined by "\n" }. lines: the
// file now. -> where the quote is now, keeping its span; or, when it's nowhere, where it was,
// with stale: true. A quote longer than MAX_QUOTE_LINES is looked for by its first ones.
export function reanchor(target, lines) {
  const { from, to } = target;
  const quote = String(target.quote ?? "").split("\n").slice(0, MAX_QUOTE_LINES);
  const at = (start) => quote.every((line, i) => lines[start + i] === line);
  const last = lines.length - quote.length; // the last start the quote fits at (0-based)
  const was = from - 1;
  // Outward from where it was, so the first match is the nearest; a tie goes to the later one
  // (lines added above are the commoner change).
  for (let d = 0; d <= Math.max(was, last - was); d++) {
    for (const start of d ? [was + d, was - d] : [was]) {
      if (start >= 0 && start <= last && at(start)) return { from: start + 1, to: start + 1 + (to - from), stale: false };
    }
  }
  return { from, to, stale: true };
}
