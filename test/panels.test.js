import { test } from "node:test";
import assert from "node:assert/strict";
import { fileKey, openState, pendingOf, pruneTabs, withDialog } from "../lib/panels.js";

test("openState acumula arquivos sem repetir", () => {
  const a = { path: "/a", on: null }, b = { path: "/b", on: "vm" };
  let s = openState(undefined, { file: a, line: 3, origin: "p1", now: 1 });
  s = openState(s, { file: b, line: null, origin: "p2", now: 2 });
  s = openState(s, { file: a, line: null, origin: "p2", now: 3 });
  assert.deepEqual(s, { file: a, line: null, origin: "p2", files: ["vm\u0000/b", "\u0000/a"], seq: 3 });
});

// Além do brief: o split pendente sobrevive a um "nav" e vira o `pending` da rota.
test("openState guarda o splitAt e pendingOf o expõe", () => {
  const a = { path: "/a", on: null };
  const s = openState({ ...openState(undefined, { file: a, line: 1, origin: "p1", now: 5 }), splitAt: 5 }, { file: a, line: 2, origin: "p1", now: 6 });
  assert.equal(s.splitAt, 5);
  assert.deepEqual(pendingOf({ t1: s, t2: openState(undefined, { file: a, line: null, origin: "p", now: 7 }) }), { t1: 5 });
  assert.equal(fileKey({ path: "/b", on: "vm" }), "vm\u0000/b");
});
test("openState guarda até 50 arquivos", () => {
  let s;
  for (let i = 0; i < 60; i++) s = openState(s, { file: { path: `/${i}`, on: null }, line: null, origin: null, now: i });
  assert.equal(s.files.length, 50);
  assert.equal(s.files.at(-1), "\u0000/59");
});

// Decisão do controlador (Tarefa 4): ao iniciar, o painel tira as entradas de tabs locais que
// não existem mais. Tabs remotas ("<máquina>/...") ficam, porque a máquina pode estar fora do ar.
test("pruneTabs tira só tabs locais que sumiram", () => {
  const s = { file: { path: "/a", on: null }, line: null, origin: null, files: [], seq: 1 };
  const panels = { t1: s, t2: s, "vm/t3": s, "vm/t4": s };
  assert.deepEqual(Object.keys(pruneTabs(panels, ["t1", "vm/t3"])), ["t1", "vm/t3", "vm/t4"]);
  assert.deepEqual(pruneTabs(undefined, ["t1"]), {});
  assert.equal(Object.keys(panels).length, 4);
});

// Correção 1 da Tarefa 6: um Cmd+clique com a janela de envio aberta não pode apagar a marca dela
// (nem outro campo que o openState não conhece).
test("openState guarda os campos que não são dele", () => {
  const a = { path: "/a", on: null }, b = { path: "/b", on: null };
  const prev = { ...openState(undefined, { file: a, line: 1, origin: "p1", now: 5 }), dialog: { id: "o1", closed: null }, extra: 7 };
  const s = openState(prev, { file: b, line: 2, origin: "p2", now: 6 });
  assert.deepEqual(s, { file: b, line: 2, origin: "p2", files: ["\u0000/a", "\u0000/b"], seq: 6, dialog: { id: "o1", closed: null }, extra: 7 });
  assert.equal(prev.seq, 5);
});
test("withDialog grava a marca na entrada da tab e cria a entrada que falta", () => {
  const s = openState(undefined, { file: { path: "/a", on: null }, line: null, origin: "p1", now: 1 });
  const all = { t1: s, t2: s };
  const next = withDialog(all, "t1", { id: "o9", closed: null });
  assert.deepEqual(next.t1, { ...s, dialog: { id: "o9", closed: null } });
  assert.equal(next.t2, s);
  assert.equal(all.t1.dialog, undefined);
  assert.deepEqual(withDialog(next, "t1", { id: "o9", closed: 42 }).t1.dialog, { id: "o9", closed: 42 });
  assert.deepEqual(withDialog(undefined, "t3", { id: "o1", closed: null }), { t3: { dialog: { id: "o1", closed: null } } });
});
