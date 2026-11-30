# file-review

Mod do Herdr.app (0.1.18) que abre um arquivo num painel à direita do terminal, na mesma
tab. É para ler o que o agente escreveu sem sair do Herdr. (Comentários e envio ao agente
vêm nas próximas versões.)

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
