// The window the palette's "File review: integrar com o Files" opens (mod.open; main.js hands
// the copy to this class when it's an overlay with no tab): what state Better Files is in, and
// the buttons that integrate file-review into its clicks or take that out again.
import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { appHome, closeOverlay, exec, props, theme } from "herdr";
import * as fs from "fs/promises";
import { makeIO } from "../integrate-io.js";
import { inspect } from "../lib/integrate.js";

const REASON = { missing: "não existe", changed: "mudou" };

export class Setup {
  init(cx) {
    this.io = makeIO({ fs, exec, home: appHome(), now: () => new Date() });
    this.st = null; // what read() found
    this.busy = null; // "integrate" | "remove" while it runs
    this.result = null; // the last action's { ok, message, checked }
    this.error = null; // a read that failed
    this.refresh(cx);
  }

  refresh(cx) {
    cx.spawn(async (cx) => {
      try {
        this.st = await this.io.read();
        this.error = null;
      } catch (e) {
        this.error = `Não deu para ler o Better Files: ${e?.message ?? e}`;
      }
      cx.notify();
    });
  }

  act(kind, cx) {
    if (this.busy || !this.st) return;
    this.busy = kind;
    this.result = null;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        this.result = await (kind === "integrate" ? this.io.integrate(this.st) : this.io.remove(this.st));
      } catch (e) {
        this.result = { ok: false, checked: null, message: String(e?.message ?? e) };
      }
      try {
        this.st = await this.io.read();
      } catch {}
      this.busy = null;
      cx.notify();
    });
  }

  close() {}

  // { text, actions: [[id, label, kind]] } for what read() found.
  status() {
    const st = this.st;
    if (!st.installed) return { text: "O Better Files não está instalado. Sem ele, só o Cmd+clique num caminho abre o painel.", actions: [] };
    const { state, problems } = inspect(st);
    const integrate = (label) => ["fr-setup-integrate", label, "integrate"];
    const remove = ["fr-setup-remove", "Remover", "remove"];
    switch (state) {
      case "clean":
        return {
          text: `Better Files ${st.version ?? ""} encontrado. Integrar faz o clique no Files abrir o arquivo no painel da tab. Muda 6 trechos em 5 arquivos dele e cria a pasta file-review/ lá dentro. Os originais ficam em .file-review-backup/.`,
          actions: [integrate("Integrar")],
        };
      case "integrated":
        return {
          text: `Integrado (file-review ${st.ownVersion}). Remover volta o clique do Files ao normal e mantém as outras edições do Better Files.`,
          actions: [remove],
        };
      case "partial":
        return { text: "A integração está incompleta; o Better Files foi atualizado?", actions: [integrate("Integrar de novo"), remove] };
      case "stale":
        return { text: "A integração é de outra versão do file-review.", actions: [integrate("Atualizar"), remove] };
      default:
        return {
          text: `Esta versão do Better Files mudou onde a integração mexe: ${problems.map((p) => `${p.file} (${REASON[p.reason]})`).join(", ")}. Nada foi alterado.`,
          actions: [],
        };
    }
  }

  render(cx) {
    const t = theme();
    const button = (id, label, primary, action, disabled) =>
      h_flex().id(id).h(32).px(14).items_center().rounded(8).border_1()
        .border_color(primary ? t.solid : t.input).bg(primary ? t.solid : t.raised).text_color(primary ? t.solid_foreground : t.foreground).text_size(12.5).font_medium()
        .when(disabled, (e) => e.opacity(0.5)).when(!disabled, (e) => e.cursor_pointer().hover((s) => s.opacity(0.88)).on_click(action)).child(label);
    const say = (text, color) => div().text_size(12.5).text_color(color).whitespace_normal().child(text);
    const { text, actions } = this.st ? this.status() : { text: this.error ?? "Procurando o Better Files…", actions: [] };
    const r = this.result;
    return v_flex().id("fr-setup").size_full().min_h(0).p(18).gap(12).bg(t.popover).text_color(t.foreground).text_size(13)
      .child(h_flex().items_center().gap(8)
        .child(div().flex_1().text_size(15).font_semibold().child("Integrar com o Files"))
        .child(div().text_size(11).text_color(t.dim).child("Esc")))
      .child(say(this.busy === "integrate" ? "Integrando…" : this.busy === "remove" ? "Removendo…" : text, t.muted))
      .when(Boolean(r), (el) => el.child(say(r.message, r.ok ? t.foreground : t.ansi1)))
      .when(r?.ok && r.checked === false, (el) => el.child(say("Não deu para rodar o herdr-app check; confira o Files.", t.blocked)))
      .child(div().flex_1())
      .child(h_flex().items_center().gap(8)
        .child(div().flex_1())
        .children(actions.map(([id, label, kind], i) => button(id, label, i === 0, (_e, cx) => this.act(kind, cx), Boolean(this.busy))))
        .child(button("fr-setup-close", "Fechar", actions.length === 0, () => closeOverlay(props().overlay), Boolean(this.busy))));
  }
}
