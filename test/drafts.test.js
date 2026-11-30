import { test } from "node:test";
import assert from "node:assert/strict";
import { addComment, clearFiles, commentsFor, fromShared, prune, pruneShared, quoteOf, removeComment, removeIds, toShared, touch, updateComment } from "../lib/drafts.js";

const a = { path: "/a.md", on: null }, ka = "\u0000/a.md";
const c1 = { id: "1", from: 2, to: 3, quote: "b\nc", text: "x", at: 10 };
test("add, update, remove", () => {
  let s = addComment({}, a, c1);
  assert.deepEqual(s, { [ka]: { file: a, comments: [c1], seen: 10 } });
  s = updateComment(s, a, "1", { text: "y" });
  assert.equal(s[ka].comments[0].text, "y");
  assert.deepEqual(removeComment(s, a, "1"), {});
});
test("removeIds só tira os enviados", () => {
  const s = addComment(addComment({}, a, c1), a, { id: "2", whole: true, text: "w", at: 11 });
  assert.deepEqual(removeIds(s, [{ key: ka, id: "1" }])[ka].comments.map((c) => c.id), ["2"]);
});
test("commentsFor ordena e deixa arquivo inteiro no fim", () => {
  const b = { path: "/0.md", on: null };
  let s = addComment({}, a, { id: "w", whole: true, text: "w", at: 1 });
  s = addComment(s, a, { ...c1, id: "l", from: 5, to: 5 });
  s = addComment(s, a, { ...c1, id: "m", from: 1, to: 1 });
  s = addComment(s, b, { ...c1, id: "b" });
  assert.deepEqual(commentsFor(s, [ka, "\u0000/0.md"]).map((x) => x.comment.id), ["b", "m", "l", "w"]);
  assert.deepEqual(commentsFor(s, [ka]).map((x) => x.comment.id), ["m", "l", "w"]);
});
test("prune expira por seen", () => {
  const s = addComment({}, a, c1);
  assert.deepEqual(prune(s, 10 + 14 * 86400000 + 1), {});
  assert.equal(Object.keys(prune(touch(s, a, 14 * 86400000), 14 * 86400000 + 5)).length, 1);
});

// Além do brief: nenhuma função altera o Store que recebe.
test("as funções não alteram o original", () => {
  const s = addComment({}, a, c1);
  const before = JSON.stringify(s);
  updateComment(s, a, "1", { text: "y", stale: true });
  removeComment(s, a, "1");
  removeIds(s, [{ key: ka, id: "1" }]);
  clearFiles(s, [ka]);
  touch(s, a, 99);
  prune(s, 10 + 14 * 86400000 + 1);
  assert.equal(JSON.stringify(s), before);
});
test("updateComment com undefined tira o campo; clearFiles só tira as chaves dadas", () => {
  const b = { path: "/b.md", on: "vm" };
  let s = addComment(addComment({}, a, { ...c1, stale: true }), b, { ...c1, id: "9" });
  s = updateComment(s, a, "1", { from: 4, to: 5, stale: undefined });
  assert.deepEqual(s[ka].comments[0], { id: "1", from: 4, to: 5, quote: "b\nc", text: "x", at: 10 });
  assert.deepEqual(Object.keys(clearFiles(s, [ka])), ["vm\u0000/b.md"]);
});
test("quoteOf guarda até 60 linhas", () => {
  const lines = Array.from({ length: 100 }, (_, i) => `l${i + 1}`);
  assert.equal(quoteOf(lines, 2, 3), "l2\nl3");
  assert.equal(quoteOf(lines, 1, 100).split("\n").length, 60);
  assert.equal(quoteOf(lines, 5, 5), "l5");
});

// Achado ao vivo (Tarefa 4): o host corta as chaves de um objeto em shared() no "\u0000", então
// "\u0000/a.md" vira "". Em shared("file-review.drafts") as entradas ficam por path (ou
// "máquina:path"), e a leitura volta a chavear pelo fileKey(entry.file).
test("toShared/fromShared: chaves sem \\u0000 na ida, fileKey na volta", () => {
  const b = { path: "/h/b.rs", on: "vm" };
  const s = addComment(addComment({}, a, c1), b, { ...c1, id: "2" });
  const out = toShared(s);
  assert.deepEqual(Object.keys(out).sort(), ["/a.md", "vm:/h/b.rs"]);
  assert.deepEqual(fromShared(out), s);
  assert.deepEqual(fromShared({ "": s[ka] }), { [ka]: s[ka] });
  assert.deepEqual(fromShared(null), {});
  assert.deepEqual(fromShared({ x: { comments: [] } }), {});
});

// Correção 1 da Tarefa 4: ao iniciar, o painel regrava o valor guardado quando a poda ou a
// limpeza de entradas estragadas o mudam, mesmo que o número de entradas boas seja o mesmo.
test("pruneShared: regrava o que mudou, e só isso", () => {
  const s = addComment({}, a, c1);
  const ok = toShared(s);
  assert.equal(pruneShared(ok, 20), null);
  assert.equal(pruneShared(null, 20), null);
  assert.deepEqual(pruneShared({ "": s[ka] }, 20), ok);
  assert.deepEqual(pruneShared({ ...ok, x: { nope: 1 } }, 20), ok);
  assert.deepEqual(pruneShared(ok, 10 + 14 * 86400000 + 1), {});
  assert.deepEqual(pruneShared({ x: { nope: 1 } }, 20), {});
});
