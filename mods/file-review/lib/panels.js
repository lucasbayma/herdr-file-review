// What each tab's panel shows, kept in shared("file-review.panels") as { [tab]: PanelState }.
// Pure: open.js writes it, the panel (ui/panel.js) follows it.
//
// FileRef = { path: string (absolute), on: string | null (the machine, null here) }
// PanelState = { file, line, origin, files, seq, splitAt?, dialog? }
//   line: the 1-based line to show and mark, or null.
//   origin: the pane the file was opened from (the clicked terminal).
//   files: fileKeys this panel has shown, no repeats, the newest last, at most MAX_FILES.
//   seq: when it was opened (ms); the panel follows a new seq.
//   splitAt: when a split was asked for this tab, so a second click before the new pane
//     shows in panes() doesn't split again (see PENDING_MS in route.js).
//   dialog: { id, closed }, the send dialog the panel opened (its overlay) and when it closed
//     (null while it's up), so the panel leaves file-review.send/close to it (ui/panel.js).

export const MOD = "file-review";
export const PANELS = "file-review.panels";
export const MAX_FILES = 50;

export const fileKey = (file) => `${file.on ?? ""}\u0000${file.path}`;

export function openState(prev, { file, line, origin, now }) {
  const key = fileKey(file);
  const files = [...(prev?.files ?? []).filter((k) => k !== key), key].slice(-MAX_FILES);
  // Fields this doesn't own stay as they were: a split still on its way (splitAt: a third quick
  // click must not split again), the send dialog's mark (dialog), and whatever comes later.
  return { ...prev, file, line: line ?? null, origin: origin ?? null, files, seq: now };
}

// shared("file-review.panels") -> { [tab]: splitAt }, for routeFileLink's `pending`.
export function pendingOf(panels) {
  const pending = {};
  for (const [tab, state] of Object.entries(panels ?? {})) {
    if (typeof state?.splitAt === "number") pending[tab] = state.splitAt;
  }
  return pending;
}

// The entries worth keeping when a panel starts: every tab still in spaces(), and every remote
// one ("<machine>/..."), whose machine may just be offline. A local tab that's gone was closed.
export function pruneTabs(panels, liveTabIds) {
  const live = new Set(liveTabIds);
  const kept = {};
  for (const [tab, state] of Object.entries(panels ?? {})) if (tab.includes("/") || live.has(tab)) kept[tab] = state;
  return kept;
}

// The panels with `dialog` set on this tab's entry (the send dialog's mark, see PanelState);
// a tab with no entry gets one with only the mark.
export function withDialog(panels, tab, dialog) {
  return { ...(panels ?? {}), [tab]: { ...(panels?.[tab] ?? {}), dialog } };
}
