// Book covers from Open Library: off unless asked for, and only the ISBN is sent. This
// profile has no network: the answers of the service are made up here, and the address
// that would be asked for is checked letter by letter.
errors();
win.resizeTo(1280, 900);
const t = (...args) => ctl().t(...args);
let covers = ctl().covers;
same("the setting is off by default", [Zotero.Prefs.get("libraryIconView.onlineCovers"), covers.enabled()], [false, false]);
let { collection, items } = await stock("Covers", [
  ["book", "A Found", null, { creator: "Dahl", date: "1970", fields: { ISBN: "0-14-032872-6" } }],
  ["book", "B Absent", null, { fields: { ISBN: "978-0-8044-2957-3" } }],
  ["book", "C Has a file", "single.pdf", { fields: { ISBN: "9780306406157" } }],
  ["book", "D No ISBN", null],
  ["book", "E Wrong ISBN", null, { fields: { ISBN: "1234567890" } }],
  ["journalArticle", "F Article", null]]);
let calls = [];
let jacket = await IOUtils.read(FILES["jacket.png"]);
covers.fetch = async address => {
  calls.push(address);
  if (address.includes("9780140328721")) return { status: 200, bytes: jacket };
  if (address.includes("9780804429573")) return { status: 404, bytes: null };
  throw new Error("unexpected address");
};
covers.interval = 40;
await show(collection);
await ctl().setSort("title", 1);
await settled();
await sleep(400);
same("off: nothing is asked of anyone", [calls, covers.requests], [[], 0]);
check("and a book without a file has no preview", !hasImage(cardOf("A Found")));
same("the cover service has nothing to say", covers.state(items["A Found"]), "none");

// ---- Switched on in the settings ----
Zotero.Prefs.set("libraryIconView.onlineCovers", true);
await until(() => hasImage(cardOf("A Found")), 20000);
check("on: the book whose cover exists shows it", hasImage(cardOf("A Found")), describe(cardOf("A Found")));
await until(() => calls.length >= 2);
await sleep(300);
same("two addresses were asked for, one per book without a file and with a valid ISBN", [...calls].sort(), [
  "https://covers.openlibrary.org/b/isbn/9780140328721-L.jpg?default=false",
  "https://covers.openlibrary.org/b/isbn/9780804429573-L.jpg?default=false"]);
check("an address holds the ISBN and nothing else of the library", calls.every(address => /^https:\/\/covers\.openlibrary\.org\/b\/isbn\/\d{13}-L\.jpg\?default=false$/.test(address)), calls);
check("no title, author or key appears in them", !calls.some(address => /Found|Dahl|Absent|1970/.test(address) || address.includes(items["A Found"].key)), calls);
let image = cardOf("A Found")._preview.querySelector("img");
await until(() => image.naturalWidth > 0);
check("the cover is the image received", Math.abs(image.naturalWidth / image.naturalHeight - 360 / 540) < 0.01, [image.naturalWidth, image.naturalHeight]);
same("the engine knows it came from outside", [ctl().engine.status(items["A Found"].id).online, ctl().engine.status(items["A Found"].id).reason], [true, null]);
check("the book whose cover is absent stays without", !hasImage(cardOf("B Absent")) && cardOf("B Absent")._previewReady, describe(cardOf("B Absent")));
check("a book that has a file keeps its own preview", hasImage(cardOf("C Has a file")) && !ctl().engine.status(items["C Has a file"].id).online);
// The book that has a file is never asked about: its ISBN stays "not looked up".
same("each case is known", ["A Found", "B Absent", "C Has a file", "D No ISBN", "E Wrong ISBN", "F Article"].map(title => covers.state(items[title])),
  ["have", "none", "pending", "none", "none", "none"]);
// What is kept on disk.
let folder = covers.directory;
check("covers are kept beside the previews", folder.endsWith("/cache/zoteroThumbLibrary/covers"), folder);
same("the image is kept under its ISBN", (await IOUtils.getChildren(folder)).map(path => PathUtils.filename(path)).sort(), ["9780140328721.png", "index.json"]);
let index = await IOUtils.readJSON(PathUtils.join(folder, "index.json"));
same("with what is known of each ISBN", [index["9780140328721"].file, index["9780140328721"].mime, typeof index["9780804429573"].miss], ["9780140328721.png", "image/png", "number"]);
check("the index names no item", !JSON.stringify(index).includes(items["A Found"].key) && !/Found|Dahl/.test(JSON.stringify(index)));
// Asked once: showing the collection again asks nothing more.
await show(null);
await show(collection);
await settled();
await sleep(400);
same("an answer is not asked for twice", calls.length, 2);
check("and the cover comes back from the disk", hasImage(cardOf("A Found")));
// The closer look says where the image comes from.
ctl().viewport.focus();
await ctl().select(items["A Found"].id, {});
typist()(" ");
await until(() => ctl().viewer?.open && ctl().viewer.stage.querySelector("img[data-large]")?.naturalWidth > 0, 15000);
check("the closer look names Open Library", ctl().viewer.meta.textContent.includes(t("viewerOnline")), ctl().viewer.meta.textContent);
typist()("Escape");
// With the items without a preview left out, the absent cover leaves and the found one stays.
ctl().setHideMissing(true);
await until(() => ctl().items.length === 2, 10000);
same("leaving out items without a preview keeps the book with a cover", ctl().items.map(item => item.getDisplayTitle()), ["A Found", "C Has a file"]);
ctl().setHideMissing(false);
await until(() => ctl().items.length === 6);

// ---- When the service cannot be reached ----
let book = await newItem("book", "G Unreachable", { fields: { ISBN: "9780306406157" }, collections: [collection.id] });
let late = await newItem("book", "H Later", { fields: { ISBN: "9781861972712" }, collections: [collection.id] });
await until(() => ctl().items.length === 8);
await until(() => calls.length >= 3, 15000);
await sleep(600);
check("after a failure the service is left alone for ten minutes", covers.pausedUntil - Date.now() > 9 * 60000, covers.pausedUntil - Date.now());
same("and nothing more is asked meanwhile", calls.length, 3);
check("the failure is not recorded as an absent cover", !(await IOUtils.readJSON(PathUtils.join(folder, "index.json")))["9780306406157"]);

// ---- The request the plugin would really make ----
// Sent to the counting server of this computer: no cookie, no referrer, and the answer is read as bytes.
let beforeReal = (await hits()).length;
let real = await covers._fetch(`http://127.0.0.1:${SERVER}/cover-test`);
same("the plugin's own request reads the status and the bytes", [real.status, String.fromCharCode(...real.bytes)], [200, "counted"]);
check("and it is the only one that left", (await hits()).slice(beforeReal).filter(line => line !== "connection").join() === "GET /cover-test", (await hits()).slice(beforeReal));

// ---- Switched off again ----
Zotero.Prefs.set("libraryIconView.onlineCovers", false);
await until(() => cardOf("A Found") && !hasImage(cardOf("A Found")) && cardOf("A Found")._previewReady, 15000);
check("off again: the cover is no longer shown", !hasImage(cardOf("A Found")));
let count = calls.length;
await show(null);
await show(collection);
await settled();
await sleep(400);
same("and nothing is asked", calls.length, count);
// The settings pane empties covers with the cache.
await covers.empty();
same("emptied, nothing remains of them", await IOUtils.exists(folder), false);
same("no error is logged", errors(), []);
return results;
