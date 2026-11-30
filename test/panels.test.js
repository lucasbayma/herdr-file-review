import { test } from "node:test";
import assert from "node:assert/strict";
import { fileKey, openState, pendingOf, pruneTabs } from "../lib/panels.js";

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
