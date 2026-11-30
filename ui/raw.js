// Copiado de mods/better-files 1.7.0 (views/viewer.js: linesView, lineRuns, colorLater,
// colorStep, rowRuns, fileRow; views/ui.js: codeFont, codeSize), com mudanças: sem as marcas
// de diff (hunks, linhas antigas e removidas), as linhas são { key: "r:<n>", n }, a linha do
// link fica destacada, e são funções que recebem o painel (`view`) em vez de métodos.
// colorLater, colorStep e coloredRuns ficam exportados para colorir os blocos de código do
// preview formatado.
//
// Copiado também de mods/reviewer 0.6.0 (main.js: rebuild, commentHeight, item e o
// on_item_click da lista) Apache License 2.0 (changes original) + MIT (Vytas Gavelis), com
// mudanças: os comentários são de linhas do arquivo (não do diff), sem dobras, um comentário cujo
// trecho mudou diz "o trecho mudou" em theme().blocked, e os textos estão em português.
//
// A right-click on a line asks about it at once (onAsk), like the reviewer's.
//
// The file as numbered, coloured rows in a virtual list. Herdr's editor can't mark a line,
// and marks laid over it slid as it scrolled, but here a line's colour is part of its row.
// The draft comments sit in the list too, each under its last line.
import { div } from "gpui-kit";
import { h_flex, Scrollbar, v_flex, v_virtual_list } from "gpui-base";
import { settings, theme } from "herdr";
import { WHOLE_FILE_LINES, syntaxColors, tokenizeLine } from "../syntax.js";

const CHAR_WIDTH = 0.62; // Of the code font's size, to size the sideways scroll.
const LINE_COLUMNS = 6; // The number column and a margin, in the same units.
const COLOR_CHARS = 4000;
const COLOR_TICK_MS = 16;
const COMMENT_INDENT = 42; // A comment card's left margin, past the line numbers.
const alpha = (color, aa) => `${String(color).slice(0, 7)}${aa}`;

export const codeFont = () => settings().font_family ?? "JetBrains Mono";
// The terminals' size, so a file reads like the terminal beside it.
export const codeSize = () => settings().font_size ?? 14;
export const rowHeight = () => Math.round(codeSize() * 1.6);

// One row per line of the file, numbered from 1.
export const lineRows = (lines) => lines.map((_, i) => ({ key: `r:${i + 1}`, n: i + 1 }));

// Coloured once per version, top to bottom, so a comment or string opened on one line is
// still one on the next, in steps by `colorStep`. Until those finish, and for a huge file or
// one the lexer fails on, rows are coloured one at a time as they're drawn (`lineRuns`).
// live(): whether the job is still wanted. done(runs): one array of runs per line.
export function colorLater(view, lines, language, { live, done }) {
  if (lines.length > WHOLE_FILE_LINES) return;
  (view.colorJobs ??= []).push({ lines, language, live, done, runs: [], state: null });
}

// Runs the queued colouring a slice at a time, on a short timer, so a big file never holds
// up a frame. Call it after colorLater, with any cx of the view.
export function colorStep(view, cx) {
  const jobs = view.colorJobs;
  if (view.colorQueued || !jobs?.length) return;
  let budget = COLOR_CHARS;
  while (budget > 0 && jobs.length) {
    const job = jobs[0];
    if (!job.live()) {
      jobs.shift();
      continue;
    }
    try {
      while (budget > 0 && job.runs.length < job.lines.length) {
        const line = job.lines[job.runs.length];
        const result = tokenizeLine(line, job.language, job.state);
        job.state = result.state;
        job.runs.push(result.runs);
        budget -= line.length + 1;
      }
    } catch {
      jobs.shift();
      continue;
    }
    if (job.runs.length < job.lines.length) break;
    jobs.shift();
    job.done(job.runs);
    cx.notify();
  }
  if (!jobs.length) return;
  view.colorQueued = true;
  cx.timer.after(COLOR_TICK_MS, (cx) => {
    view.colorQueued = false;
    colorStep(view, cx);
  });
}

