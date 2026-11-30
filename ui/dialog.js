// The send dialog, opened by the panel (ui/panel.js) as an overlay of this same mod:
//   openOverlay({ mod: "file-review", kind: "dialog", width: 680, height: 560,
//     props: { dialog: true, tab, title, context, ids } })
// (main.js hands the copy to this class when props().dialog is set).
// context: the message (lib/message.js), built with no note; the note typed here goes in after
// its first line (withNote), and the read-only view shows the message as it will go.
// ids: [{ path, on, id }], the drafts it carries, taken out of shared("file-review.drafts") once
// it went out ([] for "Perguntar agora", which never touches the drafts).
// It goes to an agent with a pane of its own in the panel's tab (lib/target.js), or to a new one
// started in that tab, beside the terminal, once it's ready. Nothing goes to another tab.
// The agent it opens with stays the target: should that agent leave the tab, sending says so
// instead of going to another one.
// Enter or Cmd+Enter sends (Shift+Enter is a new line), Esc closes. Commands: "file-review.send",
// "file-review.close". The panel leaves both to this dialog while it's up: the dialog marks
// PanelState.dialog closed when it goes (see dialogUp in ui/panel.js).
// A copy that closes loses every task, timer and promise callback it started (checked live: not
// even a .then on hc() runs afterwards, and a task started with { owner: null } is cancelled too;
// owning it by the panel's view is refused), so:
// - A send under way holds the dialog up: Esc, Cancelar and file-review.close wait. hc send waits
//   for text someone left typed in the agent's prompt; after SLOW_MS the dialog says so.
// - A start under way (a new agent getting ready) is cancelled by Esc, Cancelar or
//   file-review.close: the agent stays in the tab, the message isn't sent, the drafts stay.
// - A close it can't refuse (a click beside it, overlay.close, its tab or the app going) settles
//   the work in close() on the spot, never in silence (settle).
//
// Copiado de mods/reviewer 0.6.0 (dialog.js) Apache License 2.0 (changes original) + MIT (Vytas
// Gavelis), com mudanças: os candidatos são os agentes da tab do painel (tabAgents), com o padrão
// de defaultTarget (o agente do pane de origem primeiro) e "Novo <nome> nesta tab" para cada agente
// instalado; o agente novo abre como pane nesta tab (split à direita do terminal de origem) e a
// mensagem vai quando ele fica ocioso; o envio tira os rascunhos enviados (ids); textos em
// português; sem os ícones svg do reviewer.
import { div } from "gpui-kit";
import { h_flex, Popover, Textarea, TextareaState, v_flex } from "gpui-base";
import { agents, checking, closeOverlay, hc, knownAgents, nextCommand, notify, panes, props, run, setShared, settings, shared, spaces, theme } from "herdr";
import { MOD, PANELS, fileKey, withDialog } from "../lib/panels.js";
import { removeIds } from "../lib/drafts.js";
import { byteLength, withNote } from "../lib/message.js";
import { defaultTarget, tabAgents } from "../lib/target.js";
import { drafts, saveDrafts } from "./comments.js";

const READY_MS = 90000; // How long a new agent has to become idle.
const SLOW_MS = 2000; // A send still going after this is likely waiting for the agent's prompt.
const POLL_MS = 100;
const BIG = 8 * 1024;
const NEW = "new:"; // A pick of "new:<key>": start that known agent in this tab.
const DOT = { working: "working", blocked: "blocked", done: "done", idle: "idle" };
const STATUS = { working: "trabalhando", blocked: "bloqueado", done: "concluído", idle: "ocioso" };

const name = (a) => `${a?.program?.name ?? a?.app ?? a?.address ?? "O agente"}`;
const statusText = (a) => STATUS[a.status] ?? a.status ?? "";
const failure = (r) => (r.stderr || r.stdout || "").trim().slice(0, 300);

