// The cache on disk, the previews made ahead while nobody is at the keyboard, and the settings page.
errors();
win.resizeTo(1280, 900);
const t = (...args) => ctl().t(...args);
let engine = ctl().engine;
ctl().setSize(172);
if (!ctl().captions) ctl().setCaptions(true);
let { collection, items } = await stock("Cache", [["book", "A Atlas", "atlas.pdf"], ["book", "B Article", "article.pdf"], ["artwork", "C Harbour", "photo.png"]]);
await show(collection);
await settled();

// ---- A cache file that no longer decodes is thrown away and made again ----
let atlas = items["A Atlas"];
let path = engine._diskPath(engine._ready.get(atlas.id).key);
await until(() => IOUtils.exists(path));
let good = await IOUtils.read(path);
let bad = new Uint8Array(good.length);
bad.set(good.slice(0, 64));
for (let index = 64; index < bad.length; index++) bad[index] = (index * 37) % 251;
await IOUtils.write(path, bad);
let renders = engine._diskWrites;
// As at the next start: nothing is left in memory.
engine.clear();
for (let id of [...ctl().previewImages.keys()]) ctl().forgetPreview(id);
ctl().refresh(true);
await until(async () => {
  let now = await IOUtils.read(path).catch(() => null);
  return !!now && now.some((value, index) => index >= 64 && value !== bad[index]) && hasImage(cardOf("A Atlas"));
}, 30000);
let repaired = await IOUtils.read(path);
check("the damaged file was replaced by a good one", repaired.length === good.length && repaired.every((value, index) => value === good[index]), [repaired.length, good.length]);
let image = cardOf("A Atlas")._preview.querySelector("img");
await until(() => image.naturalWidth > 0, 5000);
check("and the card shows its preview", image.naturalWidth > 0 && image.naturalHeight > 0, [image.naturalWidth, image.naturalHeight]);
check("the other previews came straight from the disk", engine._diskWrites - renders <= 2, [renders, engine._diskWrites]);
// The browser engine itself reports the image it could not decode: that one line, and no other.
let reported = errors();
check("the only message is the browser engine's, about that file", reported.length <= 1
  && reported.every(line => line.includes("Image corrupt or truncated") && line.includes(PathUtils.filename(path))), reported);

// ---- Previews made ahead ----
same("made ahead by default", Zotero.Prefs.get("libraryIconView.prepare"), true);
check("the grid tells the engine how long the person has been away", typeof ctl().idleTime() === "number" && ctl().idleTime() >= 0, ctl().idleTime());
let rows = Array.from({ length: 30 }, (_, index) => ["book", "P" + String(index).padStart(2, "0"), index % 2 ? "article.pdf" : "atlas.pdf"]);
let shelf = await stock("Prepare", rows);
let ids = rows.map(row => shelf.items[row[1]].id);
let known = () => ids.filter(id => engine._ready.has(id)).length;
win.resizeTo(1280, 520);
ctl().setSize(400);
await sleep(300);
// Someone is at the keyboard.
engine.idleTime = () => 0;
await show(shelf.collection);
await ctl().setSort("title", 1);
await settled();
let shown = known();
check("the window shows only some of the 30 cards", mounted().length < 30 && shown < 30 && shown >= 2, [mounted().length, shown]);
await sleep(3500);
// What is made ahead is told by the place reached in the list handed to the engine: it has not moved. The
// count of previews is not the measure: a card the window showed for a moment, before its new size
// was in effect, is drawn like any other, and its preview may arrive after the others.
same("while someone is at the keyboard, nothing is made ahead of what the window shows", engine._prepare ? engine._prepare.index : null, 0);
// Nobody has touched anything for a minute.
engine.idleTime = () => 60000;
await until(() => known() === 30, 90000);
same("left alone, the previews of the whole collection are made", known(), 30);
await until(() => ctl().prepared?.done === 30);
same("the grid follows the progress", ctl().prepared, { done: 30, total: 30 });
let filesNow = async () => (await engine.diskUsage()).previews;
let made = await filesNow();
let writes = engine._diskWrites;
ctl().viewport.scrollTop = ctl().viewport.scrollHeight;
await sleep(300);
await settled();
check("scrolling to the end then shows them without making anything", engine._diskWrites === writes && await filesNow() === made, [writes, engine._diskWrites]);
check("the last card has its image", hasImage(cardOf("P29")), describe(cardOf("P29")));
// Switched off in the settings.
Zotero.Prefs.set("libraryIconView.prepare", false);
let other = await stock("Not prepared", rows.map(row => [row[0], "N" + row[1].slice(1), row[2]]));
let otherIDs = rows.map(row => other.items["N" + row[1].slice(1)].id);
await show(other.collection);
await settled();
let otherShown = otherIDs.filter(id => engine._ready.has(id)).length;
await sleep(3500);
same("switched off, nothing is made beyond what is shown, however long the person is away",
  [otherIDs.filter(id => engine._ready.has(id)).length, otherShown < 30], [otherShown, true]);
