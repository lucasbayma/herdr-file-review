import { test } from "node:test";
import assert from "node:assert/strict";
import { fileFromLink, isReviewable, routeFileLink } from "../lib/route.js";

test("arquivo local", () => {
  const r = fileFromLink({ kind: "file", raw: "docs/a.md:12", path: "/r/docs/a.md", line: 12 }, { machine: null, cwd: "/r" });
  assert.deepEqual(r, { file: { path: "/r/docs/a.md", on: null }, line: 12 });
});
test("remoto relativo", () => {
  const r = fileFromLink({ kind: "file", raw: "docs/a.md:12", path: null, line: 12 }, { machine: "vm", cwd: "/home/l/r" });
  assert.deepEqual(r, { file: { path: "/home/l/r/docs/a.md", on: "vm" }, line: 12 });
});
test("remoto com âncora e ..", () => {
  assert.equal(fileFromLink({ kind: "file", raw: "src/x.rs#L5-L12", path: null, line: 5 }, { machine: "vm", cwd: "/h/r" }).file.path, "/h/r/src/x.rs");
  assert.equal(fileFromLink({ kind: "file", raw: "../b.md", path: null }, { machine: "vm", cwd: "/h/r/docs" }).file.path, "/h/r/b.md");
  assert.equal(fileFromLink({ kind: "file", raw: "file:///h/r/a.md", path: null }, { machine: "vm", cwd: "/x" }).file.path, "/h/r/a.md");
});
test("sem como resolver", () => {
  assert.equal(fileFromLink({ kind: "url", raw: "https://x", url: "https://x" }, {}), null);
  assert.equal(fileFromLink({ kind: "file", raw: "a.md", path: null }, { machine: null, cwd: "/r" }), null);
  assert.equal(fileFromLink({ kind: "file", raw: "a.md", path: null }, { machine: "vm", cwd: null }), null);
});
test("isReviewable", () => {
  assert.equal(isReviewable("/x/a.png"), false);
  assert.equal(isReviewable("/x/a.PDF"), false);
  assert.equal(isReviewable("/x/a.md"), true);
  assert.equal(isReviewable("/x/Makefile"), true);
});
test("pasta passa adiante", () => {
  assert.equal(isReviewable("/x/docs/"), false);
});
const click = (raw, path) => ({ link: { kind: "file", raw, path, line: 3 }, source: { machine: null, cwd: "/r", pane: "p1", tab: "t1" } });
test("sem painel na tab: split", () => {
  assert.deepEqual(routeFileLink(click("a.md:3", "/r/a.md"), { panes: [{ pane: "p1", tab: "t1", terminal: "t5" }] }),
    { action: "split", pane: "p1", tab: "t1", file: { path: "/r/a.md", on: null }, line: 3 });
});
test("painel na tab: nav", () => {
  const panes = [{ pane: "p1", tab: "t1", terminal: "t5" }, { pane: "p9", tab: "t1", terminal: null, mod: "file-review" }];
  assert.deepEqual(routeFileLink(click("a.md:3", "/r/a.md"), { panes }),
    { action: "nav", tab: "t1", file: { path: "/r/a.md", on: null }, line: 3, origin: "p1" });
});
test("split pendente vira nav", () => {
  const r = routeFileLink(click("a.md:3", "/r/a.md"), { panes: [], pending: { t1: 1000 }, now: 2000 });
  assert.equal(r.action, "nav");
  assert.equal(routeFileLink(click("a.md:3", "/r/a.md"), { panes: [], pending: { t1: 1000 }, now: 2600 }).action, "split");
});
test("imagem ou sem pane: pass", () => {
  assert.equal(routeFileLink(click("a.png", "/r/a.png"), { panes: [] }).action, "pass");
  const c = click("a.md", "/r/a.md"); c.source.pane = null;
  assert.equal(routeFileLink(c, { panes: [] }).action, "pass");
});

// Além do brief: pasta e `~` no remoto passam adiante.
test("remoto: pasta e ~ passam adiante", () => {
  const vm = { machine: "vm", cwd: "/h/r", pane: "p1", tab: "t1" };
  assert.equal(routeFileLink({ link: { kind: "file", raw: "docs/", path: null }, source: vm }, { panes: [] }).action, "pass");
  assert.equal(fileFromLink({ kind: "file", raw: "~/a.md", path: null }, vm), null);
  assert.equal(fileFromLink({ kind: "file", raw: "a.md:3:7", path: null, line: 3 }, vm).file.path, "/h/r/a.md");
});