export class Dialog {
  init(cx) {
    const p = props() ?? {};
    this.tab = p.tab ?? null;
    this.overlay = p.overlay ?? null;
    this.context = String(p.context ?? "");
    this.title = String(p.title ?? "");
    this.ids = Array.isArray(p.ids) ? p.ids : [];
    this.note = "";
    this.error = null;
    this.sending = null; // "sending" | "starting" while it's under way
    this.starting = null; // the known agent being started
    this.closed = false;
    this.confirm = false;
    this.choosing = false;
    this.copied = false;
    this.known = null; // the agents that can be started here, once asked
    const first = defaultTarget(this.candidates(), { origin: this.origin() });
    this.pick = first?.address ?? null; // an address, or NEW + a known agent's key
    this.picked = first; // the picked agent as it was, to name it once it's gone
    this.input = TextareaState.new({ placeholder: "Instrução geral (opcional)…", rows: 2 });
    this.input.set_auto_grow(2, 4);
    this.input.on("change", (_e, cx) => {
      this.note = this.input.value();
      this.error = null;
      this.confirm = false;
      cx.notify();
    });
    // Enter sends; Shift+Enter is the textarea's own new line, so its submit is ignored.
    this.input.on("submit", (e, cx) => {
      if (!(/** @type {any} */ (e))?.shift) this.send(cx);
    });
    this.input.focus();
    cx.timer.after(600, () => this.input.focus());
    this.handle = cx.focus_handle();
    if (checking()) return;
    // The agents installed on the space's machine. The lookup can take seconds on a remote one.
    cx.spawn(async (cx) => {
      try {
        this.known = (await knownAgents({ on: this.space()?.machine ?? null })).filter((a) => a.installed && a.run?.length);
      } catch (e) {
        this.known = [];
        this.knownError = String(e?.message || e).trim().slice(0, 200);
      }
      if (!this.pick && this.known.length && !this.candidates().length) this.pick = NEW + this.known[0].key;
      cx.notify();
    });
    cx.spawn(async (cx) => {
      for (;;) {
        const c = await nextCommand();
        if (c === "send") this.send(cx);
        else if (c === "close") this.dismiss(cx);
        cx.notify();
      }
    });
  }

  space() {
    return spaces().find((s) => s.tabs.some((t) => t.id === this.tab)) ?? null;
  }

  // The pane the panel's file was opened from (the clicked terminal).
  origin() {
    return /** @type {any} */ (shared(PANELS))?.[this.tab]?.origin ?? null;
  }

  candidates() {
    return tabAgents(agents(), panes(), this.tab);
  }

  // -> { agent } (in the tab now), { gone } (the picked agent isn't in the tab), { start } (a
  // known agent to start here), or null.
  target() {
    const known = this.known ?? [];
    if (this.pick?.startsWith(NEW)) {
      const start = known.find((k) => NEW + k.key === this.pick);
      return start ? { start } : null;
    }
    const list = this.candidates();
    if (this.pick && !list.some((a) => a.address === this.pick)) return { gone: this.picked ?? { address: this.pick } };
    const agent = defaultTarget(list, { pick: this.pick, origin: this.origin() });
    if (agent) return { agent };
    return known.length ? { start: known[0] } : null;
  }

  text() {
    return withNote(this.context, this.note);
  }

  // Closes this dialog (Esc, Cancelar, file-review.close), unless a send is under way: then it
  // stays, and says what the send waits for. A start under way is cancelled (settle). The panel's
  // mark goes first: the keypress that closed it reaches the panel too.
  dismiss(cx = null) {
    if (this.closed) return;
    if (this.sending === "sending") {
      this.slow = true;
      cx?.notify();
      return;
    }
    if (this.sending === "starting") this.settle("cancel");
    this.closed = true;
    this.markClosed();
    if (this.overlay) closeOverlay(this.overlay);
  }

  // The View's close (Esc, a click beside it, overlay.close, the tab or the app going).
  close() {
    if (!this.closed) this.settle();
    this.closed = true;
    this.markClosed();
  }

  // Gone (or cancelled: why = "cancel") while a send or a start was under way, with no task left
  // to finish it.
  // - sending: hc send already ran, and a started process runs to the end, so the message is on its
  //   way: the drafts it carries go now, as they would have, and a toast says the end wasn't seen.
  // - starting: the agent's pane is open, but nothing waits for it any more: the message isn't
  //   sent, the drafts stay, and a toast says so (sending again finds that agent in the tab).
  settle(why = "closed") {
    if (this.sending === "sending" && this.delivering) {
      this.dropSent();
      notify({ title: `Enviado para ${name(this.delivering)}`, body: "A janela fechou antes da confirmação; confira no agente.", level: "info" });
    } else if (this.sending === "starting") {
      const who = this.starting?.name ?? "O agente";
      const body = why === "cancel" ? "O envio foi cancelado. Os comentários continuam como rascunho." : "A janela fechou antes de ele ficar pronto. Os comentários continuam como rascunho.";
      notify({ title: `${who} foi aberto nesta tab, mas a mensagem não foi enviada`, body, level: "warning" });
    }
    this.sending = null;
    this.starting = null;
  }

  dropSent() {
    if (this.ids.length) saveDrafts(removeIds(drafts(), this.ids.map((x) => ({ key: fileKey(x), id: x.id }))));
  }

