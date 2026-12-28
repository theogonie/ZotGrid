/* The grid itself: one LibraryIconView for each library pane (a main window in
   Zotero 10, each library tab in Zotero 11), created by bootstrap.js and kept
   in window.ZoteroIconViews. Several grids can therefore be alive at once:
   what one stores in a preference, the others follow (see "Choices stored by
   another grid"). It lays its own elements
   over Zotero's list of items, which stays in place, hidden; it draws one card
   for each item of that list; and it hands every action back to Zotero.
   Selecting, opening, deleting, tagging, dragging and dropping all go through
   Zotero's own item view, so that the list and the grid never disagree.
   It uses model.js for geometry and for the choices kept in preferences,
   strings.js for its texts, thumbnails.js for previews (the "engine"),
   viewer.js for the closer look, covers.js and snapshot.js for covers from
   Open Library and for saved web pages.
   Much of this file depends on Zotero's interface as it is today: the ids of
   its elements, methods of ZoteroPane and of its item view, some of them
   private. Each such place says so, and tests what it can before using it. */
var LibraryIconView = class {
  // window is a main window of Zotero, rootURI the address of the package,
  // version the one of the plugin. Nothing is added to the window here: init()
  // does that.
  // libraryView: in Zotero 11, the library view (one for each library tab) this
  // grid belongs to; null in Zotero 10, whose window has a single library pane.
  constructor(window, rootURI, version = "0", libraryView = null) {
    this.window = window;
    this.doc = window.document;
    this.libraryView = libraryView || null;
    this.rootURI = rootURI;
    this.version = version;
    // The items shown, in the order of Zotero's list.
    this.items = [];
    // The mounted cards by item ID, and a few unmounted ones kept for reuse.
    this.cards = new Map();
    this.detachedCards = new Map();
    // Cards are virtualized independently of their image requests. Keeping the
    // same <img> avoids starting a new file load every time a card is recreated.
    this.previewImages = new Map();
    // Images still being decoded, by item ID, and the total length of the data
    // URLs held, which is bounded.
    this.previewLoads = new Map();
    this.previewSourceBytes = 0;
    this.maxPreviewImages = 2000;
    this.maxPreviewSourceBytes = 12 * 1024 * 1024;
    // The images whose decoded pixels Gecko is asked to keep, within a budget.
    this.lockedPreviewImages = new Map();
    this.lockedPreviewBytes = 0;
    this.maxLockedPreviewBytes = 512 * 1024 * 1024;
    // Raised whenever every card must ask for its preview again.
    this.previewEpoch = 0;
    this.renderFrame = null;
    this.pendingAnchor = null;
    // One function for each listener added by listen(), to remove them all.
    this.disposers = [];
    // The settings, read once here; applyPrefs() follows the changes made later.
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
    // Whether this build of Zotero can write WebP; otherwise the cache is in PNG.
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
    // The preview engine of this window. Through these functions it asks back
    // for what only the grid knows: the page and the file chosen for an item, a
    // cover found online, how long the person has been away; and it announces
    // each preview, whose shape the wall of images needs.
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

  // The text of a key of strings.js, in Zotero's language.
  t(key, ...values) {
    this.strings ||= LibraryIconStrings.for(Zotero.locale);
    return this.strings(key, ...values);
  }

  // A new HTML element with its attributes and, if given, its text. Zotero's
  // window is a XUL document: an HTML element must be asked for by namespace.
  el(tag, attrs = {}, text) {
    let el = this.doc.createElementNS("http://www.w3.org/1999/xhtml", tag);
    for (let [name, value] of Object.entries(attrs)) el.setAttribute(name, value);
    if (text !== undefined) el.textContent = text;
    return el;
  }

  // An element of Zotero's library pane. In Zotero 11 every library tab has its own, under the
  // same names: the view of this grid is asked for it.
  part(id) {
    return typeof this.libraryView?.getElement === "function" ? this.libraryView.getElement(id)
      : this.doc.getElementById(id);
  }

  // Zotero's own list of the items shown in this library.
  zoteroItems() {
    return this.libraryView ? this.libraryView.itemsView : this.window.ZoteroPane?.itemsView;
  }

  // A new XUL element, for menus and their entries.
  xul(tag, attrs = {}) {
    let el = this.doc.createXULElement(tag);
    for (let [name, value] of Object.entries(attrs)) el.setAttribute(name, value);
    return el;
  }

  // Call back after a delay. Returns the timer, or null in a window without
  // timers, as the tests have.
  after(delay, callback) {
    return typeof this.window.setTimeout === "function" ? this.window.setTimeout(callback, delay) : null;
  }

  // Add a listener that destroy() will remove.
  listen(el, event, listener, options) {
    el.addEventListener(event, listener, options);
    this.disposers.push(() => el.removeEventListener(event, listener, options));
  }

  // Build the grid in the window and start following Zotero. Called once by
  // bootstrap.js, when the interface of the window is ready. Throws if the
  // elements of Zotero it is built around are not found, or if Zotero refuses
  // one of the notifications asked for; bootstrap.js then calls destroy(), which
  // removes whatever was added.
  async init() {
    // Zotero's items pane, the list inside it and the toolbar above it, by the
    // ids Zotero gives them. The grid covers the pane; the list is hidden, never
    // removed.
    this.pane = this.part("zotero-items-pane");
    this.tree = this.part("zotero-items-tree");
    let toolbar = this.part("zotero-items-toolbar");
    if (!this.pane || !this.tree || !toolbar) throw new Error("Library Icon View: library pane unavailable");
    // What is changed on Zotero's own elements is noted, and put back by destroy().
    this.originalPosition = this.pane.style.position;
    this.originalVisibility = this.tree.style.visibility;
    this.originalAria = this.tree.getAttribute("aria-hidden");
    // From here on destroy() has something to put back; before, it must write
    // nothing on Zotero's elements.
    this.recorded = true;
    this.pane.style.position = "relative";
    // Gecko retains stylesheet contents across add-on hot upgrades at the same
    // XPI URL. A release-specific URL makes the new toolbar geometry immediate.
    this.style = this.el("link", { rel: "stylesheet", href: this.rootURI + "grid.css?v=" + encodeURIComponent(this.version) });
    this.doc.documentElement.append(this.style);
    // The button for list or grid, in Zotero's toolbar, before its flexible
    // space (at the end if it has none).
    this.button = this.el("button", { id: "ziv-toggle", type: "button", "aria-controls": "ziv-root" });
    toolbar.insertBefore(this.button, toolbar.querySelector("spacer"));
    this.listen(this.button, "click", () => this.toggle());
    // The grid's own elements: a toolbar (count, sort, titles, options, size),
    // the scrolling viewport with the canvas that holds the cards, a line of help.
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
    // The key held to zoom and to select several, as each keyboard names it.
    let accel = Zotero.isMac ? "⌘" : "Ctrl";
    zoom.title = this.t("zoomTitle", accel);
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
    this.root.append(header, this.viewport, this.el("div", { class: "ziv-help" }, this.t("help", accel)));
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
    // A change of width moves every card: the one at the top stays in place.
    this.resize = new this.window.ResizeObserver(() => this.scheduleRender({ preserveAnchor: true, animate: true }));
    this.resize.observe(this.viewport);
    // Zotero's item view says when its rows and when its selection change.
    this.onRefresh = () => { this.syncMode(); this.scheduleRefresh(); };
    this.onSelect = () => this.syncSelection();
    this.bindView();
    // Zotero's notifier says when items, collections and searches change. The
    // list is then read again a moment later, once for a burst of notifications.
    // Whatever goes wrong while a change to items is noted, the list is read
    // again: an error there must not leave the grid on a list that is no longer
    // Zotero's.
    this.observerID = Zotero.Notifier.registerObserver({ notify: (event, type, ids) => {
      let unseen = false;
      try { unseen = type === "item" && this.noteItemChange(event, ids); }
      catch (error) { Zotero.logError(error); }
      if (!unseen) this.scheduleRefresh(true);
    } }, ["item", "collection-item", "collection", "search", "itemtree"], "libraryIconView", 100);
    // Refresh listeners cover filters; a lightweight fallback covers sort/expand and view replacement.
    this.interval = this.window.setInterval(() => {
      if (this.enabled && this.root.getClientRects().length) this.pollView();
      else { this.bindView(); this.syncMode(); }
    }, 1200);
    // The limit of the cache can be changed in the settings while Zotero runs.
    this.cacheLimitObserver = Zotero.Prefs.registerObserver?.("libraryIconView.cacheLimit", () => this.applyCacheLimit());
    // The settings pane writes preferences; the grid follows them at once.
    this.prefObservers = ["captionFields", "wall", "hideNoPreview", "perCollection", "onlineCovers", "prepare",
      "showTitles", "snapshots"]
      .map(name => Zotero.Prefs.registerObserver?.("libraryIconView." + name, () => this.applyPrefs()));
    // So do the other grids: each library tab and each window has one, and all of
    // them keep their choices in the same preferences. What one grid stores, the
    // others take at once, without writing it back.
    for (let [name, follow] of [["size", () => this.followSize()], ["enabled", () => this.followMode()],
      ["viewModes", () => this.followMode()], ["previewPages", () => this.followChoices()],
      ["previewFiles", () => this.followChoices()], ["shortcutKey", () => this.followShortcut()]]) {
      this.prefObservers.push(Zotero.Prefs.registerObserver?.("libraryIconView." + name, follow));
    }
    // The first display: the view Zotero shows now, in the mode kept for it.
    this.loadRatios();
    this.bindView();
    this.syncMode();
    this.applyMode();
    this.applyCaptions();
    this.refresh();
  }

  // Zotero announces a change to items (event is "add", "modify", "delete"…):
  // forget what was known of them that may no longer hold. Returns true when
  // only annotations changed: they have no card, and nothing is read again.
  noteItemChange(event, ids) {
    // Zotero.Items.get throws for an item that is announced before it is
    // loaded: such an item is simply not known here yet.
    let known = id => {
      try { return Zotero.Items.get(id); }
      catch (_) { return null; }
    };
    // What an item can preview may have changed: ask again.
    this.previewable.clear();
    for (let id of ids || []) {
      this.missing.delete(Number(id));
      let parent = event === "delete" ? null : known(id)?.parentItemID;
      if (parent) this.missing.delete(parent);
    }
    // Metadata and last-read changes do not change a PDF's first page.
    // File changes are detected by the renderer's source fingerprint.
    if (event === "delete") for (let id of ids || []) {
      this.engine.invalidate(id);
      this.invalidatePreview(id);
    }
    // Annotations have no card: a change to them alone changes nothing here.
    return !!ids?.length && ids.every(id => known(id)?.isAnnotation?.());
  }

  // ---- Settings that can change while Zotero runs ----

  // Follow the settings. Called by the observers of the preferences, and by the
  // setters below once they have written one. A change in the shape of cards
  // lays them out again around the same card; a change in what counts as a
  // preview asks about every item again.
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

  // ---- Choices stored by another grid ----

  // The four methods below are called when a preference this grid also writes
  // has changed: by another grid, or by this one, in which case nothing differs
  // and nothing is done. None of them writes a preference.

  // The size of cells: the same card stays at the top, as when the slider moves.
  followSize() {
    // A change of this grid's own that is not stored yet wins: it is written next.
    if (this.dead || this.sizeDirty) return;
    let size = Math.round(LibraryGridModel.clampSize(Zotero.Prefs.get("libraryIconView.size")));
    if (size === this.size) return;
    if (!this.pendingAnchor) this.pendingAnchor = this.captureAnchor();
    this.size = size;
    if (this.slider && Number(this.slider.value) !== size) this.slider.value = size;
    this.updateTier();
    this.scheduleRender({ animate: true });
  }

  // Grid or list. With a view for each collection, the grid follows what is
  // stored for the place it shows, and a place without a view of its own stays
  // as it is; with one view for every place, all the grids change together.
  followMode() {
    if (this.dead || !this.root) return;
    this.modes = LibraryGridModel.parseModes(Zotero.Prefs.get("libraryIconView.viewModes"));
    let key = this.perCollection ? this.modeKey() : "";
    let value = !key ? Zotero.Prefs.get("libraryIconView.enabled") !== false
      : key in this.modes ? this.modes[key] : this.enabled;
    if (value !== this.enabled) this.setEnabled(value, false);
  }

  // The page of a PDF and the file of an item shown as previews: the cards ask
  // again, and an item whose file changed is looked at anew, as in setPreviewFile().
  followChoices() {
    if (this.dead) return;
    let pages = LibraryGridModel.parsePages(Zotero.Prefs.get("libraryIconView.previewPages"));
    let choices = LibraryGridModel.parseChoices(Zotero.Prefs.get("libraryIconView.previewFiles"));
    let changed = JSON.stringify(pages) !== JSON.stringify(this.pages);
    for (let key of new Set([...Object.keys(this.choices), ...Object.keys(choices)])) {
      if (this.choices[key] === choices[key]) continue;
      changed = true;
      let item = null;
      try { item = Zotero.Items.getByLibraryAndKey(Number(key.split("/")[0]), key.split("/")[1]); } catch (_) {}
      if (!item) continue;
      this.missing.delete(item.id);
      this.previewable.delete(item.id);
      this.engine.invalidate?.(item.id);
      this.invalidatePreview(item.id);
    }
    this.pages = pages;
    this.choices = choices;
    if (changed && this.root) this.refresh(true);
  }

  // The letter of the shortcut, which the tooltip of the button names.
  followShortcut() {
    if (!this.dead && this.button) this.applyMode();
  }

  // The three setters behind the options menu write a preference, which the
  // settings page shows too. This one chooses what is written under a card.
  setFields(fields) {
    Zotero.Prefs.set("libraryIconView.captionFields", fields.join(","));
    this.applyPrefs();
  }

  // Switch the wall of images on or off.
  setWall(value) {
    Zotero.Prefs.set("libraryIconView.wall", !!value);
    // A wall has no room for titles.
    if (value && this.captions) Zotero.Prefs.set("libraryIconView.showTitles", false);
    this.applyPrefs();
  }

  // Leave out, or not, the items without a preview.
  setHideMissing(value) {
    Zotero.Prefs.set("libraryIconView.hideNoPreview", !!value);
    this.applyPrefs();
  }

  // The wall is drawn only while titles are hidden.
  isWall() {
    return !this.captions && this.wallPref;
  }

  // ---- The shape of each preview ----

  // The file the shapes are kept in, beside the previews: it reads the cache
  // folder of the engine. Null without a profile.
  ratiosPath() {
    let folder = this.engine?._diskDirectory;
    return folder && typeof PathUtils !== "undefined" ? PathUtils.join(folder, "shapes.json") : null;
  }

  // Read the shapes kept by an earlier session; those learnt meanwhile win.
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

  // Write the shapes, if one changed since the last time. Called five seconds
  // after a change, and when the grid is destroyed.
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

  // A preview has come: note its shape, width over height, to a thousandth.
  // Called by the engine for every preview it answers with, and again when a
  // card receives its image. A change too small to see is ignored.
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

  // Choose between the reduced copy and the full preview, from the size at
  // which cards are drawn, in pixels of the screen. A change makes every card
  // ask again.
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

  // Hand the engine the items of the view, in order, to draw while the computer
  // is idle; or stop it, when the grid is not shown or the setting is off.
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

  // What names the place shown, for its view to be remembered: the ids of the
  // rows selected in Zotero's collection tree (a library, a collection, a saved
  // search; several of them in Zotero 10).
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

  // Show the grid (true) or Zotero's list (false). remember is false when the
  // change only follows the collection shown: nothing is stored then.
  setEnabled(value, remember = true) {
    value = !!value;
    if (value === this.enabled) return;
    this.enabled = value;
    // Leaving the grid: stop what was going on in it.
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
      let key = this.perCollection ? this.modeKey() : "";
      if (key) {
        this.currentModeKey = key;
        // The map is read again before it is written, here as for the pages and
        // the files below: another grid may have added to it since this one last
        // read it. It is written before the view itself, so that the grids told
        // of either change find both in agreement.
        this.modes = LibraryGridModel.withEntry(
          LibraryGridModel.parseModes(Zotero.Prefs.get("libraryIconView.viewModes")), key, value);
        Zotero.Prefs.set("libraryIconView.viewModes", JSON.stringify(this.modes));
      }
      Zotero.Prefs.set("libraryIconView.enabled", value);
    }
    this.applyMode();
    if (value) this.refresh(true);
  }

  // The preference can change while Zotero runs; a smaller limit prunes the cache.
  applyCacheLimit() {
    this.cacheLimit = LibraryGridModel.clampCacheLimit(Zotero.Prefs.get("libraryIconView.cacheLimit"));
    this.engine.setDiskLimit?.(this.cacheLimit);
  }

  // The grid's menus are XUL pop-ups, as Zotero's are. The sort menu and the
  // options menu are added beside Zotero's item menu, and two submenus at the
  // end of that menu itself. Without Zotero's item menu, found by its id, none
  // of them is built, and the two buttons do nothing.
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

  // Build the options menu anew, from the current state, and open it under
  // its button.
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

  // An entry of the options menu was chosen.
  onOptionsCommand(event) {
    let field = event.target.getAttribute?.("data-ziv-field");
    let option = event.target.getAttribute?.("data-ziv-option");
    if (field) this.setFields(LibraryGridModel.withField(this.fields, field, !this.fields.includes(field)));
    else if (option === "wall") this.setWall(!this.isWall());
    else if (option === "hide") this.setHideMissing(!this.hideMissing);
    else if (option === "settings") this.openSettings();
  }

  // Open Zotero's settings on the page of the plugin, whose id bootstrap.js
  // left on the class. Zotero.Utilities.Internal is, as it says, not a public
  // interface.
  openSettings() {
    try { Zotero.Utilities.Internal.openPreferences(LibraryIconView.paneID || "zotero-prefpane-general"); }
    catch (error) { Zotero.logError(error); }
  }

  // ---- The file an item previews, in Zotero's item menu ----

  // Called each time Zotero's item menu opens: show "Preview File" for one
  // selected regular item, with an entry for each of its files that can be drawn.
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

  // An entry of "Preview File" was chosen.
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
  // path is given by the tests; otherwise a file dialog asks for it. Resolves
  // to the new attachment, or to null.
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

  // Zotero's file dialog, for images only. Resolves to a path, or to null.
  // The module is Zotero's own, and has changed its address between versions.
  async pickImage() {
    let { FilePicker } = ChromeUtils.importESModule("chrome://zotero/content/modules/filePicker.mjs");
    let picker = new FilePicker();
    picker.init(this.window, this.t("coverPick"), picker.modeOpen);
    picker.appendFilters(picker.filterImages);
    return await picker.show() === picker.returnOK ? picker.file : null;
  }

  // The sort belongs to Zotero's item list: it is read from there and changed there.
  // Returns {columns, field, direction, sortable}, or null when the view does
  // not offer what is needed; the sort button is then hidden. _getColumns and
  // tree._columns are private to Zotero's item view.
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

  // Show the current sort on the button. Called at every refresh and by the
  // poll; does nothing while the sort is the same.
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

  // Build the sort menu from the columns of the list, and open it under its button.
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

  // An entry of the sort menu was chosen: a field, or a direction.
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

  // Sort Zotero's list by a field (the dataKey of a column), ascending (1) or
  // descending (-1); the grid follows. Resolves to true when the list is sorted
  // that way. It goes through the list's own column toggle, which is private
  // to Zotero, as are _getColumnPrefs and _storeColumnPrefs.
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

  // The key under which a choice is kept for an item or an attachment:
  // "libraryID/key", which, unlike the item's ID, is the same after a sync.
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

  // An entry of "Preview Page" was chosen.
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

  // Choose the page of a PDF shown as its preview; pages, when known, bounds
  // it. Returns false when nothing changes.
  setPreviewPage(attachmentID, page, pages) {
    let key = this.pageKey(Zotero.Items.get(attachmentID));
    page = LibraryGridModel.clampPage(page, pages);
    if (!key) return false;
    this.pages = LibraryGridModel.parsePages(Zotero.Prefs.get("libraryIconView.previewPages"));
    if ((this.pages[key] || 1) === page) return false;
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
    this.pages = LibraryGridModel.withPage(
      LibraryGridModel.parsePages(Zotero.Prefs.get("libraryIconView.previewPages")), key, status.page);
    Zotero.Prefs.set("libraryIconView.previewPages", JSON.stringify(this.pages));
  }

  // A small line drawing, as inline SVG on a grid of 20 by 20. shapes is a list
  // of [tag, attributes]. It takes the colour of the text around it.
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

  // Follow Zotero's current item view (ZoteroPane.itemsView): listen to its
  // refresh and select events, and stop listening to the one it replaces. A
  // view without what the grid needs is ignored, and the grid then stays empty.
  bindView() {
    let candidate = this.zoteroItems();
    let view = candidate?.onRefresh && candidate?.onSelect && typeof candidate.getSortedItems === "function"
      ? candidate : null;
    if (view === this.view) return;
    this.view?.onRefresh?.removeListener(this.onRefresh);
    this.view?.onSelect?.removeListener(this.onSelect);
    this.view = view;
    view?.onRefresh?.addListener(this.onRefresh);
    view?.onSelect?.addListener(this.onSelect);
  }

  // The rows of the collection tree that the view shows: several in Zotero 10,
  // one in Zotero 9.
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

  // A text that changes when the place shown does. It tells another collection
  // from a change within the same one.
  contextKey(view = this.view) {
    return JSON.stringify([view?.viewMode || "",
      this.collectionRows(view).map(row => [row.id, row.ref?.libraryID])]);
  }

  // The fallback, every 1.2 seconds while the grid is visible: refresh if the
  // view, its rows (two private fields, compared by identity), their number or
  // the place shown are no longer the same. The sort shown and the size of the
  // previews asked for are brought up to date on the way.
  pollView() {
    this.bindView();
    this.updateSort();
    // The window may have been moved to a screen of another density, which
    // nothing announces: the copy of the previews to ask for is worked out again.
    this.updateTier();
    if (!this.view) return;
    let state = [this.view, this.view._rows, this.view._rowMap,
      this.view.rowCount, this.contextKey()];
    if (this.pollState && state.every((value, index) => value === this.pollState[index])) return;
    this.pollState = state;
    this.refresh();
  }

  // Refresh a tenth of a second from now, once for a burst of calls. force
  // makes every card ask for its preview again even if the list is the same.
  scheduleRefresh(force = false) {
    if (this.dead) return;
    this.forceRefresh ||= force;
    this.window.clearTimeout(this.refreshTimer);
    this.refreshTimer = this.window.setTimeout(() => {
      this.refresh(this.forceRefresh);
      this.forceRefresh = false;
    }, 100);
  }

  // The card at the top of the viewport, to keep it there across a change of
  // layout (see captureAnchor() in model.js). Its ID is kept too, in case the
  // list changes meanwhile.
  captureAnchor() {
    let anchor = LibraryGridModel.captureAnchor(this.layout, this.viewport.scrollTop, this.items.length);
    if (anchor) anchor.id = this.items[anchor.index]?.id;
    return anchor;
  }

  // Draw at the next animation frame, once for several calls. preserveAnchor
  // keeps the card at the top in place; animate lets cards glide to their new
  // places.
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

  // The same for the card under a point of the viewport, for zooming.
  captureAnchorAt(x, y) {
    let anchor = LibraryGridModel.captureAnchorAt(this.layout, this.viewport.scrollTop, this.items.length, x, y);
    if (anchor) anchor.id = this.items[anchor.index]?.id;
    return anchor;
  }

  // Change the size of cells. anchor is what stays in place: the point under
  // the pointer for a gesture, the card at the top otherwise. The preference
  // is written a moment after the last change.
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

  // Write the size to the preferences, and see which copy of the previews fits it.
  persistSize() {
    this.window.clearTimeout(this.sizeTimer);
    if (!this.sizeDirty) return;
    this.sizeDirty = false;
    Zotero.Prefs.set("libraryIconView.size", this.size);
    if (!this.dead) this.updateTier();
  }

  // Zoom with a pinch, or with the wheel while Cmd or Ctrl is held. Any other
  // wheel event scrolls as usual.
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

  // Show or hide the titles: the button of the toolbar.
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

  // Put titles, wall and the number of caption lines on the root element, where
  // the style sheet reads them, and bring the titles button up to date.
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

  // The button and the shortcut for list or grid.
  toggle() {
    this.setEnabled(!this.enabled);
  }

  // Show the grid over the list, or the list. The list is only made invisible:
  // Zotero keeps it up to date, and it is what the grid reads.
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

  // Read the items from Zotero's view and draw them. Nothing is redrawn when
  // the list is the same as the last time, unless force is set: every card
  // then writes its texts again and asks for its preview again. Called after
  // each change Zotero announces, by the poll, and after the grid's own changes.
  refresh(force = false) {
    if (this.dead) return;
    this.bindView();
    this.syncMode();
    if (!this.enabled) return;
    this.updateSort();
    if (!this.view) return;
    let collection = this.contextKey();
    this.pollState = [this.view, this.view._rows, this.view._rowMap, this.view.rowCount, collection];
    // The rows of Zotero's list, in its order; a child listed under its parent
    // belongs to the parent's card.
    let items = LibraryGridModel.topLevel(this.view.getSortedItems().filter(item => item instanceof Zotero.Item));
    let all = items.length;
    if (this.hideMissing) items = items.filter(item => this.hasPreview(item));
    this.hidden = all - items.length;
    // The place shown and the ids in order: any change of content or of order
    // makes another key.
    let key = collection + ":" + items.map(item => item.id).join(",");
    if (force || key !== this.key) {
      if (key !== this.key) this.engine.clearQueue();
      this.previewEpoch++;
      // Another place starts at its top; the same place keeps its top card.
      if (collection !== this.collection) {
        this.viewport.scrollTop = 0;
        this.pendingAnchor = null;
      }
      else if (!this.pendingAnchor) this.pendingAnchor = this.captureAnchor();
      this.collection = collection;
      // The key says that this list is drawn: it is kept once render() has
      // returned. If drawing fails, the next refresh finds another key and
      // tries again, instead of taking the list for shown.
      this.key = null;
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
      this.key = key;
      this.startPreparing();
    }
    this.syncSelection();
  }

  // Mount the cards in view and two rows around them, put them in place, and
  // ask for the previews that are missing. The cards outside are unmounted:
  // the whole list is never in the document.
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
    // Put the anchored card back where it was; it may have moved in the list.
    if (this.pendingAnchor) {
      let index = this.items.findIndex(item => item.id === this.pendingAnchor.id);
      if (index >= 0) this.pendingAnchor.index = index;
      this.pendingAnchor.index = Math.min(this.pendingAnchor.index, Math.max(0, this.items.length - 1));
      scrollTop = LibraryGridModel.restoreAnchor(this.pendingAnchor, layout, height);
      this.pendingAnchor = null;
    }
    if (this.canvas.style.height !== `${layout.height}px`) this.canvas.style.height = `${layout.height}px`;
    if (Math.abs(this.viewport.scrollTop - scrollTop) > 0.5) this.viewport.scrollTop = scrollTop;
    // The scroll position may just have changed: work out the range again.
    layout = this.layout = this.computeLayout(width, scrollTop, height);
    // Nothing that matters to the cards has changed since the last render.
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
    // The engine is told which cards exist, and which are in view, before
    // anything is asked of it.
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
        // A card kept from before is used again when there is one.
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
      // A card is placed by a transform, which costs no layout of the others.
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

  // Whether an attachment is of a kind the engine can draw, by its type alone.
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

  // An item turned out to have no preview. When such items are hidden, the
  // list is filtered again.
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

  // The attachment chosen as the preview of an item, or null: no choice, or a
  // choice that no longer holds (the file was deleted, or moved to another item).
  chosenFile(item) {
    let key = this.pageKey(item), chosen = key && this.choices[key];
    if (!chosen) return null;
    try {
      let attachment = Zotero.Items.getByLibraryAndKey(item.libraryID, chosen);
      return attachment && !attachment.deleted && attachment.parentItemID === item.id ? attachment : null;
    }
    catch (_) { return null; }
  }

  // Choose the file an item previews; null goes back to the automatic choice.
  setPreviewFile(item, attachment) {
    let key = this.pageKey(item);
    if (!key) return false;
    this.choices = LibraryGridModel.withEntry(
      LibraryGridModel.parseChoices(Zotero.Prefs.get("libraryIconView.previewFiles")), key, attachment?.key || null);
    Zotero.Prefs.set("libraryIconView.previewFiles", JSON.stringify(this.choices));
    this.missing.delete(item.id);
    this.previewable.delete(item.id);
    this.engine.invalidate?.(item.id);
    this.invalidatePreview(item.id);
    this.refresh(true);
    return true;
  }

  // Unmount a card and keep it for a while, so that scrolling back finds it
  // ready. The keyboard focus is not left on an element that leaves the document.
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

  // A card for an item: the preview (a placeholder until the image comes), the
  // caption, and the listeners of the card.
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
    // As in the list, a right-click on an item that is not selected selects it
    // first. ZoteroPane.onItemsContextMenuOpen is what Zotero's own list calls
    // to build and open the item menu. The commands of that menu act on Zotero's
    // whole selection: an item selected there that has no card leaves it first,
    // and if Zotero keeps it selected all the same, no menu is opened.
    card.addEventListener("contextmenu", async event => {
      event.preventDefault();
      if (!this.view.getSelectedItems(true).includes(item.id)) await this.select(item.id, {});
      else {
        let { shown, hidden } = this.selectedCards();
        if (hidden && !(await this.narrowSelection(this.view, shown))) return;
      }
      this.window.ZoteroPane.onItemsContextMenuOpen(event);
    });
    card._itemID = item.id;
    card._preview = preview;
    card._placeholder = placeholder;
    this.describeCard(card, item);
    return card;
  }

  // Write the texts of an item on its card: title, caption lines, tooltip, and
  // the text of a note.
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

  // The tags of an item, by name.
  tagsOf(item) {
    try { return (item.getTags?.() || []).map(tag => tag.tag).filter(Boolean); }
    catch (_) { return []; }
  }

  // The text of a note, cut to fit a card.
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

  // The card must be asked about again: write its texts anew and let it
  // request its preview. The image it shows stays until the answer comes.
  updateCard(card, item) {
    this.describeCard(card, item);
    card._previewEpoch = this.previewEpoch;
    card._previewReady = false;
    card._previewPending = false;
    card._previewToken = (card._previewToken || 0) + 1;
  }

  // Ask the engine for the preview of a card and show the answer. Every step
  // tests the token of the card: a card used again or asked again meanwhile
  // ignores the earlier answer.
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
    // The answer itself, once the engine has looked at the file.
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

  // The <img> of a preview. Its width and height give it its shape before it loads.
  thumbnailImage(result) {
    return this.el("img", { src: result.src, alt: "", draggable: "false", decoding: "async",
      width: result.width, height: result.height });
  }

  // An image for an answer, decoded before it is shown: the one kept for this
  // item if it shows the same source, a new one otherwise. Resolves to the
  // element; rejects when the image cannot be decoded.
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

  // Keep the loaded image of an item, the most recent last, within the limits
  // on their number and on the length of data URLs.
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

  // Mark an image as just used, and ask Gecko to keep its decoded pixels
  // (lockImage) as long as the estimated total stays within the budget; the
  // images used least recently give up their lock first. Each lock taken here
  // is given back by unlockPreview().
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

  // Let Gecko discard the decoded pixels of an image when it needs the memory.
  unlockPreview(id) {
    let retained = this.lockedPreviewImages.get(id);
    if (!retained) return;
    this.lockedPreviewImages.delete(id);
    this.lockedPreviewBytes -= retained.decodedBytes;
    try { retained.lockRequest.unlockImage(); } catch (_) {}
    retained.lockRequest = null;
  }

  // Stop keeping the image of an item. cancelLoad also disowns an image of it
  // that is still being decoded.
  forgetPreview(id, cancelLoad = true) {
    if (cancelLoad) this.previewLoads.delete(id);
    let retained = this.previewImages.get(id);
    if (!retained) return;
    this.unlockPreview(id);
    this.previewSourceBytes -= retained.sourceBytes;
    this.previewImages.delete(id);
  }

  // Forget the images of an item, and those drawn from an attachment, by ID.
  invalidatePreview(id) {
    id = Number(id);
    this.previewLoads.delete(id);
    for (let [itemID, retained] of this.previewImages) {
      if (itemID === id || retained.attachmentID === id) this.forgetPreview(itemID);
    }
  }

  // A click or a key chose a card: work out the new selection and give it to
  // Zotero's item view, which owns it. event supplies the modifier keys.
  async select(id, event) {
    let ids = this.items.map(item => item.id);
    // Of what Zotero has selected, only the items that have a card are kept.
    let selected = LibraryGridModel.selection(ids, this.selectedCards().shown, id, this.anchor,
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

  // Zotero's selection can hold items that have no card: a child row open in
  // the list, an item left out for having no preview, one that Zotero selected
  // by itself after adding it. Zotero's own commands act on its whole
  // selection, so the grid looks before it calls one of them.
  // Returns {shown, hidden}: the selected ids that have a card, in Zotero's
  // order, and how many selected items have none.
  selectedCards(view = this.view) {
    let cards = new Set(this.items.map(item => item.id));
    let selected = view?.getSelectedItems?.(true) || [];
    let shown = selected.filter(id => cards.has(id));
    return { shown, hidden: selected.length - shown.length };
  }

  // Leave in Zotero's selection only `shown`, the selected items that have a
  // card. Zotero's item view changes its selection asynchronously. Resolves to
  // true when it then has nothing else selected and the same place is still
  // shown: only then may a command of Zotero be called for the grid.
  async narrowSelection(view, shown) {
    let context = this.contextKey(view);
    await view.selectItems(shown, true, true);
    if (this.dead || !this.enabled || this.view !== view || this.contextKey(view) !== context) return false;
    this.syncSelection();
    return !this.selectedCards(view).hidden;
  }

  // Mark the mounted cards as Zotero's item view has them selected.
  syncSelection() {
    if (this.dead || !this.view) return;
    let selected = new Set(this.view.getSelectedItems(true));
    for (let [id, card] of this.cards) {
      let value = String(selected.has(id));
      if (card.getAttribute("aria-selected") !== value) card.setAttribute("aria-selected", value);
    }
  }

  // A card starts being dragged: Zotero's item view fills the drag as if its
  // own row were dragged, so that every drop target of Zotero accepts it.
  // getRowIndexByID, onDragStart and Zotero.DragDrop are internal to Zotero.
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
      // Zotero drags its whole selection when the row dragged is part of it. If
      // that holds an item without a card, the drag does not start: the drag can
      // only be filled now, and Zotero's selection only be changed a moment
      // later. It is narrowed for the next drag.
      let { shown, hidden } = this.selectedCards(view);
      if (wasSelected && hidden) {
        event.preventDefault();
        this.endDrag();
        this.narrowSelection(view, shown).catch(error => Zotero.logError(error));
        return;
      }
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

  // The drag is over, dropped or not: Zotero's item view cleans up after itself.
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

  // Where files dragged from outside would land: {view, row, card, element},
  // the row being -1 and the element the viewport for the empty space; or null
  // when the drag is not one of files, or cannot be handled.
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

  // Files are dragged over the grid: Zotero's item view is asked whether, and
  // how, it would take them, through a stand-in for the event of one of its own
  // rows; the target is then marked.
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

  // Files are dropped: Zotero's item view imports them, into the collection or
  // as attachments of the item of the card.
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
        && this.zoteroItems() === target.view
        && this.contextKey(target.view) === context) this.scheduleRefresh(true);
    }
    catch (error) {
      this.clearFileDrop();
      Zotero.logError(error);
    }
  }

  // The drag has left the grid, and not merely one of its elements.
  onFileDragLeave(event) {
    if (!event.relatedTarget || !this.root.contains(event.relatedTarget)) this.clearFileDrop();
  }

  // Remove the mark of the drop target, and tell Zotero's item view that the
  // drag is gone.
  clearFileDrop() {
    let target = this.fileDrop;
    if (!target) return;
    this.fileDrop = null;
    target.element.removeAttribute("data-file-drop");
    try { target.view.onDragLeave?.(); }
    catch (error) { Zotero.logError(error); }
    Zotero.DragDrop.currentDropEffect = null;
  }

  // Open an item as a double-click in Zotero's list does.
  async open(item, event) {
    try { await this.window.ZoteroPane.viewItems([item], event); }
    catch (error) { Zotero.logError(error); }
  }

  // Hand Space, Cmd+Y and Escape to the Zotero7QuickLook plugin, when it is
  // installed (it is known by its menu item) and the settings leave the space
  // bar to it. Returns true when the key was taken.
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

  // Hand the digits to Zotero's item view, which toggles coloured tags.
  // Returns true when the key was taken.
  forwardTagShortcut(event) {
    if (event.shiftKey || event.ctrlKey || event.metaKey || event.altKey || event.isComposing
      || !/^(?:Digit|Numpad)[0-9]$/.test(event.code)) return false;
    this.bindView();
    let view = this.view;
    if (!view || typeof view.handleKeyDown !== "function") return false;
    // Use physical key codes, as Zotero does, including on non-US keyboards.
    // The native handler owns colored-tag positions, mixed selections, toggling,
    // and 0 (remove colored tags). Keep read-only libraries unchanged.
    let readOnly = this.collectionRows().some(row => row.editable === false)
      || this.view.getSelectedItems().some(item => item?.isEditable?.() === false);
    // Zotero's handler tags its whole selection. With an item selected that has
    // no card, the key is taken, the selection is narrowed to what the grid
    // shows, and only then is the key handed over.
    let { shown, hidden } = readOnly ? { shown: [], hidden: 0 } : this.selectedCards(view);
    if (hidden) {
      event.preventDefault(); event.stopPropagation();
      if (shown.length) {
        this.narrowSelection(view, shown).then(narrowed => { if (narrowed && !Zotero.locked) view.handleKeyDown(event); })
          .catch(error => Zotero.logError(error));
      }
      return true;
    }
    if (readOnly || this.view.handleKeyDown(event) === false) {
      event.preventDefault(); event.stopPropagation();
      return true;
    }
    return false;
  }

  // Delete and Backspace: Zotero's own delete command, once for each press of
  // the key. Returns true when the key was taken.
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
    // And there is nothing to delete when no selected item has a card.
    if (event.repeat || this.deleting || Zotero.locked || !this.selectedCards().shown.length) return true;
    let force = !!(event.metaKey || (!Zotero.isMac && event.shiftKey));
    this.deleteSelection(force);
    return true;
  }

  // Run Zotero's delete command on its selection, then carry on from the
  // selection Zotero leaves, if the same place is still shown.
  async deleteSelection(force) {
    this.deleting = true;
    let view = this.view;
    let rows = [...this.collectionRows(view)];
    let context = this.contextKey(view);
    try {
      // Zotero's command deletes its whole selection: an item selected there
      // that has no card leaves the selection first, and if Zotero keeps it
      // selected all the same, nothing is deleted.
      let { shown, hidden } = this.selectedCards(view);
      if (hidden && !(await this.narrowSelection(view, shown))) return;
      // Keep native permissions, confirmation dialogs, cancellation, collection
      // removal, Trash, and permanent deletion in Zotero's own command.
      await this.window.ZoteroPane.deleteSelectedItems(force);
      if (this.dead || !this.enabled || this.view !== view || this.zoteroItems() !== view) return;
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

  // A key pressed in the grid. The closer look comes first while it is open;
  // then the keys handed to Zotero; then moving, opening, selecting everything
  // and typing a title.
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
  // Zotero_Tabs is Zotero's bar of tabs: in another tab, the key is left alone.
  onWindowKey(event) {
    if (this.dead || event.repeat || event.altKey || !event.shiftKey
      || (Zotero.isMac ? !event.metaKey || event.ctrlKey : !event.ctrlKey || event.metaKey)) return;
    let key = String(Zotero.Prefs.get("libraryIconView.shortcutKey") || "").trim().toUpperCase();
    if (!key || String(event.key).toUpperCase() !== key) return;
    // Only for the library in front: with several library tabs, each grid hears the key.
    let tabs = this.window.Zotero_Tabs;
    if (tabs && tabs.selectedID !== (this.libraryView?.tabID || "zotero-pane")) return;
    event.preventDefault(); event.stopPropagation();
    this.toggle();
    if (this.enabled) this.viewport.focus({ preventScroll: true });
  }

  // ---- A closer look at one item ----

  // Whether the space bar opens the closer look: viewer.js is loaded and the
  // setting is on.
  viewerAvailable() {
    return typeof LibraryViewer === "function" && Zotero.Prefs.get("libraryIconView.viewer") !== false;
  }

  // Open the closer look on an item. Returns false when it is not available.
  openViewer(item) {
    if (!item || !this.viewerAvailable()) return false;
    this.viewer ||= new LibraryViewer(this);
    this.viewer.show(item);
    return true;
  }

  // ---- Selecting with a rectangle ----

  // A press on the empty space starts a rectangle. Its corners are kept
  // relative to the canvas, so that scrolling stretches it.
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

  // The pointer moves with the button held: stretch the rectangle, after a
  // few pixels so that a click stays a click, and scroll near the edges.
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

  // Draw the rectangle and find the cards it touches.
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

  // The button is released.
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

  // Remove the grid from the window and give Zotero's list back. Called by
  // bootstrap.js when the window closes or the plugin stops, and when init()
  // failed. Whatever was added to the window or registered with Zotero is
  // undone. Each step is tried on its own: one that fails is logged and the
  // others still run, so that an error in one place never leaves the listeners,
  // the observers or the elements of a grid behind, nor Zotero's list hidden.
  // Safe to call twice.
  destroy() {
    if (this.dead) return;
    let step = action => {
      try { action(); }
      catch (error) {
        try { Zotero.logError(error); } catch (_) {}
      }
    };
    // What was going on in the grid, while it still answers.
    step(() => this.endDrag());
    step(() => this.clearFileDrop());
    step(() => this.endMarquee(false));
    step(() => this.viewer?.destroy());
    this.dead = true;
    // What is not stored yet.
    step(() => this.persistSize());
    step(() => this.saveRatios());
    // Timers, observers and listeners: everything that would call the grid again.
    step(() => this.window.clearTimeout(this.reflowTimer));
    for (let observer of this.prefObservers || []) {
      if (observer) step(() => Zotero.Prefs.unregisterObserver(observer));
    }
    step(() => this.covers?.destroy());
    step(() => { if (this.renderFrame !== null) this.window.cancelAnimationFrame(this.renderFrame); });
    this.renderFrame = null;
    step(() => this.window.clearInterval(this.interval));
    step(() => this.window.clearTimeout(this.refreshTimer));
    step(() => this.resize?.disconnect());
    step(() => this.view?.onRefresh?.removeListener(this.onRefresh));
    step(() => this.view?.onSelect?.removeListener(this.onSelect));
    step(() => { if (this.observerID) Zotero.Notifier.unregisterObserver(this.observerID); });
    step(() => { if (this.cacheLimitObserver) Zotero.Prefs.unregisterObserver(this.cacheLimitObserver); });
    for (let dispose of this.disposers) step(dispose);
    step(() => this.engine.destroy());
    // The engine only knows the renderer of saved pages while they are switched
    // on; a page may still be open from before they were switched off.
    step(() => this.pageRenderer?.destroy());
    // The elements added to the window.
    for (let name of ["root", "style", "button", "sortMenu", "pageSeparator", "pageMenu", "fileMenu", "optionsMenu"]) {
      step(() => this[name]?.remove());
    }
    // Zotero's own elements as they were found, if init() got as far as noting
    // how they were: otherwise nothing was changed, and there is nothing to write.
    if (this.recorded) {
      step(() => { this.tree.style.visibility = this.originalVisibility; });
      step(() => {
        if (this.originalAria === null) this.tree.removeAttribute("aria-hidden");
        else this.tree.setAttribute("aria-hidden", this.originalAria);
      });
      step(() => { this.pane.style.position = this.originalPosition; });
    }
    // The cards and the images kept.
    step(() => { for (let card of [...this.cards.values(), ...this.detachedCards.values()]) card._motion?.cancel(); });
    this.cards.clear();
    this.detachedCards.clear();
    step(() => { for (let id of [...this.previewImages.keys()]) this.forgetPreview(id); });
    this.previewLoads.clear();
  }
};
