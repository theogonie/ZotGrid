/* SPDX-License-Identifier: AGPL-3.0-or-later */
/* The ZotGrid page of Zotero's settings. Loaded with strings.js and model.js
   into the pane's own scope, before the page itself is inserted.
   The page is prefs.xhtml. Its checkboxes that carry a preference attribute are
   handled by Zotero; this file writes the texts in Zotero's language, handles
   the controls that are not a plain preference, and asks the grid of the library
   in front of the main window (grid.js, reached as window.ZoteroIconView) for
   the size of the cache and to empty it. */
var ZotGridPane = {
  // The plugin's preferences, as Zotero.Prefs names them.
  branch: "libraryIconView.",

  // Fill in the page. root is the <vbox id="ziv-prefs"> of prefs.xhtml, which
  // Zotero has just inserted into its settings window.
  init(root) {
    this.root = root;
    this.t = LibraryIconStrings.for(Zotero.locale);
    let accel = Zotero.isMac ? "⇧⌘" : "Ctrl+Shift";
    // Every text of the page comes from strings.js. XUL checkboxes and buttons
    // take theirs as a label attribute, the other elements as their content.
    for (let node of root.querySelectorAll("[data-ziv-text]")) {
      let text = this.t(node.getAttribute("data-ziv-text"));
      if (node.localName === "checkbox" || node.localName === "button") node.setAttribute("label", text);
      else node.textContent = text;
    }
    // The label of the shortcut names the keys held with the letter, which are
    // not the same on a Mac.
    root.querySelector("#ziv-prefs-shortcut-label").textContent = this.t("prefShortcut", accel);
    // Four boxes for one setting: the kinds of information written under a card.
    let boxes = [...root.querySelectorAll("[data-ziv-field]")];
    let show = () => {
      let fields = LibraryGridModel.parseFields(Zotero.Prefs.get(this.branch + "captionFields"));
      for (let box of boxes) box.checked = fields.includes(box.getAttribute("data-ziv-field"));
    };
    show();
    for (let box of boxes) {
      box.addEventListener("command", () => {
        let chosen = boxes.filter(candidate => candidate.checked).map(candidate => candidate.getAttribute("data-ziv-field"));
        Zotero.Prefs.set(this.branch + "captionFields", LibraryGridModel.parseFields(chosen.join(",")).join(","));
      });
    }
    // The options menu of the grid writes the same setting: the boxes follow it
    // while the settings are open, and stop when their window closes. Zotero
    // ties the other boxes of the page to their preference itself.
    // When its settings window closes, Zotero sends each page an unload event,
    // then destroys the scope this script runs in. The page's own event is the
    // one to wait for: a listener on the window would run after the scope is
    // gone, fail ("can't access dead object") and leave the observer behind.
    let observer = Zotero.Prefs.registerObserver?.(this.branch + "captionFields", show);
    if (observer) {
      root.addEventListener("unload", () => Zotero.Prefs.unregisterObserver(observer), { once: true });
    }
    // One letter, written in capitals; nothing means no shortcut.
    let shortcut = root.querySelector("#ziv-prefs-shortcut");
    shortcut.value = String(Zotero.Prefs.get(this.branch + "shortcutKey") || "").trim().toUpperCase().slice(0, 1);
    shortcut.addEventListener("input", () => {
      shortcut.value = shortcut.value.trim().toUpperCase().slice(0, 1);
      Zotero.Prefs.set(this.branch + "shortcutKey", shortcut.value);
    });
    // The button that empties the cache, and beside it what the cache holds.
    let empty = root.querySelector("#ziv-prefs-empty");
    empty.addEventListener("command", () => this.empty(empty));
    this.usage();
  },

  // The grid of the main window, to which the cache belongs, or null when
  // there is none (no window open, or a grid that could not be built).
  grid() {
    return Zotero.getMainWindow()?.ZoteroIconView || null;
  },

  // Write beside the button how many previews are on disk and the room they
  // take, previews and downloaded covers together. Left empty without a grid.
  async usage() {
    let label = this.root.querySelector("#ziv-prefs-usage"), grid = this.grid();
    if (!grid) { label.setAttribute("value", ""); return; }
    try {
      let previews = await grid.engine.diskUsage();
      let covers = grid.covers ? await grid.covers.usage() : { covers: 0, bytes: 0 };
      let megabytes = (previews.bytes + covers.bytes) / 1048576;
      let size = this.t("megabytes", megabytes.toLocaleString(Zotero.locale, { maximumFractionDigits: megabytes < 10 ? 1 : 0 }));
      label.setAttribute("value", this.t("prefCacheUsage", previews.previews, size));
    }
    catch (error) { Zotero.logError(error); }
  },

  // Remove every preview and every cover from the disk, then have the grid
  // forget what it holds in memory and ask again for what it shows. The button
  // is disabled meanwhile.
  async empty(button) {
    let grid = this.grid();
    if (!grid) return;
    button.disabled = true;
    try {
      await grid.engine.emptyDisk();
      await grid.covers?.empty();
      // This reaches into the grid's own state (grid.js): which items were found
      // without a preview, and the images it keeps loaded.
      grid.missing.clear();
      grid.previewable.clear();
      for (let id of [...grid.previewImages.keys()]) grid.forgetPreview(id);
      grid.refresh(true);
    }
    catch (error) { Zotero.logError(error); }
    button.disabled = false;
    await this.usage();
  }
};

// The page is inserted after this script runs: Zotero then sends it a load event.
// That event does not bubble, hence a capturing listener on the document. This
// is how Zotero's settings window loads the page of a plugin today; if it stops
// sending the event, the page stays without its texts.
document.addEventListener("load", event => {
  if (event.target?.id === "ziv-prefs") ZotGridPane.init(event.target);
}, true);
