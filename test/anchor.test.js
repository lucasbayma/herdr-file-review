import { test } from "node:test";
import assert from "node:assert/strict";
import { reanchor } from "../lib/anchor.js";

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
