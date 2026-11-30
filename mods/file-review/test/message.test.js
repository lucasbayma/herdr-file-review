import { test } from "node:test";
import assert from "node:assert/strict";
import { askTitle, buildMessage, byteLength, messageTitle, withNote } from "../lib/message.js";

const f = { path: "/abs/docs/spec.md", on: null };
test("mensagem completa", () => {
  const items = [
    { file: f, comment: { id: "1", from: 13, to: 15, quote: "O job roda a cada 5 min\ne grava em\n...", text: "troca para 1 min" } },
    { file: f, comment: { id: "2", whole: true, text: "o tom está formal demais" } },
  ];
  assert.equal(buildMessage({ note: "aplique e me mostre o diff", items }),
`Comentários sobre arquivos (file-review). Linhas 1-based do arquivo como está no disco.

aplique e me mostre o diff

## /abs/docs/spec.md
### Linhas 13–15
> O job roda a cada 5 min
> e grava em
> ...
troca para 1 min

### Arquivo inteiro
o tom está formal demais`);
});
test("linha única, remoto, trecho mudado, sem nota, sem texto", () => {
  const items = [{ file: { path: "/h/a.rs", on: "vm" }, comment: { id: "1", from: 7, to: 7, quote: "let x = 1;", text: "", stale: true } }];
  assert.equal(buildMessage({ note: "", items }),
`Comentários sobre arquivos (file-review). Linhas 1-based do arquivo como está no disco.

## /h/a.rs (em vm)
### Linha 7 (o trecho mudou; trecho original citado)
> let x = 1;`);
});
test("messageTitle", () => {
  const one = { file: f, comment: { id: "1", whole: true, text: "x" } };
  assert.equal(messageTitle([one]), "1 comentário · spec.md");
  assert.equal(messageTitle([one, one]), "2 comentários · spec.md");
  assert.equal(messageTitle([one, { file: { path: "/b.md", on: null }, comment: one.comment }]), "2 comentários · 2 arquivos");
});

test("dois arquivos na ordem dos itens; linha vazia citada vira >", () => {
  const b = { path: "/b.md", on: null };
  const items = [
    { file: b, comment: { id: "1", from: 1, to: 3, quote: "a\n\nc", text: "x" } },
    { file: f, comment: { id: "2", from: 2, to: 2, quote: "y", text: "z" } },
  ];
  assert.equal(buildMessage({ note: "  ", items }),
`Comentários sobre arquivos (file-review). Linhas 1-based do arquivo como está no disco.

## /b.md
### Linhas 1–3
> a
>
> c
x

## /abs/docs/spec.md
### Linha 2
> y
z`);
});
test("o mesmo caminho em máquinas diferentes são dois arquivos", () => {
  const items = [
    { file: { path: "/a.md", on: null }, comment: { id: "1", whole: true, text: "x" } },
    { file: { path: "/a.md", on: "vm" }, comment: { id: "2", whole: true, text: "y" } },
  ];
  assert.match(buildMessage({ note: "", items }), /## \/a\.md\n### Arquivo inteiro\nx\n\n## \/a\.md \(em vm\)\n### Arquivo inteiro\ny$/);
  assert.equal(messageTitle(items), "2 comentários · 2 arquivos");
});
test("withNote põe a instrução onde o buildMessage poria", () => {
  const items = [{ file: f, comment: { id: "1", from: 3, to: 3, quote: "q", text: "t" } }];
  const bare = buildMessage({ note: "", items });
  assert.equal(withNote(bare, " aplique \n"), buildMessage({ note: "aplique", items }));
  assert.equal(withNote(bare, "   "), bare);
});
test("askTitle", () => {
  assert.equal(askTitle(f, 7, 7), "Perguntar agora · spec.md:7");
  assert.equal(askTitle(f, 7, 9), "Perguntar agora · spec.md:7–9");
});
test("byteLength conta bytes UTF-8", () => {
  assert.equal(byteLength("abc"), 3);
  assert.equal(byteLength("ção"), 5);
  assert.equal(byteLength("🎯"), 4);
});
