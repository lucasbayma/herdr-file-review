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
// As teclas da caixa de comentário (Esc, Cmd/Ctrl+Enter) e o on_size_change vêm de
// mods/reviewer 0.6.0 (main.js: render) Apache License 2.0 (changes original) + MIT (Vytas
// Gavelis).
//
// Comments: a click on a line opens the comment box (ui/composer.js), and what's added is a
// draft in shared("file-review.drafts") (lib/drafts.js) until it's sent or dropped. The
// footer counts the drafts of every file this panel showed; a file opened with drafts from
// before this panel shows a banner. When the file changes on disk, the comments and the open
// box follow their lines (lib/anchor.js).
//
// Sending: "Enviar N comentários" in the footer (or file-review.send) opens the send dialog
// (ui/dialog.js) with every draft the footer counts; a right-click on a line (raw) or a code
// block's line (formatted) opens it with just those lines and no drafts ("Perguntar agora").
// file-review.close closes the pane. Every shown copy of the mod gets send and close, the dialog
// too: while the dialog this panel opened is up, the panel leaves them to it (dialogUp).
import { div } from "gpui-kit";
import { h_flex, ScrollHandle, v_flex, VirtualListScrollHandle } from "gpui-base";
import { checking, exec, layout, nextCommand, notify, openOverlay, panes, props, readTextFile, run, setShared, settings, shared, theme, window } from "herdr";
import { baseName, fileLinesOf, isMarkdown, parentOf, viewable } from "../lib/model.js";
import { MOD, PANELS, fileKey, withDialog } from "../lib/panels.js";
import { clearFiles, commentsFor, quoteOf, removeIds } from "../lib/drafts.js";
import { askTitle, buildMessage, messageTitle } from "../lib/message.js";
import { languageOf } from "../syntax.js";
import { blockOfLine } from "../lib/blocks.js";
import { canComment, clickLines, commentFile, deleteComment, drafts, dropped, editComment, fileComments, keepTyped, oldComments, opened, panelFiles, pruneClosedTabs, pruneDrafts, reanchorAll, saveComment, saveDrafts } from "./comments.js";
import { Composer, composerView } from "./composer.js";
import { blocksOf, clearSelection, commentSelection, dropImageCopies, previewView, readMarkdownImages, selectionInBar } from "./preview.js";
import { buildItems, colorLater, colorStep, lineRows, rawView, rowHeight, rowOfLine } from "./raw.js";

const READ_MS = 2000; // As better-files' default refresh.file.
const HEADS = "pane-heads";
const EDITORS = "better-files.editors";
const ICON = "mods/file-review/icons/file.svg";
const TEXT = { caption: 11, small: 12, body: 13 };
const NARROW = 600; // A panel narrower than this has the comment box as a strip under the view.
const DIALOG_GRACE_MS = 500; // A send or close this soon after the dialog closed was the dialog's.

