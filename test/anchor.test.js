import { test } from "node:test";
import assert from "node:assert/strict";
import { reanchor, reanchorFile } from "../lib/anchor.js";

test("reanchor segue o texto", () => {
  const t = { from: 2, to: 3, quote: "b\nc" };
  assert.deepEqual(reanchor(t, ["a", "b", "c", "d"]), { from: 2, to: 3, stale: false });
  assert.deepEqual(reanchor(t, ["x", "a", "b", "c"]), { from: 3, to: 4, stale: false });
  assert.deepEqual(reanchor(t, ["a", "z", "d"]), { from: 2, to: 3, stale: true });
});
test("reanchor escolhe a ocorrência mais próxima", () => {
  assert.deepEqual(reanchor({ from: 5, to: 5, quote: "b" }, ["b", "x", "x", "x", "x", "b"]), { from: 6, to: 6, stale: false });
});

// Além do brief: a citação longa é procurada pelas primeiras 60 linhas, e o `to` mantém a distância.
test("reanchor com citação de mais de 60 linhas", () => {
  const body = Array.from({ length: 80 }, (_, i) => `l${i + 1}`);
  const quote = body.slice(0, 60).join("\n") + "\nfora";
  assert.deepEqual(reanchor({ from: 1, to: 80, quote }, ["novo", "outro", ...body]), { from: 3, to: 82, stale: false });
});

// Review Focus 1 (correção 1 da Tarefa 4): a caixa aberta é reancorada junto com os comentários.
test("reanchorFile: o alvo da caixa segue o texto", () => {
  const target = { from: 2, to: 3, quote: "b\nc" };
  assert.deepEqual(reanchorFile([], target, ["x", "a", "b", "c"]).target, { from: 3, to: 4, quote: "b\nc" });
  const stale = { from: 2, to: 3, quote: "b\nc", stale: true };
  assert.deepEqual(reanchorFile([], stale, ["a", "b", "c"]).target, { from: 2, to: 3, quote: "b\nc" });
});
test("reanchorFile: alvo cujo trecho sumiu fica nas linhas e marcado", () => {
  const target = { from: 2, to: 3, quote: "b\nc" };
  assert.deepEqual(reanchorFile([], target, ["a", "z", "d"]).target, { from: 2, to: 3, quote: "b\nc", stale: true });
  assert.equal(reanchorFile([], null, ["a"]).target, null);
  const whole = { whole: true };
  assert.equal(reanchorFile([], whole, ["a"]).target, whole);
});
test("reanchorFile: comentários movem, marcam e desmarcam; os parados são os mesmos objetos", () => {
  const moved = { id: "1", from: 2, to: 3, quote: "b\nc", text: "x", at: 1 };
  const gone = { id: "2", from: 1, to: 1, quote: "q", text: "y", at: 1 };
  const back = { id: "3", from: 9, to: 9, quote: "d", text: "z", at: 1, stale: true };
  const still = { id: "4", from: 2, to: 2, quote: "a", text: "w", at: 1 };
  const whole = { id: "5", whole: true, text: "v", at: 1 };
  const out = reanchorFile([moved, gone, back, still, whole], null, ["a", "a", "b", "c", "d"]).comments;
  assert.deepEqual(out[0], { ...moved, from: 3, to: 4 });
  assert.deepEqual(out[1], { ...gone, stale: true });
  assert.deepEqual(out[2], { id: "3", from: 5, to: 5, quote: "d", text: "z", at: 1 });
  assert.equal(out[3], still);
  assert.equal(out[4], whole);
});
