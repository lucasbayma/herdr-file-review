import { test } from "node:test";
import assert from "node:assert/strict";
import { fileFromLink, isReviewable, panelPane, routeFileLink } from "../lib/route.js";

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

// Revisão final (#4): um binário sem extensão conhecida (.m4a, .sqlite, .woff2…) é reconhecido por
// um NUL nos primeiros 8 KB. O script recebe o caminho como argumento posicional ($1), nunca
// interpolado: nomes com espaço, aspas, `$(…)` ou um "-" no começo não mudam nada.
import { SNIFF } from "../lib/route.js";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const sniff = (path) => spawnSync("sh", ["-c", SNIFF, "sniff", path]).status;
test("SNIFF: 0 para texto, 1 para binário", () => {
  const dir = mkdtempSync(join(tmpdir(), "fr-sniff-"));
  const put = (name, data) => {
    const p = join(dir, name);
    writeFileSync(p, data);
    return p;
  };
  assert.equal(sniff(put("a.md", "# texto\nção\n")), 0);
  assert.equal(sniff(put("vazio", "")), 0);
  assert.equal(sniff(put("latin1.txt", Buffer.from([0x61, 0xe7, 0xe3, 0x6f, 0x0a]))), 0);
  assert.equal(sniff(put("a.m4a", Buffer.from([0x00, 0x00, 0x00, 0x20, 0x66, 0x74, 0x79, 0x70]))), 1);
  assert.equal(sniff(put("db.sqlite", Buffer.concat([Buffer.from("SQLite format 3"), Buffer.from([0])]))), 1);
  // Um NUL depois dos primeiros 8 KB não conta: o painel mostra o aviso de binário.
  assert.equal(sniff(put("tarde.log", Buffer.concat([Buffer.alloc(9000, 0x61), Buffer.from([0])]))), 0);
  assert.equal(sniff(put("-x $(echo y) 'q\" e.bin", Buffer.from([1, 0, 2]))), 1);
  assert.equal(sniff(put("-x $(echo y) 'q\" e.txt", "ok")), 0);
});

test("panelPane: the tab's focused terminal pane", () => {
  const panes = [
    { pane: "p1", tab: "T", terminal: "t1", focused: false },
    { pane: "p2", tab: "T", terminal: "t2", focused: true },
    { pane: "p3", tab: "U", terminal: "t3", focused: false },
  ];
  assert.equal(panelPane("T", panes), "p2");
});

test("panelPane: a focused mod pane falls back to the tab's first terminal", () => {
  const panes = [
    { pane: "p0", tab: "U", terminal: "t0", focused: false },
    { pane: "p1", tab: "T", terminal: "t1", focused: false },
    { pane: "p2", tab: "T", terminal: null, mod: "file-review", focused: true },
  ];
  assert.equal(panelPane("T", panes), "p1");
});

test("panelPane: no terminal in the tab, or no tab", () => {
  assert.equal(panelPane("T", [{ pane: "p2", tab: "T", terminal: null, mod: "x", focused: true }]), null);
  assert.equal(panelPane(null, [{ pane: "p1", tab: "T", terminal: "t1", focused: true }]), null);
});