  markClosed() {
    if (this.marked || checking()) return;
    this.marked = true;
    const all = /** @type {Record<string, any>} */ (shared(PANELS));
    const mark = all?.[this.tab]?.dialog;
    if (mark?.id === this.overlay) setShared(PANELS, withDialog(all, this.tab, { ...mark, closed: Date.now() }));
  }

  send(cx) {
    if (this.sending || this.closed) return;
    if (!this.context.trim()) {
      this.error = "Não há nada para enviar.";
      cx.notify();
      return;
    }
    const target = this.target();
    if (!target) {
      this.error = this.known === null ? "Procurando os agentes instalados…" : "Não há agente nesta tab, nem um instalado para iniciar.";
    } else if (target.gone) {
      this.error = `${name(target.gone)} não está mais nesta tab. A mensagem não foi enviada; escolha outro destino.`;
      this.confirm = false;
    } else if (target.start) {
      this.start(target.start, cx);
    } else {
      const busy = target.agent.status === "working" || target.agent.status === "blocked";
      if (busy && !this.confirm) this.confirm = true;
      else this.deliver(target.agent, busy, cx);
    }
    cx.notify();
  }

  // hc send: pasted into the agent's input and submitted, after any draft someone is typing there.
  deliver(agent, force, cx) {
    const text = this.text();
    this.sending = "sending";
    this.delivering = agent;
    this.error = null;
    this.slow = false;
    const at = (this.sentAt = Date.now());
    cx.timer.after(SLOW_MS, (cx) => {
      if (this.sending !== "sending" || this.sentAt !== at) return;
      this.slow = true;
      cx.notify();
    });
    cx.spawn(async (cx) => {
      const r = await hc(["send", ...(force ? ["--force"] : []), agent.address, text]).catch((e) => ({ code: 1, stdout: "", stderr: String(e) }));
      this.sending = null;
      this.starting = null;
      this.delivering = null;
      this.slow = false;
      if (r.code === 0) {
        this.dropSent();
        this.dismiss();
        notify({ title: `Enviado para ${name(agent)}`, body: this.title || undefined, level: "success" });
        try {
          run("pane.focus", { terminal: agent.address });
        } catch {}
        return;
      }
      this.error = failure(r) || "O hc send falhou. A mensagem não foi enviada.";
      this.confirm = false;
      cx.notify();
    });
  }

  // A new agent in this tab (spike S4, mechanic B): split right of the terminal the file was opened
  // from (else the tab's first terminal), so it starts in that terminal's folder, between it and
  // the panel, and the panel keeps its width. With no terminal in the tab, split the panel and
  // swap the panel back to the right (the agent then starts in the space's folder). The new pane
  // shows in panes() some ms later; the message goes once the agent there is idle.
  start(known, cx) {
    const mine = panes().filter((p) => p.tab === this.tab);
    const origin = this.origin();
    const from = mine.find((p) => p.pane === origin && p.terminal) ?? mine.find((p) => p.terminal);
    const panel = mine.find((p) => p.mod === MOD);
    if (!from && !panel) {
      this.error = "A tab do painel não está aberta.";
      return;
    }
    const before = new Set(panes().map((p) => p.pane));
    try {
      run("pane.split", { direction: "right", pane: (from ?? panel).pane, argv: known.run });
    } catch (e) {
      this.error = String(e?.message || e).trim().slice(0, 300) || `Não foi possível iniciar ${known.name}.`;
      return;
    }
    this.sending = "starting";
    this.starting = known;
    this.error = null;
    this.confirm = false;
    const deadline = Date.now() + READY_MS;
    let address = null;
    const wait = cx.timer.every(POLL_MS, (cx) => {
      if (this.closed || this.sending !== "starting") return wait.cancel();
      if (!address) {
        const pane = panes().find((p) => !before.has(p.pane) && p.tab === this.tab && p.terminal);
        if (pane) {
          address = pane.terminal;
          if (!from) run("pane.swap", { pane: panel.pane, direction: "right" });
        }
      }
      const agent = address ? this.candidates().find((a) => a.address === address && a.status === "idle") : null;
      if (agent) {
        wait.cancel();
        this.pick = agent.address;
        this.picked = agent;
        this.deliver(agent, false, cx);
      } else if (Date.now() > deadline) {
        wait.cancel();
        this.sending = null;
        this.starting = null;
        // The agent may still come up: it's the target now, so a second Enviar doesn't start another.
        if (address) {
          this.pick = address;
          this.picked = { address, program: { name: known.name } };
        }
        this.error = "O agente não ficou pronto em 90 s. A mensagem não foi enviada.";
      } else return;
      cx.notify();
    });
  }

