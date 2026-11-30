// The panel: a mod pane at the right of the terminal, one per tab. It shows the file that
// shared("file-review.panels")[props().tab] names, read-only, scrolled to the clicked line,
// and follows the file as it changes on disk.
//
// Copiado de mods/better-files 1.7.0 (views/viewer.js: readFile, viewerHead, publishHead,
// headerShowsTitle; views/ui.js: TextButton, Message; actions/outside.js: openInEditor), com
// mudanças: o arquivo vem do estado da tab e não do registro de visualizadores, só texto (sem
// imagens nem diff), textos em português, a pasta do cabeçalho é relativa à raiz do git, o
// editor é o primeiro de shared("better-files.editors"), e o TextButton só tem rótulo e tooltip.
// Em .md/.markdown a barra alterna "Formatado" (ui/preview.js) e "Cru" (ui/raw.js).
import { div } from "gpui-kit";
import { h_flex, ScrollHandle, v_flex, VirtualListScrollHandle } from "gpui-base";
import { checking, exec, layout, nextCommand, notify, panes, props, readTextFile, run, setShared, shared, theme, window } from "herdr";
import { baseName, fileLinesOf, isMarkdown, parentOf, viewable } from "../lib/model.js";
import { MOD, PANELS, fileKey } from "../lib/panels.js";
import { languageOf } from "../syntax.js";
import { blockOfLine } from "../lib/blocks.js";
import { blocksOf, dropImageCopies, previewView, readMarkdownImages } from "./preview.js";
import { colorLater, colorStep, lineRows, rawView, rowOfLine } from "./raw.js";

const READ_MS = 2000; // As better-files' default refresh.file.
const HEADS = "pane-heads";
const EDITORS = "better-files.editors";
const ICON = "mods/file-review/icons/file.svg";
const TEXT = { caption: 11, small: 12, body: 13 };

function Message(text) {
  const t = theme();
  return div().flex_none().p(8).text_size(TEXT.small).whitespace_normal().text_color(t.dim).child(text);
}

function TextButton({ id, label, tooltip, onClick }) {
  const t = theme();
  return h_flex()
    .id(id)
    .h(22)
    .flex_none()
    .px(6)
    .items_center()
    .rounded(4)
    .text_size(TEXT.caption)
    .text_color(t.dim)
    .when(Boolean(tooltip), (el) => el.tooltip(tooltip).accessibility_label(tooltip))
    .cursor_pointer()
    .hover((s) => s.bg(t.hover).text_color(t.foreground))
    .on_click((_e, cx) => {
      cx.stop_propagation();
      onClick(cx);
    })
    .child(label);
}

export class Panel {
  init(cx) {
    this.tab = props()?.tab ?? null;
    this.seq = null; // the PanelState.seq shown
    this.file = null; // FileRef
    this.line = null; // the link's line, marked
    this.text = undefined;
    this.problem = null;
    this.reading = null;
    this.lines = [];
    this.rows = [];
    this.runs = null;
    this.root = null; // the file's git root, else its folder
    this.pane = null; // this pane, once panes() lists it
    this.scrollTo = null; // a line to bring into view once the text is in
    this.scroll = VirtualListScrollHandle.new();
    this.previewScroll = ScrollHandle.new();
    this.modes = new Map(); // fileKey -> "preview" | "raw", for this panel's life
    this.focus = cx.focus_handle();
    if (checking()) return;
    // "focusable": pane.go onto this pane sends "focus".
    cx.spawn(async (cx) => {
      for (;;) {
        const command = await nextCommand();
        if (command === "focus") this.focus.focus();
        else if (command === "toggle") this.toggleMode(cx);
      }
    });
    cx.timer.every(READ_MS, (cx) => {
      this.readFile(cx);
      readMarkdownImages(this, cx);
      this.publishHead();
    });
  }

  // Live shared state, read on render: a newer opening for this tab. It's shown from a timer,
  // with that timer's own cx: a read started from render (or from a task render wakes) never
  // lands.
  follow(cx) {
    const state = /** @type {any} */ (shared(PANELS))?.[this.tab];
    if (!state || state.seq === this.seq || typeof state.file?.path !== "string") return;
    this.seq = state.seq;
    cx.timer.after(1, (cx) => this.show(state, cx));
  }