const comments = (n) => `${n} ${n === 1 ? "comentário" : "comentários"}`;
const zoom = () => Number(settings()?.zoom) || 1;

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
    this.lines = []; // as shown (tabs expanded)
    this.source = []; // as they are, for quotes and re-anchoring
    this.textSeq = 0; // bumped with every new text
    this.rows = [];
    this.items = []; // the raw list: rows and comments (buildItems)
    this.sizes = [];
    this.itemsKey = null;
    this.runs = null;
    this.widthPx = 0; // on_size_change's, in window px (see width)
    this.openedAt = new Map(); // fileKey -> when this panel first showed it
    this.confirmDiscard = false;
    this.prunedTabs = false;
    this.root = null; // the file's git root, else its folder
    this.pane = null; // this pane, once panes() lists it
    this.scrollTo = null; // a line to bring into view once the text is in
    this.placed = new Set(); // the modes scrolled for this file and line: going back to one keeps its place
    this.scroll = VirtualListScrollHandle.new();
    this.previewScroll = ScrollHandle.new();
    this.modes = new Map(); // fileKey -> "preview" | "raw", for this panel's life
    this.dialogId = null; // the overlay of the last send dialog this panel opened
    this.focus = cx.focus_handle();
    this.composer = new Composer({ home: this.focus, onSubmit: (cx) => saveComment(this, cx), onChange: (cx) => cx.notify(), onKeep: () => keepTyped(this) });
    if (checking()) return;
    cx.timer.after(1, () => pruneDrafts());
    // "focusable": pane.go onto this pane sends "focus".
    cx.spawn(async (cx) => {
      for (;;) {
        const command = await nextCommand();
        if (command === "focus") this.focus.focus();
        else if (command === "toggle") this.toggleMode(cx);
        else if (command === "send" && !this.dialogUp()) this.openSend();
        else if (command === "close" && !this.dialogUp()) this.closePane();
      }
    });
    cx.timer.every(READ_MS, (cx) => {
      if (!this.prunedTabs) this.prunedTabs = pruneClosedTabs(this);
      this.readFile(cx);
      readMarkdownImages(this, cx);
      this.publishHead();
    });
  }

  // The panel's width in the px a script writes (on_size_change reports window px), for the
  // narrow layout and the comment cards' heights.
  get width() {
    return this.widthPx / zoom();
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
      // A comment being typed is never lost to another file: it becomes a draft of its own file
      // first (the footer counts it, and it's there when that file comes back).
      keepTyped(this);
      this.file = { path: state.file.path, on: state.file.on ?? null };
      this.reading = null;
      this.problem = null;
      this.root = null;
      this.composer.reset();
      clearSelection(this);
      this.setText(undefined, cx);
      this.findRoot(cx);
      this.publishHead();
    }
    opened(this);
    this.scrollTo = this.line ?? (changed ? 1 : null);
    if (this.scrollTo != null) this.placed.clear(); // each mode goes to it when it's next shown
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
    this.source = text === undefined ? [] : text.split("\n").map((line) => line.replace(/\r$/, ""));
    this.textSeq++;
    clearSelection(this);
    this.rows = lineRows(lines);
    this.runs = null;
    if (text !== undefined) reanchorAll(this);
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

  // Each mode keeps its own place: one already shown for this file and line is back where it was
  // left; only the first showing goes to the link's line (or the top).
  setMode(mode, cx) {
    if (!this.file || !isMarkdown(this.file.path) || this.mode() === mode) return;
    this.modes.set(fileKey(this.file), mode);
    clearSelection(this);
    if (this.placed.has(mode)) {
      cx.notify();
      return;
    }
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
      this.placed.add("preview");
      if (!this.line) {
        this.previewScroll = ScrollHandle.new(); // a new handle starts at the very top
        return;
      }
      // The preview may not have rendered yet (first open): scroll once it has.
      const line = this.line;
      cx.timer.after(1, (cx) => {
        this.previewScroll.scroll_to_item(blockOfLine(blocksOf(this), line) + (this.previewOffset ?? 0));
        cx.notify();
      });
      return;
    }
    if (!this.rows.length) return;
    this.scroll.scroll_to_item(rowOfLine(this.rawItems(), this.scrollTo), this.line ? "center" : "top");
    this.scrollTo = null;
    this.placed.add("raw");
  }

  // The raw list's items, rebuilt when the text, the file's comments, the comment being
  // edited (shown as it's typed) or the width changed.
  rawItems() {
    const list = fileComments(this);
    const live = this.composer.editing ? { id: this.composer.editing, text: this.composer.text } : null;
    const key = JSON.stringify([this.textSeq, list, live, this.width, rowHeight()]);
    if (key !== this.itemsKey) {
      this.itemsKey = key;
      const { items, sizes } = buildItems(this.rows, list, { live, width: this.width });
      this.items = items;
      this.sizes = sizes;
    }
    return this.items;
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

  closePane() {
    const pane = this.ownPane();
    if (pane) run("pane.close", { pane });
  }

  // ----- Sending (ui/dialog.js).

  // Every draft the footer counts, as one message.
  openSend() {
    const items = commentsFor(drafts(), panelFiles(this));
    if (!items.length) {
      notify({ title: "Não há comentários para enviar.", level: "info" });
      return;
    }
    const ids = items.map(({ file, comment }) => ({ path: file.path, on: file.on ?? null, id: comment.id }));
    this.openDialog({ title: messageTitle(items), context: buildMessage({ note: "", items }), ids });
  }

  // "Perguntar agora": lines from..to as they are, with no comment, and no draft is touched.
  askAt(from, to) {
    if (!canComment(this)) return;
    const comment = { id: "ask", from, to, quote: quoteOf(this.source, from, to), text: "" };
    this.openDialog({ title: askTitle(this.file, from, to), context: buildMessage({ note: "", items: [{ file: this.file, comment }] }), ids: [] });
  }

  // The dialog gets this tab; PanelState.dialog = { id, closed } marks it up until it closes.
  openDialog({ title, context, ids }) {
    let id;
    try {
      id = openOverlay({ mod: MOD, kind: "dialog", width: 680, height: 560, props: { dialog: true, tab: this.tab, title, context, ids } });
    } catch (e) {
      notify({ title: "Não foi possível abrir a janela de envio.", body: String(e?.message || e), level: "error" });
      return;
    }
    this.dialogId = id;
    setShared(PANELS, withDialog(/** @type {any} */ (shared(PANELS)), this.tab, { id, closed: null }));
  }

  // Whether the send dialog this panel opened is up, or closed a moment ago (the keypress that
  // closed it reached this copy too). A mark left by a crash names no dialog of this panel's.
  dialogUp() {
    const mark = /** @type {any} */ (shared(PANELS))?.[this.tab]?.dialog;
    if (!this.dialogId || mark?.id !== this.dialogId) return false;
    return mark.closed == null || Date.now() - mark.closed < DIALOG_GRACE_MS;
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
    // The title and a comment being typed go first, synchronously: close() has only a short time,
    // and the rm may be slow.
    const heads = /** @type {any} */ (shared(HEADS)) ?? {};
    if (this.pane && this.pane in heads) {
      const { [this.pane]: _gone, ...rest } = heads;
      setShared(HEADS, rest);
    }
    try {
      keepTyped(this);
    } catch {}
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
      .when(this.mode() === "preview" && selectionInBar(this), (el) =>
        el.child(
          h_flex()
            .id("fr-comment-selection")
            .h(22)
            .flex_none()
            .px(8)
            .items_center()
            .rounded(4)
            .border_1()
            .border_color(t.accent)
            .text_size(TEXT.caption)
            .text_color(t.accent)
            .tooltip("Comentar as linhas da seleção")
            .cursor_pointer()
            .hover((s) => s.bg(t.hover))
            .on_mouse_down("left", (_e, cx) => {
              cx.stop_propagation();
              commentSelection(this, cx);
            })
            .child("Comentar seleção"),
        ),
      )
      .when(canComment(this), (el) =>
        el.child(
          TextButton({
            id: "fr-comment-file",
            label: "Comentar arquivo",
            tooltip: "Comentar o arquivo inteiro",
            onClick: (cx) => {
              commentFile(this, cx);
              // The whole-file comments are at the top of the raw list.
              if (this.composer.target?.whole && this.mode() === "raw") this.scroll.scroll_to_item(0);
            },
          }),
        ),
      )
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
          onClick: () => this.closePane(),
        }),
      );
  }

  body(cx) {
    if (!this.file) return Message("Nenhum arquivo aberto neste painel.");
    if (this.problem) return Message(this.problem);
    if (this.text === undefined) return Message("Carregando…");
    if (this.mode() === "preview") return previewView(this, cx, { mark: this.line });
    this.rawItems();
    return rawView(this, {
      listId: `fr-raw-${this.tab}`,
      language: languageOf(this.file.path),
      mark: this.line,
      target: this.composer.lines(),
      onLine: (n, cx) => clickLines(this, n, n, cx),
      onAsk: (n) => this.askAt(n, n),
      onComment: (id, cx) => {
        if (id !== this.composer.editing) editComment(this, id, cx);
      },
    });
  }

  // "N comentários de antes · Descartar": the Descartar drops those, on this file only.
  banner(t, old) {
    return h_flex()
      .id("fr-old")
      .flex_none()
      .px(10)
      .py(4)
      .gap(4)
      .items_center()
      .border_b(1)
      .border_color(t.border)
      .bg(t.raised)
      .text_size(TEXT.small)
      .text_color(t.dim)
      .child(`${comments(old.length)} de antes ·`)
      .child(
        TextButton({
          id: "fr-old-discard",
          label: "Descartar",
          tooltip: "Descartar os comentários de antes neste arquivo",
          onClick: (cx) => {
            const key = fileKey(this.file);
            saveDrafts(removeIds(drafts(), old.map((c) => ({ key, id: c.id }))));
            dropped(this, cx);
          },
        }),
      );
  }

  // The drafts of every file this panel showed: Enviar (the send dialog), and Descartar (asked first).
  footer(t, count) {
    const ask = this.confirmDiscard;
    const answer = (yes) => (cx) => {
      this.confirmDiscard = false;
      if (yes) {
        saveDrafts(clearFiles(drafts(), panelFiles(this)));
        dropped(this, cx);
      }
      cx.notify();
    };
    return h_flex()
      .id("fr-footer")
      .h(32)
      .flex_none()
      .px(10)
      .gap(6)
      .items_center()
      .border_t(1)
      .border_color(t.border)
      .text_size(TEXT.small)
      .when(!ask, (el) =>
        el
          .child(div().flex_1())
          .child(
            h_flex()
              .id("fr-send")
              .h(24)
              .flex_none()
              .px(10)
              .items_center()
              .rounded(6)
              .bg(t.solid)
              .text_color(t.solid_foreground)
              .font_medium()
              .tooltip("Enviar ao agente desta tab")
              .cursor_pointer()
              .hover((s) => s.opacity(0.88))
              .on_click((_e, cx) => {
                cx.stop_propagation();
                this.openSend();
              })
              .child(`Enviar ${comments(count)}`),
          )
          .child(
            TextButton({
              id: "fr-discard",
              label: "Descartar",
              tooltip: "Descartar os comentários deste painel",
              onClick: (cx) => {
                this.confirmDiscard = true;
                cx.notify();
              },
            }),
          ),
      )
      .when(ask, (el) =>
        el
          .child(div().text_color(t.foreground).child(`Descartar ${comments(count)}?`))
          .child(div().flex_1())
          .child(TextButton({ id: "fr-discard-yes", label: "Sim", onClick: answer(true) }))
          .child(TextButton({ id: "fr-discard-no", label: "Não", onClick: answer(false) })),
      );
  }

  render(cx) {
    if (!checking()) this.follow(cx);
    const t = theme();
    const boxed = this.composer.isOpen() && canComment(this);
    const docked = this.width > 0 && this.width < NARROW;
    const box = () =>
      composerView(this.composer, t, {
        onAdd: (cx) => saveComment(this, cx),
        onCancel: (cx) => this.composer.close(cx),
        onDelete: (cx) => deleteComment(this, cx),
        docked,
      });
    const old = canComment(this) ? oldComments(this) : [];
    const count = this.file ? commentsFor(drafts(), panelFiles(this)).length : 0;
    if (!count && this.confirmDiscard) this.confirmDiscard = false;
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
      .on_size_change((size, cx) => {
        if (size.width === this.widthPx) return;
        this.widthPx = size.width;
        cx.notify();
      })
      .on_key_down((e, cx) => {
        if (e.key === "escape" && this.composer.isOpen()) {
          this.composer.close(cx);
          cx.stop_propagation();
        } else if (e.key === "escape" && this.confirmDiscard) {
          this.confirmDiscard = false;
          cx.stop_propagation();
          cx.notify();
        } else if (e.key === "enter" && (e.modifiers?.platform || e.modifiers?.control) && this.composer.isOpen()) {
          saveComment(this, cx);
          cx.stop_propagation();
        }
      })
      .child(this.bar(t))
      .when(old.length > 0, (el) => el.child(this.banner(t, old)))
      .child(
        v_flex()
          .id("fr-body")
          .flex_1()
          .min_h(0)
          .min_w(0)
          .relative()
          .child(this.body(cx))
          .when(boxed && !docked, (el) => el.child(box())),
      )
      .when(boxed && docked, (el) => el.child(box()))
      .when(count > 0, (el) => el.child(this.footer(t, count)));
  }
}
