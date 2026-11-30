// Where a Cmd-clicked file path goes. Pure: link.js and open.js wrap it with the host calls.
import { baseName, resolvePath } from "./model.js";
import { MOD } from "./panels.js";

// A split asked for this long ago and not yet in panes() still counts as the tab's panel.
export const PENDING_MS = 1500;

// Never shown in the panel: the click keeps today's opener.
const SKIP = new Set(
  "png jpg jpeg gif webp bmp svg ico pdf zip gz tgz tar 7z rar dmg pkg mp3 mp4 mov wav doc docx xls xlsx ppt pptx".split(" "),
);

// A binary that no extension gives away (an .m4a, a .sqlite, a .woff2): a NUL in its first 8 KB,
// as git and grep tell. Run as sh -c SNIFF sniff <path>, on the file's machine; the path is $1,
// never part of the script. Exits 0 for text, 1 for a binary, anything else when it couldn't
// tell (the panel then shows the file, or says it's binary).
export const SNIFF = "export LC_ALL=C; case $(head -c 8192 -- \"$1\" | tr -dc '\\000' | wc -c) in *[1-9]*) exit 1;; esac";

export function isReviewable(path) {
  if (typeof path !== "string" || !path || path.endsWith("/")) return false;
  const name = baseName(path);
  return !(name.includes(".") && SKIP.has(name.split(".").pop().toLowerCase()));
}

// The link's text without what isn't the path: `file://` (and its host), a `:line`,
// `:line:column` or `:5-12` suffix, a `#L5`, `#L5-L12` or `#L5-12` anchor.
const cleanRaw = (raw) =>
  String(raw ?? "")
    .replace(/^file:\/\/[^/]*/, "")
    .replace(/#L\d+(?:-L?\d+)?$/, "")
    .replace(/:\d+(?:-\d+)?(?::\d+)?$/, "");

// link, source: herdr's LinkClick parts. -> { file: FileRef, line } | null
// Here Herdr resolves the path (link.path). In a remote terminal link.path is null, so the
// path comes from link.raw, against the terminal's folder, on its machine.
export function fileFromLink(link, source) {
  if (link?.kind !== "file") return null;
  const line = Number.isInteger(link.line) && link.line > 0 ? link.line : null;
  const on = source?.machine ?? null;
  if (link.path != null) return { file: { path: link.path, on }, line };
  if (!on) return null;
  const rel = cleanRaw(link.raw);
  // `~` is that machine's home, which isn't known here.
  if (!rel || rel.startsWith("~")) return null;
  const absolute = rel.startsWith("/");
  if (!absolute && !source?.cwd) return null;
  let path = resolvePath(absolute ? "/" : source.cwd, rel);
  if (!path) return null;
  // A folder keeps its slash, so isReviewable sees it.
  if (rel.endsWith("/") && path !== "/") path += "/";
  return { file: { path, on }, line };
}

// The pane a Files click opens the panel beside: the tab's focused pane when it's a terminal,
// else the tab's first terminal; null when the tab has none.
export function panelPane(tab, panes = []) {
  if (!tab) return null;
  const inTab = panes.filter((p) => p.tab === tab && p.terminal);
  return (inTab.find((p) => p.focused) ?? inTab[0])?.pane ?? null;
}

// The tab has a panel, or one asked for moments ago that panes() doesn't list yet.
export function panelIn(tab, { panes = [], pending = {}, now = Date.now() } = {}) {
  if (panes.some((p) => p.mod === MOD && p.tab === tab)) return true;
  const at = pending[tab];
  return typeof at === "number" && now - at < PENDING_MS;
}

// click: herdr's LinkClick. panes: herdr's panes(). pending: { [tab]: splitAt }.
// -> { action: "pass" } | { action: "nav", tab, file, line, origin } | { action: "split", pane, tab, file, line }
export function routeFileLink(click, { panes = [], pending = {}, now = Date.now() } = {}) {
  const found = fileFromLink(click?.link, click?.source);
  if (!found || !isReviewable(found.file.path)) return { action: "pass" };
  const pane = click.source?.pane;
  const tab = click.source?.tab;
  if (!pane || !tab) return { action: "pass" };
  const { file, line } = found;
  if (panelIn(tab, { panes, pending, now })) return { action: "nav", tab, file, line, origin: pane };
  return { action: "split", pane, tab, file, line };
}
