/* SPDX-License-Identifier: AGPL-3.0-or-later */
/* The ZotGrid page of Zotero's settings. Loaded with strings.js and model.js
   into the pane's own scope, before the page itself is inserted. */
var ZotGridPane = {
  branch: "libraryIconView.",

  init(root) {
    this.root = root;
    this.t = LibraryIconStrings.for(Zotero.locale);
    let accel = Zotero.isMac ? "⇧⌘" : "Ctrl+Shift";
    for (let node of root.querySelectorAll("[data-ziv-text]")) {
      let text = this.t(node.getAttribute("data-ziv-text"));
      if (node.localName === "checkbox" || node.localName === "button") node.setAttribute("label", text);
      else node.textContent = text;
    }
    root.querySelector("#ziv-prefs-shortcut-label").textContent = this.t("prefShortcut", accel);
    // Four boxes for one setting: the kinds of information written under a card.
    let boxes = [...root.querySelectorAll("[data-ziv-field]")];
    let fields = LibraryGridModel.parseFields(Zotero.Prefs.get(this.branch + "captionFields"));
    for (let box of boxes) {
      box.checked = fields.includes(box.getAttribute("data-ziv-field"));
      box.addEventListener("command", () => {
        let chosen = boxes.filter(candidate => candidate.checked).map(candidate => candidate.getAttribute("data-ziv-field"));
        Zotero.Prefs.set(this.branch + "captionFields", LibraryGridModel.parseFields(chosen.join(",")).join(","));
      });
    }
    // One letter, written in capitals; nothing means no shortcut.
    let shortcut = root.querySelector("#ziv-prefs-shortcut");
    shortcut.value = String(Zotero.Prefs.get(this.branch + "shortcutKey") || "").trim().toUpperCase().slice(0, 1);
    shortcut.addEventListener("input", () => {
      shortcut.value = shortcut.value.trim().toUpperCase().slice(0, 1);
      Zotero.Prefs.set(this.branch + "shortcutKey", shortcut.value);
    });
    let empty = root.querySelector("#ziv-prefs-empty");
    empty.addEventListener("command", () => this.empty(empty));
    this.usage();
  },

  grid() {
    return Zotero.getMainWindow()?.ZoteroIconView || null;
  },

  // Previews and downloaded covers together.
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

  async empty(button) {
    let grid = this.grid();
    if (!grid) return;
    button.disabled = true;
    try {
      await grid.engine.emptyDisk();
      await grid.covers?.empty();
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
document.addEventListener("load", event => {
  if (event.target?.id === "ziv-prefs") ZotGridPane.init(event.target);
}, true);
