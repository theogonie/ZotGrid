// SPDX-License-Identifier: AGPL-3.0-or-later
// What every check uses. Each check file is the body of an async function that ends with
// "return results;". Given by the runner: Zotero, win (the main window), ROOT (the temporary
// folder), XPI, VERSION, PLUGIN_ID, PLUGIN_NAME, FILES (the made-up files, by name), CAPTURES,
// BENCH and REPO, SERVER and APART (the ports of the two counting servers), HITS and
// APART_HITS (their logs), PREVIOUS (an earlier package) and GALLERY (the files of the
// README's pictures). Many helpers read the private fields that grid.js keeps on its
// controller and on its cards (_title, _preview, _previewReady…): renaming one there breaks
// the checks, not the plugin.
// The document of the main window, and the outcome of the checks: [label, passed, detail].
const doc = win.document;
const results = [];
// Record one check. detail is shown only when the check fails; it is a text, or anything
// JSON can write.
const check = (label, passed, detail) => {
  let text = "";
  if (!passed) {
    try { text = typeof detail === "string" ? detail : JSON.stringify(detail) ?? ""; }
    catch { text = String(detail); }
  }
  results.push([label, !!passed, text]);
};
// A check that two values are equal once written as JSON.
const same = (label, actual, expected) => check(label, JSON.stringify(actual) === JSON.stringify(expected), { actual, expected });
// Wait, on the timers of the main window.
const sleep = ms => new Promise(resolve => win.setTimeout(resolve, ms));
// Call test() every 25 ms until it returns something true, and return that; after ms
// milliseconds, return what a last call gives, true or not.
const until = async (test, ms = 8000) => {
  for (let end = Date.now() + ms; Date.now() < end; await sleep(25)) {
    let value = await test();
    if (value) return value;
  }
  return await test();
};
// The next time the main window is painted.
const frame = () => new Promise(resolve => win.requestAnimationFrame(() => resolve()));
const userLibrary = Zotero.Libraries.userLibraryID;
// The grid's controller in the main window, once the plugin runs.
const ctl = () => win.ZoteroIconView;

// Errors logged since the previous call, minus those Zotero logs by itself here: its message
// for a request that could not leave (the profile has no network), the one from its file code
// when a note editor first opens, the bare "uncaught exception: undefined" of Zotero 10.0 in
// English when a plugin is added or removed, the word-processor link that cannot listen
// on a port held by another Zotero open on the same computer, and its indexer's complaint
// about the made-up PDF that has a password.
// They are read in the console itself, by the time they were logged, and not in
// Zotero.getErrors(): that list keeps only the last 25 errors.
const offline = Zotero.getString("sync.error.checkConnection");
const errors = () => {
  let last = Zotero.__zotgridSeen || 0, newest = last, found = [];
  let messages = Services.console.getMessageArray();
  for (let message of messages) {
    let stamp = message.microSecondTimeStamp;
    if (stamp <= last) continue;
    newest = Math.max(newest, stamp);
    // What Zotero itself leaves out of its list of errors: warnings, and what pages log.
    try {
      let script = message.QueryInterface(Ci.nsIScriptError);
      if (["CSS Parser", "content javascript"].includes(script.category) || script.flags & script.warningFlag) continue;
    }
    catch {}
    found.push(String(message.message));
  }
  // The console keeps its last 250 messages: had more come between two looks, the check must not pass.
  if (last && messages.length >= 250 && messages[0].microSecondTimeStamp > last) found.push("the console overflowed: errors may have been missed");
  Zotero.__zotgridSeen = newest;
  return found.filter(error => !error.includes(offline) && !/proxy|NS_ERROR_(PROXY|NET|UNKNOWN_HOST|CONNECTION)/i.test(error)
    && !/uncaught exception: Object.*xpcom\/file\.js/.test(error) && error !== '[JavaScript Error: "uncaught exception: undefined"]'
    && !/NS_ERROR_SOCKET_ADDRESS_IN_USE.*Integration/.test(error)
    // Zotero's own indexing of the text of the made-up PDF that has a password.
    && !/pdf\.getFulltext' failed.*PasswordException/.test(error)
    // Zotero's own item pane. Zotero selects an item as soon as it is created, and lists its
    // files; a file imported at that moment is saved in two steps, and the pane can meet it
    // between the two, without its type or its title.
    // Zotero logs these by itself: zotero-alone.js shows them with this plugin switched off.
    && !(/elements\/attachmentRow\.js/.test(error)
      && /attachmentContentType is null|UnloadedDataException: Item data not loaded and field 'title'/.test(error))
    )
    .map(error => error.slice(0, 400));
};

