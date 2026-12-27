var LibraryIconView = class {
  constructor(window, rootURI, version = "0") {
    this.window = window;
    this.doc = window.document;
    this.rootURI = rootURI;
    this.version = version;
    this.items = [];
    this.cards = new Map();
    this.detachedCards = new Map();
    // Cards are virtualized independently of their image requests. Keeping the
    // same <img> avoids starting a new file load every time a card is recreated.
    this.previewImages = new Map();
    this.previewLoads = new Map();
    this.previewSourceBytes = 0;
    this.maxPreviewImages = 2000;
    this.maxPreviewSourceBytes = 12 * 1024 * 1024;
    this.lockedPreviewImages = new Map();
    this.lockedPreviewBytes = 0;
    this.maxLockedPreviewBytes = 512 * 1024 * 1024;
    this.previewEpoch = 0;
    this.renderFrame = null;
    this.pendingAnchor = null;
    this.disposers = [];
    this.enabled = Zotero.Prefs.get("libraryIconView.enabled") !== false;
    this.captions = Zotero.Prefs.get("libraryIconView.showTitles") !== false;
    this.size = Math.round(LibraryGridModel.clampSize(Zotero.Prefs.get("libraryIconView.size")));
    // French when Zotero is in French, English otherwise.
    this.strings = LibraryIconStrings.for(Zotero.locale);
    this.cacheLimit = LibraryGridModel.clampCacheLimit(Zotero.Prefs.get("libraryIconView.cacheLimit"));
    // PDF pages chosen as previews, by attachment: {"libraryID/key": page}.
    this.pages = LibraryGridModel.parsePages(Zotero.Prefs.get("libraryIconView.previewPages"));
    // What is written under a card, besides its title.
    this.fields = LibraryGridModel.parseFields(Zotero.Prefs.get("libraryIconView.captionFields"));
    this.lines = LibraryGridModel.captionLineCount(this.fields);
    // Without titles, the previews can fill each row from edge to edge.
    this.wallPref = Zotero.Prefs.get("libraryIconView.wall") === true;
    this.hideMissing = Zotero.Prefs.get("libraryIconView.hideNoPreview") === true;
    // List or grid, remembered for each collection: {"C12": true}.
    this.perCollection = Zotero.Prefs.get("libraryIconView.perCollection") !== false;
    this.modes = LibraryGridModel.parseModes(Zotero.Prefs.get("libraryIconView.viewModes"));
    // The file each item previews when it is not the one Zotero would open.
    this.choices = LibraryGridModel.parseChoices(Zotero.Prefs.get("libraryIconView.previewFiles"));
    // The shape of each preview, so the rows of a wall do not move as images arrive.
    this.ratios = new Map();
    this.ratiosVersion = 0;
    this.itemsVersion = 0;
    // Items found without a preview in this session, and what is known in advance.
    this.missing = new Set();
    this.previewable = new Map();
    this.hidden = 0;
    let webp = false;
    try {
      let canvas = this.doc.createElementNS("http://www.w3.org/1999/xhtml", "canvas");
      canvas.width = canvas.height = 1;
      webp = canvas.toDataURL("image/webp").startsWith("data:image/webp");
    }
    catch (_) {}
    try {
      // Book covers from Open Library, only when asked for in the settings.
      this.covers = typeof LibraryCovers === "function" ? new LibraryCovers({ Zotero, window,
        enabled: () => Zotero.Prefs.get("libraryIconView.onlineCovers") === true,
        onCover: id => this.onCover(id) }) : null;
      // Saved web pages, drawn with their scripts and the network switched off.
      this.pageRenderer = typeof LibrarySnapshots === "function" ? new LibrarySnapshots({ Zotero, window }) : null;
      this.snapshots = Zotero.Prefs.get("libraryIconView.snapshots") !== false ? this.pageRenderer : null;
    }
    catch (error) { Zotero.logError(error); }
    this.onlineCovers = Zotero.Prefs.get("libraryIconView.onlineCovers") === true;
    this.engine = new LibraryThumbnails({ Zotero, window, rootURI, maxDiskEntries: this.cacheLimit,
      pageOf: attachment => this.pages[this.pageKey(attachment)],
      fileOf: item => this.chosenFile(item),
      coverOf: (item, reason) => this.covers?.coverOf(item, reason) || null,
      snapshots: this.snapshots || null,
      // Previews are kept as WebP, in two sizes: the small one serves dense grids.
      diskFormat: webp ? "webp" : "png", smallSize: 320,
      idleTime: () => this.idleTime(),
      onReady: (id, result) => this.noteRatio(id, result) });
  }

  // How long the person has left the keyboard and the mouse alone, in milliseconds.
  idleTime() {
    try {
      return Components.classes["@mozilla.org/widget/useridleservice;1"]
        .getService(Components.interfaces.nsIUserIdleService).idleTime;
    }
    catch (_) { return 0; }
  }

  t(key, ...values) {
    this.strings ||= LibraryIconStrings.for(Zotero.locale);
    return this.strings(key, ...values);
  }

  el(tag, attrs = {}, text) {
    let el = this.doc.createElementNS("http://www.w3.org/1999/xhtml", tag);
    for (let [name, value] of Object.entries(attrs)) el.setAttribute(name, value);
    if (text !== undefined) el.textContent = text;
    return el;
  }

  xul(tag, attrs = {}) {
    let el = this.doc.createXULElement(tag);
    for (let [name, value] of Object.entries(attrs)) el.setAttribute(name, value);
    return el;
  }

  after(delay, callback) {
    return typeof this.window.setTimeout === "function" ? this.window.setTimeout(callback, delay) : null;
  }

  listen(el, event, listener, options) {
    el.addEventListener(event, listener, options);
    this.disposers.push(() => el.removeEventListener(event, listener, options));
  }

  async init() {
    this.pane = this.doc.getElementById("zotero-items-pane");
    this.tree = this.doc.getElementById("zotero-items-tree");
    let toolbar = this.doc.getElementById("zotero-items-toolbar");
    if (!this.pane || !this.tree || !toolbar) throw new Error("Library Icon View: library pane unavailable");
    this.originalPosition = this.pane.style.position;
    this.originalVisibility = this.tree.style.visibility;
    this.originalAria = this.tree.getAttribute("aria-hidden");
    this.pane.style.position = "relative";
    // Gecko retains stylesheet contents across add-on hot upgrades at the same
    // XPI URL. A release-specific URL makes the new toolbar geometry immediate.
    this.style = this.el("link", { rel: "stylesheet", href: this.rootURI + "grid.css?v=" + encodeURIComponent(this.version) });
    this.doc.documentElement.append(this.style);
    this.button = this.el("button", { id: "ziv-toggle", type: "button", "aria-controls": "ziv-root" });
    toolbar.insertBefore(this.button, toolbar.querySelector("spacer"));
    this.listen(this.button, "click", () => this.toggle());
    this.root = this.el("section", { id: "ziv-root", "aria-label": this.t("rootLabel") });
    let header = this.el("div", { class: "ziv-header" });
    this.count = this.el("span", { id: "ziv-count", "aria-live": "polite" });
    // The current sort of Zotero's item list; its menu changes that same sort.
    this.sortButton = this.el("button", { id: "ziv-sort", type: "button", "aria-haspopup": "menu", hidden: "" });
    this.sortLabel = this.el("span", { class: "ziv-sort-label" });
    this.sortArrow = this.el("span", { class: "ziv-sort-arrow" });
    this.sortButton.append(this.sortLabel, this.sortArrow);
    this.listen(this.sortButton, "click", () => this.openSortMenu());
    this.captionButton = this.el("button", { id: "ziv-captions", type: "button" });
    this.captionButton.append(this.icon([["rect", { x: 4, y: 3, width: 12, height: 9, rx: 1.5 }],
      ["path", { d: "M4 15h12M4 17.5h7" }]]));
    this.listen(this.captionButton, "click", () => this.setCaptions(!this.captions));
    let zoom = this.el("label", { class: "ziv-zoom" });
    zoom.title = this.t("zoomTitle");
    let slider = this.slider = this.el("input", { type: "range", min: LibraryGridModel.minSize,
      max: LibraryGridModel.maxSize, value: this.size, "aria-label": this.t("sizeLabel") });
    // Small and large four-cell grids flank the slider in place of a text label.
    let cells = (origin, size, step) => [0, step].flatMap(x => [0, step].map(y =>
      ["rect", { x: origin + x, y: origin + y, width: size, height: size, rx: 1 }]));
    zoom.append(this.icon(cells(5, 4, 6), 14), slider, this.icon(cells(3, 6, 8)));
    // Everything else: what is written under a card, the wall, what to leave out.
    this.optionsButton = this.el("button", { id: "ziv-options", type: "button", "aria-haspopup": "menu" });
    this.optionsButton.append(this.icon([["path", { d: "M3 6h8M15 6h2M3 14h2M9 14h8" }],
      ["circle", { cx: 13, cy: 6, r: 2 }], ["circle", { cx: 7, cy: 14, r: 2 }]]));
    this.optionsButton.title = this.t("options");
    this.optionsButton.setAttribute("aria-label", this.t("options"));
    this.listen(this.optionsButton, "click", () => this.openOptionsMenu());
    header.append(this.count, this.sortButton, this.captionButton, this.optionsButton, zoom);
    this.listen(slider, "input", () => this.setSize(Number(slider.value)));
    this.listen(slider, "change", () => this.persistSize());
    this.viewport = this.el("div", { id: "ziv-viewport", tabindex: "0", role: "listbox", "aria-label": this.t("itemsLabel"), "aria-multiselectable": "true" });
    this.canvas = this.el("div", { id: "ziv-cards" });
    this.viewport.append(this.canvas);
    this.root.append(header, this.viewport, this.el("div", { class: "ziv-help" }, this.t("help")));
    this.pane.append(this.root);
    this.buildMenus();
    this.listen(this.viewport, "scroll", () => this.scheduleRender(), { passive: true });
    // Not passive: a zoom gesture must cancel Gecko's own handling of the event.
    this.listen(this.viewport, "wheel", event => this.onWheel(event), { passive: false });
    this.listen(this.viewport, "keydown", event => this.keydown(event));
    // A rectangle drawn from the empty space between cards selects what it touches.
    this.listen(this.viewport, "pointerdown", event => this.onPointerDown(event));
    this.listen(this.viewport, "pointermove", event => this.onPointerMove(event));
    this.listen(this.viewport, "pointerup", event => this.onPointerUp(event));
    this.listen(this.viewport, "pointercancel", () => this.endMarquee(false));
    // List or grid from anywhere in the library, with one shortcut.
    this.listen(this.window, "keydown", event => this.onWindowKey(event), true);
    this.listen(this.root, "dragover", event => this.onFileDragOver(event));
    this.listen(this.root, "drop", event => this.onFileDrop(event));
    this.listen(this.root, "dragleave", event => this.onFileDragLeave(event));
    this.resize = new this.window.ResizeObserver(() => this.scheduleRender({ preserveAnchor: true, animate: true }));
    this.resize.observe(this.viewport);
    this.onRefresh = () => { this.syncMode(); this.scheduleRefresh(); };
    this.onSelect = () => this.syncSelection();
    this.bindView();
    this.observerID = Zotero.Notifier.registerObserver({ notify: (event, type, ids) => {
      if (type === "item") {
        // What an item can preview may have changed: ask again.
        this.previewable.clear();
        for (let id of ids || []) {
          this.missing.delete(Number(id));
          let parent = event === "delete" ? null : Zotero.Items.get(id)?.parentItemID;
          if (parent) this.missing.delete(parent);
        }
        // Metadata and last-read changes do not change a PDF's first page.
        // File changes are detected by the renderer's source fingerprint.
        if (event === "delete") for (let id of ids || []) {
          this.engine.invalidate(id);
          this.invalidatePreview(id);
        }
        if (ids?.length && ids.every(id => Zotero.Items.get(id)?.isAnnotation?.())) return;
      }
      this.scheduleRefresh(true);
    } }, ["item", "collection-item", "collection", "search", "itemtree"], "libraryIconView", 100);
    // Refresh listeners cover filters; a lightweight fallback covers sort/expand and view replacement.
    this.interval = this.window.setInterval(() => {
      if (this.enabled && this.root.getClientRects().length) this.pollView();
      else { this.bindView(); this.syncMode(); }
    }, 1200);
    this.cacheLimitObserver = Zotero.Prefs.registerObserver?.("libraryIconView.cacheLimit", () => this.applyCacheLimit());
    // The settings pane writes preferences; the grid follows them at once.
    this.prefObservers = ["captionFields", "wall", "hideNoPreview", "perCollection", "onlineCovers", "prepare",
      "showTitles", "snapshots"]
      .map(name => Zotero.Prefs.registerObserver?.("libraryIconView." + name, () => this.applyPrefs()));
    this.loadRatios();
    this.bindView();
    this.syncMode();
    this.applyMode();
    this.applyCaptions();
    this.refresh();
  }

  // ---- Settings that can change while Zotero runs ----

  applyPrefs() {
    if (this.dead) return;
    let fields = LibraryGridModel.parseFields(Zotero.Prefs.get("libraryIconView.captionFields"));
    let wall = Zotero.Prefs.get("libraryIconView.wall") === true;
    let captions = Zotero.Prefs.get("libraryIconView.showTitles") !== false;
    let hide = Zotero.Prefs.get("libraryIconView.hideNoPreview") === true;
    this.perCollection = Zotero.Prefs.get("libraryIconView.perCollection") !== false;
    let reshape = fields.join() !== this.fields.join() || wall !== this.wallPref || captions !== this.captions;
    if (reshape && this.layout && !this.pendingAnchor) this.pendingAnchor = this.captureAnchor();
    this.fields = fields;
    this.lines = LibraryGridModel.captionLineCount(fields);
    this.wallPref = wall;
    this.captions = captions;
    let refilter = hide !== this.hideMissing;
    this.hideMissing = hide;
    // Saved pages and online covers change what an item can show: ask everything again.
    let pages = Zotero.Prefs.get("libraryIconView.snapshots") !== false ? this.pageRenderer || null : null;
    let online = Zotero.Prefs.get("libraryIconView.onlineCovers") === true;
    if (pages !== this.snapshots || online !== !!this.onlineCovers) {
      this.snapshots = pages;
      this.onlineCovers = online;
      this.engine.snapshots = pages;
      this.engine.clear?.();
      this.missing.clear();
      this.previewEpoch++;
      this.renderSignature = null;
      refilter = true;
    }
    if (this.root) this.applyCaptions();
    if (reshape) {
      this.previewEpoch++;
      this.renderSignature = null;
      this.scheduleRender({ animate: true });
    }
    this.previewable.clear();
    if (refilter) this.refresh(true);
    else this.startPreparing();
  }

  setFields(fields) {
    Zotero.Prefs.set("libraryIconView.captionFields", fields.join(","));
    this.applyPrefs();
  }

  setWall(value) {
    Zotero.Prefs.set("libraryIconView.wall", !!value);
    // A wall has no room for titles.
    if (value && this.captions) Zotero.Prefs.set("libraryIconView.showTitles", false);
    this.applyPrefs();
  }

  setHideMissing(value) {
    Zotero.Prefs.set("libraryIconView.hideNoPreview", !!value);
    this.applyPrefs();
  }

  isWall() {
    return !this.captions && this.wallPref;
  }

  // ---- The shape of each preview ----

  ratiosPath() {
    let folder = this.engine?._diskDirectory;
    return folder && typeof PathUtils !== "undefined" ? PathUtils.join(folder, "shapes.json") : null;
  }

  async loadRatios() {
    let path = this.ratiosPath();
    if (!path || typeof IOUtils === "undefined") return;
    try {
      let stored = await IOUtils.readJSON(path);
      if (this.dead || !stored || typeof stored !== "object") return;
      for (let [id, ratio] of Object.entries(stored)) {
        if (Number(id) > 0 && Number(ratio) > 0 && !this.ratios.has(Number(id))) this.ratios.set(Number(id), Number(ratio));
      }
      this.ratiosVersion++;
      if (this.isWall()) this.scheduleRender({ preserveAnchor: true });
    }
    catch (_) { /* Nothing kept yet. */ }
  }

  saveRatios() {
    this.window.clearTimeout(this.ratiosTimer);
    this.ratiosTimer = null;
    let path = this.ratiosPath();
    if (!this.ratiosDirty || !path || typeof IOUtils === "undefined") return;
    this.ratiosDirty = false;
    // The most recent 50,000 shapes are plenty, and keep the file small.
    let entries = [...this.ratios].slice(-50000);
    IOUtils.makeDirectory(PathUtils.parent(path), { ignoreExisting: true, createAncestors: true })
      .then(() => IOUtils.writeJSON(path, Object.fromEntries(entries), { tmpPath: path + ".tmp" }))
      .catch(error => Zotero.debug("ZotGrid shapes: " + error.message));
  }

  noteRatio(id, result) {
    let ratio = Number(result?.width) / Number(result?.height);
    if (!(ratio > 0) || !Number.isFinite(ratio)) return;
    ratio = Math.round(ratio * 1000) / 1000;
    if (Math.abs((this.ratios.get(id) || 0) - ratio) < 0.011) return;
    this.ratios.delete(id);
    this.ratios.set(id, ratio);
    this.ratiosVersion++;
    this.ratiosDirty = true;
    if (!this.ratiosTimer) this.ratiosTimer = this.after(5000, () => this.saveRatios());
    // Several images arrive together: one new arrangement for all of them.
    if (this.isWall() && !this.dead && !this.reflowTimer) {
      this.reflowTimer = this.after(120, () => {
        this.reflowTimer = null;
        this.scheduleRender({ preserveAnchor: true });
      });
    }
  }

  // ---- Which size of preview the cards ask for ----

  updateTier() {
    if (typeof this.engine.setTier !== "function") return;
    let scale = Number(this.window.devicePixelRatio) || 1;
    let side = this.isWall() ? this.size * 1.25 : this.captions ? this.size + 19 : this.size;
    // The small copy is 320 pixels at most: fine while no card shows more than that.
    let tier = side * scale <= 352 ? "small" : "large";
    if (tier === this.engine.tier) return;
    this.engine.setTier(tier);
    this.previewEpoch++;
    this.renderSignature = null;
    this.scheduleRender();
  }

  // ---- Previews made ahead, while nobody is at the keyboard ----

  startPreparing() {
    if (typeof this.engine.prepare !== "function") return;
    if (this.dead || !this.enabled || Zotero.Prefs.get("libraryIconView.prepare") === false) {
      this.engine.stopPreparing?.();
      return;
    }
    // No more than the cache keeps, or the first ones made would be the first removed.
    this.engine.prepare(this.items.slice(0, this.cacheLimit), progress => { this.prepared = progress; });
  }

  // ---- List or grid, for each collection ----

  modeKey(view = this.view) {
    return this.collectionRows(view).map(row => row.id).join("+");
  }

  // A collection seen before comes back in the view it was left in; a new one keeps the current view.
  syncMode() {
    if (this.dead || !this.perCollection || !this.root) return;
    let key = this.modeKey();
    if (!key || key === this.currentModeKey) return;
    this.currentModeKey = key;
    if (key in this.modes && this.modes[key] !== this.enabled) this.setEnabled(this.modes[key], false);
  }

  setEnabled(value, remember = true) {
    value = !!value;
    if (value === this.enabled) return;
    this.enabled = value;
    if (!value) {
      this.endMarquee(false);
      this.viewer?.close();
      this.clearFileDrop();
      this.engine.clearQueue();
      if (this.renderFrame !== null) this.window.cancelAnimationFrame(this.renderFrame);
      this.renderFrame = null;
      this.pendingAnchor = null;
    }
    if (remember) {
      Zotero.Prefs.set("libraryIconView.enabled", value);
      let key = this.perCollection ? this.modeKey() : "";
      if (key) {
        this.currentModeKey = key;
        this.modes = LibraryGridModel.withEntry(this.modes, key, value);
        Zotero.Prefs.set("libraryIconView.viewModes", JSON.stringify(this.modes));
      }
    }
    this.applyMode();
    if (value) this.refresh(true);
  }

  // The preference can change while Zotero runs; a smaller limit prunes the cache.
  applyCacheLimit() {
    this.cacheLimit = LibraryGridModel.clampCacheLimit(Zotero.Prefs.get("libraryIconView.cacheLimit"));
    this.engine.setDiskLimit?.(this.cacheLimit);
  }

  buildMenus() {
    this.itemMenu = this.doc.getElementById("zotero-itemmenu");
    if (!this.itemMenu || typeof this.doc.createXULElement !== "function") return;
    this.sortMenu = this.xul("menupopup", { id: "ziv-sort-menu" });
    this.itemMenu.parentNode.append(this.sortMenu);
    this.listen(this.sortMenu, "command", event => this.onSortCommand(event));
    // Zotero addresses its own entries by position, so ours come after all of them.
    this.pageSeparator = this.xul("menuseparator", { id: "ziv-page-separator", hidden: "true" });
    this.pageMenu = this.xul("menu", { id: "ziv-page-menu", label: this.t("pageMenu"), hidden: "true" });
    this.pagePopup = this.xul("menupopup");
    this.pageMenu.append(this.pagePopup);
    // Which file an item previews, when it has several.
    this.fileMenu = this.xul("menu", { id: "ziv-file-menu", label: this.t("fileMenu"), hidden: "true" });
    this.filePopup = this.xul("menupopup");
    this.fileMenu.append(this.filePopup);
    this.itemMenu.append(this.pageSeparator, this.pageMenu, this.fileMenu);
    this.listen(this.itemMenu, "popupshowing", event => {
      if (event.target === this.itemMenu) { this.updatePageMenu(); this.updateFileMenu(); }
    });
    this.listen(this.pagePopup, "command", event => this.onPageCommand(event));
    this.listen(this.filePopup, "command", event => this.onFileCommand(event));
    this.optionsMenu = this.xul("menupopup", { id: "ziv-options-menu" });
    this.itemMenu.parentNode.append(this.optionsMenu);
    this.listen(this.optionsMenu, "command", event => this.onOptionsCommand(event));
  }

  // ---- The options button ----

  openOptionsMenu() {
    if (!this.optionsMenu) return;
    let entry = (label, attrs = {}) => this.xul("menuitem", { label, ...attrs });
    let check = (label, attrs, checked, disabled = false) => entry(label, { type: "checkbox", ...attrs,
      ...(checked ? { checked: "true" } : {}), ...(disabled ? { disabled: "true" } : {}) });
    this.optionsMenu.replaceChildren(
      entry(this.t("underCard"), { disabled: "true" }),
      ...LibraryGridModel.captionFields.map(field => check(this.t("field" + field[0].toUpperCase() + field.slice(1)),
        { "data-ziv-field": field }, this.fields.includes(field), !this.captions)),
      this.xul("menuseparator"),
      check(this.t("wall"), { "data-ziv-option": "wall" }, this.isWall()),
      check(this.t("hideMissing"), { "data-ziv-option": "hide" }, this.hideMissing),
      this.xul("menuseparator"),
      entry(this.t("settings"), { "data-ziv-option": "settings" }));
    this.optionsMenu.openPopup(this.optionsButton, "after_end", 0, 2, false, false);
  }

  onOptionsCommand(event) {
    let field = event.target.getAttribute?.("data-ziv-field");
    let option = event.target.getAttribute?.("data-ziv-option");
    if (field) this.setFields(LibraryGridModel.withField(this.fields, field, !this.fields.includes(field)));
    else if (option === "wall") this.setWall(!this.isWall());
    else if (option === "hide") this.setHideMissing(!this.hideMissing);
    else if (option === "settings") this.openSettings();
  }

  openSettings() {
    try { Zotero.Utilities.Internal.openPreferences(LibraryIconView.paneID || "zotero-prefpane-general"); }
    catch (error) { Zotero.logError(error); }
  }

  // ---- The file an item previews, in Zotero's item menu ----

  updateFileMenu() {
    this.fileTarget = null;
    if (!this.fileMenu) return;
    let selected = this.enabled && !this.dead && this.root?.getClientRects().length
      ? this.view?.getSelectedItems?.(true) || [] : [];
    let item = selected.length === 1 ? Zotero.Items.get(selected[0]) : null;
    let shown = !!item?.isRegularItem?.();
    this.fileMenu.hidden = !shown;
    if (shown) this.pageSeparator.hidden = false;
    if (!shown) return;
    let files = [];
    try { files = (item.getAttachments?.() || []).map(id => Zotero.Items.get(id)).filter(file => this.supportsFile(file)); }
    catch (_) {}
    let chosen = this.chosenFile(item);
    this.fileTarget = { item, files };
    let radio = (label, value, checked) => this.xul("menuitem", { type: "radio", name: "ziv-file", label,
      "data-ziv-file": value, ...(checked ? { checked: "true" } : {}) });
    let editable = true;
    try { editable = item.isEditable?.() !== false; } catch (_) {}
    this.filePopup.replaceChildren(
      radio(this.t("fileAutomatic"), "auto", !chosen),
      ...files.map(file => radio(this.fileLabel(file), String(file.id), chosen?.id === file.id)),
      this.xul("menuseparator"),
      this.xul("menuitem", { label: this.t("fileAddCover"), "data-ziv-file": "add", ...(editable ? {} : { disabled: "true" }) }));
  }

  // Zotero names most files "PDF" or "Image": the file's own name tells them apart.
  fileLabel(file) {
    let title = String(file.getField?.("title") || "").trim(), name = String(file.attachmentFilename || "").trim();
    return title && name && title !== name ? `${title} — ${name}` : title || name || this.t("untitled");
  }

  onFileCommand(event) {
    let target = this.fileTarget, value = event.target.getAttribute?.("data-ziv-file");
    if (!target || !value) return;
    if (value === "add") this.addCoverImage(target.item);
    else if (value === "auto") this.setPreviewFile(target.item, null);
    else {
      let file = target.files.find(candidate => String(candidate.id) === value);
      if (file) this.setPreviewFile(target.item, file);
    }
  }

  // An image of one's own as the cover of an item: it becomes one of its files.
  async addCoverImage(item, path = null) {
    try {
      path ||= await this.pickImage();
      if (!path || this.dead) return null;
      let attachment = await Zotero.Attachments.importFromFile({ file: path, parentItemID: item.id,
        title: this.t("coverTitle") });
      if (attachment && !this.dead) this.setPreviewFile(item, attachment);
      return attachment;
    }
    catch (error) {
      Zotero.logError(error);
      return null;
    }
  }

  async pickImage() {
    let { FilePicker } = ChromeUtils.importESModule("chrome://zotero/content/modules/filePicker.mjs");
    let picker = new FilePicker();
    picker.init(this.window, this.t("coverPick"), picker.modeOpen);
    picker.appendFilters(picker.filterImages);
    return await picker.show() === picker.returnOK ? picker.file : null;
  }

  // The sort belongs to Zotero's item list: it is read from there and changed there.
  sortState() {
    let view = this.view;
    if (!view || typeof view.getSortField !== "function" || typeof view._getColumns !== "function") return null;
    try {
      return { columns: view._getColumns(), field: view.getSortField(),
        direction: view.getSortDirection?.() < 0 ? -1 : 1,
        sortable: view.isSortable !== false && typeof view.tree?._columns?.toggleSort === "function" };
    }
    catch (_) { return null; }
  }

  // The column's name as the list shows it: a key of Zotero's strings, or plain text.
  columnLabel(column) {
    let label = String(column?.label || column?.dataKey || "");
    try {
      if ((Zotero.Intl?.strings && label in Zotero.Intl.strings)
        || /^[^\s]+\w\.\w[^\s]+$/.test(label) || /^\w+(-\w+){2,}$/.test(label)) {
        return Zotero.getString(label) || label;
      }
    }
    catch (_) {}
    return label;
  }

  updateSort() {
    if (!this.sortButton) return;
    let state = this.sortState();
    let signature = state ? [state.field, state.direction, state.sortable].join(":") : "";
    if (signature === this.sortSignature) return;
    this.sortSignature = signature;
    this.sortButton.hidden = !state;
    if (!state) return;
    let name = this.columnLabel(state.columns.find(column => column.dataKey === state.field));
    let label = state.sortable ? this.t(state.direction < 0 ? "sortDescending" : "sortAscending", name)
      : this.t("sortFixed");
    this.sortLabel.textContent = name;
    this.sortButton.disabled = !state.sortable;
    this.sortButton.setAttribute("aria-label", label);
    this.sortButton.title = label;
    this.sortArrow.replaceChildren(this.icon([["path", { d: state.direction < 0
      ? "M10 4v12M5.5 11.5 10 16l4.5-4.5" : "M10 16V4M5.5 8.5 10 4l4.5 4.5" }]], 12));
  }

  openSortMenu() {
    let state = this.sortState();
    if (!state?.sortable || !this.sortMenu) return;
    let fields = LibraryGridModel.sortFields(state.columns, state.field).map(key => this.xul("menuitem", {
      type: "radio", name: "ziv-sort-field", "data-ziv-field": key,
      label: this.columnLabel(state.columns.find(column => column.dataKey === key)),
      ...(key === state.field ? { checked: "true" } : {}) }));
    let direction = value => this.xul("menuitem", { type: "radio", name: "ziv-sort-direction",
      "data-ziv-direction": value, label: this.t(value < 0 ? "descending" : "ascending"),
      ...(value === state.direction ? { checked: "true" } : {}) });
    this.sortMenu.replaceChildren(...fields, this.xul("menuseparator"), direction(1), direction(-1));
    this.sortMenu.openPopup(this.sortButton, "after_start", 0, 2, false, false);
  }

  onSortCommand(event) {
    let state = this.sortState();
    if (!state?.sortable) return;
    let field = event.target.getAttribute?.("data-ziv-field");
    let direction = Number(event.target.getAttribute?.("data-ziv-direction"));
    // Another field starts in its usual direction: newest first for dates.
    if (field) {
      this.setSort(field, field === state.field ? state.direction
        : state.columns.find(column => column.dataKey === field)?.sortReverse ? -1 : 1);
    }
    else if (direction) this.setSort(state.field, direction);
  }

  async setSort(field, direction) {
    let view = this.view, state = this.sortState();
    direction = direction < 0 ? -1 : 1;
    if (!state?.sortable || this.sorting) return false;
    if (state.field === field && state.direction === direction) return true;
    this.sorting = true;
    try {
      // Zotero keeps a sort direction only for a column that has stored settings,
      // which a new profile lacks. Record both columns first, as its own column
      // menu does, so the list, its saved state and the grid stay in agreement.
      if (typeof view._getColumnPrefs === "function" && typeof view._storeColumnPrefs === "function") {
        let prefs = view._getColumnPrefs(), changed = false;
        for (let key of new Set([state.field, field])) {
          if (!prefs[key]) { prefs[key] = {}; changed = true; }
        }
        if (!prefs[state.field].sortDirection) { prefs[state.field].sortDirection = state.direction; changed = true; }
        if (changed) view._storeColumnPrefs(prefs);
      }
      let index = view._getColumns().findIndex(column => column.dataKey === field && !column.disabled);
      let table = view.tree._columns;
      let column = index < 0 ? null : table.getAsArray?.()[index];
      if (column?.dataKey !== field) return false;
      // The list's own toggle reverses a sorted column: start it from the other direction.
      column.sortDirection = -direction;
      await table.toggleSort(index);
    }
    catch (error) {
      Zotero.logError(error);
      return false;
    }
    finally { this.sorting = false; }
    if (!this.dead && this.view === view) this.refresh();
    return true;
  }

  pageKey(attachment) {
    return attachment?.libraryID && attachment.key ? `${attachment.libraryID}/${attachment.key}` : "";
  }

  // Offered in Zotero's item menu for one selected card whose preview is a PDF page.
  updatePageMenu() {
    this.pageTarget = null;
    let selected = this.enabled && !this.dead && this.root?.getClientRects().length
      ? this.view?.getSelectedItems?.(true) || [] : [];
    let status = selected.length === 1 ? this.engine.status?.(selected[0]) : null;
    let shown = !!status && !status.reason && status.mime === "application/pdf" && !!status.attachmentID;
    this.pageSeparator.hidden = this.pageMenu.hidden = !shown;
    if (!shown) return;
    let page = LibraryGridModel.clampPage(status.page), pages = status.pages || null;
    this.pageTarget = { attachmentID: status.attachmentID, page, pages };
    let entry = (action, label, disabled) => this.xul("menuitem", { label: this.t(label),
      "data-ziv-page": action, ...(disabled ? { disabled: "true" } : {}) });
    this.pagePopup.replaceChildren(
      this.xul("menuitem", { disabled: "true",
        label: pages ? this.t("pageCurrentOf", page, pages) : this.t("pageCurrent", page) }),
      this.xul("menuseparator"),
      entry("next", "pageNext", pages !== null && page >= pages),
      entry("previous", "pagePrevious", page <= 1),
      entry("choose", "pageChoose", pages === 1),
      this.xul("menuseparator"),
      entry("first", "pageFirst", page <= 1));
  }

  onPageCommand(event) {
    let target = this.pageTarget, action = event.target.getAttribute?.("data-ziv-page");
    if (!target || !action) return;
    let page = { next: target.page + 1, previous: target.page - 1, first: 1 }[action];
    if (action === "choose") page = this.promptPage(target.page, target.pages);
    if (page === null || page === undefined) return;
    this.setPreviewPage(target.attachmentID, page, target.pages);
  }

  // Zotero's own modal prompt. Null when cancelled or when the text is not a page number.
  promptPage(page, pages) {
    let input = { value: String(page) };
    let text = pages ? this.t("pagePromptOf", pages) : this.t("pagePrompt");
    if (!Services.prompt.prompt(this.window, this.t("pagePromptTitle"), text, input, null, {})) return null;
    let value = Number(String(input.value).trim());
    return Number.isInteger(value) && value >= 1 ? value : null;
  }

  setPreviewPage(attachmentID, page, pages) {
    let key = this.pageKey(Zotero.Items.get(attachmentID));
    page = LibraryGridModel.clampPage(page, pages);
    if (!key || (this.pages[key] || 1) === page) return false;
    this.pages = LibraryGridModel.withPage(this.pages, key, page);
    Zotero.Prefs.set("libraryIconView.previewPages", JSON.stringify(this.pages));
    // Every card showing this file asks again and keeps its image until the new page is ready.
    this.refresh(true);
    return true;
  }

  // A chosen page past the end of the file was drawn as its last page: remember that one.
  syncPage(status) {
    if (!status || status.reason || status.mime !== "application/pdf" || !(status.page >= 1)) return;
    let key = this.pageKey(Zotero.Items.get(status.attachmentID));
    if (!key || (this.pages[key] || 1) <= status.page) return;
    this.pages = LibraryGridModel.withPage(this.pages, key, status.page);
    Zotero.Prefs.set("libraryIconView.previewPages", JSON.stringify(this.pages));
  }

  icon(shapes, size = 18) {
    let ns = "http://www.w3.org/2000/svg";
    let svg = this.doc.createElementNS(ns, "svg");
    for (let [name, value] of Object.entries({ viewBox: "0 0 20 20", width: size, height: size,
      "aria-hidden": "true", focusable: "false", fill: "none", stroke: "currentColor",
      "stroke-width": 1.4, "stroke-linecap": "round", "stroke-linejoin": "round" })) svg.setAttribute(name, value);
    for (let [tag, attrs] of shapes) {
      let shape = this.doc.createElementNS(ns, tag);
      for (let [name, value] of Object.entries(attrs)) shape.setAttribute(name, value);
      svg.append(shape);
    }
    return svg;
  }

  bindView() {
    let candidate = this.window.ZoteroPane?.itemsView;
    let view = candidate?.onRefresh && candidate?.onSelect && typeof candidate.getSortedItems === "function"
      ? candidate : null;
    if (view === this.view) return;
    this.view?.onRefresh?.removeListener(this.onRefresh);
    this.view?.onSelect?.removeListener(this.onSelect);
    this.view = view;
    view?.onRefresh?.addListener(this.onRefresh);
    view?.onSelect?.addListener(this.onSelect);
  }

  collectionRows(view = this.view) {
    if (!view) return [];
    // Zotero 10 removed the singular property. Do not even read it when the
    // plural API exists; Zotero 9 still supplies one collection row.
    if ("collectionTreeRows" in view) {
      let rows = view.collectionTreeRows;
      return Array.isArray(rows) ? rows : [];
    }
    return view.collectionTreeRow ? [view.collectionTreeRow] : [];
  }

  contextKey(view = this.view) {
    return JSON.stringify([view?.viewMode || "",
      this.collectionRows(view).map(row => [row.id, row.ref?.libraryID])]);
  }

  pollView() {
    this.bindView();
    this.updateSort();
    if (!this.view) return;
    let state = [this.view, this.view._rows, this.view._rowMap,
      this.view.rowCount, this.contextKey()];
    if (this.pollState && state.every((value, index) => value === this.pollState[index])) return;
    this.pollState = state;
    this.refresh();
  }

  scheduleRefresh(force = false) {
    if (this.dead) return;
    this.forceRefresh ||= force;
    this.window.clearTimeout(this.refreshTimer);
    this.refreshTimer = this.window.setTimeout(() => {
      this.refresh(this.forceRefresh);
      this.forceRefresh = false;
    }, 100);
  }

  captureAnchor() {
    let anchor = LibraryGridModel.captureAnchor(this.layout, this.viewport.scrollTop, this.items.length);
    if (anchor) anchor.id = this.items[anchor.index]?.id;
    return anchor;
  }

  scheduleRender({ preserveAnchor = false, animate = false } = {}) {
    if (this.dead || !this.enabled) return;
    if (preserveAnchor && !this.pendingAnchor) this.pendingAnchor = this.captureAnchor();
    this.animateNextRender ||= animate;
    if (this.renderFrame !== null) return;
    this.renderFrame = this.window.requestAnimationFrame(() => {
      this.renderFrame = null;
      this.render();
    });
  }

  captureAnchorAt(x, y) {
    let anchor = LibraryGridModel.captureAnchorAt(this.layout, this.viewport.scrollTop, this.items.length, x, y);
    if (anchor) anchor.id = this.items[anchor.index]?.id;
    return anchor;
  }

  setSize(value, anchor = null) {
    let size = Math.round(LibraryGridModel.clampSize(value));
    if (size === this.size) return;
    if (!this.pendingAnchor) this.pendingAnchor = anchor || this.captureAnchor();
    this.size = size;
    // The slider follows wheel and trackpad zoom.
    if (this.slider && Number(this.slider.value) !== size) this.slider.value = size;
    this.sizeDirty = true;
    this.window.clearTimeout(this.sizeTimer);
    this.sizeTimer = this.window.setTimeout(() => this.persistSize(), 150);
    this.scheduleRender({ animate: true });
  }

  persistSize() {
    this.window.clearTimeout(this.sizeTimer);
    if (!this.sizeDirty) return;
    this.sizeDirty = false;
    Zotero.Prefs.set("libraryIconView.size", this.size);
    if (!this.dead) this.updateTier();
  }

  onWheel(event) {
    if (this.dead || !this.enabled || !(event.ctrlKey || event.metaKey)) return;
    // Gecko delivers a macOS trackpad pinch as ctrl+wheel. Cancelling it also
    // keeps a held modifier from scrolling the grid while it zooms.
    event.preventDefault(); event.stopPropagation();
    if (!event.deltaY || !this.layout || !this.items.length) return;
    let now = Number(event.timeStamp) || 0;
    let gesture = this.zoomGesture;
    // One gesture keeps one card's row under the pointer. Re-anchoring on every
    // event would pick a neighbour after each column change and drift through the list.
    if (!gesture || now - gesture.time > 400 || now < gesture.time
      || Math.abs(event.clientX - gesture.x) + Math.abs(event.clientY - gesture.y) > 12
      || !this.cards.has(gesture.anchor.id)) {
      let rect = this.viewport.getBoundingClientRect();
      let anchor = this.captureAnchorAt(event.clientX - rect.left, event.clientY - rect.top);
      if (!anchor) return;
      // Sizes are whole pixels; the exact value accumulates small pinch steps.
      gesture = this.zoomGesture = { anchor, x: event.clientX, y: event.clientY, size: this.size };
    }
    gesture.time = now;
    if (Math.round(gesture.size) !== this.size) gesture.size = this.size;
    gesture.size = LibraryGridModel.clampSize(gesture.size
      * LibraryGridModel.zoomFactor(event.deltaY, event.deltaMode, event.ctrlKey));
    this.setSize(gesture.size, { ...gesture.anchor });
  }

  setCaptions(value) {
    value = !!value;
    if (value === this.captions) return;
    if (!this.pendingAnchor) this.pendingAnchor = this.captureAnchor();
    this.captions = value;
    Zotero.Prefs.set("libraryIconView.showTitles", value);
    this.applyCaptions();
    this.renderSignature = null;
    this.scheduleRender({ animate: true });
  }

  applyCaptions() {
    this.root.setAttribute("data-captions", String(!!this.captions));
    this.root.setAttribute("data-wall", String(this.isWall()));
    this.root.style?.setProperty?.("--ziv-lines", String(this.lines));
    this.updateTier();
    this.captionButton.setAttribute("aria-pressed", String(!!this.captions));
    let label = this.t(this.captions ? "hideTitles" : "showTitles");
    this.captionButton.setAttribute("aria-label", label);
    this.captionButton.title = label;
  }

  toggle() {
    this.setEnabled(!this.enabled);
  }

  applyMode() {
    this.root.hidden = !this.enabled;
    this.tree.style.visibility = this.enabled ? "hidden" : this.originalVisibility;
    if (this.enabled) this.tree.setAttribute("aria-hidden", "true");
    else if (this.originalAria === null) this.tree.removeAttribute("aria-hidden");
    else this.tree.setAttribute("aria-hidden", this.originalAria);
    this.button.setAttribute("aria-pressed", String(this.enabled));
    let label = this.t(this.enabled ? "listView" : "iconView");
    this.button.setAttribute("aria-label", label);
    let shortcut = this.shortcutLabel();
    this.button.title = shortcut ? `${label} (${shortcut})` : label;
    let svg = this.icon(this.enabled ? [["path", { d: "M3 5h1M7 5h10M3 10h1M7 10h10M3 15h1M7 15h10" }]]
      : [[3, 3], [11, 3], [3, 11], [11, 11]].map(([x, y]) => ["rect", { x, y, width: 6, height: 6, rx: 1 }]));
    this.button.replaceChildren(svg);
  }

  refresh(force = false) {
    if (this.dead) return;
    this.bindView();
    this.syncMode();
    if (!this.enabled) return;
    this.updateSort();
    if (!this.view) return;
    let collection = this.contextKey();
    this.pollState = [this.view, this.view._rows, this.view._rowMap, this.view.rowCount, collection];
    let items = LibraryGridModel.topLevel(this.view.getSortedItems().filter(item => item instanceof Zotero.Item));
    let all = items.length;
    if (this.hideMissing) items = items.filter(item => this.hasPreview(item));
    this.hidden = all - items.length;
    let key = collection + ":" + items.map(item => item.id).join(",");
    if (force || key !== this.key) {
      if (key !== this.key) this.engine.clearQueue();
      this.previewEpoch++;
      if (collection !== this.collection) {
        this.viewport.scrollTop = 0;
        this.pendingAnchor = null;
      }
      else if (!this.pendingAnchor) this.pendingAnchor = this.captureAnchor();
      this.collection = collection;
      this.key = key;
      this.items = items;
      this.itemsVersion++;
      this.titles = null;
      // Retain keyed cards and their decoded images across item notifications.
      // Metadata and previews refresh in place rather than flashing placeholders.
      this.renderSignature = null;
      this.count.textContent = this.t("count", items.length)
        + (this.hidden ? " · " + this.t("hiddenCount", this.hidden) : "");
      if (this.viewer?.open && !items.some(item => item.id === this.viewer.item?.id)) this.viewer.close();
      this.render();
      this.startPreparing();
    }
    this.syncSelection();
  }

  render() {
    if (this.dead || !this.enabled || !this.viewport) return;
    if (this.renderFrame !== null) this.window.cancelAnimationFrame(this.renderFrame);
    this.renderFrame = null;
    let width = this.viewport.clientWidth, height = this.viewport.clientHeight;
    // A background Zotero tab can temporarily report zero dimensions. Keep its
    // anchor and cards until the visible viewport has real geometry again.
    if (!width || !height) return;
    let scrollTop = this.viewport.scrollTop;
    let layout = this.computeLayout(width, scrollTop, height);
    // Measuring and animating several hundred small cards costs more than the
    // transition is worth; a dense grid reflows directly.
    let animate = this.animateNextRender && this.cards.size <= 160
      && !this.window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    this.animateNextRender = false;
    let before = animate ? new Map([...this.cards].map(([id, card]) => [id, card.getBoundingClientRect()])) : null;
    if (this.pendingAnchor) {
      let index = this.items.findIndex(item => item.id === this.pendingAnchor.id);
      if (index >= 0) this.pendingAnchor.index = index;
      this.pendingAnchor.index = Math.min(this.pendingAnchor.index, Math.max(0, this.items.length - 1));
      scrollTop = LibraryGridModel.restoreAnchor(this.pendingAnchor, layout, height);
      this.pendingAnchor = null;
    }
    if (this.canvas.style.height !== `${layout.height}px`) this.canvas.style.height = `${layout.height}px`;
    if (Math.abs(this.viewport.scrollTop - scrollTop) > 0.5) this.viewport.scrollTop = scrollTop;
    layout = this.layout = this.computeLayout(width, scrollTop, height);
    let signature = [layout.start, layout.end, layout.columns, layout.cellWidth,
      layout.rowHeight, layout.left, this.items.length, this.previewEpoch, layout.wall ? this.wallShape.key : ""].join(":");
    if (signature === this.renderSignature) return;
    this.renderSignature = signature;
    if (!this.items.length) {
      this.engine.setVisibleItems([]);
      for (let card of this.cards.values()) this.retireCard(card);
      this.cards.clear();
      if (!this.empty) {
        this.empty = this.el("div", { class: "ziv-empty" }, this.t("empty"));
        this.canvas.append(this.empty);
      }
      return;
    }
    this.empty?.remove(); this.empty = null;
    let wanted = new Set(this.items.slice(layout.start, layout.end).map(item => item.id));
    let priorityItems = new Set();
    let places = new Map();
    for (let i = layout.start; i < layout.end; i++) {
      let place = LibraryGridModel.rect(layout, i);
      places.set(i, place);
      if (place.top + place.span > scrollTop && place.top < scrollTop + height) priorityItems.add(this.items[i].id);
    }
    this.engine.setVisibleItems(wanted, { priorityItems });
    for (let [id, card] of this.cards) {
      if (!wanted.has(id)) { this.retireCard(card); this.cards.delete(id); }
    }
    let previewRequests = [];
    for (let i = layout.start; i < layout.end; i++) {
      let item = this.items[i];
      let card = this.cards.get(item.id);
      if (!card) {
        card = this.detachedCards.get(item.id) || this.createCard(item);
        this.detachedCards.delete(item.id);
        this.cards.set(item.id, card);
        this.canvas.append(card);
      }
      if (card._previewEpoch !== this.previewEpoch) this.updateCard(card, item);
      let retained = this.previewImages.get(item.id);
      if (retained) this.touchPreview(item.id, retained);
      if (!card._previewReady && !card._previewPending) previewRequests.push({ card, item, index: i });
      let place = places.get(i);
      let geometry = `${place.x}:${place.y}:${place.width}:${place.height}`;
      if (card._geometry !== geometry) {
        card._motion?.cancel(); card._motion = null;
        card.style.transform = `translate3d(${place.x}px, ${place.y}px, 0)`;
        card.style.width = `${place.width}px`;
        card.style.height = `${place.height}px`;
        card._geometry = geometry;
      }
      card.setAttribute("aria-posinset", i + 1);
      card.setAttribute("aria-setsize", this.items.length);
    }
    // Queue the pages the user can see before the two overscan rows above/below.
    let previewPriority = request => {
      let place = places.get(request.index);
      if (priorityItems.has(request.item.id)) return 0;
      return Math.min(Math.abs(place.top + place.span - scrollTop), Math.abs(place.top - scrollTop - height)) + 1;
    };
    previewRequests.sort((a, b) => previewPriority(a) - previewPriority(b));
    for (let { card, item } of previewRequests) this.loadThumbnail(card, item);
    if (before) {
      // FLIP: measure in two batches and animate only transforms. No repeated
      // layout/paint of every thumbnail during the transition's animation frames.
      let transitions = [];
      for (let [id, card] of this.cards) {
        let old = before.get(id);
        if (!old) continue;
        let next = card.getBoundingClientRect();
        if (!old.width || !next.width || !old.height || !next.height) continue;
        if (Math.abs(old.x - next.x) + Math.abs(old.y - next.y)
          + Math.abs(old.width - next.width) + Math.abs(old.height - next.height) < 0.5) continue;
        transitions.push({ card, old, next });
      }
      for (let { card, old, next } of transitions) {
        let position = card.style.transform;
        card._motion = card.animate([
          { transform: `${position} translate(${old.x - next.x}px, ${old.y - next.y}px) scale(${old.width / next.width}, ${old.height / next.height})` },
          { transform: position }
        ], { duration: 180, easing: "cubic-bezier(.2,.7,.2,1)" });
      }
    }
    this.syncSelection();
    this.paintMarquee();
  }

  // The grid of equal cells, or the wall of rows as wide as the pane.
  computeLayout(width, scrollTop, height) {
    if (!this.isWall()) {
      return LibraryGridModel.layout(this.items.length, width, this.size, scrollTop, height, this.captions, this.lines);
    }
    let key = [width, this.size, this.ratiosVersion, this.itemsVersion].join(":");
    if (this.wallShape?.key !== key) {
      this.wallShape = LibraryGridModel.wallRows(
        this.items.map(item => LibraryGridModel.clampRatio(this.ratios.get(item.id))), width, this.size);
      this.wallShape.key = key;
    }
    return LibraryGridModel.wall(this.wallShape, scrollTop, height);
  }

  // ---- Items without a preview ----

  supportsFile(attachment) {
    if (!attachment || attachment.deleted || attachment.isFileAttachment?.() === false) return false;
    let mime = String(attachment.attachmentContentType || "").toLowerCase();
    return mime === "application/pdf" || mime === "application/epub+zip" || mime.startsWith("image/")
      || (!!this.snapshots && (mime === "text/html" || mime === "application/xhtml+xml"));
  }

  // Known without opening anything: a file of a kind that can be drawn, or a
  // book whose cover may be found. A file that then fails is remembered in `missing`.
  hasPreview(item) {
    if (this.missing.has(item.id)) return false;
    let known = this.previewable.get(item.id);
    if (known !== undefined) return known;
    let value = false;
    try {
      if (item.isAttachment?.()) value = this.supportsFile(item);
      else if (item.isRegularItem?.()) {
        value = this.supportsFile(this.chosenFile(item))
          || (item.getAttachments?.() || []).some(id => this.supportsFile(Zotero.Items.get(id)))
          || this.covers?.state(item) === "have" || this.covers?.state(item) === "pending";
      }
    }
    catch (_) {}
    this.previewable.set(item.id, value);
    return value;
  }

  noteMissing(item, status) {
    // A cover still being looked for is not a verdict.
    if (!status?.reason || this.covers?.state(item) === "pending" || this.missing.has(item.id)) return;
    this.missing.add(item.id);
    if (this.hideMissing) this.scheduleRefresh(true);
  }

  // A cover arrived from Open Library, or will not: ask for the preview again.
  onCover(id) {
    if (this.dead) return;
    this.missing.delete(id);
    this.previewable.delete(id);
    this.engine.invalidate?.(id);
    this.invalidatePreview(id);
    this.previewEpoch++;
    this.renderSignature = null;
    if (this.hideMissing) this.scheduleRefresh(true);
    else this.scheduleRender();
  }

  // ---- The file an item previews ----

  chosenFile(item) {
    let key = this.pageKey(item), chosen = key && this.choices[key];
    if (!chosen) return null;
    try {
      let attachment = Zotero.Items.getByLibraryAndKey(item.libraryID, chosen);
      return attachment && !attachment.deleted && attachment.parentItemID === item.id ? attachment : null;
    }
    catch (_) { return null; }
  }

  setPreviewFile(item, attachment) {
    let key = this.pageKey(item);
    if (!key) return false;
    this.choices = LibraryGridModel.withEntry(this.choices, key, attachment?.key || null);
    Zotero.Prefs.set("libraryIconView.previewFiles", JSON.stringify(this.choices));
    this.missing.delete(item.id);
    this.previewable.delete(item.id);
    this.engine.invalidate?.(item.id);
    this.invalidatePreview(item.id);
    this.refresh(true);
    return true;
  }

  retireCard(card) {
    if (card.contains(this.doc.activeElement)) this.viewport.focus({ preventScroll: true });
    card._motion?.cancel(); card._motion = null;
    card._previewToken = (card._previewToken || 0) + 1;
    card._previewPending = false;
    card.remove();
    this.detachedCards.delete(card._itemID);
    this.detachedCards.set(card._itemID, card);
    // Keep card metadata/listeners bounded; image requests have their own cache.
    while (this.detachedCards.size > 48) this.detachedCards.delete(this.detachedCards.keys().next().value);
  }

  createCard(item) {
    let card = this.el("div", { class: "ziv-card", role: "option", tabindex: "-1", draggable: "true", "data-item-id": item.id });
    // FLIP coordinates require this origin even if Gecko retains an older stylesheet after a hot update.
    card.style.transformOrigin = "top left";
    let preview = this.el("div", { class: "ziv-preview", "aria-hidden": "true" });
    let placeholder = this.el("span", { class: "ziv-placeholder" });
    // Without captions a missing preview shows the item's title instead of its
    // status. The status stays last: loadThumbnail() updates lastChild.
    // A card without a preview says what the item is and why; a note shows its text.
    card._placeholderTitle = this.el("span", { class: "ziv-placeholder-title" });
    card._placeholderKind = this.el("span", { class: "ziv-placeholder-kind" });
    card._placeholderNote = this.el("span", { class: "ziv-placeholder-note" });
    placeholder.append(this.el("span", { class: "ziv-placeholder-icon" }, "▤"), card._placeholderTitle,
      card._placeholderKind, card._placeholderNote, this.el("small", {}, this.t("loading")));
    preview.append(placeholder);
    let caption = this.el("span", { class: "ziv-caption" });
    card._title = this.el("span", { class: "ziv-title" });
    // Up to three lines under the title: author and year, publication, tags.
    card._lines = [0, 1, 2].map(() => this.el("span", { class: "ziv-meta" }));
    card._meta = card._lines[0];
    caption.append(card._title, ...card._lines);
    card.append(preview, caption);
    card.addEventListener("click", event => this.select(item.id, event));
    card.addEventListener("dblclick", event => this.open(item, event));
    card.addEventListener("dragstart", event => this.startDrag(event, item.id));
    card.addEventListener("dragend", () => this.endDrag());
    card.addEventListener("contextmenu", async event => {
      event.preventDefault();
      if (!this.view.getSelectedItems(true).includes(item.id)) await this.select(item.id, {});
      this.window.ZoteroPane.onItemsContextMenuOpen(event);
    });
    card._itemID = item.id;
    card._preview = preview;
    card._placeholder = placeholder;
    this.describeCard(card, item);
    return card;
  }

  describeCard(card, item) {
    let title = item.getDisplayTitle?.() || item.getField?.("title") || this.t("untitled");
    let creator = item.getField?.("firstCreator") || "";
    let year = (item.getField?.("date") || "").match(/\d{4}/)?.[0] || "";
    let meta = [creator, year].filter(Boolean).join(" · ");
    let fields = this.fields;
    let lines = LibraryGridModel.captionLines(fields, { creator, year,
      publication: fields.includes("publication") ? this.publicationOf(item) : "",
      tags: fields.includes("tags") ? this.tagsOf(item) : [] });
    card.setAttribute("aria-label", title);
    // The tooltip is the only caption when titles are hidden: it always names
    // the author and the year, then whatever else is asked for under the card.
    let extra = lines.slice(fields.includes("creator") || fields.includes("year") ? 1 : 0);
    card._tooltip = [title, meta, ...extra].filter(Boolean).join("\n");
    card.title = card._missing ? `${card._tooltip}\n${card._missing}` : card._tooltip;
    card._title.textContent = title;
    card._lines.forEach((line, index) => {
      line.textContent = lines[index] || "";
      line.hidden = index >= lines.length;
    });
    card._placeholderTitle.textContent = title;
    let note = item.isNote?.() ? this.noteBody(item) : null;
    card._placeholder.setAttribute("data-kind", note === null ? "file" : "note");
    card._placeholder.setAttribute("data-empty", String(note === ""));
    card._placeholderNote.textContent = note === null ? "" : note || this.t("reasonEmptyNote");
  }

  // The journal, the book a chapter belongs to, or failing that the publisher.
  publicationOf(item) {
    for (let field of ["publicationTitle", "publisher"]) {
      try {
        let value = item.getField?.(field, false, true);
        if (value) return String(value);
      }
      catch (_) {}
    }
    return "";
  }

  tagsOf(item) {
    try { return (item.getTags?.() || []).map(tag => tag.tag).filter(Boolean); }
    catch (_) { return []; }
  }

  noteBody(item) {
    try { return LibraryGridModel.noteText(item.getNote()); }
    catch (_) { return ""; }
  }

  // Say what the item is and why it has no preview, on the card and in its tooltip.
  describeMissing(card, item, status) {
    let kind = "", reason = this.t(LibraryGridModel.reasonKey(status || {}));
    if (item.isNote?.()) [kind, reason] = [this.t("kindNote"), ""];
    else if (status?.attachmentID) {
      let file = LibraryGridModel.fileKind(status);
      kind = this.t(file.key, file.value);
    }
    else if (status?.reason === "noAttachment") {
      try { kind = Zotero.ItemTypes.getLocalizedString(item.itemTypeID) || ""; } catch (_) {}
    }
    card._placeholder.lastChild.textContent = reason || kind;
    if (card._placeholderKind) card._placeholderKind.textContent = reason ? kind : "";
    card._missing = [kind, reason].filter(Boolean).join(" · ");
    if (card._tooltip) card.title = `${card._tooltip}\n${card._missing}`;
  }

  updateCard(card, item) {
    this.describeCard(card, item);
    card._previewEpoch = this.previewEpoch;
    card._previewReady = false;
    card._previewPending = false;
    card._previewToken = (card._previewToken || 0) + 1;
  }

  loadThumbnail(card, item) {
    let token = card._previewToken = (card._previewToken || 0) + 1;
    card._previewPending = true;
    // Restore the exact loaded image node before any asynchronous validation.
    // Recreating an <img> with a cached file URL still starts an image request.
    if (!card._preview.querySelector("img")) {
      let retained = this.previewImages.get(item.id);
      if (retained) {
        this.touchPreview(item.id, retained);
        card._preview.replaceChildren(retained.image);
      }
      else {
        let cached = this.engine.peek(item);
        if (cached?.src) this.prepareThumbnail(item.id, cached).then(img => {
          if (!this.dead && token === card._previewToken && card.isConnected
            && !card._previewReady && !card._preview.querySelector("img")) card._preview.replaceChildren(img);
        }).catch(() => {});
      }
    }
    this.engine.get(item, { visibleOnly: true }).then(async result => {
      if (this.dead || token !== card._previewToken || !card.isConnected) return;
      if (result?.src) {
        this.syncPage(this.engine.status?.(item.id));
        this.noteRatio(item.id, result);
        if (card._missing) {
          card._missing = "";
          card.title = card._tooltip;
        }
        let oldImage = card._preview.querySelector("img");
        if (oldImage?.getAttribute("src") !== result.src) {
          let img = await this.prepareThumbnail(item.id, result);
          if (this.dead || token !== card._previewToken || !card.isConnected) return;
          card._preview.replaceChildren(img);
        }
        else this.rememberPreview(item.id, oldImage, result);
        card._retried = false;
      }
      else {
        this.forgetPreview(item.id);
        this.describeMissing(card, item, this.engine.status?.(item.id));
        card._preview.replaceChildren(card._placeholder);
        this.noteMissing(item, this.engine.status?.(item.id));
      }
      card._previewReady = true;
    }).catch(async error => {
      if (this.dead || token !== card._previewToken) return;
      // A cache file that no longer decodes is thrown away and drawn again, once.
      if (!card._retried && typeof this.engine.discard === "function") {
        card._retried = true;
        this.forgetPreview(item.id);
        try { await this.engine.discard(item.id); } catch (_) {}
        if (!this.dead && token === card._previewToken && card.isConnected) this.loadThumbnail(card, item);
        return;
      }
      if (!card._preview.querySelector("img")) {
        card._placeholder.lastChild.textContent = this.t("unavailable");
        card._preview.replaceChildren(card._placeholder);
      }
      card._previewReady = true;
      Zotero.debug(`Library Icon View preview: ${error.message}`);
    }).finally(() => {
      if (token === card._previewToken) card._previewPending = false;
    });
  }

  thumbnailImage(result) {
    return this.el("img", { src: result.src, alt: "", draggable: "false", decoding: "async",
      width: result.width, height: result.height });
  }

  prepareThumbnail(id, result) {
    let retained = this.previewImages.get(id);
    if (retained?.src === result.src) {
      this.touchPreview(id, retained);
      return Promise.resolve(retained.image);
    }
    let loading = this.previewLoads.get(id);
    if (loading?.src === result.src) return loading.promise;
    let image = this.thumbnailImage(result);
    loading = { src: result.src };
    this.previewLoads.set(id, loading);
    loading.promise = image.decode().then(() => {
      // Decoding may finish after its card scrolls away. Retain that completed
      // image, while preventing an older source from replacing a newer request.
      if (!this.dead && this.previewLoads.get(id) === loading) this.rememberPreview(id, image, result);
      return image;
    }).finally(() => {
      if (this.previewLoads.get(id) === loading) this.previewLoads.delete(id);
    });
    return loading.promise;
  }

  rememberPreview(id, image, result) {
    let retained = this.previewImages.get(id);
    if (retained?.image === image) {
      this.touchPreview(id, retained);
      return;
    }
    this.forgetPreview(id, false);
    let sourceBytes = result.src.length * 2;
    if (sourceBytes > this.maxPreviewSourceBytes) return;
    retained = { image, src: result.src, attachmentID: result.attachmentID,
      sourceBytes, decodedBytes: Number(result.width) * Number(result.height) * 4 };
    this.previewImages.set(id, retained);
    this.previewSourceBytes += sourceBytes;
    this.touchPreview(id, retained);
    while (this.previewImages.size > this.maxPreviewImages || this.previewSourceBytes > this.maxPreviewSourceBytes) {
      this.forgetPreview(this.previewImages.keys().next().value);
    }
  }

  touchPreview(id, retained) {
    this.previewImages.delete(id);
    this.previewImages.set(id, retained);
    if (this.lockedPreviewImages.has(id)) {
      this.lockedPreviewImages.delete(id);
      this.lockedPreviewImages.set(id, retained);
      return;
    }
    // Pin a bounded working set of decoded surfaces. The remaining image
    // requests stay reusable, but Gecko may discard their pixels under pressure.
    if (!Number.isFinite(retained.decodedBytes) || retained.decodedBytes <= 0
      || retained.decodedBytes > this.maxLockedPreviewBytes) return;
    try {
      let iface = Components.interfaces.nsIImageLoadingContent;
      let content = typeof retained.image.getRequest === "function"
        ? retained.image : retained.image.QueryInterface(iface);
      let request = content.getRequest(iface.CURRENT_REQUEST);
      if (!request || typeof request.lockImage !== "function") return;
      while (this.lockedPreviewBytes + retained.decodedBytes > this.maxLockedPreviewBytes) {
        this.unlockPreview(this.lockedPreviewImages.keys().next().value);
      }
      request.lockImage();
      retained.lockRequest = request;
      this.lockedPreviewImages.set(id, retained);
      this.lockedPreviewBytes += retained.decodedBytes;
    }
    catch (_) { /* Older Gecko builds can still reuse the loaded image node. */ }
  }

  unlockPreview(id) {
    let retained = this.lockedPreviewImages.get(id);
    if (!retained) return;
    this.lockedPreviewImages.delete(id);
    this.lockedPreviewBytes -= retained.decodedBytes;
    try { retained.lockRequest.unlockImage(); } catch (_) {}
    retained.lockRequest = null;
  }

  forgetPreview(id, cancelLoad = true) {
    if (cancelLoad) this.previewLoads.delete(id);
    let retained = this.previewImages.get(id);
    if (!retained) return;
    this.unlockPreview(id);
    this.previewSourceBytes -= retained.sourceBytes;
    this.previewImages.delete(id);
  }

  invalidatePreview(id) {
    id = Number(id);
    this.previewLoads.delete(id);
    for (let [itemID, retained] of this.previewImages) {
      if (itemID === id || retained.attachmentID === id) this.forgetPreview(itemID);
    }
  }

  async select(id, event) {
    let ids = this.items.map(item => item.id);
    let selected = LibraryGridModel.selection(ids, this.view.getSelectedItems(true), id, this.anchor,
      event.metaKey || event.ctrlKey, event.shiftKey);
    if (!event.shiftKey) this.anchor = id;
    this.focusID = id;
    if (selected.length) await this.view.selectItems(selected, true, true);
    else this.view.selection.clearSelection();
    if (this.dead) return;
    this.syncSelection();
    // The closer look keeps the keyboard while it is open.
    if (!this.viewer?.open) this.cards.get(id)?.focus({ preventScroll: true });
  }

  syncSelection() {
    if (this.dead || !this.view) return;
    let selected = new Set(this.view.getSelectedItems(true));
    for (let [id, card] of this.cards) {
      let value = String(selected.has(id));
      if (card.getAttribute("aria-selected") !== value) card.setAttribute("aria-selected", value);
    }
  }

  startDrag(event, id) {
    this.bindView();
    let view = this.view;
    let index = view?.getRowIndexByID?.(id);
    // A missing native row is reported as false, which must not become row 0.
    if (this.dead || !this.enabled || Zotero.locked || !event.dataTransfer
      || !Number.isInteger(index) || index < 0 || typeof view.onDragStart !== "function") {
      event.preventDefault();
      return;
    }
    this.endDrag();
    this.dragSource = { view, row: this.collectionRows(view)[0] };
    try {
      let wasSelected = view.getSelectedItems(true).includes(id);
      // DataTransfer is writable only during this synchronous event. Zotero
      // selects an unselected source row and preserves an existing multiselection.
      // It also supplies the item IDs, file flavors and collection drag context
      // required by the tag selector and other native drop targets.
      let started = view.onDragStart(event, index);
      this.dragSource.row = Zotero.DragDrop.currentDragSource;
      if (started === false || event.defaultPrevented) {
        this.endDrag();
        return;
      }
      if (!wasSelected) this.anchor = id;
      this.focusID = id;
      this.syncSelection();
      let card = this.cards.get(id);
      if (card) {
        let rect = card.getBoundingClientRect();
        event.dataTransfer.setDragImage(card,
          Math.max(0, Math.min(rect.width, event.clientX - rect.left)),
          Math.max(0, Math.min(rect.height, event.clientY - rect.top)));
      }
      event.stopPropagation();
    }
    catch (error) {
      event.preventDefault();
      this.endDrag();
      Zotero.logError(error);
    }
  }

  endDrag() {
    let source = this.dragSource;
    if (!source) return;
    this.dragSource = null;
    try { source.view.onDragEnd(); }
    catch (error) { Zotero.logError(error); }
    finally {
      if (Zotero.DragDrop.currentDragSource === source.row) Zotero.DragDrop.currentDragSource = null;
    }
  }

  fileDropTarget(event) {
    this.bindView();
    let view = this.view;
    let transfer = event.dataTransfer;
    // Internal Zotero drags may also carry files. Let their existing targets
    // handle them instead of importing another copy of an attachment.
    if (this.dead || !this.enabled || Zotero.locked || !transfer
      || !transfer.types.includes("application/x-moz-file")
      || Array.from(transfer.types).some(type => type.startsWith("zotero/"))
      || typeof view?.onDragOver !== "function" || typeof view.onDrop !== "function"
      || typeof view.canDropCheck !== "function" || !this.collectionRows(view).length) return null;
    let card = event.target.closest?.(".ziv-card") || null;
    let row = -1;
    if (card) {
      let id = Number(card.getAttribute("data-item-id"));
      row = view.getRowIndexByID?.(id);
      if (this.cards.get(id) !== card || !Number.isInteger(row) || row < 0) return null;
    }
    return { view, row, card, element: card || this.viewport };
  }

  onFileDragOver(event) {
    if (this.dead || !this.enabled) return;
    event.preventDefault();
    event.stopPropagation();
    try {
      let target = this.fileDropTarget(event);
      if (this.fileDrop?.view !== target?.view || this.fileDrop?.element !== target?.element) this.clearFileDrop();
      if (!target) {
        if (event.dataTransfer) event.dataTransfer.dropEffect = "none";
        return;
      }
      this.fileDrop = target;
      let rect = target.element.getBoundingClientRect();
      // Native rows use the event target's vertical position to distinguish
      // attachment drops from drops between rows. The whole icon is one target,
      // including its image and caption; gaps use the native blank-space row.
      target.view.onDragOver({
        target: target.element, currentTarget: target.element,
        clientY: rect.top + rect.height / 2,
        dataTransfer: event.dataTransfer,
        metaKey: event.metaKey, altKey: event.altKey,
        ctrlKey: event.ctrlKey, shiftKey: event.shiftKey,
        preventDefault: () => event.preventDefault(),
        stopPropagation: () => event.stopPropagation()
      }, target.row);
      // Zotero returns false for both accepted and rejected dragovers.
      if (event.dataTransfer.dropEffect === "none") this.clearFileDrop();
      else target.element.setAttribute("data-file-drop", "true");
    }
    catch (error) {
      this.clearFileDrop();
      if (event.dataTransfer) event.dataTransfer.dropEffect = "none";
      Zotero.logError(error);
    }
  }

  async onFileDrop(event) {
    if (this.dead || !this.enabled) return;
    event.preventDefault();
    event.stopPropagation();
    try {
      let target = this.fileDropTarget(event);
      let orient = target?.card ? 0 : -1;
      // Resolve and validate again: collections and native row indices may have
      // changed during the drag. onDrop itself assumes validation already ran.
      if (!target || !target.view.canDropCheck(target.row, orient, event.dataTransfer)) {
        if (event.dataTransfer) event.dataTransfer.dropEffect = "none";
        this.clearFileDrop();
        return;
      }
      let context = this.contextKey(target.view);
      Zotero.DragDrop.currentOrientation = orient;
      // Start synchronously while Gecko still exposes the native file payload.
      // Zotero owns import/link/move, permissions, renaming and recognition.
      let pending = target.view.onDrop(event, target.row);
      this.clearFileDrop();
      await pending;
      if (!this.dead && this.enabled && this.view === target.view
        && this.window.ZoteroPane.itemsView === target.view
        && this.contextKey(target.view) === context) this.scheduleRefresh(true);
    }
    catch (error) {
      this.clearFileDrop();
      Zotero.logError(error);
    }
  }

  onFileDragLeave(event) {
    if (!event.relatedTarget || !this.root.contains(event.relatedTarget)) this.clearFileDrop();
  }

  clearFileDrop() {
    let target = this.fileDrop;
    if (!target) return;
    this.fileDrop = null;
    target.element.removeAttribute("data-file-drop");
    try { target.view.onDragLeave?.(); }
    catch (error) { Zotero.logError(error); }
    Zotero.DragDrop.currentDropEffect = null;
  }

  async open(item, event) {
    try { await this.window.ZoteroPane.viewItems([item], event); }
    catch (error) { Zotero.logError(error); }
  }

  forwardPreviewShortcut(event) {
    // Zotero7QuickLook owns its native-tree listener and open/close state.
    // Send it the same shortcut without moving focus or changing selection.
    let space = (event.code === "Space" || event.key === " ") && !event.ctrlKey && !event.metaKey;
    let commandY = event.key.toLowerCase() === "y" && event.metaKey && !event.ctrlKey && !event.altKey;
    // The space bar opens the grid's own closer look, unless the settings leave it to Quick Look.
    if (!commandY && this.viewerAvailable() && Zotero.Prefs.get("libraryIconView.quickLook") !== true) return false;
    if ((!space && !commandY && event.key !== "Escape") || !this.tree
      || !this.doc.getElementById("quicklook-menu-item")) return false;
    if (event.repeat && event.key !== "Escape") {
      event.preventDefault(); event.stopPropagation();
      return true;
    }
    let forwarded = new this.window.KeyboardEvent("keydown", {
      key: event.key, code: space ? "Space" : event.code, bubbles: true, cancelable: true,
      altKey: event.altKey, shiftKey: event.shiftKey, ctrlKey: event.ctrlKey,
      metaKey: event.metaKey, repeat: false
    });
    this.tree.dispatchEvent(forwarded);
    if (!forwarded.defaultPrevented) return false;
    event.preventDefault(); event.stopPropagation();
    return true;
  }

  forwardTagShortcut(event) {
    if (event.shiftKey || event.ctrlKey || event.metaKey || event.altKey || event.isComposing
      || !/^(?:Digit|Numpad)[0-9]$/.test(event.code)) return false;
    this.bindView();
    if (!this.view || typeof this.view.handleKeyDown !== "function") return false;
    // Use physical key codes, as Zotero does, including on non-US keyboards.
    // The native handler owns colored-tag positions, mixed selections, toggling,
    // and 0 (remove colored tags). Keep read-only libraries unchanged.
    let readOnly = this.collectionRows().some(row => row.editable === false)
      || this.view.getSelectedItems().some(item => item?.isEditable?.() === false);
    if (readOnly || this.view.handleKeyDown(event) === false) {
      event.preventDefault(); event.stopPropagation();
      return true;
    }
    return false;
  }

  forwardDeleteShortcut(event) {
    if (!["Backspace", "Delete"].includes(event.key) || event.defaultPrevented || event.isComposing
      || this.dead || !this.enabled || event.target?.isContentEditable
      || event.target?.closest?.("input, textarea, select, textbox")) return false;
    // Zotero's pane keypress handler accepts Backspace on macOS and forward
    // Delete on every platform. Grid cards are outside its native tree target.
    if (event.key === "Backspace" && !Zotero.isMac) return false;
    this.bindView();
    if (!this.view || typeof this.window.ZoteroPane?.deleteSelectedItems !== "function") return false;
    event.preventDefault(); event.stopPropagation();
    // A held key or an in-flight deletion must not act on the next selection.
    if (event.repeat || this.deleting || Zotero.locked || !this.view.getSelectedItems(true).length) return true;
    let force = !!(event.metaKey || (!Zotero.isMac && event.shiftKey));
    this.deleteSelection(force);
    return true;
  }

  async deleteSelection(force) {
    this.deleting = true;
    let view = this.view;
    let rows = [...this.collectionRows(view)];
    let context = this.contextKey(view);
    try {
      // Keep native permissions, confirmation dialogs, cancellation, collection
      // removal, Trash, and permanent deletion in Zotero's own command.
      await this.window.ZoteroPane.deleteSelectedItems(force);
      if (this.dead || !this.enabled || this.view !== view || this.window.ZoteroPane.itemsView !== view) return;
      let currentRows = this.collectionRows(view);
      if (this.contextKey(view) !== context || rows.length !== currentRows.length
        || rows.some((row, index) => row !== currentRows[index])) return;
      this.refresh();
      if (!this.items.some(item => item.id === this.focusID)) {
        let visible = new Set(this.items.map(item => item.id));
        this.focusID = view.getSelectedItems(true).find(id => visible.has(id));
        this.anchor = this.focusID;
      }
      // Retiring a focused card moves focus to the viewport. Resume keyboard
      // navigation at Zotero's surviving selection without stealing field focus.
      if (this.doc.activeElement === this.viewport) this.cards.get(this.focusID)?.focus({ preventScroll: true });
    }
    catch (error) { Zotero.logError(error); }
    finally { this.deleting = false; }
  }

  keydown(event) {
    if (this.viewer?.open) return this.viewer.keydown(event);
    if (this.forwardDeleteShortcut(event)) return;
    if (this.forwardPreviewShortcut(event)) return;
    if (this.forwardTagShortcut(event)) return;
    let ids = this.items.map(item => item.id);
    if (!ids.length) return;
    let index = ids.indexOf(this.focusID || this.view.getSelectedItems(true)[0]);
    let current = Math.max(0, index);
    let next = current;
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "a") {
      event.preventDefault(); event.stopPropagation();
      this.view.selectItems(ids, true, true); return;
    }
    switch (event.key) {
      case "ArrowRight": case "ArrowLeft": case "ArrowDown": case "ArrowUp":
      case "Home": case "End": case "PageDown": case "PageUp":
        next = LibraryGridModel.move(this.layout, index, event.key, ids.length, this.viewport.clientHeight); break;
      case "Enter":
        this.open(this.items[current], event); break;
      case " ":
        if (!this.openViewer(this.items[current])) this.select(ids[current], event);
        break;
      default:
        this.typeTo(event, current);
        return;
    }
    event.preventDefault(); event.stopPropagation();
    if (["Enter", " "].includes(event.key)) return;
    this.goTo(next, event);
  }

  // Bring a card into view and select it.
  goTo(index, event = {}) {
    index = Math.max(0, Math.min(this.items.length - 1, index));
    let place = LibraryGridModel.rect(this.layout, index);
    if (place.top < this.viewport.scrollTop) this.viewport.scrollTop = place.top;
    else if (place.top + place.span > this.viewport.scrollTop + this.viewport.clientHeight)
      this.viewport.scrollTop = place.top + place.span - this.viewport.clientHeight;
    this.render();
    return this.select(this.items[index].id, event);
  }

  // Typing the start of a title goes to it, as in a list of files.
  typeTo(event, current) {
    if (event.metaKey || event.ctrlKey || event.altKey || event.isComposing
      || typeof event.key !== "string" || Array.from(event.key).length !== 1 || event.key === " ") return false;
    let now = Date.now();
    this.typed = (now - (this.typedAt || 0) < 1000 ? this.typed || "" : "") + event.key;
    this.typedAt = now;
    this.titles ||= this.items.map(item => item.getDisplayTitle?.() || item.getField?.("title") || "");
    let index = LibraryGridModel.typeAhead(this.titles, this.typed, current);
    event.preventDefault(); event.stopPropagation();
    if (index >= 0) this.goTo(index);
    return true;
  }

  // The shortcut as the keyboard shows it, or nothing when there is none.
  shortcutLabel() {
    let key = String(Zotero.Prefs.get("libraryIconView.shortcutKey") || "").trim().toUpperCase();
    return !key ? "" : Zotero.isMac ? "⇧⌘" + key : "Ctrl+Shift+" + key;
  }

  // List or grid with one shortcut, from anywhere in the library tab.
  onWindowKey(event) {
    if (this.dead || event.repeat || event.altKey || !event.shiftKey
      || (Zotero.isMac ? !event.metaKey || event.ctrlKey : !event.ctrlKey || event.metaKey)) return;
    let key = String(Zotero.Prefs.get("libraryIconView.shortcutKey") || "").trim().toUpperCase();
    if (!key || String(event.key).toUpperCase() !== key) return;
    let tabs = this.window.Zotero_Tabs;
    if (tabs && tabs.selectedID !== "zotero-pane") return;
    event.preventDefault(); event.stopPropagation();
    this.toggle();
    if (this.enabled) this.viewport.focus({ preventScroll: true });
  }

  // ---- A closer look at one item ----

  viewerAvailable() {
    return typeof LibraryViewer === "function" && Zotero.Prefs.get("libraryIconView.viewer") !== false;
  }

  openViewer(item) {
    if (!item || !this.viewerAvailable()) return false;
    this.viewer ||= new LibraryViewer(this);
    this.viewer.show(item);
    return true;
  }

  // ---- Selecting with a rectangle ----

  onPointerDown(event) {
    if (event.button !== 0 || this.dead || !this.enabled || this.marquee) return;
    if (event.target !== this.viewport && event.target !== this.canvas && event.target !== this.empty) return;
    let bounds = this.viewport.getBoundingClientRect();
    // The scrollbar belongs to the viewport too.
    if (event.clientX - bounds.left >= this.viewport.clientWidth) return;
    let x = event.clientX - bounds.left, y = event.clientY - bounds.top + this.viewport.scrollTop;
    let keep = event.metaKey || event.ctrlKey || event.shiftKey;
    this.marquee = { pointer: event.pointerId, x, y, endX: x, endY: y, clientY: event.clientY - bounds.top,
      moved: false, toggle: event.metaKey || event.ctrlKey, keep,
      base: keep ? this.view?.getSelectedItems?.(true) || [] : [], ids: new Set() };
    try { this.viewport.setPointerCapture?.(event.pointerId); } catch (_) {}
    this.viewport.focus?.({ preventScroll: true });
  }

  onPointerMove(event) {
    let marquee = this.marquee;
    if (!marquee || event.pointerId !== marquee.pointer) return;
    let bounds = this.viewport.getBoundingClientRect();
    marquee.clientX = Math.max(0, Math.min(this.viewport.clientWidth, event.clientX - bounds.left));
    marquee.clientY = event.clientY - bounds.top;
    marquee.endX = marquee.clientX;
    marquee.endY = marquee.clientY + this.viewport.scrollTop;
    if (!marquee.moved && Math.abs(marquee.endX - marquee.x) + Math.abs(marquee.endY - marquee.y) < 5) return;
    marquee.moved = true;
    this.updateMarquee();
    // Near the top or the bottom, the grid scrolls under the pointer.
    let edge = marquee.clientY < 24 ? marquee.clientY - 24
      : marquee.clientY > this.viewport.clientHeight - 24 ? marquee.clientY - this.viewport.clientHeight + 24 : 0;
    marquee.speed = Math.max(-40, Math.min(40, edge));
    if (marquee.speed && !marquee.timer && typeof this.window.setInterval === "function") {
      marquee.timer = this.window.setInterval(() => {
        if (this.marquee !== marquee || !marquee.speed) return;
        this.viewport.scrollTop += marquee.speed;
        marquee.endY = marquee.clientY + this.viewport.scrollTop;
        this.updateMarquee();
      }, 30);
    }
  }

  updateMarquee() {
    let marquee = this.marquee;
    if (!marquee || !this.layout) return;
    if (!marquee.box) {
      marquee.box = this.el("div", { class: "ziv-marquee", "aria-hidden": "true" });
      this.canvas.append(marquee.box);
    }
    let left = Math.min(marquee.x, marquee.endX), top = Math.min(marquee.y, marquee.endY);
    marquee.box.style.cssText = `left:${left}px;top:${top}px;width:${Math.abs(marquee.endX - marquee.x)}px;`
      + `height:${Math.abs(marquee.endY - marquee.y)}px;`;
    marquee.ids = new Set(LibraryGridModel.within(this.layout,
      { left: marquee.x, top: marquee.y, right: marquee.endX, bottom: marquee.endY }, this.items.length)
      .map(index => this.items[index].id));
    this.paintMarquee();
  }

  // Cards the rectangle touches are marked while it is drawn.
  paintMarquee() {
    let ids = this.marquee?.moved ? this.marquee.ids : null;
    if (!ids && !this.marqueePainted) return;
    this.marqueePainted = !!ids;
    for (let [id, card] of this.cards) {
      if (ids?.has(id)) card.setAttribute("data-marquee", "true");
      else if (card.getAttribute("data-marquee")) card.removeAttribute("data-marquee");
    }
  }

  onPointerUp(event) {
    let marquee = this.marquee;
    if (!marquee || event.pointerId !== marquee.pointer) return;
    this.endMarquee(true);
  }

  // Released: the cards touched become the selection. Without a movement, a
  // click on the empty space clears it.
  endMarquee(commit) {
    let marquee = this.marquee;
    if (!marquee) return;
    this.marquee = null;
    if (marquee.timer) this.window.clearInterval(marquee.timer);
    try { this.viewport.releasePointerCapture?.(marquee.pointer); } catch (_) {}
    marquee.box?.remove();
    this.paintMarquee();
    if (!commit || this.dead || !this.view) return;
    let ids = marquee.moved ? [...marquee.ids] : [];
    if (marquee.keep) {
      let chosen = new Set(marquee.base);
      for (let id of ids) {
        if (marquee.toggle && chosen.has(id)) chosen.delete(id);
        else chosen.add(id);
      }
      // Keep the order of the grid.
      ids = this.items.map(item => item.id).filter(id => chosen.has(id));
      if (!marquee.moved) return;
    }
    if (ids.length) {
      this.anchor = this.focusID = ids[0];
      Promise.resolve(this.view.selectItems(ids, true, true)).then(() => { if (!this.dead) this.syncSelection(); })
        .catch(error => Zotero.logError(error));
    }
    else {
      this.view.selection?.clearSelection?.();
      this.syncSelection();
    }
  }

  destroy() {
    if (this.dead) return;
    this.endDrag();
    this.clearFileDrop();
    this.endMarquee(false);
    try { this.viewer?.destroy(); } catch (_) {}
    this.dead = true;
    this.persistSize();
    this.saveRatios();
    this.window.clearTimeout(this.reflowTimer);
    for (let observer of this.prefObservers || []) if (observer) Zotero.Prefs.unregisterObserver(observer);
    try { this.covers?.destroy(); } catch (_) {}
    if (this.renderFrame !== null) this.window.cancelAnimationFrame(this.renderFrame);
    this.renderFrame = null;
    this.window.clearInterval(this.interval);
    this.window.clearTimeout(this.refreshTimer);
    this.resize?.disconnect();
    this.view?.onRefresh?.removeListener(this.onRefresh);
    this.view?.onSelect?.removeListener(this.onSelect);
    if (this.observerID) Zotero.Notifier.unregisterObserver(this.observerID);
    if (this.cacheLimitObserver) Zotero.Prefs.unregisterObserver(this.cacheLimitObserver);
    for (let dispose of this.disposers) dispose();
    this.engine.destroy();
    this.root?.remove(); this.style?.remove(); this.button?.remove();
    this.sortMenu?.remove(); this.pageSeparator?.remove(); this.pageMenu?.remove();
    this.fileMenu?.remove(); this.optionsMenu?.remove();
    if (this.tree) {
      this.tree.style.visibility = this.originalVisibility;
      if (this.originalAria === null) this.tree.removeAttribute("aria-hidden");
      else this.tree.setAttribute("aria-hidden", this.originalAria);
    }
    if (this.pane) this.pane.style.position = this.originalPosition;
    for (let card of [...this.cards.values(), ...this.detachedCards.values()]) card._motion?.cancel();
    this.cards.clear();
    this.detachedCards.clear();
    for (let id of this.previewImages.keys()) this.forgetPreview(id);
    this.previewLoads.clear();
  }
};
