// The formatted view of a Markdown file: its blocks (lib/blocks.js) drawn as rendered text,
// code blocks, and pictures, in a scrolling column.
//
// Copiado de mods/better-files 1.7.0 (views/viewer.js: previewBlocks, markdownSources,
// readMarkdownImages, followLink, previewImage, previewImages, previewCode, previewView, dropCopies;
// views/ui.js: Markdown; files/shell/posix.js: COPY_IMAGE, FETCH_IMAGE, e o webName do viewer),
// com mudanças: os blocos vêm de previewBlocks e o H1/H2 é separado por splitHeading, são
// funções que recebem o painel (`view`), as cópias de imagem ficam em mods/file-review/.cache
// (só em macOS/Linux: sh e curl), um link para outro arquivo local abre pelo openFileReview na
// mesma tab, os blocos de código ganham cor pelo colorLater/colorStep do ui/raw.js, o botão de
// copiar é um texto, e os textos estão em português.
// A right-click on a code block's line asks about that line at once (view.askAt, ui/panel.js),
// and one elsewhere on the block about all of its lines.
import { div, image } from "gpui-kit";
import { h_flex, TextView, v_flex } from "gpui-base";
import { appHome, exec, settings, shared, theme } from "herdr";
import { baseName, isImage, isMarkdown, parentOf, resolvePath } from "../lib/model.js";
import { blockOfLine, linesOfSelection, previewBlocks, rangeOfLines, splitHeading } from "../lib/blocks.js";
import { chipSpot } from "../lib/chip.js";
import { PANELS } from "../lib/panels.js";
import { openFileReview } from "../open.js";
import { WHOLE_FILE_LINES, fenceLanguage, syntaxColors } from "../syntax.js";
import { canComment as canCommentHere, clickLines, editComment, fileComments, openComment } from "./comments.js";
import { codeFont, codeSize, colorLater, colorStep, commentItem, rowHeight } from "./raw.js";

const CHAR_WIDTH = 0.62; // Of the code font's size, to size the sideways scroll.
const TEXT = { caption: 11, small: 12, body: 13 };
const CACHE = "mods/file-review/.cache";
const COPIED_MS = 1500;
const RELEASE_MS = 600; // How long a pointer release stays the place of the selection after it.
const BUSY = 75; // COPY_IMAGE's exit code for a picture that changed while it was copied.

// $1 the file, $2 the cache folder, $3 the name's start, $4 its extension, $5 the copy this one
// replaces (removed once the new one is in; with none, every other copy under the same start
// goes). Prints the copy's name, made of the picture's checksum, so a changed picture is new.
const COPY_IMAGE = `sum=$(cksum < "$1") || exit 1
name="$3-\${sum%% *}-\${sum##* }.$4"; copy="$2/$name"
if [ ! -e "$copy" ]; then
  trap 'rm -f -- "$copy.part"' EXIT
  mkdir -p -- "$2" && cp -- "$1" "$copy.part" || exit 1
  [ "$(cksum < "$copy.part")" = "$sum" ] || exit ${BUSY}
  mv -f -- "$copy.part" "$copy" || exit 1
fi
if [ -n "$5" ]; then set -- "$5"; else set -- "$2/$3"-[0-9]*; fi
for old in "$@"; do [ "$old" = "$copy" ] || [ ! -e "$old" ] || rm -f -- "$old"; done
printf %s "$name"`;

// $1 a picture's web address, $2 its copy without an extension. A copy under a day old is used
// as it is; otherwise it's downloaded (5 MB and 20 s at most) and named by the type the server
// gives. Prints the copy's path.
const FETCH_IMAGE = `for c in "$2".*; do case "$c" in *.part) continue;; esac; [ -f "$c" ] && [ -n "$(find "$c" -mmin -1440)" ] && { printf %s "$c"; exit 0; }; done
mkdir -p -- "$(dirname -- "$2")" && t="$2.part" || exit 1
type=$(curl -fsSL --max-time 20 --max-filesize 5000000 -o "$t" -w '%{content_type}' -- "$1") || exit 1
case "$type" in *svg*) e=svg;; *png*) e=png;; *jpeg*|*jpg*) e=jpg;; *gif*) e=gif;; *webp*) e=webp;; *) exit 1;; esac
mv -f -- "$t" "$2.$e" && printf %s "$2.$e"`;

const absolute = (copy) => (copy ? `${appHome()}/${copy}` : "");
const extension = (path) => path.split(".").pop().toLowerCase();

