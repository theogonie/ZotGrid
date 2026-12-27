// The grid on a small made-up shelf: previews of every kind, what is written under a card,
// the two sizes of preview, and the items without a preview that can be left out.
errors();
const t = (...args) => ctl().t(...args);
// Room for every card of the shelf at once.
win.resizeTo(1500, 1100);
let shelf = await newCollection("Shelf");
let inShelf = { collections: [shelf.id] };
let atlas = await newItem("book", "Atlas of plates", { creator: "Mercator", date: "1595", fields: { publisher: "Duisburg Press" }, tags: ["maps", "latin"], ...inShelf });
await attach(FILES["atlas.pdf"], atlas);
let article = await newItem("journalArticle", "Field notes", { creator: "Humboldt", date: "1807", fields: { publicationTitle: "Annals of Travel" }, ...inShelf });
await attach(FILES["article.pdf"], article);
let photo = await newItem("artwork", "Harbour at dusk", { date: "1921", ...inShelf });
await attach(FILES["photo.png"], photo);
let wide = await newItem("artwork", "Panorama", inShelf);
await attach(FILES["wide.png"], wide);
let tall = await newItem("artwork", "Tower", inShelf);
await attach(FILES["tall.png"], tall);
let novel = await newItem("book", "Novel with a cover", { creator: "Sand", date: "1846", ...inShelf });
await attach(FILES["book.epub"], novel);
let web = await newItem("webpage", "Saved page", inShelf);
await attach(FILES["page.html"], web);
let paper = await newItem("book", "Paper only", { creator: "Montaigne", date: "1580", ...inShelf });
let locked = await newItem("report", "Locked report", inShelf);
await attach(FILES["locked.pdf"], locked);
let note = new Zotero.Item("note");
note.libraryID = userLibrary;
note.setNote("<h1>Reading list</h1><p>Three books to find.</p>");
note.setCollections([shelf.id]);
await note.saveTx();

await show(shelf);
check("the grid is shown", ctl().enabled && !ctl().root.hidden);
await settled();
same("the header counts the items", ctl().count.textContent, t("count", 10));
let titles = mounted().map(card => card._title.textContent).sort();
same("every item has a card", titles, ["Atlas of plates", "Field notes", "Harbour at dusk", "Locked report", "Novel with a cover",
  "Panorama", "Paper only", "Reading list", "Saved page", "Tower"].sort());
for (let title of ["Atlas of plates", "Field notes", "Harbour at dusk", "Panorama", "Tower", "Novel with a cover", "Saved page"]) {
  check(`"${title}" shows an image`, hasImage(cardOf(title)), describe(cardOf(title)));
}
for (let title of ["Paper only", "Locked report", "Reading list"]) {
  check(`"${title}" shows no image`, !hasImage(cardOf(title)), describe(cardOf(title)));
}
same("the locked PDF says why", cardOf("Locked report")._placeholder.lastChild.textContent, t("reasonEncrypted"));

// ---- The cache: WebP, two sizes, in its own folder ----
let engine = ctl().engine;
same("previews are kept as WebP", engine.diskFormat, "webp");
same("with a reduced copy of 320 pixels", engine.smallSize, 320);
check("the cache folder is the new one", engine._diskDirectory.endsWith("/cache/zoteroThumbLibrary/v2"), engine._diskDirectory);
let cacheFiles = async () => (await IOUtils.getChildren(engine._diskDirectory)).map(path => PathUtils.filename(path)).filter(name => /\.(webp|png)$/.test(name)).sort();
await until(async () => (await cacheFiles()).length >= 14);
let files = await cacheFiles();
same("each of the 7 previews has two files, full and reduced", [files.filter(name => /^[0-9a-f]{32}\.webp$/.test(name)).length,
  files.filter(name => /^[0-9a-f]{32}\.s\.webp$/.test(name)).length, files.length], [7, 7, 14]);
let head = await IOUtils.read(PathUtils.join(engine._diskDirectory, files[0]), { maxBytes: 16 });
same("a cache file is a WebP image", String.fromCharCode(...head.slice(0, 4)) + String.fromCharCode(...head.slice(8, 12)), "RIFFWEBP");
check("the earlier PNG cache folder is gone", !(await IOUtils.exists(engine._legacyDirectory)));
let usage = await engine.diskUsage();
same("the engine counts 7 previews on disk", usage.previews, 7);
check("and their size", usage.bytes > 1000, usage);

// ---- The size of preview follows the size of the cards ----
same("device pixels per CSS pixel in this test", win.devicePixelRatio, 2);
same("cards of 172 px at 2x ask for the full preview", engine.tier, "large");
check("its image comes from the full file", /\/[0-9a-f]{32}\.webp\?/.test(cardOf("Atlas of plates")._preview.querySelector("img").src),
  cardOf("Atlas of plates")._preview.querySelector("img").src);
ctl().setSize(120);
await until(() => engine.tier === "small");
same("cards of 120 px ask for the reduced copy", engine.tier, "small");
await until(() => /\.s\.webp\?/.test(cardOf("Atlas of plates")?._preview.querySelector("img")?.src || ""));
let small = cardOf("Atlas of plates")._preview.querySelector("img");
check("the card now shows the reduced file", /\/[0-9a-f]{32}\.s\.webp\?/.test(small.src), small.src);
await until(() => small.naturalWidth > 0);
check("which is at most 320 pixels", small.naturalWidth <= 320 && small.naturalHeight <= 320 && Math.max(small.naturalWidth, small.naturalHeight) === 320,
  [small.naturalWidth, small.naturalHeight]);
