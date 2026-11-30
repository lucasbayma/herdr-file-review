// file-review: the panel that shows a file at the right of the terminal (ui/panel.js). Opened
// with props {tab} by open.js. With props {dialog}, the copy is the send dialog (ui/dialog.js),
// opened by the panel. Opened by mod.open (an overlay with no tab), it is the window that
// integrates file-review into Better Files (ui/setup.js).
import { View } from "gpui-kit";
import { props } from "herdr";
import { Dialog } from "./ui/dialog.js";
import { Panel } from "./ui/panel.js";
import { Setup } from "./ui/setup.js";

export default class FileReview extends View {
  init(_props, cx) {
    const p = props();
    this.view = p?.dialog ? new Dialog() : p?.overlay && !p?.tab ? new Setup() : new Panel();
    this.view.init(cx);
  }

  render(cx) {
    return this.view.render(cx);
  }

  async close(cx) {
    await this.view.close?.(cx);
  }
}
