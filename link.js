// Cmd+click on a file path in a terminal: show it in this tab's panel, or split one in at the
// right of the clicked pane. The decision is lib/route.js; folders, images, binaries by
// extension and paths that aren't a file pass to the next handler (today's opener).
import { exec, panes, shared } from "herdr";
import { PANELS, pendingOf } from "./lib/panels.js";
import { routeFileLink } from "./lib/route.js";
import { openFileReview } from "./open.js";

// A handler has 30 s to answer; a machine that doesn't reply gets less than that.
const TEST_MS = 10000;

export async function handleLink(click) {
  const route = routeFileLink(click, { panes: panes(), pending: pendingOf(shared(PANELS)) });
  if (route.action === "pass") return "pass";
  const { file, line, tab } = route;
  const regular = await exec("test", ["-f", file.path], { on: file.on, timeout: TEST_MS }).then(
    (r) => r.code === 0,
    () => false,
  );
  if (!regular) return "pass";
  const pane = route.action === "split" ? route.pane : route.origin;
  return openFileReview({ file, line, pane, tab }) ? "handled" : "pass";
}
