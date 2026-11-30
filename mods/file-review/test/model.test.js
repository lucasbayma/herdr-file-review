import { test } from "node:test";
import assert from "node:assert/strict";
import { viewable } from "../lib/model.js";

test("viewable binário", () => {
  assert.deepEqual(viewable("a\0b"), { problem: "Este arquivo é binário, não há texto para mostrar." });
  assert.ok(viewable("x".repeat(400001)).text.endsWith("\n… (arquivo cortado)"));
});
