// Measurements on a made-up library of BENCH.items items: lists, first screens, scrolling,
// the cache on disk and memory. Run with: python3 tests/runtime/run.py --bench 5000
// The figures are returned as an object; nothing is asserted. The same script measures an
// earlier package (--xpi), so what a version does not have is left out for it.
const out = { items: BENCH.items, zotero: Zotero.version, plugin: VERSION };
// Milliseconds on the window's clock, a number rounded to one decimal, and the memory of the
// whole program as Gecko's own reporter counts it: all of it, and the decoded images.
const now = () => win.performance.now();
const round = value => Math.round(value * 10) / 10;
const reporter = Cc["@mozilla.org/memory-reporter-manager;1"].getService(Ci.nsIMemoryReporterManager);
const memory = () => ({ residentMB: round(reporter.residentFast / 1048576),
  imagesMB: round(reporter.imagesContentUsedUncompressed / 1048576) });
// The same window for every run, so that the same number of cards fits on a screen.
win.resizeTo(1400, 900);
await sleep(300);

// ---- The library: articles (pages of text), pictures, items without a file, notes ----
let pdfs = Object.keys(BENCH.files).filter(name => name.endsWith(".pdf")).map(name => BENCH.files[name]);
let pictures = Object.keys(BENCH.files).filter(name => name.endsWith(".png")).map(name => BENCH.files[name]);
let articles = await newCollection("Articles"), images = await newCollection("Pictures");
// Items are saved 250 at a time in one transaction. Their files are linked, not copied: a
// few made-up files then stand for thousands of attachments.
let started = now();
const types = ["journalArticle", "book", "report", "bookSection", "thesis"];
const surnames = ["Okafor", "Lindqvist", "Tanaka", "Moreau", "Singh", "Alvarez", "Novak", "Haddad", "Ivanova", "Castillo"];
for (let offset = 0; offset < BENCH.items; offset += 250) {
  await Zotero.DB.executeTransaction(async () => {
    for (let index = offset; index < Math.min(BENCH.items, offset + 250); index++) {
      let kind = index % 20 === 19 ? "bare" : index % 5 === 4 ? "picture" : "article";
      let item = new Zotero.Item(kind === "picture" ? "artwork" : types[index % types.length]);
      item.libraryID = userLibrary;
      item.setField("title", `${["Survey", "Atlas", "Notes on", "A study of", "Records of"][index % 5]} made-up subject ${String(index).padStart(5, "0")}`);
      item.setField("date", String(1950 + index % 75));
      item.setCreators([{ lastName: surnames[index % surnames.length], firstName: "", creatorType: kind === "picture" ? "artist" : "author" }]);
      if (kind !== "bare") item.setCollections([(kind === "picture" ? images : articles).id]);
      await item.save();
      if (kind === "bare") continue;
      let attachment = new Zotero.Item("attachment");
      attachment.libraryID = userLibrary;
      attachment.parentID = item.id;
      attachment.attachmentLinkMode = Zotero.Attachments.LINK_MODE_LINKED_FILE;
      attachment.attachmentContentType = kind === "picture" ? "image/png" : "application/pdf";
      attachment.attachmentPath = kind === "picture" ? pictures[index % pictures.length] : pdfs[index % pdfs.length];
      attachment.setField("title", kind === "picture" ? "Image" : "PDF");
      await attachment.save();
    }
  });
}
out.libraryMadeS = round((now() - started) / 1000);
await sleep(1500);
// Previews made ahead while nobody is at the keyboard would be made during the measures: they
// are switched off for the comparable parts, and measured by themselves at the end.
Zotero.Prefs.set("libraryIconView.prepare", false);
await sleep(300);
out.memoryAtStart = memory();

