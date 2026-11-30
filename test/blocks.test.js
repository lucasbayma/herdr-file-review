import { test } from "node:test";
import assert from "node:assert/strict";
import { linesOfSelection, previewBlocks, rangeOfLines, splitHeading } from "../lib/blocks.js";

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

import { blockOfLine } from "../lib/blocks.js";

const shape = (b) => b.map(({ type, from, count }) => ({ type, from, count }));

test("blockOfLine: linha de cerca ou vão vai ao bloco anterior", () => {
  const b = previewBlocks("# T\n\ntext\n```js\nx\n```\n\nafter", "/r");
  assert.deepEqual(shape(b), [
    { type: "text", from: 1, count: 3 },
    { type: "code", from: 5, count: 1 },
    { type: "text", from: 7, count: 2 },
  ]);
  assert.equal(blockOfLine(b, 4), 0); // opening fence
  assert.equal(blockOfLine(b, 5), 1);
  assert.equal(blockOfLine(b, 6), 1); // closing fence
  assert.equal(blockOfLine(b, 8), 2);
  assert.equal(blockOfLine(b, 99), 2);
  assert.equal(blockOfLine([], 3), 0);
});
test("splitHeading com referências no título", () => {
  const s = splitHeading({ type: "text", text: "# T\ncorpo [a][r]\n\n[r]: http://x", from: 1, count: 3 });
  assert.equal(s.head.text, "# T\n\n[r]: http://x");
  assert.equal(s.body.from, 2);
  assert.equal(s.body.count, 2);
});
test("splitHeading: corpo null com só referências ou vazios", () => {
  assert.equal(splitHeading({ type: "text", text: "# T\n\n[r]: http://x", from: 1, count: 2 }).body, null);
  assert.equal(splitHeading({ type: "text", text: "## T\n\n  \n", from: 1, count: 4 }).body, null);
});
test("splitHeading: H1, H2, H3, não text e título vazio", () => {
  assert.ok(splitHeading({ type: "text", text: "# A\nx", from: 1, count: 2 }));
  assert.ok(splitHeading({ type: "text", text: "## A\nx", from: 1, count: 2 }));
  assert.equal(splitHeading({ type: "text", text: "### A\nx", from: 1, count: 2 }), null);
  assert.equal(splitHeading({ type: "code", text: "# A", from: 1, count: 1 }), null);
  assert.equal(splitHeading({ type: "text", text: "texto\n# A", from: 1, count: 2 }), null);
  const bare = splitHeading({ type: "text", text: "#\nx", from: 1, count: 2 });
  assert.equal(bare.head.text, "#");
  assert.equal(bare.body.text, "x");
});
test("image e images trazem from e count", () => {
  const b = previewBlocks("a\n\n![x](https://e.com/a.png)\n\n![y](https://e.com/b.png) ![z](https://e.com/c.png)\n![w](https://e.com/d.png)", "/r");
  assert.deepEqual(shape(b), [
    { type: "text", from: 1, count: 2 },
    { type: "images", from: 3, count: 4 }, // pictures split by a blank line share one block
  ]);
  const one = previewBlocks("a\n\n![x](https://e.com/a.png)\n\nb", "/r");
  assert.deepEqual(shape(one), [{ type: "text", from: 1, count: 2 }, { type: "image", from: 3, count: 1 }, { type: "text", from: 4, count: 2 }]);
  const gap = previewBlocks("![x](https://e.com/a.png)\n\n![y](https://e.com/b.png)", "/r");
  assert.deepEqual(shape(gap), [{ type: "images", from: 1, count: 3 }]);
});
test("apêndice de referências fica fora do count", () => {
  const b = previewBlocks("# T\ntexto [a][r]\n\n[r]: http://x\n", "/r");
  assert.equal(b[0].type, "text");
  assert.ok(b[0].text.endsWith("\n\n[r]: http://x")); // the appendix is in the text...
  assert.equal(b[0].from, 1);
  assert.equal(b[0].count, 5); // ...but not in the count: the file's 5 lines (the last one empty)
});
test("cerca sem fechar vai até o fim", () => {
  const b = previewBlocks("a\n```js\nx\ny", "/r");
  assert.deepEqual(shape(b), [{ type: "text", from: 1, count: 1 }, { type: "code", from: 3, count: 2 }]);
});

const p = { text: "linha a\nlinha b\nlinha c", from: 10, count: 3 };
test("linesOfSelection", () => {
  assert.deepEqual(linesOfSelection(p, { start: 8, end: 12 }), { from: 11, to: 11 });
  assert.deepEqual(linesOfSelection(p, { start: 2, end: 17 }), { from: 10, to: 12 });
  assert.deepEqual(linesOfSelection(p, { start: 0, end: 8 }), { from: 10, to: 10 });
  assert.deepEqual(linesOfSelection({ ...p, text: p.text + "\n\n[r]: http://x", count: 3 }, { start: 26, end: 30 }), { from: 12, to: 12 });
});
test("linesOfSelection: espaços nas pontas e seleção vazia", () => {
  assert.deepEqual(linesOfSelection(p, { start: 1, end: 8 }), { from: 10, to: 10 });
  assert.deepEqual(linesOfSelection(p, { start: 7, end: 12 }), { from: 11, to: 11 });
  assert.deepEqual(linesOfSelection(p, { start: 9, end: 9 }), { from: 11, to: 11 });
});
test("rangeOfLines", () => {
  assert.deepEqual(rangeOfLines(p, 11, 11), { start: 8, end: 15 });
  assert.deepEqual(rangeOfLines(p, 9, 10), { start: 0, end: 7 });
  assert.equal(rangeOfLines(p, 13, 14), null);
});
test("rangeOfLines: várias linhas, teto e apêndice de referências", () => {
  assert.deepEqual(rangeOfLines(p, 10, 12), { start: 0, end: 23 });
  assert.deepEqual(rangeOfLines(p, 12, 99), { start: 16, end: 23 });
  const withRefs = { ...p, text: `${p.text}\n\n[r]: http://x` };
  assert.deepEqual(rangeOfLines(withRefs, 10, 99), { start: 0, end: 23 });
  assert.equal(rangeOfLines(withRefs, 13, 13), null);
});
test("linesOfSelection: CRLF, corpo de título e marcação no começo da linha", () => {
  const crlf = { text: "um\r\ndois\r\ntrês", from: 5, count: 3 };
  assert.deepEqual(linesOfSelection(crlf, { start: 0, end: 2 }), { from: 5, to: 5 });
  assert.deepEqual(linesOfSelection(crlf, { start: 4, end: 9 }), { from: 6, to: 6 });
  assert.deepEqual(linesOfSelection(crlf, { start: 1, end: 14 }), { from: 5, to: 7 });
  const { body } = splitHeading({ type: "text", text: "## Escopo\nO job roda\nmais texto", from: 12, count: 3 });
  assert.equal(body.from, 13);
  assert.deepEqual(linesOfSelection(body, { start: 12, end: 16 }), { from: 14, to: 14 });
  assert.deepEqual(linesOfSelection(body, { start: 2, end: 5 }), { from: 13, to: 13 });
  const list = { text: "- um\n- dois\n- três", from: 3, count: 3 };
  assert.deepEqual(linesOfSelection(list, { start: 0, end: 4 }), { from: 3, to: 3 }); // starts on the "- "
  assert.deepEqual(linesOfSelection(list, { start: 4, end: 9 }), { from: 4, to: 4 }); // starts on the "\n"
  assert.deepEqual(linesOfSelection(list, { start: 1, end: 9 }), { from: 3, to: 4 });
});
