// Copiado de mods/better-files 1.7.0 (files/model.js: markdownBlocks; views/viewer.js:
// previewView, o trecho que separa o título), com mudanças: cada bloco text e code traz
// `from` (a primeira linha do arquivo, 1-based) e `count` (quantas linhas do arquivo ele
// cobre, sem o apêndice de referências); os blocos de imagem trazem as linhas deles; e
// splitHeading é uma função pura, que devolve o título e o corpo como Piece { text, from, count }.
import { REFERENCE, frontMatter, headingAnchor, imageLine } from "./model.js";

const FENCE = /^(\s*)(`{3,}|~{3,})(.*)$/;
const HEADING = /^ {0,3}(#{1,6})\s+(.+?)\s*#*\s*$/;
// The H1/H2 at the start of a text block, as the viewer's preview styles it.
const LEADING = /^( {0,3}(#{1,6})(?:[ \t]+[^\n]*|(?=\n|$)))(?:\n|$)/;

export function previewBlocks(text, folder) {
  const all = String(text ?? "").split("\n");
  const front = frontMatter(all);
  const offset = front ? front.end + 1 : 0; // lines of `all` before `source`
  const source = front ? all.slice(offset) : all;
  const refs = new Map();
  const definitions = [];
  let fence = null;
  for (const line of source) {
    const opens = FENCE.exec(line);
    if (fence) {
      if (opens && opens[2][0] === fence[0] && opens[2].length >= fence.length && !opens[3].trim()) fence = null;
      continue;
    }
    if (opens) {
      fence = opens[2];
      continue;
    }
    const ref = REFERENCE.exec(line);
    if (ref) {
      refs.set(ref[1].toLowerCase(), ref[2]);
      definitions.push(line);
    }
  }
  const appendix = definitions.length ? `\n\n${definitions.join("\n")}` : "";
  const seen = new Map();
  const blocks = front ? [{ type: "code", lang: "yaml", text: front.text, from: 2, count: front.end - 1 }] : [];
  let lines = [];
  let start = 0; // 1-based file line of lines[0]
  let anchor = null;
  const flush = () => {
    if (lines.some((line) => line.trim() && !REFERENCE.test(line))) {
      const block = { type: "text", text: lines.join("\n") + appendix, from: start, count: lines.length };
      if (anchor) block.anchor = anchor;
      blocks.push(block);
    }
    lines = [];
    anchor = null;
  };
  let code = null;
  source.forEach((line, index) => {
    const no = offset + index + 1;
    if (code) {
      const closes = FENCE.exec(line);
      if (closes && closes[2][0] === code.fence[0] && closes[2].length >= code.fence.length && !closes[3].trim()) {
        blocks.push({ type: "code", lang: code.lang, text: code.lines.join("\n"), from: code.from, count: code.lines.length });
        code = null;
      } else code.lines.push(line.replace(/\r$/, "").replace(new RegExp(`^ {0,${code.indent}}`), ""));
      return;
    }
    const opens = FENCE.exec(line);
    if (opens && !(opens[2][0] === "`" && opens[3].includes("`"))) {
      flush();
      code = { fence: opens[2], indent: opens[1].length, lang: opens[3].trim().split(/[\s{,]/)[0], lines: [], from: no + 1 };
      return;
    }
    const heading = HEADING.exec(line);
    if (heading) {
      flush();
      const base = headingAnchor(heading[2]);
      const n = seen.get(base) ?? 0;
      seen.set(base, n + 1);
      anchor = n ? `${base}-${n}` : base;
    }
    const row = !heading && imageLine(line, refs, folder);
    if (row) {
      flush();
      const last = blocks.at(-1);
      if (last?.type === "images") {
        last.rows.push(row);
        last.count = no - last.from + 1;
      } else blocks.push({ type: "images", rows: [row], from: no, count: 1 });
      return;
    }
    if (!lines.length) start = no;
    lines.push(line);
  });
  if (code) blocks.push({ type: "code", lang: code.lang, text: code.lines.join("\n"), from: code.from, count: code.lines.length });
  flush();
  // One plain picture on its own stays the simple shape the viewer has always drawn.
  return blocks.map((block) => {
    const only = block.type === "images" && block.rows.length === 1 && block.rows[0].items.length === 1 && !block.rows[0].bullet ? block.rows[0].items[0] : null;
    return only && !only.href && !only.width && !only.height
      ? { type: "image", alt: only.alt, ...(only.path ? { path: only.path } : { url: only.url }), from: block.from, count: block.count }
      : block;
  });
}

// A text block that opens with an H1/H2 as { head, body }: the title (with the block's
// reference definitions, so its links resolve) and the rest, null when only references or
// blank lines remain. Anything else (no title, an H3 to H6, not a text block) is null.
export function splitHeading(block) {
  if (block?.type !== "text") return null;
  const heading = LEADING.exec(block.text);
  if (!heading || heading[2].length > 2) return null;
  const body = block.text.slice(heading[0].length);
  const rest = body.split("\n").filter((line) => line.trim());
  const references = rest.filter((line) => REFERENCE.test(line));
  const head = {
    text: references.length ? `${heading[1]}\n\n${references.join("\n")}` : heading[1],
    from: block.from,
    count: 1,
  };
  return {
    head,
    body: rest.length > references.length ? { text: body, from: block.from + 1, count: block.count - 1 } : null,
  };
}

// The index of the block to scroll to for a 1-based file line: the one that holds it, or for a
// line in no block (a fence line, a blank gap) the last block that starts before it. 0 if none.
export function blockOfLine(blocks, n) {
  return Math.max(0, blocks.findLastIndex((block) => block.from <= n));
}

// The file lines a selection spans. `range` is UTF-16 offsets into piece.text, `end` exclusive;
// it may carry whitespace at either end (the markup's "\n\n", a space), which doesn't count. A
// position in the reference appendix sticks to the last real line.
export function linesOfSelection(piece, range) {
  const text = piece.text;
  let start = Math.max(0, Math.min(range.start, text.length));
  let end = Math.max(start, Math.min(range.end, text.length));
  while (start < end && /\s/.test(text[start])) start++;
  while (end > start && /\s/.test(text[end - 1])) end--;
  if (start === end) {
    start = Math.max(0, Math.min(range.start, text.length));
    end = start;
  }
  const lineAt = (pos) => {
    let n = 0;
    for (let i = text.indexOf("\n"); i >= 0 && i < pos; i = text.indexOf("\n", i + 1)) n++;
    return piece.from + Math.min(n, Math.max(0, piece.count - 1));
  };
  return { from: lineAt(start), to: lineAt(Math.max(start, end - 1)) };
}

// The offsets in piece.text of file lines a..b (1-based, clamped to the piece), start of the
// first to the end of the last (its "\n" left out). null when none of them is in the piece.
export function rangeOfLines(piece, a, b) {
  const first = Math.max(a, piece.from);
  const last = Math.min(b, piece.from + piece.count - 1);
  if (first > last) return null;
  const parts = piece.text.split("\n");
  let offset = 0;
  let start = 0;
  let end = 0;
  for (let i = 0; i <= last - piece.from; i++) {
    if (piece.from + i === first) start = offset;
    end = offset + parts[i].length;
    offset = end + 1;
  }
  return { start, end };
}