  render(cx) {
    const t = theme();
    const list = this.candidates();
    const starts = this.known ?? [];
    const target = this.target();
    const text = this.text();
    const size = byteLength(text);
    const optionKey = (o) => (o.start ? NEW + o.start.key : o.agent?.address);
    const current = target ? (target.gone ? this.pick : optionKey(target)) : null;
    const button = (id, label, primary, action, disabled) =>
      h_flex().id(id).h(32).px(14).items_center().rounded(8).border_1()
        .border_color(primary ? t.solid : t.input).bg(primary ? t.solid : t.raised).text_color(primary ? t.solid_foreground : t.foreground).text_size(12.5).font_medium()
        .when(disabled, (e) => e.opacity(0.5)).when(!disabled, (e) => e.cursor_pointer().hover((s) => s.opacity(0.88)).on_click(action)).child(label);
    const lines = text.split("\n");
    const shown = lines.slice(0, 600);
    const contextWidth = Math.max(...shown.map((l) => l.length)) * 6.7 + 24;
    const link = (id, label, action) =>
      h_flex().id(id).h(20).px(5).items_center().rounded(4).text_size(11).text_color(t.dim).cursor_pointer().hover((s) => s.text_color(t.foreground).bg(t.hover)).on_click(action).child(label);
    const dot = (status) => div().size(7).rounded(4).bg(t[DOT[status]] ?? t.unknown);
    // One option, in the box or in the list: an agent (its status), a gone one, or a new one.
    const optionRow = (o) =>
      o.start
        ? [div().w(7).text_size(11).text_color(t.dim).child("+"), div().flex_1().min_w(0).truncate().text_size(12).child(`Novo ${o.start.name} nesta tab`)]
        : o.gone
          ? [dot(null), div().flex_none().text_size(12).child(name(o.gone)), div().flex_1().min_w(0).truncate().text_size(10.5).text_color(t.blocked).child("não está nesta tab")]
          : [
              dot(o.agent.status),
              div().flex_none().text_size(12).child(name(o.agent)),
              div().flex_1().min_w(0).truncate().text_size(10.5).text_color(t.dim).child(o.agent.pane_name || o.agent.title || ""),
              div().flex_none().text_size(10.5).text_color(t.dim).child(statusText(o.agent)),
            ];
    const options = [...list.map((agent) => ({ agent })), ...starts.map((start) => ({ start }))];
    const opens = options.length > 1 && !this.sending;
    const box = h_flex().id("to-box").h(28).min_w(260).max_w(520).px(9).gap(7).items_center().rounded(7).border_1().border_color(this.choosing ? t.accent : t.input).bg(t.raised)
      .when(opens, (e) => e.cursor_pointer().hover((s) => s.bg(t.hover)))
      .children(target ? optionRow(target) : [])
      .when(opens, (e) => e.child(div().flex_none().text_size(11).text_color(t.dim).child("▾")));
    const choose = (o) => (_e, cx) => {
      this.pick = optionKey(o);
      this.picked = o.agent ?? null;
      this.confirm = false;
      this.choosing = false;
      this.error = null;
      cx.notify();
    };
    const menu = v_flex().mt(4).min_w(300).max_w(520).p(4).rounded(8).border_1().border_color(t.border).bg(t.popover).shadow_md()
      .children(options.map((o, i) =>
        h_flex().id(`to-${i}`).h(28).px(8).gap(7).items_center().rounded(6).cursor_pointer().hover((s) => s.bg(t.hover))
          .when(Boolean(o.start) && i === list.length && i > 0, (e) => e.mt(4).border_t_1().border_color(t.border))
          .on_click(choose(o))
          .children(optionRow(o))
          .child(div().w(12).flex_none().text_size(11).text_color(t.accent).child(optionKey(o) === current ? "✓" : ""))));
    const whom = target?.agent ?? target?.gone;
    const where = this.space()?.machine ? `em ${this.space().machine}` : "nesta máquina";
    const nobody = !target && this.known !== null;
    const hint = (() => {
      if (this.sending === "starting") return `Iniciando ${this.starting?.name ?? "o agente"}… a mensagem vai quando ele estiver pronto · Esc cancela`;
      if (this.sending === "sending") return `Enviando para ${name(this.delivering)}…`;
      if (this.confirm && target?.agent) return `${name(target.agent)} está ${statusText(target.agent)}. Enviar mesmo assim?`;
      if (target?.gone) return `${name(target.gone)} não está nesta tab.`;
      if (target?.start) return `Abre ${target.start.name} nesta tab e envia quando estiver pronto.`;
      return whom ? `Cmd+Enter envia · vai para ${name(whom)} como uma mensagem` : "Cmd+Enter envia";
    })();
    const primary = this.sending === "sending" ? "Enviando…" : this.sending === "starting" ? "Iniciando…" : this.confirm ? "Enviar mesmo assim" : target?.start ? "Iniciar agente e enviar" : "Enviar";
    return v_flex().id("fr-send-dialog").track_focus(this.handle)
      .on_key_down((e, cx) => {
        if (e.key === "escape") {
          this.dismiss(cx); // waits while a send is under way; cancels a start
          cx.stop_propagation();
        } else if (e.key === "enter" && (e.modifiers?.platform || e.modifiers?.control)) {
          this.send(cx);
          cx.stop_propagation();
        }
      })
      .size_full().min_h(0).p(18).gap(10).bg(t.popover).text_color(t.foreground).text_size(13)
      .child(h_flex().items_center().gap(8)
        .child(div().text_size(15).font_semibold().child("Enviar ao agente"))
        .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.dim).child(this.title))
        .child(div().text_size(11).text_color(t.dim).child("Esc")))
      // Who gets it: the target as a select-looking box; open it to pick another, or a new one.
      .child(nobody
        ? div().text_size(12).text_color(t.muted).whitespace_normal().child(`Não há agente nesta tab, nem um instalado ${where} para iniciar.${this.knownError ? ` (${this.knownError})` : ""}`)
        : h_flex().gap(8).items_center()
            .child(div().text_size(11.5).text_color(t.dim).child("Para"))
            .child(!target
              ? div().text_size(12).text_color(t.dim).child("Procurando agentes…")
              : opens
                ? Popover.new("to").open(this.choosing).on_open_change((open, cx) => { this.choosing = open; cx.notify(); }).trigger(box).content(menu)
                : box))
      .child(Textarea.new(this.input).w_full().px(10).py(8).rounded(9).border_1().border_color(t.input).bg(t.background).text_size(12.8).text_color(t.foreground))
      // The message as it goes, read-only. Scrolls both ways.
      .child(v_flex().flex_1().min_h(100).gap(4)
        .child(h_flex().items_center().gap(6)
          .child(div().text_size(11).text_color(t.dim).child(`A mensagem · ${lines.length} linhas · só leitura`))
          .child(div().flex_1())
          .child(link("context-copy", this.copied ? "Copiado" : "Copiar", (_e, cx) => {
            try {
              cx.write_to_clipboard(text);
              this.copied = true;
            } catch (e) {
              this.error = `Não foi possível copiar: ${e}`;
            }
            cx.notify();
          })))
        .child(div().id("fr-send-context-x").flex_1().min_h(0).rounded(8).border_1().border_color(t.border).bg(t.background).overflow_x_scrollbar()
          .child(v_flex().id("fr-send-context").h_full().min_w(contextWidth).overflow_y_scrollbar().p(8)
            .font_family(settings().font_family ?? "JetBrains Mono").text_size(11).text_color(t.muted).whitespace_nowrap()
            .children(shown.map((l) => div().h(16).flex_none().child(l || " ")))
            .when(lines.length > shown.length, (el) => el.child(div().text_color(t.dim).child(`… mais ${lines.length - shown.length} linhas vão junto`))))))
      // A long paste can be slow, or cut short by some agents: say so above 8 KB.
      .when(size > BIG, (el) => el.child(div().text_size(11).text_color(t.blocked).whitespace_normal().child(`São ${(size / 1024).toFixed(0)} KB de texto colados no terminal do agente; alguns agentes ficam lentos ou cortam textos desse tamanho.`)))
      .when(Boolean(this.error), (el) => el.child(div().text_size(11.5).text_color(t.ansi1).whitespace_normal().child(this.error)))
      // hc send waits for text someone left typed in the agent's prompt: say so, and what frees it.
      .when(this.sending === "sending" && Boolean(this.slow), (el) =>
        el.child(div().text_size(11.5).text_color(t.blocked).whitespace_normal()
          .child(`${name(this.delivering)} ainda não recebeu: se há texto digitado no prompt dele, a mensagem entra quando esse texto for enviado ou apagado. A janela fecha quando o envio terminar.`)))
      .child(h_flex().items_center().gap(8)
        .child(div().flex_1().min_w(0).truncate().text_size(11.5).text_color(this.confirm || target?.gone ? t.blocked : t.dim).child(hint))
        .child(button("fr-send-cancel", "Cancelar", false, (_e, cx) => this.dismiss(cx), this.sending === "sending"))
        .child(button("fr-send-go", primary, true, (_e, cx) => this.send(cx), Boolean(this.sending) || nobody)));
  }
}
