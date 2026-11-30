# file-review

[Português](README.pt-BR.md)

![File review](preview.png)

A [Herdr Desktop](https://herdr.dev) mod (0.1.18) that opens a file in a panel at the right
of the terminal, in the same tab. Read what your agent wrote, comment on lines, and send the
comments to the tab's agent without leaving Herdr.

> The interface is in Portuguese for now ("Comentar seleção", "Enviar", "Formatado", "Cru").

## Use

- **Cmd+click a file path** in a terminal (Ctrl+click on Linux and Windows) to open it in
  the tab's panel. If the tab has no panel yet, it opens at the right of the clicked
  terminal and the keyboard stays in the terminal. If it has one, that panel switches file.
- A link with a line (`docs/spec.md:42`, `src/x.rs#L5-L12`) scrolls to it and marks it.
- Folders, images, PDFs, archives, media and Office files pass through and open as before.
  So do paths that aren't files, and binaries with other extensions: a NUL byte in the
  first 8 KB sends the click to the usual opener.
- In a terminal on another machine, the path is resolved from that terminal's folder and
  read on that machine.
- The panel re-reads the file every 2 s and shows the new version when the agent changes it.
- The panel's bar has "Abrir no editor" (local files: the first editor found) and "×" to close.

## Comment and send

1. Open a file: Cmd+click a path, or click it in **Files** (see below).
2. Markdown files switch between **Formatado** (rendered) and **Cru** (raw lines). Click a
   line in Cru, or select text in Formatado and click "Comentar seleção", to open the comment
   box. Comments stay as drafts, per file, until they are sent or discarded; the footer
   counts them across every file the panel showed.
3. "Enviar N comentários" in the footer opens the send window: pick the tab's agent (or
   start a new one in the tab), add an instruction, and send. Right-click a line → "Perguntar
   agora" sends just those lines, without the drafts.

Drafts are never lost silently:

- A comment typed but not added becomes a draft when the panel switches file or closes.
- A file with drafts from before this panel (a closed tab, a restart) shows a "N comentários
  de antes · Descartar" strip; its Descartar removes only those old comments, of that file.
- Drafts of a file that wasn't opened or commented on for **14 days** are deleted when a
  panel opens.
- A send removes only the drafts it carried, once `hc send` succeeds; if it fails, they all
  stay. When the agent's prompt holds typed text, `hc send` waits for it to be sent or
  cleared, and the window says so.

## Commands

In the palette, and bindable in `keys.json`:

- `file-review.send`: opens the send window with the drafts; with the window open, sends.
- `file-review.toggle`: switches Formatado/Cru (Markdown only).
- `file-review.close`: closes the panel; with the send window open, closes only the window.
- "File review: integrar com o Files": the Better Files integration window (below).

## Files clicks open in the panel (optional, with Better Files)

Out of the box, only Cmd+click opens the panel. With [Better Files](https://github.com/munza/herdr-mods)
installed, file-review can take over its clicks: open the palette, pick **"File review:
integrar com o Files"**, and click **Integrar**.

Once integrated, a click or double-click in the tree, Enter on a row, Enter in the filter and
the menu's "Open" open the file in this panel, in the shown tab, beside its focused terminal
(or its first terminal). Images, PDFs, archives, media, Office files and any failure open as
before; this check goes by extension, so a binary with another extension opens in the panel,
which then says it can't show it. "Open in new tab" doesn't change.

What the integration does, since a mod can't import another mod's code:

- creates `mods/better-files/file-review/` with a copy of file-review's opener;
- changes 6 spots in 5 Better Files files (`main.js` and `views/tree.js`, `keys.js`,
  `filter.js`, `context-menu.js`), each line marked `// file-review`;
- keeps the originals in `mods/better-files/.file-review-backup/<date-time>/`;
- runs `herdr-app check` on Better Files and undoes everything if it fails.

**Remover**, in the same window, undoes only the marked lines and deletes `file-review/`;
your other edits to Better Files stay. Updating Better Files wipes the integration, wholly or
in part: open the window again and click **Integrar** (or **Integrar de novo**). If a new Better Files
version changes the lines the integration touches, the window names the file and writes
nothing.

## Install

Copy `mods/file-review/` from this repository to `~/.config/herdr-app/mods/file-review`.
The first time Herdr sees the mod's `link_handlers`, it adds `file-review` to the
`link_handlers` of the personal layout shown at that moment. For other layouts, add
`"file-review"` by hand to the `link_handlers` at the layout's root. Its order relative to
mods that handle URLs doesn't matter.

Then, if you use Better Files, run the integration above.

## Development

- In `mods/file-review`, `npm test` runs the tests with `node --test`; no dependencies.
- Run `herdr-app check ~/.config/herdr-app/mods/file-review` after every change.
- Pure logic lives in `lib/` and imports neither `"herdr"` nor `gpui-*`.
- Parts of the code are copied from Better Files 1.7.0 and Reviewer 0.6.0; each copied file
  says where it came from and what changed. Credits and licenses are in [NOTICE](NOTICE).

## License

Apache 2.0 ([LICENSE](LICENSE)). Credits in [NOTICE](NOTICE).
