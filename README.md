# file-review

Mod do Herdr.app (0.1.18) que abre um arquivo num painel à direita do terminal, na mesma
tab. É para ler o que o agente escreveu, comentar linhas e mandar os comentários ao agente
da tab, sem sair do Herdr.

## Uso

- **Cmd+clique num caminho de arquivo** num terminal abre o arquivo no painel da tab. Se a
  tab ainda não tem painel, ele abre à direita do terminal clicado, e o foco continua no
  terminal. Se já tem, o mesmo painel troca de arquivo.
- Um link com linha (`docs/spec.md:42`, `src/x.rs#L5-L12`) abre rolado até ela, com a linha
  destacada.
- Pastas, imagens, PDFs, arquivos compactados, mídia e documentos do Office passam adiante
  e abrem como antes (`"pass"`). O mesmo vale para caminhos que não são um arquivo.
- Num terminal remoto (por exemplo, `vm`), o caminho é resolvido a partir da
  pasta do terminal e lido naquela máquina.
- O painel relê o arquivo a cada 2 s e mostra a versão nova quando o agente muda o arquivo.
- A barra do painel tem "Abrir no editor" (só para arquivo local: o primeiro editor que o
  Files achou, como no `better-files`) e "×" para fechar.
- O cabeçalho do pane mostra o nome do arquivo e a pasta relativa à raiz do repositório
  (com o cabeçalho `better-changes`, como no layout `estro`).

## Comentar e enviar

1. Abra um arquivo: Cmd+clique num caminho no terminal, ou um clique no **Files** (abaixo).
2. Em `.md` a barra alterna **Formatado** e **Cru**. Clique numa linha (no Cru) ou num trecho
   (no Formatado) para abrir a caixa de comentário. Os comentários ficam como rascunho, por
   arquivo, até serem enviados ou descartados; o rodapé conta os de todos os arquivos que o
   painel mostrou.
3. "Enviar N comentários" no rodapé abre a janela de envio: escolha o agente da tab (ou
   inicie um novo na tab), ajuste a instrução e envie. Clique direito numa linha (ou numa
   linha de bloco de código) → "Perguntar agora" manda só aquelas linhas, sem rascunhos.

## Comandos

Aparecem na paleta e podem ser ligados a teclas no `keys.json`.

- `file-review.send`: abre a janela de envio com os rascunhos. Com a janela aberta, envia.
- `file-review.toggle`: alterna Formatado/Cru no painel (só em Markdown).
- `file-review.close`: fecha o painel do arquivo. Com a janela de envio aberta, fecha só a
  janela (e espera, se um envio estiver em andamento).

## Files abre no painel

Um clique no **Files** (`better-files`), o Enter numa linha da árvore e o Enter no filtro
abrem o arquivo neste painel, na tab ativa, no terminal em foco (ou no primeiro terminal da
tab). Imagens, PDFs, binários e Office, e qualquer falha, abrem como antes, na tab do
`better-files`. O menu "Open in new tab" e os links dentro de um visualizador não mudam.

Isso é um desvio de poucas linhas no `better-files` (`actions/open.js`, `views/tree.js`,
`views/keys.js`, `views/filter.js`): uma cópia embutida da lógica de `open.js` /
`lib/panels.js`, porque um mod não pode importar o código de outro. Atualizar o
`better-files` apaga o desvio. Como reaplicar: `~/.config/herdr-app/AGENTS.local.md`, seção
"Files abre no file-review (2026-11-29)".

## Instalação

O mod mora em `~/.config/herdr-app/mods/file-review`. Na primeira vez que o Herdr vê as
`link_handlers` do `mod.json`, ele põe `file-review` no `link_handlers` do layout pessoal
mostrado. Em outro layout, acrescente `"file-review"` à mão no `link_handlers` da raiz do
layout. A ordem com `web`/`web-reader` não importa: eles só tratam URLs.

## Desenvolvimento

- `npm test` roda os testes de `lib/` com `node --test`, sem dependências.
- `herdr-app check ~/.config/herdr-app/mods/file-review` depois de cada mudança.
- Lógica pura fica em `lib/`, sem importar `"herdr"` nem `gpui-*`.
- `syntax.js`, `lib/model.js`, `ui/raw.js` e partes de `ui/panel.js` são cópias do
  `better-files` 1.7.0, com um cabeçalho dizendo de onde vieram e o que mudou.