// ---- The library ----
// A new item of the personal library, saved: its type and title and, as wanted, the last
// name of a creator, a date, other fields, collections (IDs) and tags.
const newItem = async (type, title, { creator, date, fields = {}, collections = [], tags = [] } = {}) => {
  let item = new Zotero.Item(type);
  item.libraryID = userLibrary;
  item.setField("title", title);
  if (date) item.setField("date", date);
  for (let [name, value] of Object.entries(fields)) item.setField(name, value);
  // The main kind of creator of this type of item: an author for a book, an artist for an artwork.
  if (creator) item.setCreators([{ lastName: creator, firstName: "",
    creatorType: Zotero.CreatorTypes.getName(Zotero.CreatorTypes.getPrimaryIDForType(item.itemTypeID)) }]);
  if (collections.length) item.setCollections(collections);
  for (let tag of tags) item.addTag(tag);
  await item.saveTx();
  return item;
};
// A file copied into Zotero's storage, under a parent item or alone.
const attach = (file, parent, options = {}) => Zotero.Attachments.importFromFile({
  file, ...(parent ? { parentItemID: parent.id } : { libraryID: userLibrary }), ...options });
// A new, empty collection at the top of the personal library.
const newCollection = async name => {
  let collection = new Zotero.Collection();
  collection.libraryID = userLibrary;
  collection.name = name;
  await collection.saveTx();
  return collection;
};
// A collection of made-up items: [type, title, file name(s) or null, options].
const stock = async (name, rows) => {
  let collection = await newCollection(name), items = {};
  for (let [type, title, file, options = {}] of rows) {
    let item = await newItem(type, title, { ...options, collections: [collection.id] });
    for (let one of file ? [].concat(file) : []) await attach(FILES[one], item);
    items[title] = item;
  }
  return { collection, items };
};
// Show a collection (or the whole library) and wait for the grid to list it.
const show = async collection => {
  let pane = win.ZoteroPane;
  if (collection) await pane.collectionsView.selectCollection(collection.id);
  else await pane.collectionsView.selectLibrary(userLibrary);
  let rows = () => pane.getCollectionTreeRows?.() || [];
  await until(() => pane.itemsView && rows().length === 1
    && (collection ? rows()[0].ref?.id === collection.id && rows()[0].isCollection() : rows()[0].isLibrary()));
  await pane.itemsView.waitForLoad?.();
  ctl()?.refresh(true);
  await frame();
};

// ---- The grid ----
// The mounted cards, in the order of the list.
const mounted = () => {
  let order = new Map(ctl().items.map((item, index) => [item.id, index]));
  return [...ctl().cards.entries()].sort((a, b) => order.get(a[0]) - order.get(b[0])).map(([, card]) => card);
};
// The mounted card with this title; undefined when it is not on screen.
const cardOf = title => mounted().find(card => card._title.textContent === title);
// Whether a card shows a picture and not a placeholder.
const hasImage = card => !!card?._preview.querySelector("img");
// Every mounted card has its answer: an image or a placeholder that says why.
const settled = (ms = 30000) => until(() => {
  let cards = mounted();
  return cards.length && cards.every(card => card._previewReady) ? true : false;
}, ms);
// What a card shows, in words, for the detail of a failed check.
const describe = card => !card ? "no such card" : ({ title: card._title.textContent, image: hasImage(card),
  kind: card._placeholderKind?.textContent || "", status: card._placeholder?.lastChild?.textContent || "", tooltip: card.title });

