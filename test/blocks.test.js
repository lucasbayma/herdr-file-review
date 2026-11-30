import { test } from "node:test";
import assert from "node:assert/strict";
import { previewBlocks, splitHeading } from "../lib/blocks.js";

test("blocos com linhas", () => {
  const b = previewBlocks("# T\n\npara um\npara dois\n\n```js\nx\n```", "/r");
  assert.deepEqual(b.map(({ type, from, count }) => ({ type, from, count })),
    [{ type: "text", from: 1, count: 5 }, { type: "code", from: 7, count: 1 }]);
});
test("front matter", () => {
  const b = previewBlocks("---\ntitle: x\n---\n# A", "/r");
  assert.deepEqual(b.map(({ type, from, count }) => ({ type, from, count })),
    [{ type: "code", from: 2, count: 1 }, { type: "text", from: 4, count: 1 }]);
});
test("título H2 separado", () => {
  assert.deepEqual(splitHeading({ type: "text", text: "## Escopo\nO job roda\nmais", from: 12, count: 3 }),
    { head: { text: "## Escopo", from: 12, count: 1 }, body: { text: "O job roda\nmais", from: 13, count: 2 } });
  assert.equal(splitHeading({ type: "text", text: "### Sub\nx", from: 1, count: 2 }), null);
});
