// Five Better Files sources for the integration tests, made up: only the anchor lines are
// theirs, the rest is filler.
export const fixture = (eol = "\n") => {
  const files = {
    "main.js": [
      "// main",
      'import { viewerMethods } from "./views/viewer.js";',
      'import { contextMenuMethods } from "./views/context-menu.js";',
      "",
      "class X {}",
      "Object.assign(",
      "  X.prototype,",
      "  contextMenuMethods,",
      ");",
      "export default X;",
      "",
    ],
    "views/tree.js": [
      "export const treeMethods = {",
      "  clickFile(relative, event, cx) {",
      "    const file = this.fileOf(relative);",
      "    if (event?.click_count === 2) this.keepFile(file, cx);",
      "    else this.openFile(file, cx);",
      "  },",
      "};",
      "",
    ],
    "views/keys.js": [
      "export const keyMethods = {",
      "  activateRow(row, cx) {",
      "    if (!row.dir) this.openFile(this.fileOf(row.relative), cx);",
      "    else this.toggleFolder(row.relative, cx);",
      "  },",
      "};",
      "",
    ],
    "views/filter.js": [
      "export const filterMethods = {",
      "  openFirstMatch(cx) {",
      "    const hit = this.hits()[0];",
      "    if (hit) this.openFile(this.fileOf(hit.path), cx);",
      "  },",
      "};",
      "",
    ],
    "views/context-menu.js": [
      "export const contextMenuMethods = {",
      "  menuItems(file) {",
      "    return [",
      '        { id: "open", label: "Open", run: (cx) => this.openFile(file, cx) },',
      '        { id: "open-tab", label: "Open in new tab", run: (cx) => this.openInNewTab(file, cx) },',
      "    ];",
      "  },",
      "};",
      "",
    ],
  };
  return Object.fromEntries(Object.entries(files).map(([k, v]) => [k, v.join(eol)]));
};
