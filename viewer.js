/* SPDX-License-Identifier: AGPL-3.0-or-later */
/* A closer look at one item, drawn over the grid: the space bar opens and
   closes it, the arrows go from item to item and through the pages of a PDF.
   grid.js creates it the first time it is needed, with the grid as its only
   argument: it uses the grid's elements, texts, list of items and preview
   engine (thumbnails.js). While it is open, it keeps the keyboard. */
var LibraryViewer = class {
  // Nothing is added to the window until the viewer is first shown.
  constructor(grid) {
    this.grid = grid;
    this.open = false;
    // Counts the draws: an answer that comes for an earlier draw is dropped.
    this.token = 0;
  }

  // Create the elements, once: a stage for the image or the text, and a bar
  // with the title, a line of details and the keys. They go over the grid,
  // inside its root element.
  build() {
    let grid = this.grid;
    this.root = grid.el("div", { id: "ziv-viewer", tabindex: "-1", role: "dialog", "aria-modal": "true",
      "aria-label": grid.t("viewerLabel"), hidden: "" });
    this.stage = grid.el("div", { class: "ziv-viewer-stage" });
    this.title = grid.el("div", { class: "ziv-viewer-title" });
    this.meta = grid.el("div", { class: "ziv-viewer-meta" });
    let bar = grid.el("div", { class: "ziv-viewer-bar" });
    bar.append(this.title, this.meta, grid.el("div", { class: "ziv-viewer-hint" }, grid.t("viewerHint")));
    this.root.append(this.stage, bar);
    grid.root.append(this.root);
    this.onKey = event => this.keydown(event);
    // A click beside the image closes; a click on it does nothing.
    this.onClick = event => {
      if (!event.target.closest?.("img, .ziv-viewer-text, .ziv-viewer-bar")) this.close();
    };
    this.root.addEventListener("keydown", this.onKey);
    this.root.addEventListener("click", this.onClick);
  }

  // Open on an item. Returns the promise of draw().
  show(item) {
    if (!this.root) this.build();
    this.open = true;
    this.root.hidden = false;
    this.item = item;
    this.page = null;
    this.pages = null;
    this.root.focus({ preventScroll: true });
    return this.draw();
  }

  // Write the title and the line under it: creator, year, the page of a PDF,
  // where an online cover comes from, and the place of the item in the grid.
  describe() {
    let grid = this.grid, item = this.item;
    let index = grid.items.findIndex(candidate => candidate.id === item.id);
    let creator = item.getField?.("firstCreator") || "";
    let year = (item.getField?.("date") || "").match(/\d{4}/)?.[0] || "";
    this.title.textContent = item.getDisplayTitle?.() || item.getField?.("title") || grid.t("untitled");
    this.meta.textContent = [creator, year,
      this.pages > 1 ? grid.t("pageCurrentOf", this.page || 1, this.pages) : "",
      this.online ? grid.t("viewerOnline") : "",
      index >= 0 ? grid.t("viewerPosition", index + 1, grid.items.length) : ""].filter(Boolean).join(" · ");
  }

  // Show the current item: the text of a note, or the item's preview drawn again
  // at the size of the stage, or what the item is and why it has no preview.
  // A draw started later takes over: the engine abandons the earlier request.
  async draw() {
    let grid = this.grid, item = this.item, token = ++this.token;
    this.online = false;
    this.describe();
    if (item.isNote?.()) {
      let text = "";
      try { text = LibraryGridModel.noteText(item.getNote(), 20000); } catch (_) {}
      this.stage.replaceChildren(grid.el("div", { class: "ziv-viewer-text" }, text || grid.t("reasonEmptyNote")));
      return;
    }
    // Meanwhile, the image the card already shows, enlarged.
    let held = grid.previewImages.get(item.id);
    if (held && !this.stage.querySelector("img[data-large]")) {
      this.stage.replaceChildren(grid.el("img", { src: held.src, alt: "", class: "ziv-viewer-pending", draggable: "false" }));
    }
    else if (!held) this.stage.replaceChildren(grid.el("div", { class: "ziv-viewer-none" }, grid.t("loading")));
    // The longest side of the stage in pixels of the screen, from 800 to 2400.
    let scale = Number(grid.window.devicePixelRatio) || 1;
    let size = Math.max(800, Math.min(2400, Math.round(Math.max(this.stage.clientWidth, this.stage.clientHeight) * scale)));
    let result = null;
    try { result = await grid.engine.large(item, { page: this.page, size }); }
    catch (error) { Zotero.debug("ZotGrid closer look: " + error.message); }
    // Another item or page was asked for meanwhile, or the viewer was closed.
    if (token !== this.token || !this.open) return;
    if (result?.src) {
      let image = grid.el("img", { src: result.src, alt: "", width: result.width, height: result.height,
        "data-large": "true", draggable: "false" });
      try { await image.decode(); } catch (_) {}
      if (token !== this.token || !this.open) return;
      this.page = result.page || 1;
      this.pages = result.pages || null;
      // A picture that comes from no attachment is a cover from Open Library.
      this.online = !result.attachmentID;
      this.stage.replaceChildren(image);
    }
    else {
      // Say what the item is and why there is nothing to show, as its card does.
      let status = result?.failure ? { ...result, reason: result.failure } : grid.engine.status?.(item.id) || {};
      let kind = "";
      if (status.attachmentID || status.mime) {
        let file = LibraryGridModel.fileKind(status);
        kind = grid.t(file.key, file.value);
      }
      let none = grid.el("div", { class: "ziv-viewer-none" });
      none.append(grid.el("strong", {}, kind || grid.t("noPreview")),
        grid.el("span", {}, kind ? grid.t(LibraryGridModel.reasonKey(status)) : ""));
      this.stage.replaceChildren(none);
    }
    this.describe();
  }

  // The next or the previous item of the grid, which follows underneath.
  step(direction) {
    let grid = this.grid;
    let index = grid.items.findIndex(candidate => candidate.id === this.item.id);
    let next = Math.max(0, Math.min(grid.items.length - 1, index + direction));
    if (index < 0 || next === index) return;
    this.item = grid.items[next];
    this.page = null;
    this.pages = null;
    this.stage.replaceChildren();
    grid.goTo(next);
    this.draw();
  }

  // Another page of the same PDF, kept within the document. Nothing happens for
  // a single page, or while the number of pages is not known.
  turn(page) {
    if (!(this.pages > 1)) return;
    page = Math.max(1, Math.min(this.pages, page));
    if (page === (this.page || 1)) return;
    this.page = page;
    this.draw();
  }

  // A key pressed while the viewer is open: called by its own listener, and by
  // the grid when the key reached the grid instead. The keys that mean something
  // here are consumed, and so are Tab and plain characters, which the grid
  // underneath would otherwise act on.
  keydown(event) {
    // Shortcuts of the application keep working.
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    let key = event.key, current = this.page || 1;
    if (key === "Escape" || key === " ") this.close();
    else if (key === "ArrowRight") this.step(1);
    else if (key === "ArrowLeft") this.step(-1);
    else if (key === "ArrowDown" || key === "PageDown") this.turn(current + 1);
    else if (key === "ArrowUp" || key === "PageUp") this.turn(current - 1);
    else if (key === "Home") this.turn(1);
    else if (key === "End") this.turn(this.pages || 1);
    else if (key === "Enter") {
      let item = this.item;
      this.close();
      this.grid.open(item, event);
    }
    else if (key === "Tab" || key.length === 1) { /* Nothing behind the viewer reacts. */ }
    else return;
    event.preventDefault();
    event.stopPropagation();
  }

  // Hide the viewer, drop what it shows, and give the keyboard back to the
  // selected card.
  close() {
    if (!this.open) return;
    this.open = false;
    this.token++;
    this.root.hidden = true;
    this.stage.replaceChildren();
    let grid = this.grid;
    if (grid.dead) return;
    let card = grid.cards.get(grid.focusID);
    if (card) card.focus({ preventScroll: true });
    else grid.viewport.focus({ preventScroll: true });
  }

  // Remove the viewer for good, when the grid is destroyed.
  destroy() {
    this.open = false;
    this.token++;
    this.root?.removeEventListener("keydown", this.onKey);
    this.root?.removeEventListener("click", this.onClick);
    this.root?.remove();
    this.root = null;
  }
};
// For the tests, which load this file in Node.
if (typeof module !== "undefined") module.exports = LibraryViewer;
