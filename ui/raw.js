// Copiado de mods/better-files 1.7.0 (views/viewer.js: linesView, lineRuns, colorLater,
// colorStep, rowRuns, fileRow; views/ui.js: codeFont, codeSize), com mudanças: sem as marcas
// de diff (hunks, linhas antigas e removidas), as linhas são { key: "r:<n>", n }, a linha do
// link fica destacada, e são funções que recebem o painel (`view`) em vez de métodos.
// colorLater, colorStep e coloredRuns ficam exportados para colorir os blocos de código do
// preview formatado.
//
// The file as numbered, coloured rows in a virtual list. Herdr's editor can't mark a line,
// and marks laid over it slid as it scrolled, but here a line's colour is part of its row.
import { div } from "gpui-kit";
import { h_flex, Scrollbar, v_virtual_list } from "gpui-base";
import { settings, theme } from "herdr";
import { WHOLE_FILE_LINES, syntaxColors, tokenizeLine } from "../syntax.js";

const CHAR_WIDTH = 0.62; // Of the code font's size, to size the sideways scroll.
const LINE_COLUMNS = 6; // The number column and a margin, in the same units.
const COLOR_CHARS = 4000;
const COLOR_TICK_MS = 16;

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

// One row: the number, then the line. The marked line (the link's) has the accent behind it.
function lineRow(row, { lines, runs, language, mark, t, colors }) {
  const marked = row.n === mark;
  return h_flex()
    .id(`fr-${row.key}`)
    .h(rowHeight())
    .w_full()
    .items_center()
    .when(marked, (el) => el.bg(`${t.accent.slice(0, 7)}26`))
    .child(
      div()
        .id(`fr-bar-${row.key}`)
        .w(3)
        .h_full()
        .flex_none()
        .when(marked, (el) => el.bg(t.accent)),
    )
    .child(
      div()
        .w(codeSize() * 3.5)
        .pr(codeSize())
        .flex_none()
        .text_right()
        .text_color(t.dim)
        .child(String(row.n)),
    )
    .child(coloredRuns(lineRuns(lines[row.n - 1], language, runs?.[row.n - 1]), t, colors));
}

// The list. view: { lines, runs, rows, scroll }. listId pairs the list with its scrollbar.
// mark: the 1-based line to highlight, or null. language: the lexer's, from syntax.js.
export function rawView(view, { listId, language, mark }) {
  const t = theme();
  const colors = syntaxColors(t);
  const { lines, runs, rows } = view;
  const list = v_virtual_list(
    listId,
    rows.length,
    rowHeight(),
    (i) => rows[i].key,
    (range) => rows.slice(range.start, range.end).map((row) => lineRow(row, { lines, runs, language, mark, t, colors })),
  )
    .track_scroll(view.scroll)
    .size_full();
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

// The row index of a 1-based line, for scroll_to_item. A line past the end is the last one.
export function rowOfLine(rows, n) {
  const at = rows.findIndex((row) => row.n === n);
  return at >= 0 ? at : n > rows.length ? rows.length - 1 : 0;
}