check("and still sharp for its card", small.naturalHeight >= small.getBoundingClientRect().height * win.devicePixelRatio * 0.9,
  [small.naturalHeight, small.getBoundingClientRect().height]);
ctl().setSize(172);
await until(() => engine.tier === "large" && /\/[0-9a-f]{32}\.webp\?/.test(cardOf("Atlas of plates")?._preview.querySelector("img")?.src || ""));
same("back at 172 px the full preview returns", engine.tier, "large");
same("no new file was needed for either size", (await cacheFiles()).length, 14);

// ---- What is written under a card ----
let lines = title => cardOf(title)._lines.filter(line => !line.hidden).map(line => line.textContent);
same("by default: author and year", lines("Atlas of plates"), ["Mercator · 1595"]);
let rowHeight = ctl().layout.rowHeight;
same("a row is the preview, the title and one line", rowHeight, 172 + 100);
// Through the options button, as a person would.
// A command sent to a menu entry is delivered a moment later: its effect is waited for,
// or the next opening of the menu would replace the entry before it is heard.
let choose = async (attribute, value) => {
  let state = () => [Zotero.Prefs.get("libraryIconView.captionFields"), Zotero.Prefs.get("libraryIconView.wall"), Zotero.Prefs.get("libraryIconView.hideNoPreview")].join("|");
  let before = state();
  ctl().openOptionsMenu();
  let entry = [...ctl().optionsMenu.children].find(child => child.getAttribute(attribute) === value);
  entry.dispatchEvent(new win.Event("command", { bubbles: true }));
  await until(() => state() !== before, 10000);
  ctl().optionsMenu.hidePopup?.();
  await frame();
};
ctl().openOptionsMenu();
same("the options menu lists the four kinds of information, the wall, the hiding and the settings",
  [...ctl().optionsMenu.children].map(child => child.getAttribute("data-ziv-field") || child.getAttribute("data-ziv-option") || (child.localName === "menuseparator" ? "-" : "title")),
  ["title", "creator", "year", "publication", "tags", "-", "wall", "hide", "-", "settings"]);
same("the ones in use are ticked", [...ctl().optionsMenu.children].filter(child => child.getAttribute("checked") === "true").map(child => child.getAttribute("data-ziv-field")),
  ["creator", "year"]);
ctl().optionsMenu.hidePopup?.();
await choose("data-ziv-field", "publication");
await choose("data-ziv-field", "tags");
same("the setting keeps the four kinds", Zotero.Prefs.get("libraryIconView.captionFields"), "creator,year,publication,tags");
await until(() => lines("Atlas of plates").length === 3);
same("a book: author and year, publisher, tags", lines("Atlas of plates"), ["Mercator · 1595", "Duisburg Press", "latin · maps"]);
same("an article: its journal", lines("Field notes"), ["Humboldt · 1807", "Annals of Travel", ""]);
same("rows grow by two lines", ctl().layout.rowHeight, 172 + 130);
let caption = cardOf("Atlas of plates").querySelector(".ziv-caption");
same("and the caption with them", Math.round(caption.getBoundingClientRect().height), 32 + 3 * 15);
check("the tooltip names everything", cardOf("Atlas of plates").title === "Atlas of plates\nMercator · 1595\nDuisburg Press\nlatin · maps", cardOf("Atlas of plates").title);
for (let field of ["creator", "year", "publication", "tags"]) await choose("data-ziv-field", field);
await until(() => lines("Atlas of plates").length === 0);
same("title only: no line under it", lines("Atlas of plates"), []);
same("and shorter rows", ctl().layout.rowHeight, 172 + 85);
same("the tooltip still names the author and the year", cardOf("Atlas of plates").title, "Atlas of plates\nMercator · 1595");
ctl().setFields(["year"]);
await until(() => lines("Atlas of plates").length === 1);
same("the year alone", lines("Atlas of plates"), ["1595"]);
ctl().setFields(["creator", "year"]);
await until(() => lines("Atlas of plates")[0] === "Mercator · 1595");

// ---- Items without a preview can be left out ----
await choose("data-ziv-option", "hide");
same("the setting is kept", Zotero.Prefs.get("libraryIconView.hideNoPreview"), true);
await until(() => ctl().items.length === 7, 15000);
same("only the items with an image remain", mounted().map(card => card._title.textContent).sort(),
  ["Atlas of plates", "Field notes", "Harbour at dusk", "Novel with a cover", "Panorama", "Saved page", "Tower"]);
same("the header says how many are left out", ctl().count.textContent, t("count", 7) + " · " + t("hiddenCount", 3));
// A file added to a hidden item brings it back.
let added = await attach(FILES["jacket.png"], paper);
await until(() => ctl().items.some(item => item.id === paper.id), 15000);
check("an item that gains a file comes back", ctl().items.some(item => item.id === paper.id));
await added.eraseTx();
await until(() => !ctl().items.some(item => item.id === paper.id), 15000);
check("and leaves again without it", !ctl().items.some(item => item.id === paper.id));
await choose("data-ziv-option", "hide");
await until(() => ctl().items.length === 10);
same("unticked, every item is back", ctl().count.textContent, t("count", 10));
await settled();
same("no error is logged", errors(), []);
return results;
