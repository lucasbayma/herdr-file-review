import { test } from "node:test";
import assert from "node:assert/strict";
import { chipSpot } from "../lib/chip.js";

// Revisão final (#1): o soltar do mouse e o tamanho da caixa vêm em px da janela; o chip é posto em
// px do script (divididos pelo zoom), logo abaixo do ponteiro, sem sair da caixa.
test("chipSpot divide pelo zoom", () => {
  assert.deepEqual(chipSpot({ x: 240, y: 120 }, { width: 720, height: 600 }, 1.2), { left: 180, top: 110 });
  assert.deepEqual(chipSpot({ x: 240, y: 120 }, { width: 720, height: 600 }, 1), { left: 220, top: 130 });
});
test("chipSpot não sai pelo fundo nem pela direita", () => {
  // Caixa de 500 px de altura (600 / 1.2): uma seleção no fim fica com o chip dentro, a 30 px do fundo.
  assert.deepEqual(chipSpot({ x: 240, y: 590 }, { width: 720, height: 600 }, 1.2), { left: 180, top: 470 });
  assert.equal(chipSpot({ x: 715, y: 120 }, { width: 720, height: 600 }, 1.2).left, 450);
});
test("chipSpot numa caixa pequena ou desconhecida", () => {
  assert.deepEqual(chipSpot({ x: 0, y: 0 }, { width: 100, height: 20 }, 1), { left: 8, top: 0 });
  assert.deepEqual(chipSpot({ x: 100, y: 3000 }, { width: 0, height: 0 }, 1), { left: 80, top: 3010 });
  assert.deepEqual(chipSpot({ x: 120, y: 120 }, undefined, undefined), { left: 100, top: 130 });
  assert.deepEqual(chipSpot({ x: 120, y: 120 }, { width: 720, height: 600 }, 0), { left: 100, top: 130 });
});
