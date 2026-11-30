// Opens a file in a tab's panel: a split at the right of `pane` when the tab has none, else
// the panel already there switches to the file. Used by link.js (Cmd+click), and copied into
// better-files for its Files clicks (a mod can't import another's code).
import { panes, run, setShared, shared } from "herdr";
import { MOD, PANELS, openState, pendingOf } from "./lib/panels.js";
import { panelIn } from "./lib/route.js";

// file: FileRef. line: 1-based or null. pane: where the file was opened from (the clicked
// terminal), which keeps the keyboard. tab: that pane's tab.
// -> false when the split failed (the caller falls back to its own opener).
export function openFileReview({ file, line = null, pane, tab }) {
  const now = Date.now();
  const all = /** @type {Record<string, any>} */ (shared(PANELS) ?? {});
  const state = openState(all[tab], { file, line, origin: pane, now });
  if (panelIn(tab, { panes: panes(), pending: pendingOf(all), now })) {
    setShared(PANELS, { ...all, [tab]: state });
    return true;
  }
  // The new pane shows in panes() only some ms later: splitAt makes a second click wait for it.
  setShared(PANELS, { ...all, [tab]: { ...state, splitAt: now } });
  try {
    run("pane.split", { direction: "right", pane, mod: MOD, props: { tab } });
  } catch {
    const { splitAt: _none, ...kept } = state;
    setShared(PANELS, { ...all, [tab]: kept });
    return false;
  }
  try {
    run("pane.focus", { pane }); // a split takes the keyboard; the clicked terminal keeps it
  } catch {}
  return true;
}
