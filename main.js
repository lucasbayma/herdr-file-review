// file-review: the panel that shows a file at the right of the terminal (ui/panel.js). Opened
// with props {tab} by open.js. With props {dialog}, the copy is the send dialog instead.
import { View, div } from "gpui-kit";
import { props } from "herdr";
import { Panel } from "./ui/panel.js";

// Placeholder for the send dialog (ui/dialog.js), which comes later.
class Dialog {
  init() {}
  render() {
    return div();
  }
}

export default class FileReview extends View {
  init(_props, cx) {
    this.view = props()?.dialog ? new Dialog() : new Panel();
    this.view.init(cx);
  }

  render(cx) {
    return this.view.render(cx);
  }

  async close(cx) {
    await this.view.close?.(cx);
  }
}
