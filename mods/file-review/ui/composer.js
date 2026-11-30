// Copiado de mods/reviewer 0.6.0 (main.js: o TextareaState do init, clickRow, openBox,
// commentFile, editComment, closeComposer e box) Apache License 2.0 (changes original) + MIT
// (Vytas Gavelis), com mudanças: o estado da caixa é uma classe à parte (Composer) que o modo
// cru e o formatado dirigem, o alvo são linhas do arquivo ({from, to, quote}) ou o arquivo
// inteiro ({whole: true}) e não linhas do diff, gravar e apagar ficam com o painel (onAdd,
// onDelete), sem o "?" de ajuda nem o × (a dica fica escrita na caixa), um alvo cujo trecho
// mudou diz "o trecho mudou", e os textos estão em português.
//
// The comment box: where it points, the textarea, Adicionar / Cancelar / Apagar. It floats over
// the top-right of the view (a strip under it when the panel is narrow), so the lines never
// move: a list row may hold no input, so the box can't sit between the lines.
import { div } from "gpui-kit";
import { h_flex, Textarea, TextareaState, v_flex } from "gpui-base";

const PLACEHOLDER = "Escreva um comentário sobre estas linhas…";
const HINT = "Enter adiciona · Shift+Enter quebra linha · Esc cancela";
const alpha = (color, aa) => `${String(color).slice(0, 7)}${aa}`;

// "linha N", "linhas A–B" or "arquivo inteiro".
export function whereOf(target) {
  if (!target) return "";
  if (target.whole) return "arquivo inteiro";
  return target.from === target.to ? `linha ${target.from}` : `linhas ${target.from}–${target.to}`;
}

// The box's state, one per panel. Create it in init (a TextareaState can't be made in render).
//   target: null (closed) | { whole: true } | { from, to (1-based), quote, stale? }
//   editing: the id of the comment the box edits, or null for a new one.
//   text: what's typed, as the textarea last reported it.
// home: the focus handle the keyboard goes back to when the box closes. onSubmit(cx): Enter.
// onChange(cx): the text changed. onKeep(): keep what's typed as a draft, now, before the box
// turns to something else (see openAt).
export class Composer {
  constructor({ home, onSubmit, onChange, onKeep = null }) {
    this.home = home;
    this.onKeep = onKeep;
    this.target = null;
    this.editing = null;
    this.text = "";
    this.note = TextareaState.new({ placeholder: PLACEHOLDER, rows: 4 });
    this.note.set_auto_grow(4, 14);
    // Enter adds; shift-enter is the textarea's own newline, so its submit is ignored.
    this.note.on("submit", (e, cx) => {
      if (!(/** @type {any} */ (e))?.shift) onSubmit(cx);
    });
    this.note.on("change", (_e, cx) => {
      this.text = this.note.value();
      onChange(cx);
    });
  }

  isOpen() {
    return Boolean(this.target);
  }

  // The lines the box points at, or null (closed, or the whole file).
  lines() {
    const t = this.target;
    return t && !t.whole ? { from: t.from, to: t.to } : null;
  }

  // Opening the box: give the textarea the keyboard (again once the frame is drawn). `text`
  // replaces what's typed (an edit); without it, what's typed stays (a retarget).
  // What's typed is never dropped on the way: when the box leaves the comment it edits (another
  // comment, a selection, the whole file, a line of a whole-file comment) or another comment's
  // text replaces it, it's kept first (onKeep), as Adicionar would. A box leaving an edit for a
  // retarget then starts empty, so saving never makes a second copy of that comment.
  openAt(target, cx, { editing = null, text = null } = {}) {
    const leaving = Boolean(this.editing) && editing !== this.editing;
    if (leaving || (text !== null && editing !== this.editing)) this.onKeep?.();
    if (leaving && text === null) text = "";
    this.target = target;
    this.editing = editing;
    if (text !== null) {
      this.note.set_value(text);
      this.text = text;
    }
    this.note.focus();
    cx.timer.after(300, () => this.note.focus());
    cx.notify();
  }

