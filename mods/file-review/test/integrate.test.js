import { test } from "node:test";
import assert from "node:assert/strict";
import { BRIDGE_DIR, BRIDGE_FILES, EDITED, EDITS, MARK, inspect, planIntegrate, planRemove, stampOf } from "../lib/integrate.js";

// Five Better Files sources, made up: only the anchor lines are theirs, the rest is filler.
const fixture = (eol = "\n") => {
  const files = {
    "main.js": [
      "// main",
      'import { viewerMethods } from "./views/viewer.js";',
      'import { contextMenuMethods } from "./views/context-menu.js";',
      "",
      "class X {}",
      "Object.assign(",
      "  X.prototype,",
      "  contextMenuMethods,",
      ");",
      "export default X;",
      "",
    ],
    "views/tree.js": [
      "export const treeMethods = {",
      "  clickFile(relative, event, cx) {",
      "    const file = this.fileOf(relative);",
      "    if (event?.click_count === 2) this.keepFile(file, cx);",
      "    else this.openFile(file, cx);",
      "  },",
      "};",
      "",
    ],
    "views/keys.js": [
      "export const keyMethods = {",
      "  activateRow(row, cx) {",
      "    if (!row.dir) this.openFile(this.fileOf(row.relative), cx);",
      "    else this.toggleFolder(row.relative, cx);",
      "  },",
      "};",
      "",
    ],
    "views/filter.js": [
      "export const filterMethods = {",
      "  openFirstMatch(cx) {",
      "    const hit = this.hits()[0];",
      "    if (hit) this.openFile(this.fileOf(hit.path), cx);",
      "  },",
      "};",
      "",
    ],
    "views/context-menu.js": [
      "export const contextMenuMethods = {",
      "  menuItems(file) {",
      "    return [",
      '        { id: "open", label: "Open", run: (cx) => this.openFile(file, cx) },',
      '        { id: "open-tab", label: "Open in new tab", run: (cx) => this.openInNewTab(file, cx) },',
      "    ];",
      "  },",
      "};",
      "",
    ],
  };
  return Object.fromEntries(Object.entries(files).map(([k, v]) => [k, v.join(eol)]));
};

const sources = { "bridge.js": "b", "open.js": "o", "lib/panels.js": "p", "lib/route.js": "r", "lib/model.js": "m" };

// The edited files after the writes, and the manifest the writes carry.
function applied(files, writes) {
  const out = { ...files };
  let manifest = null;
  for (const w of writes) {
    if (w.path in out) out[w.path] = w.text;
    if (w.path === `${BRIDGE_DIR}/manifest.json`) manifest = JSON.parse(w.text);
  }
  return { files: out, manifest };
}

function integrated(files = fixture(), stamp = "A") {
  const plan = planIntegrate({ files, manifest: null, stamp, sources, version: "0.1.0" });
  assert.equal(plan.ok, true);
  return applied(files, plan.writes);
}

const marks = (text) => text.split(MARK).length - 1;

test("integrate: a clean Better Files is integrated in one plan", () => {
  const files = fixture();
  assert.deepEqual(inspect({ files, manifest: null, stamp: "A" }), { state: "clean", problems: [] });
  const plan = planIntegrate({ files, manifest: null, stamp: "A", sources, version: "0.1.0" });
  assert.equal(plan.ok, true);
  const paths = plan.writes.map((w) => w.path);
  for (const f of BRIDGE_FILES) assert.ok(paths.includes(`${BRIDGE_DIR}/${f}`), f);
  assert.ok(paths.includes(`${BRIDGE_DIR}/manifest.json`));
  for (const f of EDITED) assert.ok(paths.includes(f), f);
  assert.equal(plan.writes.length, BRIDGE_FILES.length + 1 + EDITED.length);
  const bridge = plan.writes.find((w) => w.path === `${BRIDGE_DIR}/open.js`);
  assert.equal(bridge.text, "o");
  const after = applied(files, plan.writes);
  assert.deepEqual(after.manifest, { version: "0.1.0", stamp: "A", edits: EDITS });
  assert.deepEqual(inspect({ files: after.files, manifest: after.manifest, stamp: "A" }), { state: "integrated", problems: [] });
  assert.match(after.files["views/tree.js"], /^    this\.openInPanel\(file, cx\); \/\/ file-review$/m);
  assert.doesNotMatch(after.files["views/tree.js"], /keepFile/);
  assert.match(after.files["main.js"], /^import \{ fileReviewMethods \} from "\.\/file-review\/bridge\.js"; \/\/ file-review$/m);
  assert.match(after.files["main.js"], /^  contextMenuMethods,\n  fileReviewMethods, \/\/ file-review\n\);$/m);
  assert.match(after.files["views/context-menu.js"], /id: "open", label: "Open", run: \(cx\) => this\.openInPanel\(file, cx\) \}, \/\/ file-review/);
  assert.match(after.files["views/context-menu.js"], /this\.openInNewTab\(file, cx\)/);
});

test("integrate twice: the second plan writes nothing and adds no marks", () => {
  const first = integrated();
  const plan = planIntegrate({ files: first.files, manifest: first.manifest, stamp: "A", sources, version: "0.1.0" });
  assert.deepEqual(plan, { ok: true, writes: [] });
  const counts = Object.values(first.files).map(marks);
  assert.deepEqual(counts, [2, 1, 1, 1, 1]);
});