// The grid's controller. The measures reach into its private parts (the folder of the
// cache, the pools of cards and images, the signature of the last draw) to put it back in
// a known state; an earlier package may lack some of them.
const c = ctl();
const cacheFolder = c.engine._diskDirectory;
// A preview is one file, or two since the reduced copy exists: both count in its weight.
const cacheState = async () => {
  let files = 0, bytes = 0, previews = 0, kinds = new Set();
  if (!(await IOUtils.exists(cacheFolder))) return { files, bytes, previews, kinds: [] };
  for (let path of await IOUtils.getChildren(cacheFolder)) {
    let stat = await IOUtils.stat(path), name = PathUtils.filename(path);
    if (stat.type !== "regular" || name.endsWith(".tmp") || name.endsWith(".json")) continue;
    files++; bytes += stat.size;
    if (!name.includes(".s.")) previews++;
    kinds.add(name.split(".").pop());
  }
  return { files, bytes, previews, kinds: [...kinds] };
};
// The same, as what a report shows: counts, formats, and kilobytes for each preview.
const weight = state => ({ files: state.files, previews: state.previews, kinds: state.kinds, kBPerPreview: round(state.bytes / Math.max(1, state.previews) / 1024) });
// Forget every preview, in memory and on disk, and every card: the next draw starts from nothing.
const emptyCache = async () => {
  c.engine.clear();
  for (let id of [...c.previewImages.keys()]) c.forgetPreview(id);
  c.detachedCards.clear();
  for (let card of c.cards.values()) card.remove();
  c.cards.clear();
  if (await IOUtils.exists(cacheFolder)) for (let path of await IOUtils.getChildren(cacheFolder)) await IOUtils.remove(path, { recursive: true });
  c.renderSignature = null;
};
// Forget what is in memory, as after a restart; the cache on disk stays.
const forgetMemory = () => {
  c.engine.clear();
  for (let id of [...c.previewImages.keys()]) c.forgetPreview(id);
  c.detachedCards.clear();
  for (let card of c.cards.values()) card.remove();
  c.cards.clear();
  c.renderSignature = null;
};
// The mounted cards that are inside the viewport, without those kept ready around it.
const visibleCards = () => {
  let top = c.viewport.getBoundingClientRect().top, bottom = top + c.viewport.clientHeight;
  return mounted().filter(card => { let r = card.getBoundingClientRect(); return r.bottom > top && r.top < bottom; });
};
// Until every card on screen shows its image or its placeholder, drawn.
const screenReady = async (ms = 120000) => {
  let from = now();
  await until(() => { let cards = visibleCards(); return cards.length && cards.every(card => card._previewReady); }, ms);
  await frame();
  return now() - from;
};
// The size of the cards and whether titles are shown, from the top of the list.
const configure = async (size, captions) => {
  c.setCaptions(captions);
  c.setSize(size);
  c.viewport.scrollTop = 0;
  await frame(); await frame();
};
// Scroll a number of screens, waiting for each to be complete; time and the slowest draws.
const scrollThrough = async screens => {
  let draws = [], original = c.render;
  c.render = function (...args) { let from = now(); let value = original.apply(this, args); draws.push(now() - from); return value; };
  let from = now(), shown = new Set();
  try {
    for (let screen = 0; screen < screens; screen++) {
      c.viewport.scrollTop = screen * c.viewport.clientHeight;
      await frame();
      await screenReady();
      for (let card of visibleCards()) shown.add(card._itemID);
    }
  }
  finally { c.render = original; }
  draws.sort((a, b) => a - b);
  return { screens, cards: shown.size, seconds: round((now() - from) / 1000), perSecond: round(shown.size / ((now() - from) / 1000)),
    drawMedianMs: round(draws[Math.floor(draws.length / 2)] || 0), drawMaxMs: round(draws.at(-1) || 0), draws: draws.length };
};

// ---- 1. The list of the whole library ----
await show(null);
out.listed = c.items.length;
let timings = [];
for (let i = 0; i < 7; i++) { let from = now(); c.refresh(true); timings.push(now() - from); await frame(); }
out.refreshForcedMs = round(median(timings));
timings = [];
for (let i = 0; i < 7; i++) { let from = now(); c.refresh(); timings.push(now() - from); }
out.refreshUnchangedMs = round(median(timings));
timings = [];
for (let i = 0; i < 7; i++) { let from = now(); c.view.getSortedItems(); timings.push(now() - from); }
out.zoteroSortedItemsMs = round(median(timings));
timings = [];
for (let i = 0; i < 20; i++) { c.renderSignature = null; let from = now(); c.render(); timings.push(now() - from); }
out.drawSameScreenMs = round(median(timings));

// ---- 2. Articles: nothing cached, then from the cache ----
await show(articles);
await configure(172, true);
await emptyCache();
let from = now(); c.refresh(true);
out.articles = { listed: c.items.length };
out.articles.firstScreenColdMs = Math.round(await screenReady());
out.articles.firstScreenCards = visibleCards().length;
c.viewport.scrollTop = 0; await frame();
await emptyCache(); c.refresh(true); await screenReady();
out.articles.scrollCold = await scrollThrough(8);
await sleep(2500);  // deferred cache writes and pruning
let state = await cacheState();
out.articles.cache = weight(state);
out.articles.memoryAfterCold = memory();
forgetMemory(); c.viewport.scrollTop = 0; await frame();
c.refresh(true);
out.articles.firstScreenCachedMs = Math.round(await screenReady());
forgetMemory(); c.viewport.scrollTop = 0; await frame(); c.refresh(true); await screenReady();
out.articles.scrollCached = await scrollThrough(8);
out.articles.scrollBack = await scrollThrough(8);