// A short, stable name for a web address, so the same badge is one file in the cache.
const webName = (url) => {
  let hash = 2166136261;
  for (let i = 0; i < url.length; i++) hash = Math.imul(hash ^ url.charCodeAt(i), 16777619);
  return `web-${(hash >>> 0).toString(16)}`;
};

const alpha = (color, aa) => `${String(color).slice(0, 7)}${aa}`;

// Rendered Markdown, selectable, in Herdr's own TextView.
const Markdown = (id, text) => TextView.markdown(id, text).text_size(TEXT.body).w_full().min_w(0).scrollable(false).selectable(true);

function Message(text) {
  const t = theme();
  return div().flex_none().p(8).text_size(TEXT.small).whitespace_normal().text_color(t.dim).child(text);
}

// Split once per version of the file.
export function blocksOf(view) {
  const key = `${view.file.path}\0${view.text}`;
  if (view.blocksKey !== key) {
    view.blocksKey = key;
    view.blocks = previewBlocks(view.text ?? "", parentOf(view.file.path));
  }
  return view.blocks;
}

const markdownSources = (view) =>
  blocksOf(view).flatMap((block) => (block.type === "image" ? [block] : block.type === "images" ? block.rows.flatMap((row) => row.items) : []));

// The cache's name for this tab's picture copies.
const slug = (view) => `${String(view.tab ?? "t").replace(/[^\w-]/g, "_")}`;

// A Markdown file's pictures, copied into the cache, since Herdr only loads images from under
// its own folder. One from this computer gets a name of its own for as long as the panel is
// open, and is checked whenever the file is; the last copy stays on screen until the new one is
// in. One from the web is downloaded once, and kept for a day under a name of its address.
export function readMarkdownImages(view, cx) {
  if (view.closed) return;
  const file = view.file;
  if (!file || view.text === undefined || !isMarkdown(file.path)) return;
  view.imageCopies ??= new Map();
  view.imageShown ??= new Map();
  view.imageCopying ??= new Set();
  view.imageSlots ??= new Map();
  for (const { path, url } of markdownSources(view)) {
    const key = url ?? path;
    if (!key || view.imageCopying.has(key) || (path && file.on) || (url && view.imageShown.has(key))) continue;
    view.imageCopying.add(key);
    if (url) {
      const base = absolute(`${CACHE}/${webName(url)}`);
      cx.spawn(async (cx) => {
        const result = await exec("sh", ["-c", FETCH_IMAGE, "fetch-image", url, base], {}).catch(() => null);
        view.imageCopying.delete(key);
        const copy = result?.code === 0 ? result.stdout.trim() : "";
        if (copy.startsWith(`${appHome()}/`)) view.imageCopies.set(key, copy.slice(appHome().length + 1));
        view.imageShown.set(key, view.imageCopies.has(key));
        cx.notify();
      });
      continue;
    }
    if (!view.imageSlots.has(path)) view.imageSlots.set(path, view.imageSlots.size + 1);
    const start = `${slug(view)}-m${view.imageSlots.get(path)}`;
    cx.spawn(async (cx) => {
      const old = view.imageCopies.get(path);
      const result = await exec("sh", ["-c", COPY_IMAGE, "copy-image", path, absolute(CACHE), start, extension(path), absolute(old)], { timeout: 10000 }).catch(() => null);
      view.imageCopying.delete(path);
      if (result?.code === BUSY) return;
      const copy = result?.code === 0 ? `${CACHE}/${result.stdout.trim()}` : null;
      if (copy && view.closed) {
        exec("rm", ["-f", "--", absolute(copy)], {}).catch(() => {});
        return;
      }
      if (copy) view.imageCopies.set(path, copy);
      if (view.imageShown.get(path) !== Boolean(copy) || copy !== old) {
        view.imageShown.set(path, Boolean(copy));
        cx.notify();
      }
    });
  }
}

// Removes this panel's own picture copies (never the web ones, which every panel shares).
export async function dropImageCopies(view) {
  view.closed = true;
  const copies = [...(view.imageCopies ?? new Map())].filter(([key]) => !/^https?:/i.test(key)).map(([, copy]) => absolute(copy));
  if (copies.length) await exec("rm", ["-f", "--", ...copies], {}).catch(() => {});
}