  // A click on lines from..to: open the box there, or widen it to a range. A click inside the
  // marked lines with nothing typed closes it. quote(from, to): those lines' text.
  clickLines(from, to, quote, cx) {
    const t = this.lines();
    if (t && !this.editing && !this.text.trim()) {
      if (from >= t.from && to <= t.to) {
        this.close(cx);
        return;
      }
      from = Math.min(t.from, from);
      to = Math.max(t.to, to);
    }
    // Editing a line comment keeps its identity when retargeted; a whole-file one stays what it is.
    const editing = this.editing && this.lines() ? this.editing : null;
    this.openAt({ from, to, quote: quote(from, to) }, cx, { editing });
  }

  // The whole-file button: a second press with nothing typed closes the box.
  toggleWhole(cx) {
    if (this.target?.whole && !this.editing && !this.text.trim()) {
      this.close(cx);
      return;
    }
    this.openAt({ whole: true }, cx);
  }

  edit(comment, cx) {
    const target = comment.whole ? { whole: true } : { from: comment.from, to: comment.to, quote: comment.quote, stale: comment.stale };
    this.openAt(target, cx, { editing: comment.id, text: comment.text });
  }

  // Closed, the keyboard back on the panel.
  close(cx) {
    this.reset();
    this.home?.focus();
    cx.notify();
  }

  // Closed where it is (another file came in): the keyboard stays where it is.
  reset() {
    this.target = null;
    this.editing = null;
    this.note.set_value("");
    this.text = "";
  }
}

// The box. state: a Composer that is open. `docked`: a strip under the view (narrow panel)
// instead of a 300px card over its top-right.
export function composerView(state, t, { onAdd, onCancel, onDelete, docked = false }) {
  const target = state.target;
  const editing = Boolean(state.editing);
  const where = whereOf(target);
  // Every press inside the box stops here: the box floats over the list, and a click that
  // fell through to the row underneath would reopen the box the moment Adicionar closed it.
  const stop = (action) => (_e, cx) => {
    cx.stop_propagation();
    action(cx);
  };
  const button = (id, label, action, tip) =>
    div()
      .id(id)
      .h(26)
      .px(10)
      .flex()
      .items_center()
      .rounded(6)
      .bg(t.solid)
      .text_color(t.solid_foreground)
      .text_size(11)
      .font_medium()
      .cursor_pointer()
      .hover((s) => s.opacity(0.88))
      .on_click(stop(action))
      .tooltip(tip)
      .child(label);
  const link = (id, label, color, action, tip) =>
    div()
      .id(id)
      .h(26)
      .px(7)
      .flex()
      .items_center()
      .rounded(6)
      .text_size(11)
      .text_color(color)
      .cursor_pointer()
      .hover((s) => s.bg(t.hover))
      .on_click(stop(action))
      .tooltip(tip)
      .child(label);
  return v_flex()
    .id("fr-comment-box")
    .flex_none()
    .gap(8)
    .p(10)
    .text_size(12)
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .on_mouse_up("left", (_e, cx) => cx.stop_propagation())
    .on_click((_e, cx) => cx.stop_propagation())
    .when(!docked, (e) => e.absolute().top(12).right(14).w(300).rounded(10).border_1().border_color(t.border).bg(alpha(t.surface, "eb")).shadow_lg())
    .when(docked, (e) => e.w_full().bg(t.surface).border_t(1).border_color(t.border))
    .child(div().font_semibold().child(editing ? "Editar comentário" : `Comentário · ${where}`))
    .when(editing || Boolean(target?.stale), (e) =>
      e.child(
        h_flex()
          .gap(6)
          .text_size(11)
          .text_color(t.dim)
          .when(editing, (row) => row.child(where))
          .when(Boolean(target?.stale), (row) => row.child(div().text_color(t.blocked).child("o trecho mudou"))),
      ),
    )
    .child(div().w_full().child(Textarea.new(state.note).w_full().px(8).py(6).rounded(8).border_1().border_color(t.input).bg(t.background).text_size(12).text_color(t.foreground)))
    .child(div().text_size(10.5).text_color(t.dim).whitespace_normal().child(HINT))
    .child(
      h_flex()
        .items_center()
        .gap(6)
        .flex_wrap()
        .child(button("fr-comment-add", editing ? "Salvar" : "Adicionar", onAdd, "Enter"))
        .child(link("fr-comment-cancel", "Cancelar", t.dim, onCancel, "Esc"))
        .when(editing, (e) => e.child(div().flex_1()).child(link("fr-comment-delete", "Apagar", t.ansi1, onDelete, "Apagar este comentário"))),
    );
}
