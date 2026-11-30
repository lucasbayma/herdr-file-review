// Which agents a panel's comments can go to, and which one by default. Pure.
//
// Only agents with a pane of their own in the panel's tab count: a sub-agent (hc run --parent)
// has none (it is in terminals() only), and an agent of another tab is someone else's work.
// A pane is the agent's when its terminal is the agent's address, compared whole: a remote
// agent "vm/t2" is not the pane of a terminal "t2" (spike S5).

// agents: agents(). panes: panes(). tab: the panel's tab id. -> AgentInfo[], in agents() order.
export function tabAgents(agents, panes, tab) {
  const own = new Set((panes ?? []).filter((p) => p.tab === tab && p.terminal).map((p) => p.terminal));
  return (agents ?? []).filter((a) => a.tab === tab && own.has(a.address));
}

// The one picked (pick: an address), else the one in the pane the file was opened from (origin:
// PanelState.origin), else the focused one, else an idle one, else the first. null for none.
export function defaultTarget(list, { pick = null, origin = null } = {}) {
  if (!list?.length) return null;
  return (
    (pick && list.find((a) => a.address === pick)) ||
    (origin && list.find((a) => a.pane === origin)) ||
    list.find((a) => a.focused) ||
    list.find((a) => a.status === "idle") ||
    list[0]
  );
}