Zotero.Prefs.set("libraryIconView.prepare", true);
await until(() => otherIDs.every(id => engine._ready.has(id)), 90000);
check("switched on again, the rest follows", otherIDs.every(id => engine._ready.has(id)));
engine.idleTime = () => ctl().idleTime();
win.resizeTo(1280, 900);
ctl().setSize(172);

// ---- The number of previews kept ----
Zotero.Prefs.set("libraryIconView.cacheLimit", 150);
same("the limit of the setting reaches the engine", engine.maxDiskEntries, 150);
Zotero.Prefs.set("libraryIconView.cacheLimit", 2000);
same("and back", engine.maxDiskEntries, 2000);

// ---- The ZotGrid page of Zotero's settings ----
let paneID = ctl().constructor.paneID;
check("the page is registered", typeof paneID === "string" && paneID.length > 0, paneID);
await show(collection);
await settled();
let settings = Zotero.Utilities.Internal.openPreferences(paneID);
await until(() => settings?.document?.getElementById("ziv-prefs")?.querySelector("#ziv-prefs-usage")?.getAttribute("value"), 30000);
let root = settings.document.getElementById("ziv-prefs");
check("the page opens", !!root);
let text = key => { let node = root.querySelector(`[data-ziv-text="${key}"]`); return node?.getAttribute("label") || node?.textContent; };
same("its texts are in Zotero's language", ["prefDisplay", "wall", "hideMissing", "prefPerCollection", "prefPreviews", "prefSnapshots", "prefPrepare",
  "prefOnline", "prefOnlineHelp", "prefCache", "prefCacheLimit", "prefCacheEmpty", "prefKeyboard", "prefViewer", "prefQuickLook"].map(text),
  ["prefDisplay", "wall", "hideMissing", "prefPerCollection", "prefPreviews", "prefSnapshots", "prefPrepare",
    "prefOnline", "prefOnlineHelp", "prefCache", "prefCacheLimit", "prefCacheEmpty", "prefKeyboard", "prefViewer", "prefQuickLook"].map(key => t(key)));
check("no text is left as its key", ![...root.querySelectorAll("[data-ziv-text]")].some(node => (node.getAttribute("label") || node.textContent) === node.getAttribute("data-ziv-text")));
same("the shortcut is explained with the keys of this computer", root.querySelector("#ziv-prefs-shortcut-label").textContent, t("prefShortcut", "⇧⌘"));
let box = name => root.querySelector(`checkbox[preference="extensions.zotero.libraryIconView.${name}"]`);
same("the boxes show the settings", ["wall", "hideNoPreview", "perCollection", "snapshots", "prepare", "onlineCovers", "viewer", "quickLook"].map(name => box(name).checked),
  [false, false, true, true, true, false, true, false]);