// A web link opens in the browser, a link to another file here opens it in this tab's panel,
// and `#anchor` scrolls to the heading it names. Other schemes do nothing.
// The file it opens keeps the panel's origin (the terminal of the last Cmd+click), so the send
// dialog's default agent and a new agent's split stay with that terminal.
export function followLink(view, url, cx) {
  if (/^https?:\/\//i.test(url)) return cx.open_url(url);
  if (url.startsWith("#")) {
    let anchor = url.slice(1);
    try {
      anchor = decodeURIComponent(anchor);
    } catch {}
    const index = blocksOf(view).findIndex((block) => block.anchor === anchor.toLowerCase());
    if (index >= 0) {
      view.previewScroll.scroll_to_item(index + (view.previewOffset ?? 0));
      cx.notify();
    }
    return;
  }
  const file = view.file;
  const path = resolvePath(parentOf(file.path), url);
  const origin = /** @type {any} */ (shared(PANELS))?.[view.tab]?.origin ?? null;
  const pane = origin ?? view.ownPane?.() ?? view.pane;
  if (!path || path === file.path || isImage(path) || !pane) return;
  openFileReview({ file: { path, on: file.on ?? null }, line: null, pane, tab: view.tab });
}

// One picture. In a row (`small`), one that's loading or missing shows its name in small dim
// text instead of a message, so a row of badges stays a row.
function previewImage(view, item, id, small = false) {
  const t = theme();
  const name = item.alt || baseName(item.path ?? item.url);
  const note = (text) => (small ? div().flex_none().text_size(TEXT.caption).text_color(t.dim).child(text) : Message(text));
  if (item.path && view.file.on) return note(`${name}: imagens de outra máquina não podem ser mostradas aqui.`);
  const key = item.url ?? item.path;
  const shown = view.imageShown?.get(key);
  if (shown === false) return note(small ? name : `${name} não está disponível.`);
  if (!shown) return note(small ? name : "Carregando…");
  const picture = image(view.imageCopies.get(key))
    .flex_none()
    .max_w_full()
    .when(Boolean(item.width), (el) => el.w(item.width))
    .when(Boolean(item.height), (el) => el.h(item.height));
  if (!item.href) return picture;
  return div()
    .id(id)
    .flex_none()
    .cursor_pointer()
    .tooltip(item.href)
    .on_click((_e, cx) => followLink(view, item.href, cx))
    .child(picture);
}

// Lines of pictures, a row each: badges side by side, and a bullet where they were a list.
function previewImages(view, block, i) {
  const t = theme();
  return v_flex()
    .id(`fr-images-${i}`)
    .w_full()
    .min_w(0)
    .flex_none()
    .gap(6)
    .children(
      block.rows.map((row, r) =>
        h_flex()
          .w_full()
          .min_w(0)
          .flex_wrap()
          .gap(6)
          .items_center()
          .when(row.bullet, (el) => el.child(div().flex_none().w(14).text_color(t.dim).child("•")))
          .children(row.items.map((item, n) => previewImage(view, item, `fr-image-${i}-${r}-${n}`, true))),
      ),
    );
}

// A fenced block, drawn here rather than by TextView: the code font at the terminals' size,
// the lexer's colours, the language at the top left and a copy button at the top right.
// A right-click asks about the line under it, or about the whole block (its header, margins).
function previewCode(view, block, i, marked, commentable, mark) {
  const t = theme();
  const SYNTAX = syntaxColors(t);
  const lines = block.text.split("\n");
  if (!block.runs && !block.queued) {
    block.queued = true;
    if (lines.length <= WHOLE_FILE_LINES)
      colorLater(view, lines, fenceLanguage(block.lang), {
        live: () => view.blocks?.includes(block),
        done: (runs) => (block.runs = runs),
      });
  }
  const blockRuns = block.runs ?? lines.map((line) => [{ text: line, kind: null }]);
  const widest = lines.reduce((n, line) => Math.max(n, line.length), 0);
  const copied = view.copiedCode === i;
  return v_flex()
    .id(`fr-code-${i}`)
    .w_full()
    .min_w(0)
    .flex_none()
    .rounded(6)
    .border_1()
    .border_color(t.border)
    .bg(t.raised)
    .when(commentable && block.count > 0, (el) =>
      el.on_mouse_down("right", (_e, cx) => {
        cx.stop_propagation();
        view.askAt(block.from, block.from + block.count - 1);
      }),
    )
    .child(
      h_flex()
        .h(26)
        .pl(10)
        .pr(6)
        .items_center()
        .justify_between()
        .child(div().text_size(TEXT.caption).text_color(t.dim).child(block.lang || " "))
        .child(
          h_flex()
            .id(`fr-code-copy-${i}`)
            .h(20)
            .flex_none()
            .px(6)
            .items_center()
            .rounded(4)
            .text_size(TEXT.caption)
            .text_color(t.dim)
            .tooltip("Copiar o código")
            .cursor_pointer()
            .hover((s) => s.bg(t.hover).text_color(t.foreground))
            .on_click((_e, cx) => {
              cx.stop_propagation();
              cx.write_to_clipboard(block.text);
              view.copiedCode = i;
              cx.timer.after(COPIED_MS, (cx) => {
                if (view.copiedCode !== i) return;
                view.copiedCode = null;
                cx.notify();
              });
              cx.notify();
            })
            .child(copied ? "Copiado" : "Copiar"),
        ),
    )
    .child(
      div()
        .id(`fr-code-lines-${i}`)
        .w_full()
        .overflow_x_scrollbar()
        .px(10)
        .pb(8)
        .child(
          v_flex()
            .min_w(Math.ceil(widest * CHAR_WIDTH * codeSize()))
            .font_family(codeFont())
            .text_size(codeSize())
            .children(
              blockRuns.map((runs, n) =>
                h_flex()
                  .id(`fr-code-${i}-${n}`)
                  .h(rowHeight())
                  .when(marked.has(block.from + n), (el) => el.bg(alpha(t.accent, "33")))
                  .when(!marked.has(block.from + n) && block.from + n === mark, (el) => el.bg(alpha(t.accent, "26")))
                  .when(commentable, (el) =>
                    el
                      .cursor_pointer()
                      .on_click((_e, cx) => clickLines(view, block.from + n, block.from + n, cx))
                      .on_mouse_down("right", (_e, cx) => {
                        cx.stop_propagation();
                        view.askAt(block.from + n, block.from + n);
                      }),
                  )
                  .items_center()
                  .whitespace_nowrap()
                  .children(
                    runs.map((run) =>
                      div()
                        .flex_none()
                        .whitespace_nowrap()
                        .text_color(SYNTAX[run.kind] ?? t.foreground)
                        .child(run.text || " "),
                    ),
                  ),
              ),
            ),
        ),
    );
}

// The file's comments as card items for this view (the one the box edits shows as it's typed).
function cardItems(view) {
  const live = view.composer.editing ? { id: view.composer.editing, text: view.composer.text } : null;
  return fileComments(view).map((c) => {
    const editing = live?.id === c.id;
    return { key: `c:${c.id}`, kind: "comment", id: c.id, whole: Boolean(c.whole), from: c.from, to: c.to, text: editing ? live.text : c.text, live: editing, stale: Boolean(c.stale) };
  });
}

// The selection chip. view.sel = { from, to, owner } is the live selection of one Markdown piece
// (owner: its key); it is cleared with the piece's own null, when the text, the mode or the file
// change, and when commenting stops being allowed.
export function clearSelection(view) {
  view.sel = null;
  view.chipAt = null;
}

// Opens the comment box on the selected lines.
export function commentSelection(view, cx) {
  const lines = view.sel;
  if (!lines) return;
  clearSelection(view);
  openComment(view, { from: lines.from, to: lines.to }, cx);
  cx.notify();
}

// A selection with no pointer position (select-all) is offered in the panel bar instead.
export const selectionInBar = (view) => Boolean(view.sel) && !view.chipAt && canCommentHere(view);

// The "Comentar seleção" button, near where the pointer was released (view.chipAt, relative to
// the preview's box) and inside that box (view.previewBox), both in window px (lib/chip.js). It
// acts on mouse down, since a press outside the text may clear the selection before a click
// would land.
function selectionChip(view, t) {
  const { left, top } = chipSpot(view.chipAt, view.previewBox, settings()?.zoom);
  return h_flex()
    .id("fr-selection-chip")
    .absolute()
    .left(left)
    .top(top)
    .h(26)
    .px(10)
    .flex_none()
    .items_center()
    .rounded(6)
    .border_1()
    .border_color(t.accent)
    .bg(t.raised)
    .text_size(TEXT.small)
    .text_color(t.accent)
    .cursor_pointer()
    .tooltip("Comentar as linhas da seleção")
    .hover((s) => s.bg(t.hover))
    .on_mouse_down("left", (_e, cx) => {
      cx.stop_propagation();
      commentSelection(view, cx);
    })
    .child("Comentar seleção");
}

// The column of blocks. `#anchor` links scroll to their heading's block, a direct child of it.
// Selecting text offers a comment on the file lines it spans (a chip); commented lines are
// painted, their cards sit under the block that holds their last line, and a code block's line
// is a click away from a comment. mark: the link's line (1-based) or null, painted as the raw
// view paints it.
export function previewView(view, cx, { mark = null } = {}) {
  const t = theme();
  const blocks = blocksOf(view);
  const link = (url, cx) => followLink(view, url, cx);
  const commentable = canCommentHere(view);
  const cards = cardItems(view);
  const spans = cards.filter((c) => !c.whole).map((c) => ({ from: c.from, to: c.to }));
  const boxed = view.composer.lines();
  if (boxed) spans.push(boxed);
  const marked = new Set();
  for (const s of spans) for (let n = s.from; n <= s.to; n++) marked.add(n);
  const color = alpha(t.accent, "33");
  const linked = alpha(t.accent, "26");
  if (!commentable && view.sel) clearSelection(view);
  // A pointer release counts for the selection that follows it for a moment only.
  const onSelect = (piece, key) => (sel, cx) => {
    const lines = sel?.range && commentable ? linesOfSelection(piece, sel.range) : null;
    if (lines) {
      if (view.chipAt && Date.now() - view.chipAt.t > RELEASE_MS) view.chipAt = null;
      view.sel = { ...lines, owner: key };
    } else if (view.sel?.owner === key) clearSelection(view);
    else return;
    cx.notify();
  };
  const markdown = (key, piece) => {
    let el = Markdown(key, piece.text).on_link_click(link).on_selection_change(onSelect(piece, key));
    const line = mark ? rangeOfLines(piece, mark, mark) : null;
    if (line) el = el.highlight_range(line.start, line.end, linked);
    for (const s of spans) {
      const range = rangeOfLines(piece, s.from, s.to);
      if (range) el = el.highlight_range(range.start, range.end, color);
    }
    return el;
  };
  const under = new Map();
  const top = [];
  for (const card of cards) {
    if (card.whole) {
      top.push(card);
      continue;
    }
    const at = blockOfLine(blocks, card.to);
    (under.get(at) ?? under.set(at, []).get(at)).push(card);
  }
  view.previewOffset = top.length; // whole-file cards come before the blocks as children
  const cardView = (card) => commentItem(card, { t, width: view.width, flow: true, onClick: (cx) => card.id !== view.composer.editing && editComment(view, card.id, cx) });
  const children = blocks.map((block, i) => {
    const el = blockView(block, i);
    const mine = under.get(i);
    return mine ? v_flex().w_full().min_w(0).flex_none().gap(6).child(el).children(mine.map(cardView)) : el;
  });
  function blockView(block, i) {
    if (block.type === "image") return previewImage(view, block, `fr-image-${i}`);
    if (block.type === "images") return previewImages(view, block, i);
    if (block.type === "code") return previewCode(view, block, i, marked, commentable, mark);
    const id = `fr-md-${view.tab}-${i}`;
    // shortcut: style leading ATX headings; use native heading styles when TextView exposes them.
    const section = i > 0 && /^ {0,3}#{1,6}(?:[ \t]|$)/.test(block.text);
    const split = splitHeading(block);
    if (!split) return markdown(id, block).when(section, (el) => el.mt(12));
    return v_flex()
      .when(section, (el) => el.mt(12))
      .gap(10)
      .child(div().border_b_1().border_color(t.border).pb(5).child(markdown(id, split.head)))
      .when(Boolean(split.body), (el) => el.child(markdown(`${id}-body`, split.body)));
  }
  // Code colouring runs on a timer, scheduled the way the panel's other async work is.
  if (view.colorJobs?.length && !view.colorQueued) cx.timer.after(1, (cx) => colorStep(view, cx));
  return v_flex()
    .id(`fr-preview-box-${view.tab}`)
    .flex_1()
    .min_h(0)
    .min_w(0)
    .relative()
    .on_size_change((size, cx) => {
      view.previewBox = { width: size.width, height: size.height };
      if (view.sel && view.chipAt) cx.notify();
    })
    .on_mouse_up("left", (e, cx) => {
      view.chipAt = e.local_position ? { x: e.local_position.x, y: e.local_position.y, t: Date.now() } : null;
      if (view.sel) cx.notify();
    })
    .child(
      v_flex()
        .id(`fr-preview-${view.tab}`)
        .size_full()
        .min_h(0)
        .min_w(0)
        .overflow_y_scrollbar()
        .track_scroll(view.previewScroll)
        .px(24)
        .py(16)
        .gap(12)
        .children([...top.map(cardView), ...children]),
    )
    .when(Boolean(view.sel) && Boolean(view.chipAt) && commentable, (el) => el.child(selectionChip(view, t)));
}
