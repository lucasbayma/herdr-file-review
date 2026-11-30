// Comments on the panel's file: the drafts in shared("file-review.drafts") (a Store, see
// lib/drafts.js) and what the comment box (view.composer, ui/composer.js) does with them.
// Functions that receive the panel (`view`), as ui/raw.js and ui/preview.js do; both modes call
// clickLines / openComment / editComment, and the panel draws the box, the banner and the footer.
//
// Copiado em parte de mods/reviewer 0.6.0 (main.js: setComments, addComment, deleteComment)
// Apache License 2.0 (changes original) + MIT (Vytas Gavelis), com mudanças: os rascunhos são
// por arquivo (lib/drafts.js) e não por diff, o comentário guarda a citação das linhas do
// arquivo, e um alvo cujo trecho mudou é gravado com stale.
import { machines, setShared, shared, spaces } from "herdr";
import { PANELS, fileKey, pruneTabs } from "../lib/panels.js";
import { DRAFTS, addComment, fromShared, prune, quoteOf, removeComment, toShared, touch, updateComment } from "../lib/drafts.js";
import { reanchor } from "../lib/anchor.js";

const newId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

// The Store, keyed by fileKey (shared(DRAFTS) holds it as lib/drafts.js' toShared writes it).
export function drafts() {
  return /** @type {Record<string, any>} */ (fromShared(shared(DRAFTS)));
}

export function saveDrafts(store) {
  setShared(DRAFTS, toShared(store));
}

export function fileComments(view) {
  return view.file ? (drafts()[fileKey(view.file)]?.comments ?? []) : [];
}

// The fileKeys this panel has shown (PanelState.files): the footer counts their drafts.
export function panelFiles(view) {
  return /** @type {any} */ (shared(PANELS))?.[view.tab]?.files ?? [];
}

// When a panel starts: drafts unseen for MAX_AGE_MS go.
export function pruneDrafts() {
  const store = drafts();
  const kept = prune(store, Date.now());
  if (Object.keys(kept).length !== Object.keys(store).length) saveDrafts(kept);
}

// So do the panel entries of local tabs that were closed, once this computer's tabs are known
// (before that, every tab would look closed). -> whether it ran.
export function pruneClosedTabs(view) {
  if (machines().find((m) => m.name === null)?.layout !== "ready") return false;
  const live = spaces().flatMap((space) => space.tabs.map((tab) => tab.id));
  if (view.tab) live.push(view.tab);
  const panels = /** @type {Record<string, any>} */ (shared(PANELS) ?? {});
  const kept = pruneTabs(panels, live);
  if (Object.keys(kept).length !== Object.keys(panels).length) setShared(PANELS, kept);
  return true;
}

// An opening of the file: its drafts are seen now, and the first opening in this panel's life
// is the "before" of the banner (view.openedAt: fileKey -> ms).
export function opened(view) {
  const key = fileKey(view.file);
  const now = Date.now();
  if (!view.openedAt.has(key)) view.openedAt.set(key, now);
  const store = drafts();
  if (store[key]) saveDrafts(touch(store, view.file, now));
}

// Comments on this file from before this panel first showed it (a closed tab, a restart).
export function oldComments(view) {
  const since = view.file ? view.openedAt.get(fileKey(view.file)) : null;
  return since ? fileComments(view).filter((c) => (c.at ?? 0) < since) : [];
}

// The file's text changed (or came in): every comment on it, and the open box, look for their
// quoted lines in view.source again.
export function reanchorAll(view) {
  const file = view.file;
  let store = drafts();
  let moved = false;
  for (const c of store[fileKey(file)]?.comments ?? []) {
    if (c.whole || typeof c.quote !== "string") continue;
    const r = reanchor(c, view.source);
    if (r.from === c.from && r.to === c.to && r.stale === Boolean(c.stale)) continue;
    store = updateComment(store, file, c.id, { from: r.from, to: r.to, stale: r.stale || undefined });
    moved = true;
  }
  if (moved) saveDrafts(store);
  const target = view.composer.target;
  if (target && !target.whole && typeof target.quote === "string") {
    const r = reanchor(target, view.source);
    view.composer.target = { from: r.from, to: r.to, quote: target.quote, ...(r.stale ? { stale: true } : {}) };
  }
}

// ----- The comment box. A binary or unreadable file has none.

export function canComment(view) {
  return Boolean(view.file) && view.text !== undefined && !view.problem;
}

const quote = (view) => (from, to) => quoteOf(view.source, from, to);

// A click on lines from..to (a raw row, a code block's line): open the box there, widen it to
// a range, or close it (the reviewer's gesture).
export function clickLines(view, from, to, cx) {
  if (canComment(view)) view.composer.clickLines(from, to, quote(view), cx);
}

// The box on a target as it is (no widening): { from, to, quote? } or { whole: true }.
export function openComment(view, target, cx) {
  if (!canComment(view)) return;
  view.composer.openAt(target.whole ? { whole: true } : { from: target.from, to: target.to, quote: target.quote ?? quote(view)(target.from, target.to) }, cx);
}

// "Comentar arquivo": a second press with nothing typed closes the box.
export function commentFile(view, cx) {
  if (canComment(view)) view.composer.toggleWhole(cx);
}

export function editComment(view, id, cx) {
  const comment = fileComments(view).find((c) => c.id === id);
  if (comment && canComment(view)) view.composer.edit(comment, cx);
}

// Adicionar / Salvar: what's typed, on the box's lines (with their quote) or the whole file.
export function saveComment(view, cx) {
  const { target, editing } = view.composer;
  const text = view.composer.note.value().trim();
  if (!target || !text || !view.file) return;
  const where = target.whole ? { whole: true } : { from: target.from, to: target.to, quote: target.quote, ...(target.stale ? { stale: true } : {}) };
  let store = drafts();
  // A comment gone while it was edited (sent, discarded elsewhere) comes back as a new one.
  if (editing && fileComments(view).some((c) => c.id === editing)) {
    store = updateComment(store, view.file, editing, { whole: undefined, from: undefined, to: undefined, quote: undefined, stale: undefined, ...where, text });
  } else {
    store = addComment(store, view.file, { id: newId(), ...where, text, at: Date.now() });
  }
  saveDrafts(store);
  view.composer.close(cx);
}

export function deleteComment(view, cx) {
  const id = view.composer.editing;
  if (id && view.file) saveDrafts(removeComment(drafts(), view.file, id));
  view.composer.close(cx);
}

// After drafts were dropped: the box closes when the comment it edits went with them.
export function dropped(view, cx) {
  const editing = view.composer.editing;
  if (editing && !fileComments(view).some((c) => c.id === editing)) view.composer.close(cx);
  cx.notify();
}
