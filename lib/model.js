// Copiado de mods/better-files 1.7.0 (files/model.js), com mudanças: só baseName, parentOf,
// isImage, isMarkdown, resolvePath, frontMatter, REFERENCE, headingAnchor, imageLine,
// expandTabs, fileLinesOf, viewable e MAX_CHARS (e o que elas usam por dentro), e os textos
// do viewable em português.
// What the file says, as plain data. No drawing and no side effects.
export const MAX_CHARS = 400000;

export const baseName = (path) => path.split("/").pop();
export const parentOf = (path) => path.slice(0, path.lastIndexOf("/")) || "/";

const extOf = (path) => {
  const name = baseName(path);
  return name.includes(".") ? name.split(".").pop().toLowerCase() : "";
};
const IMAGES = new Set(["png", "jpg", "jpeg", "gif", "webp", "bmp", "svg"]);
export const isImage = (path) => IMAGES.has(extOf(path));
export const isMarkdown = (path) => ["md", "markdown"].includes(extOf(path));

// A link or image source in a Markdown file as an absolute path, from the file's folder.
// Web addresses and other schemes aren't paths, so they come back null.
export function resolvePath(folder, link) {
  let rel = String(link ?? "").replace(/^file:\/\//, "");
  if (/^[a-z][a-z0-9+.-]*:/i.test(rel)) return null;
  rel = rel.replace(/[?#].*$/, "");
  try {
    rel = decodeURIComponent(rel);
  } catch {}
  if (!rel) return null;
  const parts = rel.startsWith("/") ? [""] : folder.split("/");
  for (const part of rel.split("/")) {
    if (part === "..") parts.length > 1 && parts.pop();
    else if (part && part !== ".") parts.push(part);
  }
  return parts.join("/") || "/";
}

// Front matter: `---` on a file's first line (a byte-order mark allowed) up to the next
// `---` or `...`. Only when empty or opening with a `key:` or a `#` comment, so a file that
// merely starts with a rule and some prose is left as it is.
const FRONT_OPEN = /^\uFEFF?---\s*$/;
const FRONT_CLOSE = /^(---|\.\.\.)\s*$/;
const FRONT_FIRST = /^\s*(#|["']?[\w.-]+["']?\s*:(\s|$))/;
export function frontMatter(source) {
  if (!FRONT_OPEN.test(source[0]?.replace(/\r$/, "") ?? "")) return null;
  const lines = [];
  for (let i = 1; i < source.length; i++) {
    const line = source[i].replace(/\r$/, "");
    if (FRONT_CLOSE.test(line)) {
      const first = lines.find((l) => l.trim());
      return first === undefined || FRONT_FIRST.test(first) ? { end: i, text: lines.join("\n") } : null;
    }
    lines.push(line);
  }
  return null;
}

// `[label]: url "title"`, which reference links and images are resolved against.
export const REFERENCE = /^ {0,3}\[([^\]]+)\]:\s*<?([^\s>]+)>?(?:\s+(?:"[^"]*"|'[^']*'|\([^)]*\)))?\s*$/;
const LIST_ITEM = /^([*+-]|\d{1,9}[.)])\s+/;

// The `#anchor` GitHub gives a heading: lower case, punctuation dropped, spaces as dashes.
// An underscore inside a word stays (`snake_case`); one marking emphasis (`_word_`) goes.
export function headingAnchor(title) {
  return String(title)
    .replace(/<[^>]*>/g, "")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[`*~]/g, "")
    .replace(/(^|[^\p{L}\p{N}_])_+|_+(?![\p{L}\p{N}_])/gu, "$1")
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, "")
    .replace(/\s/g, "-");
}

const attribute = (tag, name) => new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i").exec(tag)?.slice(1).find((v) => v != null);
const pixels = (value) => (/^\d+$/.test(value ?? "") ? Number(value) : undefined);

// A line made only of pictures, as `{ items }`, or null when anything else is on it:
// `![alt](src)` and `![alt][ref]`, each maybe in a link (`[![alt](src)](href)`), and HTML
// `<img>`, maybe in `<a href>` or a wrapper such as `<p>`. Markdown images must start the
// line (or follow a list marker, kept as `bullet`); an indented one is code or belongs to the
// item above. HTML may be indented, as it is inside a `<div>`.
export function imageLine(line, refs, folder) {
  let rest = line.replace(/\r$/, "");
  const html = /^\s*</.test(rest);
  let bullet = false;
  const marker = LIST_ITEM.exec(rest);
  if (marker) {
    bullet = true;
    rest = rest.slice(marker[0].length);
  } else if (!html && /^\s/.test(rest)) return null;
  const items = [];
  let href = null;
  const source = (src) => {
    const link = String(src ?? "").trim();
    if (/^https?:\/\//i.test(link)) return { url: link };
    const path = resolvePath(folder, link);
    return path && isImage(path) ? { path } : null;
  };
  const MD = /!\[([^\]]*)\](?:\(\s*(?:<([^>]*)>|([^)\s]+))(?:\s+"[^"]*")?\s*\)|\[([^\]]*)\])/y;
  const LINK_END = /\](?:\(\s*(?:<([^>]*)>|([^)\s]+))(?:\s+"[^"]*")?\s*\)|\[([^\]]*)\])/y;
  let at = 0;
  const sticky = (pattern) => {
    pattern.lastIndex = at;
    const match = pattern.exec(rest);
    if (match) at = pattern.lastIndex;
    return match;
  };
  const markdownImage = () => {
    const m = sticky(MD);
    if (!m) return null;
    const src = m[4] != null ? refs.get((m[4] || m[1]).toLowerCase()) : (m[2] ?? m[3]);
    return { alt: m[1], ...source(src) };
  };
  while (at < rest.length) {
    if (sticky(/\s+/y)) continue;
    if (rest[at] === "[" && rest[at + 1] === "!") {
      at++;
      const item = markdownImage();
      const end = item && sticky(LINK_END);
      if (!end) return null;
      items.push({ ...item, href: end[3] != null ? refs.get(end[3].toLowerCase()) ?? null : (end[1] ?? end[2]) });
      continue;
    }
    if (rest[at] === "!") {
      const item = markdownImage();
      if (!item) return null;
      items.push({ ...item, href });
      continue;
    }
    if (!html && !bullet && rest[at] === "<") return null;
    const tag = sticky(/<[^>]*>/y);
    if (!tag) return null;
    const name = /^<\/?([a-z]+)/i.exec(tag[0])?.[1]?.toLowerCase();
    if (name === "img") {
      const src = source(attribute(tag[0], "src"));
      items.push({ alt: attribute(tag[0], "alt") ?? "", ...src, href, width: pixels(attribute(tag[0], "width")), height: pixels(attribute(tag[0], "height")) });
    } else if (name === "a") href = tag[0].startsWith("</") ? null : (attribute(tag[0], "href") ?? null);
    else if (!["p", "div", "span", "center", "picture", "source", "br"].includes(name)) return null;
  }
  // One that can't be drawn (a PDF, a missing reference, a `data:` source) leaves the whole
  // line to TextView, so nothing on it is lost.
  if (!items.length || items.some((item) => !item.path && !item.url)) return null;
  return { bullet, items };
}

export function expandTabs(line) {
  let column = 0;
  let out = "";
  for (const char of line.replace(/\r$/, "")) {
    if (char === "\t") {
      const spaces = 4 - (column % 4);
      out += " ".repeat(spaces);
      column += spaces;
    } else {
      out += char;
      column++;
    }
  }
  return out;
}
const cleanLine = expandTabs;
export const fileLinesOf = (text) => text.split("\n").map(cleanLine);

// Read-only view text: what can't be shown says why.
export function viewable(text) {
  if (text === null) return { problem: "Este arquivo não existe mais." };
  if (text.includes("\0")) return { problem: "Este arquivo é binário, não há texto para mostrar." };
  return text.length > MAX_CHARS
    ? { text: `${text.slice(0, MAX_CHARS)}\n… (arquivo cortado)` }
    : { text };
}
