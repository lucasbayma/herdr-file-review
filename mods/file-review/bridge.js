// file-review's opener for Better Files' clicks. The integration (lib/integrate.js) copies this
// file into mods/better-files/file-review/, next to copies of open.js and lib/, because a mod
// can't import another mod's code; Better Files mixes fileReviewMethods into its view.
import { focused, panes } from "herdr";
import { openFileReview } from "./open.js";
import { isReviewable, panelPane } from "./lib/route.js";

export const fileReviewMethods = {
  // The file opens in the shown tab's file-review panel. What the panel doesn't show (images,
  // PDFs, archives, media, Office files), a tab with no terminal and any failure go to Better
  // Files' own opener.
  openInPanel(file, cx) {
    const tab = focused()?.tab ?? null;
    const pane = isReviewable(file.path) ? panelPane(tab, panes()) : null;
    let ok = false;
    if (pane) {
      try {
        ok = openFileReview({ file: { path: file.path, on: file.on ?? null }, line: null, pane, tab });
      } catch (e) {
        console.log(`file-review: ${e?.message ?? e}`);
      }
    }
    if (!ok) return this.openFile(file, cx);
    cx?.notify();
  },
};