same("covers from outside are off, and the page says what would be sent", [box("onlineCovers").checked, text("prefOnlineHelp").includes("ISBN")], [false, true]);
// Ticking a box changes the grid at once.
box("hideNoPreview").click();
await until(() => ctl().hideMissing);
same("ticking a box changes the setting and the grid", [Zotero.Prefs.get("libraryIconView.hideNoPreview"), ctl().hideMissing], [true, true]);
box("hideNoPreview").click();
await until(() => !ctl().hideMissing);
let field = name => root.querySelector(`[data-ziv-field="${name}"]`);
same("the four kinds of information show what is in use", ["creator", "year", "publication", "tags"].map(name => field(name).checked), [true, true, false, false]);
field("publication").click();
await until(() => ctl().fields.includes("publication"));
same("ticking one adds its line under the cards", [Zotero.Prefs.get("libraryIconView.captionFields"), ctl().lines], ["creator,year,publication", 2]);
field("publication").click();
await until(() => !ctl().fields.includes("publication"));
same("and unticking removes it", [Zotero.Prefs.get("libraryIconView.captionFields"), ctl().lines], ["creator,year", 1]);
// The options menu of the grid writes the same setting: the open page follows it.
ctl().setFields(["creator", "year", "tags"]);
await until(() => field("tags").checked);
same("a kind chosen in the grid's own menu is ticked on the open page", ["creator", "year", "publication", "tags"].map(name => field(name).checked), [true, true, false, true]);
ctl().setFields(["creator", "year"]);
await until(() => !field("tags").checked);
let limit = root.querySelector("#ziv-prefs-limit");
same("the limit shows its value", limit.value, "2000");
limit.value = "500";
limit.dispatchEvent(new settings.Event("change", { bubbles: true }));
await until(() => engine.maxDiskEntries === 500);
same("a new limit reaches the engine", [Zotero.Prefs.get("libraryIconView.cacheLimit"), engine.maxDiskEntries], [500, 500]);
limit.value = "2000";
limit.dispatchEvent(new settings.Event("change", { bubbles: true }));
await until(() => engine.maxDiskEntries === 2000);
let shortcut = root.querySelector("#ziv-prefs-shortcut");
same("the letter of the shortcut is shown", shortcut.value, "J");
shortcut.value = "g";
shortcut.dispatchEvent(new settings.Event("input", { bubbles: true }));
same("a letter typed is kept in capitals", [shortcut.value, Zotero.Prefs.get("libraryIconView.shortcutKey")], ["G", "G"]);
shortcut.value = "J";
shortcut.dispatchEvent(new settings.Event("input", { bubbles: true }));
// What the cache holds, and emptying it.
let usage = await engine.diskUsage();
let megabytes = usage.bytes / 1048576;
same("the page says what the cache holds", root.querySelector("#ziv-prefs-usage").getAttribute("value"),
  t("prefCacheUsage", usage.previews, t("megabytes", megabytes.toLocaleString(Zotero.locale, { maximumFractionDigits: megabytes < 10 ? 1 : 0 }))));
check("more than sixty previews, by now", usage.previews > 60, usage);
// With the list shown, nothing is drawn again behind the page.
ctl().toggle();
root.querySelector("#ziv-prefs-empty").click();
await until(async () => (await engine.diskUsage()).previews === 0, 20000);
same("the button empties the cache", await engine.diskUsage(), { previews: 0, bytes: 0 });
await until(() => root.querySelector("#ziv-prefs-usage").getAttribute("value") === t("prefCacheUsage", 0, t("megabytes", "0")));
same("and the page says so", root.querySelector("#ziv-prefs-usage").getAttribute("value"), t("prefCacheUsage", 0, t("megabytes", "0")));
check("the shapes of the previews are kept: they do not depend on the cache", await IOUtils.exists(ctl().ratiosPath()) || ctl().ratios.size > 0);
settings.close();
await until(() => settings.closed);
// The page stops watching the setting when the settings close: a change made
// afterwards must reach nothing that is gone.
same("closing the settings logs no error", errors(), []);
ctl().setFields(["creator", "year", "tags"]);
ctl().setFields(["creator", "year"]);
same("nor does a change made in the grid afterwards", errors(), []);
ctl().toggle();
await until(() => ctl().enabled);
await settled();
check("previews are made again when the grid is shown", hasImage(cardOf("A Atlas")) && (await engine.diskUsage()).previews >= 3, await engine.diskUsage());
// The options button leads to the page.
let asked = [], original = Zotero.Utilities.Internal.openPreferences;
Zotero.Utilities.Internal.openPreferences = pane => { asked.push(pane); };
ctl().openSettings();
Zotero.Utilities.Internal.openPreferences = original;
same("the options button opens this page", asked, [paneID]);
same("no error is logged", errors(), []);
return results;