// ---- Pictures and keys ----
// Write a picture of an element, or of the whole window, as a PNG file, in device pixels.
// It works without a window on screen: Gecko paints into a bitmap. Returns the path.
const snapshot = async (path, element) => {
  // The window of the element: Zotero's main window, or its settings.
  let owner = element?.ownerDocument?.defaultView || win;
  let rect = element ? element.getBoundingClientRect() : { x: 0, y: 0, width: owner.innerWidth, height: owner.innerHeight };
  let bitmap = await owner.browsingContext.currentWindowGlobal.drawSnapshot(
    new owner.DOMRect(rect.x, rect.y, rect.width, rect.height), owner.devicePixelRatio, "white");
  let canvas = new win.OffscreenCanvas(bitmap.width, bitmap.height);
  canvas.getContext("2d").drawImage(bitmap, 0, 0);
  let blob = await canvas.convertToBlob({ type: "image/png" });
  await IOUtils.write(path, new Uint8Array(await blob.arrayBuffer()));
  return path;
};
// Real key events, which Gecko routes to whatever has focus.
const typist = () => {
  let tip = Cc["@mozilla.org/text-input-processor;1"].createInstance(Ci.nsITextInputProcessor);
  tip.beginInputTransactionForTests(win);
  return (key, mods = {}) => {
    let held = [];
    for (let [name, code] of [["Meta", "MetaLeft"], ["Shift", "ShiftLeft"], ["Control", "ControlLeft"], ["Alt", "AltLeft"]]) {
      if (!mods[name.toLowerCase()]) continue;
      let event = new win.KeyboardEvent("", { key: name, code });
      tip.keydown(event);
      held.push(event);
    }
    let init = { key };
    if (key.length === 1) {
      init.code = /[a-z]/i.test(key) ? "Key" + key.toUpperCase() : /[0-9]/.test(key) ? "Digit" + key : key === " " ? "Space" : "";
      init.keyCode = key === " " ? 32 : key.toUpperCase().charCodeAt(0);
    }
    else init.code = key;
    let event = new win.KeyboardEvent("", init);
    let consumed = !tip.keydown(event);
    tip.keyup(event);
    for (let modifier of held.reverse()) tip.keyup(modifier);
    return consumed;
  };
};
// Where the mounted cards are, relative to the canvas, in reading order.
const boxes = () => {
  let origin = ctl().canvas.getBoundingClientRect();
  return mounted().map(card => {
    let rect = card.getBoundingClientRect();
    return { id: card._itemID, title: card._title.textContent, x: Math.round((rect.x - origin.x) * 100) / 100,
      y: Math.round((rect.y - origin.y) * 100) / 100, width: Math.round(rect.width * 100) / 100, height: Math.round(rect.height * 100) / 100 };
  });
};
// The colour of one point of an image, given as fractions of its width and height.
const colourAt = async (source, x, y) => {
  let image = new win.Image();
  image.src = source;
  await image.decode();
  let canvas = new win.OffscreenCanvas(image.naturalWidth, image.naturalHeight);
  let context = canvas.getContext("2d");
  context.drawImage(image, 0, 0);
  return Array.from(context.getImageData(Math.floor(image.naturalWidth * x), Math.floor(image.naturalHeight * y), 1, 1).data).slice(0, 3);
};
// Whether two colours differ by no more than tolerance on each channel: previews are
// stored with some loss.
const near = (colour, wanted, tolerance = 10) => colour.every((value, index) => Math.abs(value - wanted[index]) <= tolerance);
// What the counting server of the runner has received so far.
const hits = async () => (await IOUtils.readUTF8(HITS)).split("\n").filter(Boolean);
// The same with the time of each line, the connection it belongs to and when that one closed.
const hitsDetail = async () => (await IOUtils.readUTF8(HITS + ".detail")).split("\n").filter(Boolean);
// A step of a check, written among them: what the server received can then be placed. The
// time is taken at once and the line written after the earlier ones, without being waited for.
const hitsMark = text => {
  let line = `${Date.now()} -- ${text}\n`;
  return Zotero.__zotgridMarks = (Zotero.__zotgridMarks || Promise.resolve())
    .then(() => IOUtils.writeUTF8(HITS + ".detail", line, { mode: "appendOrCreate" })).catch(() => {});
};
// And the second one, which only pages opened by the plugin point at.
const apartHits = async () => (await IOUtils.readUTF8(APART_HITS)).split("\n").filter(Boolean);
// Zotero opens a saved web page by itself on two occasions, and each can let a request the
// page makes reach the network (zotero-alone.js says what was observed, and when):
// - its item pane shows the selected file, through its reader;
// - when a file is added, it reads the page's text in a hidden browser, to index it.
// The checks count what the plugin lets out: both are replaced here by stand-ins that open
// nothing and note what Zotero asked for. Files other than saved pages are indexed as usual.
const zoteroPreview = {
  off() {
    if (Zotero.Reader.openPreview.own) return;
    let own = Zotero.Reader.openPreview, asked = Zotero.__zotgridPreviewAsked ||= [];
    Zotero.Reader.openPreview = async itemID => {
      asked.push(itemID);
      hitsMark(`Zotero asks its preview for item ${itemID}: the stand-in opens nothing`);
      return { _open: async () => false, uninit() {}, canGoto: () => false, goto() {}, annotationItemIDs: [],
        setAnnotations() {}, unsetAnnotations() {}, getPageWidthHeightRatio: () => 1 };
    };
    Zotero.Reader.openPreview.own = own;
  },
  on() {
    if (Zotero.Reader.openPreview.own) Zotero.Reader.openPreview = Zotero.Reader.openPreview.own;
  },
  asked: () => [...(Zotero.__zotgridPreviewAsked || [])]
};
zoteroPreview.off();
// Whether an item is a saved web page: an HTML or XHTML file.
const savedPage = item => !!item?.isAttachment?.() && /^(text\/html|application\/xhtml\+xml)$/.test(item.attachmentContentType || "");
// The stand-in for Zotero's indexing: saved pages are left out and noted, the other files
// go on to Zotero's own function.
const zoteroIndexing = {
  off() {
    if (Zotero.FullText.indexItems.own) return;
    let own = Zotero.FullText.indexItems, left = Zotero.__zotgridIndexingLeft ||= [], passed = Zotero.__zotgridIndexingPassed ||= [];
    let standIn = async function (itemIDs, ...rest) {
      let ids = [].concat(itemIDs), pages = (await Zotero.Items.getAsync(ids)).filter(savedPage).map(item => item.id);
      if (pages.length) {
        left.push(...pages);
        hitsMark(`Zotero asks to index the text of saved page(s) ${JSON.stringify(pages)}: the stand-in opens nothing`);
      }
      let others = ids.filter(id => !pages.includes(id));
      passed.push(...others);
      return others.length ? own.call(this, others, ...rest) : undefined;
    };
    standIn.own = own;
    Zotero.FullText.indexItems = standIn;
  },
  on() {
    if (Zotero.FullText.indexItems.own) Zotero.FullText.indexItems = Zotero.FullText.indexItems.own;
  },
  left: () => [...(Zotero.__zotgridIndexingLeft || [])],
  passed: () => [...(Zotero.__zotgridIndexingPassed || [])]
};
// Who opens a saved page, and when, is written into the same log: Zotero when it indexes the
// text of a file in a hidden browser, the plugin when it draws a page, with the number of
// requests it refused meanwhile. Nothing is changed in what either does.
if (!Zotero.__zotgridWitness) {
  Zotero.__zotgridWitness = true;
  let index = Zotero.FullText.indexItems;
  Zotero.FullText.indexItems = function (...args) {
    hitsMark(`Zotero indexes the text of ${JSON.stringify(args[0])}`);
    let done = index.apply(this, args);
    Promise.resolve(done).catch(() => {}).then(() => hitsMark(`Zotero has indexed ${JSON.stringify(args[0])}`));
    return done;
  };
  let { HiddenBrowser } = ChromeUtils.importESModule("chrome://zotero/content/HiddenBrowser.mjs");
  let load = HiddenBrowser.prototype.load;
  HiddenBrowser.prototype.load = function (source, ...rest) {
    hitsMark(`Zotero's hidden browser loads ${String(source).slice(0, 12)}…`);
    let done = load.call(this, source, ...rest);
    Promise.resolve(done).catch(() => {}).then(() => hitsMark("Zotero's hidden browser has loaded"));
    return done;
  };
}
// Every request made to the two servers is written down too, with the document that asked for
// it: a file:// address is a page the plugin draws, a null principal the blob Zotero indexes.
if (!Zotero.__zotgridRequests) {
  let about = subject => {
    let channel = subject.QueryInterface(Ci.nsIHttpChannel);
    if (channel.URI.host !== "127.0.0.1" || ![SERVER, APART].includes(channel.URI.port)) return null;
    // The kind of address and its last part: the folders of this computer are left out.
    let info = channel.loadInfo, name = principal => !principal ? "none" : principal.isNullPrincipal ? "null principal"
      : principal.isSystemPrincipal ? "system" : `${principal.scheme}:…/${String(principal.spec || "").split("/").slice(-1)[0]}`;
    let id = 0;
    try { id = channel.browserId; } catch (_) {}
    let context = 0, kind = "";
    try { context = info.browsingContextID; kind = info.externalContentPolicyType; } catch (_) {}
    return `${channel.URI.port === SERVER ? "first" : "second"} server ${channel.URI.pathQueryRef}, browser ${id}, context ${context}, `
      + `kind ${kind}, asked by ${name(info?.loadingPrincipal)}, triggered by ${name(info?.triggeringPrincipal)}`;
  };
  Zotero.__zotgridRequests = { observe(subject, topic) {
    try {
      let text = about(subject);
      if (text) hitsMark(`${topic === "http-on-opening-request" ? "request opened" : "REQUEST ANSWERED"}: ${text}`);
    }
    catch (error) { hitsMark("witness: " + error.message); }
  } };
  Services.obs.addObserver(Zotero.__zotgridRequests, "http-on-opening-request");
  Services.obs.addObserver(Zotero.__zotgridRequests, "http-on-examine-response");
}
zoteroIndexing.off();
{
  // The plugin's side of that log: the private _render of its page renderer is wrapped, once.
  let pages = win.ZoteroIconView?.pageRenderer;
  if (pages && !pages.__witnessed) {
    pages.__witnessed = true;
    let draw = pages._render;
    pages._render = function (options) {
      let refused = this.blocked, name = String(options?.path || "").split("/").pop();
      hitsMark(`ZotGrid draws ${name}`);
      let done = draw.call(this, options);
      Promise.resolve(done).then(result => result?.src ? "drawn" : result?.failure || "left", () => "error")
        .then(outcome => hitsMark(`ZotGrid has drawn ${name}: ${outcome}, ${this.blocked - refused} request(s) refused`));
      return done;
    };
  }
}
// The titles of the items selected in Zotero's own view, sorted.
const selectedTitles = () => win.ZoteroPane.itemsView.getSelectedItems().map(item => item.getDisplayTitle()).sort();
// The middle value of a list of numbers; the upper of the two middle ones when their count is even.
const median = values => { let sorted = [...values].sort((a, b) => a - b); return sorted[Math.floor(sorted.length / 2)]; };
