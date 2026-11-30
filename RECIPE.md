# File review

A panel at the right of the terminal, in the same tab, that shows a file an agent wrote:
Markdown rendered or as numbered lines, code with syntax colors. You comment on lines or on
selected text, the comments pile up as drafts, and one button sends them, quoted with their
line numbers, to the agent of that tab. Cmd+click on a file path in the terminal opens it;
with Better Files installed, a click in Files can too.

![File review](preview.png)

## What you see

- **The panel**: a mod pane split at the right of the clicked terminal, about half the tab.
  Its pane header shows the file name and its folder.
- **The bar** at the top of the panel: for Markdown, a two-way switch **Formatado / Cru**
  (rendered / raw); "Abrir no editor" for local files; "×" to close. Theme colors only.
- **Formatado**: the Markdown rendered as in Better Files' preview (headings, lists, tables,
  code blocks with a copy button, local images). Selecting text shows a small
  "Comentar seleção" chip near the pointer.
- **Cru**: numbered lines in the terminal font with syntax colors, scrolling both ways.
  A line with a comment is tinted, and its comment card sits under it.
- **The comment box**: a textarea under the commented line (or a strip under the view when
  the panel is narrower than 600 px), with Adicionar (Salvar when editing) and Cancelar.
- **The footer**: "Enviar N comentários" with the count across every file the panel showed,
  and "Descartar" for this panel's comments. A strip "N comentários de antes · Descartar"
  shows above the file when it has drafts from before this panel.
- **The send window** (a dialog): "Para" with the tab's agents and their status dots, plus
  "+ Novo <agent> nesta tab" for each installed agent; an optional instruction field; the
  exact message, read-only; Cancelar / Enviar.
- **The integration window** (palette → "File review: integrar com o Files"): a dialog,
  480×280, with one sentence on Better Files' state and the buttons that apply.

## How it behaves

- Cmd+click (Ctrl+click on Linux and Windows) on a file path: the tab's panel opens or
  switches to that file, and the keyboard stays in the terminal. `path:42` and `#L5-L12`
  scroll to the line and mark it. Folders, images, PDFs, archives, media, Office files,
  missing paths and binaries (a NUL byte in the first 8 KB) pass to the next handler.
- Two clicks within 1.5 s in a tab with no panel open one panel, with the second file.
- The panel re-reads the file every 2 s; a changed file shows its new version and the
  comments move with their quoted text.
- A click on a line in Cru opens the comment box there; a click on another line while the
  box is open widens it to a range; a click on the same line closes it. In Formatado, select
  text and click the chip. Enter adds, Shift+Enter is a newline, Esc cancels. Comments are drafts per file,
  kept in shared state; a typed comment not yet added becomes a draft when the panel
  switches file or closes. Drafts untouched for 14 days are deleted when a panel opens.
- "Enviar N comentários" → the send window → Enviar: the message goes with `hc send` to the
  chosen agent, and the drafts it carried are removed once that succeeds. If the agent's
  prompt holds typed text, `hc send` waits; after 2 s the window says so. "Novo … nesta tab"
  splits the agent at the right of the terminal the file was opened from (its folder), waits
  up to 90 s for it to be idle, then sends.
- Agent status dots in "Para": working, blocked, done, idle, in the theme's status colors.
- Integration window: Integrar / Remover / Integrar de novo / Atualizar / Fechar, depending
  on the state (not installed, clean, integrated, partial, another version, unknown version).

## Built from

- One mod, `mods/file-review`, `place: "none"`, `focusable: true`, with
  `link_handlers: [{"kind": "file", "pattern": "."}]` and four palette entries.
- `link.js` (`handleLink`): resolves the path (`lib/route.js`), tests it with `test -f` and a
  NUL sniff via `exec` on the terminal's machine, then `open.js`.
- `open.js`: keeps `shared("file-review.panels")` (`{ [tab]: { file, line, origin, files, seq } }`)
  and runs `pane.split {direction: "right", pane, mod: "file-review", props: {tab}}` then
  `pane.focus` back to the terminal.
- `main.js` picks the view from `props()`: `{tab}` → the panel (`ui/panel.js`), `{dialog}` →
  the send window (`ui/dialog.js`, opened with `openOverlay`), an overlay with no tab → the
  integration window (`ui/setup.js`, opened with `mod.open`).
- Drafts in `shared("file-review.drafts")`. The panel reads files with `readTextFile` (and
  `{on}` for other machines), renders with `TextView.markdown` (selectable,
  `highlight_range`) and a virtual list of lines.
- Sending: `agents()`, `panes()`, `knownAgents()`, `hc(["send", ...])`.
- Better Files integration: `lib/integrate.js` (pure plan), `integrate-io.js` (Herdr's
  `fs/promises`, `exec("herdr-app", ["check", ...])`), `bridge.js` (copied into Better Files).
- Programs: `sh` (`test -f`, the NUL sniff, image copies), `curl` and `cksum` for remote
  images, `hc`, `herdr-app`.
- Code adapted from Better Files 1.7.0 and Reviewer 0.6.0 (see NOTICE).

## Watch out

- A mod can't import another mod's code ("resolves outside the application directory"), so
  the Better Files integration copies file-review's opener into Better Files' folder.
- `setShared` cuts object keys at `\u0000`: file keys are stored as values, never as keys.
- A `cx.spawn` started from `render` never lands; use `cx.timer.after(1, …)`.
- A closed overlay's tasks stop at once; only synchronous work in `close()` runs.
- Selection ranges are UTF-16 offsets into the Markdown source, end exclusive.
- Event positions and sizes are window pixels: divide by `settings().zoom`.
- Herdr adds link handlers only to the layout shown when the mod first appears.
- `pane.split` has no `folder`: split at the right of the origin terminal so a new agent
  inherits its folder.
- Image copies use `sh`, `curl` and `cksum` (macOS and Linux).
- The interface text is Portuguese.

## Done when

- `npm test` in `mods/file-review` passes and `herdr-app check` passes.
- Cmd+click on `docs/x.md:12` opens the panel at the right of the terminal, scrolled to line
  12 and marked, with the keyboard still in the terminal.
- A comment in Formatado (selection) and one in Cru (a line range) appear in both modes and
  in the send window's message with the right line numbers and quotes.
- Enviar delivers the message to the tab's agent and clears those drafts.
- "+ Novo Claude Code nesta tab" starts the agent between the terminal and the panel and
  delivers the message.
- With Better Files: Integrar makes a click in Files open the panel; Remover brings the old
  behavior back and keeps other edits to Better Files.