test("remove after integrate: every file is back to the original", () => {
  const first = integrated();
  const plan = planRemove({ files: first.files, manifest: first.manifest });
  assert.equal(plan.ok, true);
  assert.equal(plan.removeDir, "file-review");
  assert.deepEqual(applied(first.files, plan.writes).files, fixture());
});

test("remove keeps the person's other edits", () => {
  const first = integrated();
  const edited = { ...first.files, "views/tree.js": "// my colors\n" + first.files["views/tree.js"] };
  const plan = planRemove({ files: edited, manifest: first.manifest });
  assert.equal(plan.ok, true);
  assert.equal(applied(edited, plan.writes).files["views/tree.js"], "// my colors\n" + fixture()["views/tree.js"]);
});

test("unknown: an anchor that changed blocks the integration", () => {
  const files = fixture();
  files["views/keys.js"] = files["views/keys.js"].replace("    if (!row.dir)", "      if (!row.dir)");
  assert.deepEqual(inspect({ files, manifest: null, stamp: "A" }), { state: "unknown", problems: [{ file: "views/keys.js", reason: "changed" }] });
  const plan = planIntegrate({ files, manifest: null, stamp: "A", sources, version: "0.1.0" });
  assert.deepEqual(plan, { ok: false, problems: [{ file: "views/keys.js", reason: "changed" }] });
});

test("unknown: a missing file", () => {
  const files = { ...fixture(), "views/filter.js": null };
  assert.deepEqual(inspect({ files, manifest: null, stamp: "A" }), { state: "unknown", problems: [{ file: "views/filter.js", reason: "missing" }] });
});

test("partial: an update that lost one file's edit is completed", () => {
  const first = integrated();
  const files = { ...first.files, "views/tree.js": fixture()["views/tree.js"] };
  assert.equal(inspect({ files, manifest: first.manifest, stamp: "A" }).state, "partial");
  const plan = planIntegrate({ files, manifest: first.manifest, stamp: "A", sources, version: "0.1.0" });
  assert.equal(plan.ok, true);
  const edited = plan.writes.map((w) => w.path).filter((p) => EDITED.includes(p));
  assert.deepEqual(edited, ["views/tree.js"]);
  const after = applied(files, plan.writes);
  assert.equal(inspect({ files: after.files, manifest: after.manifest, stamp: "A" }).state, "integrated");
});

test("stale: another file-review version refreshes only the bridge", () => {
  const first = integrated(fixture(), "A");
  assert.equal(inspect({ files: first.files, manifest: first.manifest, stamp: "B" }).state, "stale");
  const plan = planIntegrate({ files: first.files, manifest: first.manifest, stamp: "B", sources, version: "0.2.0" });
  assert.equal(plan.ok, true);
  const paths = plan.writes.map((w) => w.path);
  assert.ok(paths.every((p) => p.startsWith(`${BRIDGE_DIR}/`)), paths.join(","));
  assert.equal(JSON.parse(plan.writes.find((w) => w.path === `${BRIDGE_DIR}/manifest.json`).text).stamp, "B");
});

test("order: the bridge before views, views before main.js; remove starts with main.js", () => {
  const plan = planIntegrate({ files: fixture(), manifest: null, stamp: "A", sources, version: "0.1.0" });
  const at = (pred) => plan.writes.map((w) => w.path).findIndex(pred);
  const lastBridge = plan.writes.map((w) => w.path.startsWith(`${BRIDGE_DIR}/`)).lastIndexOf(true);
  const firstView = at((p) => p.startsWith("views/"));
  const lastView = plan.writes.map((w) => w.path.startsWith("views/")).lastIndexOf(true);
  assert.ok(lastBridge < firstView);
  assert.ok(lastView < at((p) => p === "main.js"));
  assert.equal(plan.writes.at(-1).path, "main.js");
  const first = applied(fixture(), plan.writes);
  const removal = planRemove({ files: first.files, manifest: first.manifest });
  assert.equal(removal.writes[0].path, "main.js");
});

test("CRLF files integrate and remove, and keep CRLF", () => {
  const files = fixture("\r\n");
  assert.equal(inspect({ files, manifest: null, stamp: "A" }).state, "clean");
  const first = integrated(files);
  for (const text of Object.values(first.files)) assert.doesNotMatch(text, /[^\r]\n/);
  assert.equal(inspect({ files: first.files, manifest: first.manifest, stamp: "A" }).state, "integrated");
  const removal = planRemove({ files: first.files, manifest: first.manifest });
  assert.deepEqual(applied(first.files, removal.writes).files, files);
});

test("stampOf: same sources give the same stamp, one changed character changes it", () => {
  const a = stampOf(sources, "0.1.0");
  assert.equal(a, stampOf({ ...sources }, "0.1.0"));
  assert.match(a, /^0\.1\.0-[0-9a-f]{8}$/);
  assert.notEqual(a, stampOf({ ...sources, "lib/route.js": "R" }, "0.1.0"));
});

test("remove uses the manifest's edits, not today's table", () => {
  const files = fixture();
  const old = [
    {
      file: "views/keys.js",
      find: "    if (!row.dir) this.openFile(this.fileOf(row.relative), cx);\n",
      replace: "    if (!row.dir) this.oldOpen(this.fileOf(row.relative), cx); // file-review\n",
    },
  ];
  const withOld = { ...files, "views/keys.js": files["views/keys.js"].replace(old[0].find, old[0].replace) };
  const plan = planRemove({ files: withOld, manifest: { version: "0.0.1", stamp: "X", edits: old } });
  assert.equal(plan.ok, true);
  assert.deepEqual(applied(withOld, plan.writes).files, files);
});
