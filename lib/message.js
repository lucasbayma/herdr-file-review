// The text an agent gets for draft comments (or for one "Perguntar agora" quote). Pure.
//
// Item = { file: FileRef, comment: Comment } (lib/drafts.js), in the order commentsFor gives them.
// A file's heading is its absolute path, "(em <machine>)" for another machine's; under it, each
// comment is its lines (or "Arquivo inteiro"), the quoted lines as "> " lines, then its text.
import { fileKey } from "./panels.js";

export const HEADER = "Comentários sobre arquivos (file-review). Linhas 1-based do arquivo como está no disco.";

const baseName = (path) => path.split("/").pop() || path;
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

function commentText(c) {
  const where = c.whole ? "Arquivo inteiro" : c.from === c.to ? `Linha ${c.from}` : `Linhas ${c.from}–${c.to}`;
  const lines = [`### ${where}${c.stale && !c.whole ? " (o trecho mudou; trecho original citado)" : ""}`];
  if (!c.whole && c.quote) for (const line of String(c.quote).split("\n")) lines.push(line ? `> ${line}` : ">");
  if (String(c.text ?? "").trim()) lines.push(String(c.text).trim());
  return lines.join("\n");
}

// The items grouped by file, files in the order they first appear.
function byFile(items) {
  const files = new Map();
  for (const { file, comment } of items) {
    const key = fileKey(file);
    if (!files.has(key)) files.set(key, { file, comments: [] });
    files.get(key).comments.push(comment);
  }
  return [...files.values()];
}

export function buildMessage({ note = "", items }) {
  const files = byFile(items).map(({ file, comments }) => `## ${file.path}${file.on ? ` (em ${file.on})` : ""}\n${comments.map(commentText).join("\n\n")}`);
  return [HEADER, String(note ?? "").trim(), ...files].filter(Boolean).join("\n\n");
}

// A message built with no note, with `note` where buildMessage would have put it.
export function withNote(message, note) {
  const text = String(note ?? "").trim();
  if (!text) return message;
  if (!message.startsWith(HEADER)) return `${text}\n\n${message}`;
  return `${HEADER}\n\n${text}${message.slice(HEADER.length)}`;
}

// "2 comentários · spec.md", or "· N arquivos" for several.
export function messageTitle(items) {
  const files = byFile(items);
  const where = files.length === 1 ? baseName(files[0].file.path) : `${files.length} arquivos`;
  return `${plural(items.length, "comentário", "comentários")} · ${where}`;
}

// The send dialog's title for a right-click: "Perguntar agora · spec.md:7" (or ":7–9").
export function askTitle(file, from, to) {
  return `Perguntar agora · ${baseName(file.path)}:${from === to ? from : `${from}–${to}`}`;
}

// The text's size in UTF-8, as it's pasted into the agent's terminal.
export function byteLength(text) {
  let n = 0;
  for (const ch of String(text)) {
    const code = ch.codePointAt(0);
    n += code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
  }
  return n;
}