  show(state, cx) {
    const changed = !this.file || fileKey(state.file) !== fileKey(this.file);
    this.line = Number.isInteger(state.line) ? state.line : null;
    if (changed) {
      this.file = { path: state.file.path, on: state.file.on ?? null };
      this.reading = null;
      this.problem = null;
      this.root = null;
      this.setText(undefined, cx);
      this.findRoot(cx);
      this.publishHead();
    }
    this.scrollTo = this.line ?? (changed ? 1 : null);
    if (changed) this.readFile(cx);
    else this.revealLine(cx);
    cx.notify();
  }

  // Only a real change touches the view, so the place you're reading stays put.
  readFile(cx) {
    const file = this.file;
    if (!file || this.reading) return;
    this.reading = file;
    cx.spawn(async (cx) => {
      let shown;
      try {
        shown = viewable(await readTextFile(file.path, { on: file.on }));
      } catch {
        shown = { problem: "Não foi possível ler o arquivo." };
      }
      if (this.reading === file) this.reading = null;
      if (this.file !== file) return;
      const same = shown.problem ? shown.problem === this.problem : shown.text === this.text && !this.problem;
      if (same) return;
      this.problem = shown.problem ?? null;
      this.setText(shown.problem ? undefined : shown.text, cx);
      readMarkdownImages(this, cx);
      this.revealLine(cx);
      cx.notify();
    });
  }

  setText(text, cx) {
    this.text = text;
    const lines = text === undefined ? [] : fileLinesOf(text);
    this.lines = lines;
    this.rows = lineRows(lines);
    this.runs = null;
    if (!lines.length) return;
    colorLater(this, lines, languageOf(this.file.path), {
      live: () => this.lines === lines,
      done: (runs) => (this.runs = runs),
    });
    colorStep(this, cx);
  }

  // "preview" or "raw": the formatted view is the default for a Markdown file, and the choice
  // is kept per file.
  mode() {
    if (!this.file || !isMarkdown(this.file.path)) return "raw";
    return this.modes.get(fileKey(this.file)) ?? "preview";
  }

  setMode(mode, cx) {
    if (!this.file || !isMarkdown(this.file.path) || this.mode() === mode) return;
    this.modes.set(fileKey(this.file), mode);
    this.scrollTo = this.line ?? 1;
    cx.timer.after(1, (cx) => {
      this.revealLine(cx);
      cx.notify();
    });
    cx.notify();
  }

  toggleMode(cx) {
    this.setMode(this.mode() === "preview" ? "raw" : "preview", cx);
  }

  // The link's line in the middle of the view; a new file without one from the top.
  revealLine(cx) {
    if (this.scrollTo == null) return;
    if (this.mode() === "preview") {
      if (this.text === undefined) return;
      this.scrollTo = null;
      if (!this.line) {
        this.previewScroll = ScrollHandle.new(); // a new handle starts at the very top
        return;
      }
      // The preview may not have rendered yet (first open): scroll once it has.
      const line = this.line;
      cx.timer.after(1, (cx) => {
        this.previewScroll.scroll_to_item(blockOfLine(blocksOf(this), line));
        cx.notify();
      });
      return;
    }
    if (!this.rows.length) return;
    this.scroll.scroll_to_item(rowOfLine(this.rows, this.scrollTo), this.line ? "center" : "top");
    this.scrollTo = null;
  }

  findRoot(cx) {
    const file = this.file;
    const folder = parentOf(file.path);
    cx.spawn(async (cx) => {
      let root = folder;
      try {
        const r = await exec("git", ["rev-parse", "--show-toplevel"], { cwd: folder, on: file.on, timeout: 10000 });
        if (r.code === 0 && r.stdout.trim()) root = r.stdout.trim();
      } catch {}
      if (this.file !== file) return;
      this.root = root;
      this.publishHead();
      cx.notify();
    });
  }

  ownPane() {
    return panes().find((p) => p.mod === MOD && p.tab === this.tab)?.pane ?? null;
  }

  // What the pane's header row says: the file, and its folder from the repository's root (the
  // root's own name for a file at the top).
  head() {
    const file = this.file;
    if (!file) return null;
    const folder = parentOf(file.path);
    const root = this.root ?? folder;
    const detail = folder === root ? baseName(root) || root : folder.startsWith(`${root}/`) ? folder.slice(root.length + 1) : folder;
    return { title: baseName(file.path), detail, icon: ICON };
  }

  // Only this pane's own entry.
  publishHead() {
    const pane = this.ownPane();
    const head = this.head();
    if (!pane || !head) return;
    this.pane = pane;
    const heads = shared(HEADS) ?? {};
    if (JSON.stringify(heads[pane]) !== JSON.stringify(head)) setShared(HEADS, { ...heads, [pane]: head });
  }

