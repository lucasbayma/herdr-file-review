import { test } from "node:test";
import assert from "node:assert/strict";
import { defaultTarget, tabAgents } from "../lib/target.js";

const ag = (address, pane, tab, extra = {}) => ({ address, pane, tab, status: "idle", focused: false, ...extra });
test("só agentes com pane próprio na tab", () => {
  const agents = [ag("t1", "p1", "T"), ag("t2", "p2", "T"), ag("t3", "p3", "U"), ag("t4", "p1", "T")];
  const panes = [{ pane: "p1", tab: "T", terminal: "t1" }, { pane: "p2", tab: "T", terminal: "t2" }, { pane: "p3", tab: "U", terminal: "t3" }];
  assert.deepEqual(tabAgents(agents, panes, "T").map((a) => a.address), ["t1", "t2"]);
});
test("defaultTarget: pick, origem, focado, ocioso, primeiro", () => {
  const list = [ag("t1", "p1", "T", { status: "working" }), ag("t2", "p2", "T", { status: "idle" }), ag("t3", "p3", "T", { focused: true, status: "working" })];
  assert.equal(defaultTarget(list, { pick: "t1", origin: "p2" }).address, "t1");
  assert.equal(defaultTarget(list, { pick: null, origin: "p2" }).address, "t2");
  assert.equal(defaultTarget(list, { pick: null, origin: "p9" }).address, "t3");
  assert.equal(defaultTarget(list.slice(0, 2), { pick: null, origin: null }).address, "t2");
  assert.equal(defaultTarget([], {}), null);
});

// S5: a sub-agent (hc run --parent) is only in terminals(), with `parent`; agents() and panes()
// never list it. Should one ever show up in agents() on its parent's pane, it still doesn't count.
test("sub-agente fica fora (S5)", () => {
  const panes = [{ pane: "pd83", tab: "T", terminal: "t2w" }, { pane: "pc90", tab: "T", terminal: "t2v" }];
  assert.deepEqual(tabAgents([ag("t2w", "pd83", "T", { app: "claude-code" })], panes, "T").map((a) => a.address), ["t2w"]);
  const sub = ag("t2z", "pd83", "T", { app: "claude-code" });
  assert.deepEqual(tabAgents([ag("t2w", "pd83", "T"), sub], panes, "T").map((a) => a.address), ["t2w"]);
});
test("endereço qualificado só casa com o terminal inteiro (S5)", () => {
  const T = "vm/tb1";
  const remote = ag("vm/t2", "vm/p1", T);
  assert.deepEqual(tabAgents([remote], [{ pane: "vm/p1", tab: T, terminal: "vm/t2" }], T).map((a) => a.address), ["vm/t2"]);
  assert.deepEqual(tabAgents([remote], [{ pane: "vm/p1", tab: T, terminal: "t2" }], T), []);
  assert.deepEqual(tabAgents([ag("t2", "p1", "T")], [{ pane: "p1", tab: "T", terminal: "vm/t2" }], "T"), []);
});
test("defaultTarget ignora um pick que não está na lista", () => {
  const list = [ag("t1", "p1", "T", { status: "working" }), ag("t2", "p2", "T")];
  assert.equal(defaultTarget(list, { pick: "t9", origin: null }).address, "t2");
});