// One line's runs: from the whole-file pass when there is one, else that line on its own.
export function lineRuns(line, language, runs) {
  if (runs) return runs;
  try {
    return tokenizeLine(line, language).runs;
  } catch {
    return [{ text: line, kind: null }];
  }
}

// A line's text in its colours. colors: syntaxColors(t), asked once per frame by the caller.
export function coloredRuns(runs, t, colors = syntaxColors(t)) {
  return h_flex()
    .flex_1()
    .min_w(0)
    .whitespace_nowrap()
    .children(
      runs.map((run) =>
        div()
          .flex_none()
          .whitespace_nowrap()
          .text_color(colors[run.kind] ?? t.foreground)
          .child(run.text || " "),
      ),
    );
}

// The list's items: the rows, with each comment under its last line (one past the end goes
// under the last), and the whole-file comments first. live: { id, text } of the comment the box
// edits, shown as it's typed. width: the panel's, which sets how tall a comment is.
// -> { items, sizes }, an item being a row ({ key, n }) or a comment
// ({ key: "c:<id>", kind: "comment", id, whole, from, to, text, live, stale }).
export function buildItems(rows, comments, { live = null, width = 0 } = {}) {
  const height = rowHeight();
  const top = [];
  const under = new Map();
  for (const c of comments) {
    const editing = live?.id === c.id;
    const text = editing ? live.text : c.text;
    const item = { key: `c:${c.id}`, kind: "comment", id: c.id, whole: Boolean(c.whole), from: c.from, to: c.to, text, live: editing, stale: Boolean(c.stale), height: commentHeight(text, width) };
    if (c.whole) {
      top.push(item);
      continue;
    }
    const at = Math.max(1, Math.min(rows.length, c.to));
    (under.get(at) ?? under.set(at, []).get(at)).push(item);
  }
  const items = [...top];
  for (const row of rows) {
    items.push({ ...row, height });
    for (const c of under.get(row.n) ?? []) items.push(c);
  }
  if (!rows.length) for (const list of under.values()) items.push(...list);
  return { items, sizes: items.map((it) => it.height) };
}

// A comment card's height: the caption, and the text wrapped to the panel's width.
export function commentHeight(text, width) {
  const size = codeSize();
  const perLine = Math.max(24, Math.floor(((width || 368) - 90) / (size * CHAR_WIDTH)));
  const lines = String(text).split("\n").reduce((n, l) => n + Math.max(1, Math.ceil(l.length / perLine)), 0);
  return 44 + lines * Math.round(size * 1.45);
}

// One row: the number, then the line. The marked line (the link's) has the accent behind it;
// the comment box's lines are selected, and commented lines have a faint bar.
function lineRow(row, { lines, runs, language, mark, target, commented, t, colors }) {
  const marked = row.n === mark;
  const on = Boolean(target) && row.n >= target.from && row.n <= target.to;
  const noted = commented.has(row.n);
  return h_flex()
    .id(`fr-${row.key}`)
    .h(rowHeight())
    .w_full()
    .items_center()
    .cursor_pointer()
    .when(marked && !on, (el) => el.bg(alpha(t.accent, "26")))
    .when(on, (el) => el.bg(t.selected))
    .child(
      div()
        .id(`fr-bar-${row.key}`)
        .w(3)
        .h_full()
        .flex_none()
        .when(marked || on, (el) => el.bg(t.accent))
        .when(!marked && !on && noted, (el) => el.bg(alpha(t.accent, "66"))),
    )
    .child(
      div()
        .w(codeSize() * 3.5)
        .pr(codeSize())
        .flex_none()
        .text_right()
        .text_color(on ? t.foreground : t.dim)
        .child(String(row.n)),
    )
    .child(coloredRuns(lineRuns(lines[row.n - 1], language, runs?.[row.n - 1]), t, colors));
}