  async close() {
    // The title goes first, synchronously: close() has only a short time, and the rm may be slow.
    const heads = /** @type {any} */ (shared(HEADS)) ?? {};
    if (this.pane && this.pane in heads) {
      const { [this.pane]: _gone, ...rest } = heads;
      setShared(HEADS, rest);
    }
    await dropImageCopies(this);
  }

  // Better Changes' pane header shows a published title. With any other header, the bar
  // names the file itself, so there's always exactly one.
  headerShowsTitle() {
    const find = (node) => node?.content?.pane?.header?.content?.mod ?? (node?.children ?? []).map(find).find(Boolean);
    return find(layout()) === "better-changes";
  }

  // The first editor Better Files found here. A file on another machine means nothing to an
  // app here.
  editor() {
    if (!this.file || this.file.on) return null;
    const found = shared(EDITORS);
    return (Array.isArray(found) ? found : []).find((e) => e?.bundle || e?.exe) ?? null;
  }

  openInEditor(editor, path, cx) {
    // The command of better-files' files/shell: `open -b` on macOS, the editor's program elsewhere.
    const cmd = window()?.platform === "macos" && editor.bundle ? { program: "open", args: ["-b", editor.bundle, path] } : { program: editor.exe, args: [path] };
    cx.spawn(async () => {
      const r = await exec(cmd.program, cmd.args, {}).catch((e) => ({ code: 1, stderr: String(e) }));
      if (r.code !== 0)
        notify({ title: `Não foi possível abrir no ${editor.name ?? "editor"}.`, body: r.stderr?.trim() || undefined, level: "error" });
    });
  }

  // One half of the Formatado/Cru toggle: the shown one is lit.
  modeButton(id, label, mode, t) {
    const on = this.mode() === mode;
    return h_flex()
      .id(id)
      .h(22)
      .flex_none()
      .px(8)
      .items_center()
      .rounded(4)
      .text_size(TEXT.caption)
      .text_color(on ? t.foreground : t.dim)
      .when(on, (el) => el.bg(t.hover))
      .cursor_pointer()
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .on_click((_e, cx) => {
        cx.stop_propagation();
        this.setMode(mode, cx);
      })
      .child(label);
  }

  bar(t) {
    const head = this.head();
    const editor = this.editor();
    const file = this.file;
    return h_flex()
      .id("fr-bar")
      .h(30)
      .flex_none()
      .px(10)
      .gap(6)
      .items_center()
      .border_b(1)
      .border_color(t.border)
      .text_size(TEXT.small)
      .when(Boolean(head) && !this.headerShowsTitle(), (el) =>
        el
          .child(div().flex_none().truncate().max_w(260).font_medium().child(head.title))
          .child(div().flex_1().min_w(0).truncate().text_color(t.dim).child(head.detail)),
      )
      .child(div().flex_1())
      .when(isMarkdown(file?.path ?? ""), (el) =>
        el
          .child(this.modeButton("fr-mode-preview", "Formatado", "preview", t))
          .child(this.modeButton("fr-mode-raw", "Cru", "raw", t)),
      )
      .when(Boolean(editor), (el) =>
        el.child(
          TextButton({
            id: "fr-editor",
            label: "Abrir no editor",
            tooltip: `Abrir no ${editor?.name ?? "editor"}`,
            onClick: (cx) => this.openInEditor(editor, file.path, cx),
          }),
        ),
      )
      .child(
        TextButton({
          id: "fr-close",
          label: "×",
          tooltip: "Fechar",
          onClick: () => {
            const pane = this.ownPane();
            if (pane) run("pane.close", { pane });
          },
        }),
      );
  }

  body(cx) {
    if (!this.file) return Message("Nenhum arquivo aberto neste painel.");
    if (this.problem) return Message(this.problem);
    if (this.text === undefined) return Message("Carregando…");
    if (this.mode() === "preview") return previewView(this, cx);
    return rawView(this, { listId: `fr-raw-${this.tab}`, language: languageOf(this.file.path), mark: this.line });
  }

  render(cx) {
    if (!checking()) this.follow(cx);
    const t = theme();
    return v_flex()
      .id("file-review")
      .relative()
      .size_full()
      .min_w(0)
      .min_h(0)
      .overflow_hidden()
      .bg(t.background)
      .text_color(t.foreground)
      .text_size(TEXT.body)
      .track_focus(this.focus)
      .child(this.bar(t))
      .child(this.body(cx));
  }
}
