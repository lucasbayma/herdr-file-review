// Draft comments, kept per file in shared("file-review.drafts") until they're sent or dropped.
// Pure: every function returns a new Store and leaves the one it was given as it was.
//
// Comment = { id, whole?: true, from?, to? (1-based lines), quote? (those lines as they were,
//   at most MAX_QUOTE_LINES, joined by "\n"), text, at (ms, when it was made), stale?: true
//   (the quoted lines aren't in the file any more; from/to are where they were) }
// Store = { [fileKey]: { file: FileRef, comments: Comment[], seen: ms } }
//   seen: when the file was last opened or commented; an entry unseen for MAX_AGE_MS goes.
// In shared(DRAFTS) it's kept as toShared() writes it; read it back with fromShared().
import { fileKey } from "./panels.js";

export const DRAFTS = "file-review.drafts";
export const MAX_AGE_MS = 14 * 86400000;
export const MAX_QUOTE_LINES = 60;

const ref = (file) => ({ path: file.path, on: file.on ?? null });

// A store's entry with its comments changed; an entry left with none goes.
function withComments(store, key, entry, comments) {
  const next = { ...store };
  if (comments.length) next[key] = { ...entry, comments };
  else delete next[key];
  return next;
}

export function addComment(store, file, comment) {
  const key = fileKey(file);
  const entry = store[key];
  const comments = [...(entry?.comments ?? []).filter((c) => c.id !== comment.id), comment];
  const seen = Math.max(entry?.seen ?? 0, comment.at ?? 0);
  return { ...store, [key]: { file: entry?.file ?? ref(file), comments, seen } };
}

// patch: the fields to set; a field set to undefined is taken off (a comment no longer stale).
export function updateComment(store, file, id, patch) {
  const key = fileKey(file);
  const entry = store[key];
  if (!entry?.comments?.some((c) => c.id === id)) return { ...store };
  const comments = entry.comments.map((c) => {
    if (c.id !== id) return c;
    const next = { ...c, ...patch };
    for (const [field, value] of Object.entries(patch)) if (value === undefined) delete next[field];
    return next;
  });
  return { ...store, [key]: { ...entry, comments } };
}

// What the comment box holds, kept as a draft: Adicionar, or the box going away with text in it
// (another file came in, or it left the comment it edited for another target). box: { target,
// editing, text } as ui/composer.js keeps them. An edit updates its comment (one gone meanwhile
// comes back as new); anything else is a new comment `id` made `now`.
// -> the new Store, or null when there's nothing to keep (no file, no target, nothing typed).
export function saveTyped(store, file, box, { id, now }) {
  const text = String(box?.text ?? "").trim();
  const target = box?.target;
  if (!file || !target || !text) return null;
  const where = target.whole ? { whole: true } : { from: target.from, to: target.to, quote: target.quote, ...(target.stale ? { stale: true } : {}) };
  if (box.editing && store[fileKey(file)]?.comments?.some((c) => c.id === box.editing)) {
    return updateComment(store, file, box.editing, { whole: undefined, from: undefined, to: undefined, quote: undefined, stale: undefined, ...where, text });
  }
  return addComment(store, file, { id, ...where, text, at: now });
}

export function removeComment(store, file, id) {
  const key = fileKey(file);
  const entry = store[key];
  if (!entry) return { ...store };
  return withComments(store, key, entry, entry.comments.filter((c) => c.id !== id));
}

// ids: the comments a message carried, so a send takes only those (and nothing added since).
export function removeIds(store, ids) {
  let next = { ...store };
  for (const { key, id } of ids) {
    const entry = next[key];
    if (entry) next = withComments(next, key, entry, entry.comments.filter((c) => c.id !== id));
  }
  return next;
}

export function clearFiles(store, keys) {
  const next = { ...store };
  for (const key of keys) delete next[key];
  return next;
}

export function touch(store, file, now) {
  const key = fileKey(file);
  if (!store[key]) return { ...store };
  return { ...store, [key]: { ...store[key], seen: now } };
}

// Drops entries unseen for longer than maxAgeMs, and any that aren't a list of comments.
export function prune(store, now, maxAgeMs = MAX_AGE_MS) {
  const next = {};
  for (const [key, entry] of Object.entries(store ?? {})) {
    if (!entry?.file || !Array.isArray(entry.comments) || !entry.comments.length) continue;
    if (now - (entry.seen ?? 0) > maxAgeMs) continue;
    next[key] = entry;
  }
  return next;
}

// The comments of these files, as a message lists them: files by path, a file's line comments
// by their first line, its whole-file comments last.
export function commentsFor(store, keys) {
  const out = [];
  for (const key of new Set(keys)) {
    const entry = store?.[key];
    for (const comment of entry?.comments ?? []) out.push({ file: entry.file, key, comment });
  }
  const line = (c) => (c.whole ? Infinity : (c.from ?? Infinity));
  const by = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  return out.sort(
    (x, y) =>
      by(x.file.path, y.file.path) ||
      by(x.key, y.key) ||
      line(x.comment) - line(y.comment) ||
      (x.comment.to ?? 0) - (y.comment.to ?? 0) ||
      (x.comment.at ?? 0) - (y.comment.at ?? 0),
  );
}

// The host cuts a shared object's keys at "\u0000", so a fileKey can't be one there: every
// local file would land on "". In shared(DRAFTS) the entries are keyed by their path ("machine:
// path" for another machine's file), and a read keys them by fileKey(entry.file) again.
export const sharedKey = (file) => (file.on ? `${file.on}:${file.path}` : file.path);

export function toShared(store) {
  const out = {};
  for (const entry of Object.values(store ?? {})) if (entry?.file) out[sharedKey(entry.file)] = entry;
  return out;
}

// -> the Store; anything that isn't an entry (a file and its comments) is left out.
export function fromShared(value) {
  const store = {};
  if (!value || typeof value !== "object") return store;
  for (const entry of Object.values(value)) {
    if (typeof entry?.file?.path === "string" && Array.isArray(entry.comments)) store[fileKey(entry.file)] = entry;
  }
  return store;
}

// What a panel writes back when it starts: the stored value without entries unseen for maxAgeMs
// or that aren't entries at all (fromShared drops them on every read, but they stay stored until
// a write). -> the value to write, or null when the stored one is already that.
export function pruneShared(value, now, maxAgeMs = MAX_AGE_MS) {
  const next = toShared(prune(fromShared(value), now, maxAgeMs));
  if (value == null && !Object.keys(next).length) return null;
  return JSON.stringify(next) === JSON.stringify(value) ? null : next;
}

// Lines from..to (1-based) of a file's lines, the first MAX_QUOTE_LINES of them.
export function quoteOf(lines, from, to) {
  return lines.slice(from - 1, Math.min(to, from + MAX_QUOTE_LINES - 1)).join("\n");
}