// A comment under its lines: what it says, and a click edits it.
// `flow`: in the formatted view, where a card has no fixed row height and no line-number margin;
// `onClick` then opens the edit.
export function commentItem(item, { t, width, flow = false, onClick = null }) {
  const where = item.whole ? "arquivo inteiro" : item.from === item.to ? `linha ${item.from}` : `linhas ${item.from}–${item.to}`;
  return div()
    .id(`fr-${item.key}`)
    .w_full()
    .when(!flow, (el) => el.h(item.height).pl(COMMENT_INDENT).pr(12).py(4))
    .flex_none()
    .cursor_pointer()
    .when(Boolean(onClick), (el) => el.on_click((_e, cx) => onClick(cx)))
    .child(
      v_flex()
        .max_w(Math.max(200, (width || 368) - 60))
        .rounded(8)
        .border_1()
        .border_color(item.live ? t.accent : alpha(t.accent, "66"))
        .bg(t.surface)
        .px(10)
        .py(6)
        .gap(3)
        .child(
          h_flex()
            .gap(6)
            .min_w(0)
            .text_size(10)
            .child(div().truncate().text_color(item.live ? t.accent : t.dim).child(`Comentário · ${where} · ${item.live ? "editando" : "clique para editar"}`))
            .when(item.stale, (el) => el.child(div().flex_none().text_color(t.blocked).child("o trecho mudou"))),
        )
        .child(div().whitespace_normal().text_color(item.text ? t.foreground : t.dim).child(item.text || "(vazio)")),
    );
}

// The list. view: { lines, runs, items, sizes, scroll, width }. listId pairs the list with its
// scrollbar. mark: the 1-based line to highlight, or null. language: the lexer's, from syntax.js.
// target: the comment box's lines { from, to }, or null. onLine(n, cx): a click on a line.
// onComment(id, cx): a click on a comment. onAsk(n, cx): a right-click on a line.
export function rawView(view, { listId, language, mark, target = null, onLine, onComment, onAsk }) {
  const t = theme();
  const colors = syntaxColors(t);
  const { lines, runs, items, sizes, width } = view;
  const commented = new Set();
  for (const it of items) if (it.kind === "comment" && !it.whole) for (let n = it.from; n <= it.to; n++) commented.add(n);
  const list = v_virtual_list(
    listId,
    items.length,
    sizes.length ? sizes : rowHeight(),
    (i) => items[i].key,
    (range) =>
      items
        .slice(range.start, range.end)
        .map((it) => (it.kind === "comment" ? commentItem(it, { t, width }) : lineRow(it, { lines, runs, language, mark, target, commented, t, colors }))),
  )
    .track_scroll(view.scroll)
    .size_full()
    .on_item_click((key, cx) => {
      if (key.startsWith("c:")) onComment?.(key.slice(2), cx);
      else if (key.startsWith("r:")) onLine?.(Number(key.slice(2)), cx);
    })
    .on_item_secondary_click((key, _e, cx) => {
      if (key.startsWith("r:")) onAsk?.(Number(key.slice(2)), cx);
    });
  const widest = lines.reduce((most, line) => Math.max(most, line.length), 0);
  return div()
    .id("fr-lines")
    .flex_1()
    .min_h(0)
    .min_w(0)
    .relative()
    .font_family(codeFont())
    .text_size(codeSize())
    .child(
      div()
        .id("fr-x")
        .size_full()
        .overflow_x_scrollbar()
        .child(
          div()
            .w_full()
            .min_w(Math.max(300, (widest * CHAR_WIDTH + LINE_COLUMNS) * codeSize()))
            .h_full()
            .child(list),
        ),
    )
    .child(Scrollbar.vertical(listId).viewport_from_layout().absolute().inset_0());
}

// The item index of a 1-based line's row, for scroll_to_item. A line past the end is the last
// one. items: rows, or buildItems' items (comments have no `n`).
export function rowOfLine(items, n) {
  const at = items.findIndex((it) => it.n === n);
  if (at >= 0 || n < 1) return Math.max(0, at);
  for (let i = items.length - 1; i >= 0; i--) if (items[i].n !== undefined) return i;
  return 0;
}