// ---- 3. Pictures ----
await show(images);
await configure(172, true);
await emptyCache();
c.refresh(true);
out.pictures = { listed: c.items.length };
out.pictures.firstScreenColdMs = Math.round(await screenReady());
c.viewport.scrollTop = 0; await frame();
await emptyCache(); c.refresh(true); await screenReady();
out.pictures.scrollCold = await scrollThrough(6);
await sleep(2500);
state = await cacheState();
out.pictures.cache = weight(state);
forgetMemory(); c.viewport.scrollTop = 0; await frame();
c.refresh(true);
out.pictures.firstScreenCachedMs = Math.round(await screenReady());
forgetMemory(); c.viewport.scrollTop = 0; await frame(); c.refresh(true); await screenReady();
out.pictures.scrollCached = await scrollThrough(6);
out.pictures.memoryAfter = memory();

// ---- 4. A dense grid without titles: the smallest cells, the whole library ----
await show(null);
await configure(80, false);
await emptyCache();
c.refresh(true);
out.dense = { firstScreenColdMs: Math.round(await screenReady()), firstScreenCards: visibleCards().length, mounted: c.cards.size };
c.viewport.scrollTop = 0; await frame();
await emptyCache(); c.refresh(true); await screenReady();
out.dense.scrollCold = await scrollThrough(5);
await sleep(2500);
forgetMemory(); c.viewport.scrollTop = 0; await frame();
c.refresh(true);
out.dense.firstScreenCachedMs = Math.round(await screenReady());
forgetMemory(); c.viewport.scrollTop = 0; await frame(); c.refresh(true); await screenReady();
out.dense.scrollCached = await scrollThrough(5);
out.dense.memory = memory();
out.dense.previewWidths = [...new Set(visibleCards().map(card => card._preview.querySelector("img")?.naturalWidth).filter(Boolean))].sort((a, b) => a - b);
await sleep(2500);
state = await cacheState();
out.cacheAtEnd = { files: state.files, previews: state.previews, MB: round(state.bytes / 1048576) };

// ---- 5. What only this version has ----
if (typeof c.setWall === "function") {
  // The wall of images, on the pictures: nothing cached, then from the cache.
  await show(images);
  await configure(172, false);
  c.setWall(true);
  await frame(); await frame();
  await emptyCache();
  c.refresh(true);
  out.wall = { firstScreenColdMs: Math.round(await screenReady()), firstScreenCards: visibleCards().length };
  c.viewport.scrollTop = 0; await frame();
  await emptyCache(); c.refresh(true); await screenReady();
  out.wall.scrollCold = await scrollThrough(6);
  await sleep(2500);
  forgetMemory(); c.viewport.scrollTop = 0; await frame();
  c.refresh(true);
  out.wall.firstScreenCachedMs = Math.round(await screenReady());
  forgetMemory(); c.viewport.scrollTop = 0; await frame(); c.refresh(true); await screenReady();
  out.wall.scrollCached = await scrollThrough(6);
  // The cost of cutting the whole library into rows, as after a change of width.
  await show(null);
  await frame(); await frame();
  timings = [];
  for (let i = 0; i < 9; i++) { c.wallShape = null; let from = now(); c.computeLayout(1400, 0, 900); timings.push(now() - from); }
  out.wall.rowsOfWholeLibraryMs = round(median(timings));
  out.wall.wholeLibrary = c.items.length;
  c.setWall(false);
  await configure(172, true);
}
if (typeof c.engine.prepare === "function") {
  // Previews made ahead, with nobody at the keyboard: the pictures, from an empty cache.
  await show(articles);
  await emptyCache();
  let idle = c.engine.idleTime;
  c.engine.idleTime = () => 60000;
  Zotero.Prefs.set("libraryIconView.prepare", true);
  let from = now();
  await show(images);
  c.refresh(true);
  await until(() => c.prepared && c.prepared.total > 0 && c.prepared.done >= c.prepared.total, 900000);
  let seconds = (now() - from) / 1000;
  await sleep(2500);
  state = await cacheState();
  out.prepared = { items: c.prepared.total, seconds: round(seconds), perSecond: round(c.prepared.total / seconds), previewsOnDisk: state.previews, MB: round(state.bytes / 1048576) };
  // Then the last screens of the collection, never shown before.
  forgetMemory();
  c.viewport.scrollTop = c.viewport.scrollHeight;
  await frame();
  c.refresh(true);
  out.prepared.lastScreenMs = Math.round(await screenReady());
  out.prepared.memory = memory();
  Zotero.Prefs.set("libraryIconView.prepare", false);
  c.engine.idleTime = idle;
}
await configure(172, true);
out.errors = errors();
return out;
