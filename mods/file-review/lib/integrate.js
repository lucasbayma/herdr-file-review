// Wiring file-review into Better Files (mods/better-files), from the palette window
// (ui/setup.js). Pure: the texts of Better Files' files come in, the writes come out in the
// order they must happen; integrate-io.js reads and writes them.
//
// A mod can't import another mod's code, so the integration copies file-review's opener into
// better-files/file-review/ (the bridge) and changes the lines where a Files click opens a
// file. Every line it adds or changes ends with MARK. An anchor counts only as whole lines
// (at the start of the text or after a newline), exactly once.

export const MARK = "// file-review";
export const BRIDGE_DIR = "file-review";
// file-review's files the bridge needs, in the folders open.js imports them from.
export const BRIDGE_FILES = ["bridge.js", "open.js", "lib/panels.js", "lib/route.js", "lib/model.js"];
// Better Files' files the integration changes.
export const EDITED = ["main.js", "views/tree.js", "views/keys.js", "views/filter.js", "views/context-menu.js"];
const MANIFEST = `${BRIDGE_DIR}/manifest.json`;

const IMPORT = 'import { contextMenuMethods } from "./views/context-menu.js";\n';

// Better Files 1.7.0's anchors. The click and double-click in the tree, Enter on a tree row,
// Enter in the filter and the menu's "Open" open the file in the panel; "Open in new tab" stays.
export const EDITS = [
  { file: "main.js", find: IMPORT, replace: `${IMPORT}import { fileReviewMethods } from "./file-review/bridge.js"; ${MARK}\n` },
  { file: "main.js", find: "  contextMenuMethods,\n);", replace: `  contextMenuMethods,\n  fileReviewMethods, ${MARK}\n);` },
  {
    file: "views/tree.js",
    find: "    if (event?.click_count === 2) this.keepFile(file, cx);\n    else this.openFile(file, cx);\n",
    replace: `    this.openInPanel(file, cx); ${MARK}\n`,
  },
  {
    file: "views/keys.js",
    find: "    if (!row.dir) this.openFile(this.fileOf(row.relative), cx);\n",
    replace: `    if (!row.dir) this.openInPanel(this.fileOf(row.relative), cx); ${MARK}\n`,
  },
  {
    file: "views/filter.js",
    find: "    if (hit) this.openFile(this.fileOf(hit.path), cx);\n",
    replace: `    if (hit) this.openInPanel(this.fileOf(hit.path), cx); ${MARK}\n`,
  },
  {
    file: "views/context-menu.js",
    find: '        { id: "open", label: "Open", run: (cx) => this.openFile(file, cx) },\n',
    replace: `        { id: "open", label: "Open", run: (cx) => this.openInPanel(file, cx) }, ${MARK}\n`,
  },
];

// A fingerprint of the bridge's sources (FNV-1a, 32 bits), so the window can tell an
// integration made by another file-review.
export function stampOf(sources, version) {
  let h = 0x811c9dc5;
  for (const f of BRIDGE_FILES) {
    const text = `${sources?.[f] ?? ""}\0`;
    for (let i = 0; i < text.length; i++) {
      h ^= text.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
  }
  return `${version}-${h.toString(16).padStart(8, "0")}`;
}

// Line endings: the work is done on "\n", and a file that had "\r\n" gets them back.
const norm = (text) => (typeof text === "string" ? text.replace(/\r\n/g, "\n") : null);
const back = (text, original) => (original.includes("\r\n") ? text.replace(/\n/g, "\r\n") : text);

// Where `s` starts a line in `text`.
function linesAt(text, s) {
  const out = [];
  for (let i = text.indexOf(s); i !== -1; i = text.indexOf(s, i + 1)) {
    if (i === 0 || text[i - 1] === "\n") out.push(i);
  }
  return out;
}

const swap = (text, from, to) => {
  const i = linesAt(text, from)[0];
  return text.slice(0, i) + to + text.slice(i + from.length);
};

// "applied" | "pending" | "changed" | "missing"
function stateOf(text, edit) {
  if (text === null) return "missing";
  if (linesAt(text, edit.replace).length === 1) return "applied";
  if (linesAt(text, edit.find).length === 1) return "pending";
  return "changed";
}

// One problem per file: the first edit that can't be placed says why.
function addProblem(problems, file, reason) {
  if (!problems.some((p) => p.file === file)) problems.push({ file, reason });
}

// files: { [EDITED path]: text | null }. manifest: the bridge's manifest.json, or null.
// stamp: stampOf today's sources.
export function inspect({ files, manifest, stamp }) {
  const states = EDITS.map((e) => stateOf(norm(files?.[e.file]), e));
  const problems = [];
  EDITS.forEach((e, i) => {
    if (states[i] === "missing" || states[i] === "changed") addProblem(problems, e.file, states[i]);
  });
  if (problems.length) return { state: "unknown", problems };
  if (!manifest && states.every((s) => s === "pending")) return { state: "clean", problems };
  if (manifest && states.every((s) => s === "applied")) {
    return { state: manifest.stamp === stamp ? "integrated" : "stale", problems };
  }
  return { state: "partial", problems };
}

// -> { ok: true, writes: [{ path, text }] } | { ok: false, problems }. Paths are relative to
// Better Files' folder. The bridge goes first, so the views and main.js, which reload as they
// are written, never import a file that isn't there yet; main.js goes last.
export function planIntegrate({ files, manifest, stamp, sources, version }) {
  const { state, problems } = inspect({ files, manifest, stamp });
  if (state === "unknown") return { ok: false, problems };
  if (state === "integrated") return { ok: true, writes: [] };
  // An empty bridge would be imported by main.js and break Better Files.
  const missing = BRIDGE_FILES.filter((f) => !sources?.[f]);
  if (missing.length) return { ok: false, problems: missing.map((f) => ({ file: `${BRIDGE_DIR}/${f}`, reason: "missing" })) };
  const writes = BRIDGE_FILES.map((f) => ({ path: `${BRIDGE_DIR}/${f}`, text: sources[f] }));
  writes.push({ path: MANIFEST, text: `${JSON.stringify({ version, stamp, edits: EDITS }, null, 2)}\n` });
  const changed = {};
  for (const e of EDITS) {
    const text = changed[e.file] ?? norm(files[e.file]);
    if (stateOf(text, e) === "pending") changed[e.file] = swap(text, e.find, e.replace);
  }
  for (const f of [...EDITED.filter((f) => f !== "main.js"), "main.js"]) {
    if (f in changed) writes.push({ path: f, text: back(changed[f], files[f]) });
  }
  return { ok: true, writes };
}

// Undoes the manifest's edits (today's table when there's no manifest), line by line, so the
// person's other edits to Better Files stay. main.js goes first, so nothing imports the bridge
// when it's deleted. -> { ok: true, writes, removeDir } | { ok: false, problems }
export function planRemove({ files, manifest }) {
  const edits = manifest?.edits ?? EDITS;
  const changed = {};
  const problems = [];
  for (const e of edits) {
    const text = changed[e.file] ?? norm(files?.[e.file]);
    const s = stateOf(text, e);
    if (s === "applied") changed[e.file] = swap(text, e.replace, e.find);
    else if (s !== "pending") addProblem(problems, e.file, s);
  }
  if (problems.length) return { ok: false, problems };
  const order = Object.keys(changed).sort((a, b) => (b === "main.js") - (a === "main.js"));
  return { ok: true, writes: order.map((f) => ({ path: f, text: back(changed[f], files[f]) })), removeDir: BRIDGE_DIR };
}
