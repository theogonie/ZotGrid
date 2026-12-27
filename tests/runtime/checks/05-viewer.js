// A closer look: the space bar shows the selected item large, over the grid.
errors();
win.resizeTo(1280, 900);
const t = (...args) => ctl().t(...args);
let { collection, items } = await stock("Look", [
  ["book", "A Atlas", "atlas.pdf", { creator: "Mercator", date: "1595" }], ["report", "B Report", "report.pdf"],
  ["artwork", "C Harbour", "photo.png"], ["book", "D Novel", "book.epub"], ["book", "E Paper only", null],
  ["report", "F Locked", "locked.pdf"], ["webpage", "G Page", "page.html"]]);
let note = new Zotero.Item("note");
note.libraryID = userLibrary;
note.setNote("<h1>H Note</h1><p>First line.</p><p>Second line.</p>");
note.setCollections([collection.id]);
await note.saveTx();
await show(collection);
await ctl().setSort("title", 1);
await settled();
let order = ctl().items.map(item => item.getDisplayTitle());
same("eight items, by title", order, ["A Atlas", "B Report", "C Harbour", "D Novel", "E Paper only", "F Locked", "G Page", "H Note"]);
let press = typist();
ctl().viewport.focus();
await ctl().select(items["A Atlas"].id, {});
let viewer = () => ctl().viewer;
let shown = () => viewer()?.open && !viewer().root.hidden;
let large = () => viewer().stage.querySelector("img[data-large]");
let ready = async () => { await until(() => large() && large().complete && large().naturalWidth > 0, 20000); return large(); };

press(" ");
await until(shown);
check("the space bar opens the closer look", shown());
check("it has the keyboard", doc.activeElement === viewer().root, doc.activeElement?.id);
let image = await ready();
check("a PDF page is drawn again, larger than its preview", image.naturalHeight > 800 && image.naturalHeight <= 2400, [image.naturalWidth, image.naturalHeight]);
check("and keeps its proportions", Math.abs(image.naturalWidth / image.naturalHeight - 0.75) < 0.01, [image.naturalWidth, image.naturalHeight]);
let stage = viewer().stage.getBoundingClientRect(), rect = image.getBoundingClientRect();
check("it fits the pane without being cut", rect.width <= stage.width + 0.5 && rect.height <= stage.height + 0.5 && rect.height > stage.height * 0.8, [rect.width, rect.height, stage.width, stage.height]);
check("it is sharp: at least as many pixels as it takes on screen", image.naturalHeight >= rect.height * win.devicePixelRatio * 0.95, [image.naturalHeight, rect.height]);
same("the title is named", viewer().title.textContent, "A Atlas");
same("with its author, year, page and place in the list", viewer().meta.textContent,
  ["Mercator", "1595", t("pageCurrentOf", 1, 5), t("viewerPosition", 1, 8)].join(" · "));
same("nothing was added to the cache for it", (await IOUtils.getChildren(ctl().engine._diskDirectory)).filter(path => /[0-9a-f]{32}\.[a-z]+$/.test(path) && !/\.s\.webp$/.test(path) && !/\.webp$/.test(path)).length, 0);

// ---- Pages of a PDF ----
press("ArrowDown");
await until(() => viewer().page === 2);
image = await ready();
same("the down arrow shows the next page", [viewer().page, viewer().pages], [2, 5]);
check("the page is named", viewer().meta.textContent.includes(t("pageCurrentOf", 2, 5)), viewer().meta.textContent);
press("End");
await until(() => viewer().page === 5);
press("ArrowDown");
await sleep(200);
same("it stops at the last page", viewer().page, 5);
press("ArrowUp");
await until(() => viewer().page === 4);
press("Home");
await until(() => viewer().page === 1);
same("up and Home go back", viewer().page, 1);
same("the page of the card is not changed by looking", Zotero.Prefs.get("libraryIconView.previewPages"), "{}");

// ---- From item to item ----
press("ArrowRight");
await until(() => viewer().title.textContent === "B Report");
await ready();
same("the right arrow shows the next item", [viewer().title.textContent, viewer().pages], ["B Report", 12]);
same("the grid follows underneath", selectedTitles(), ["B Report"]);
check("the closer look keeps the keyboard", doc.activeElement === viewer().root, doc.activeElement?.className);
press("ArrowRight");
await until(() => viewer().title.textContent === "C Harbour");
image = await ready();
check("an image is shown in its own size, not enlarged", image.naturalWidth === 640 && image.naturalHeight === 420, [image.naturalWidth, image.naturalHeight]);
check("an image has no page", !viewer().meta.textContent.includes("Page"), viewer().meta.textContent);
press("ArrowDown");
await sleep(200);
same("the down arrow does nothing on an image", viewer().title.textContent, "C Harbour");
press("ArrowRight");
await until(() => viewer().title.textContent === "D Novel");
await ready();
check("an EPUB shows its cover", large().naturalWidth > 0);
press("ArrowRight");
await until(() => viewer().title.textContent === "E Paper only");
await until(() => viewer().stage.querySelector(".ziv-viewer-none strong"));
check("an item without a file says so", !large() && viewer().stage.textContent.length > 0, viewer().stage.textContent);
press("ArrowRight");
await until(() => viewer().title.textContent === "F Locked");
await until(() => viewer().stage.textContent.includes(t("reasonEncrypted")), 10000);
same("a locked PDF says what it is and why it is not shown", viewer().stage.textContent, t("kindPDF") + t("reasonEncrypted"));
press("ArrowRight");
await until(() => viewer().title.textContent === "G Page");
image = await ready();
check("a saved web page is drawn too", image.naturalHeight >= 800, [image.naturalWidth, image.naturalHeight]);
press("ArrowRight");
await until(() => viewer().title.textContent === "H Note");
await until(() => viewer().stage.querySelector(".ziv-viewer-text"));
same("a note shows its text", viewer().stage.querySelector(".ziv-viewer-text").textContent, "H Note\nFirst line.\nSecond line.");
press("ArrowRight");
await sleep(200);
same("it stops at the last item", viewer().title.textContent, "H Note");
check("the place in the list follows", viewer().meta.textContent.endsWith(t("viewerPosition", 8, 8)), viewer().meta.textContent);

// ---- Leaving ----
press("a");
await sleep(200);
same("typing a letter does not move the grid behind", [shown(), selectedTitles()], [true, ["H Note"]]);
press(" ");
await until(() => !shown());
check("the space bar closes it", !shown() && viewer().root.hidden);
check("and gives the keyboard back to the card", doc.activeElement?.classList?.contains("ziv-card") && doc.activeElement._itemID === note.id, doc.activeElement?.className);
press("ArrowLeft");
await until(() => selectedTitles()[0] === "G Page");
same("arrows move in the grid again", selectedTitles(), ["G Page"]);
press(" ");
await until(shown);
press("Escape");
await until(() => !shown());
check("Escape closes it too", !shown());
press(" ");
await until(shown);
viewer().stage.dispatchEvent(new win.MouseEvent("click", { bubbles: true }));
check("a click beside the image closes it", !shown());
press(" ");
await until(shown);
await ready();
large().dispatchEvent(new win.MouseEvent("click", { bubbles: true }));
check("a click on the image does not", shown());
// Enter opens the item as a double-click does.
let opened = [], original = win.ZoteroPane.viewItems;
win.ZoteroPane.viewItems = async list => { opened.push(list.map(item => item.getDisplayTitle())); };
press("Enter");
await until(() => opened.length);
win.ZoteroPane.viewItems = original;
same("Enter closes it and opens the item", [shown(), opened], [false, [["G Page"]]]);

// ---- The settings ----
Zotero.Prefs.set("libraryIconView.viewer", false);
await ctl().select(items["A Atlas"].id, {});
press(" ");
await sleep(300);
same("switched off, the space bar no longer opens it", shown() || false, false);
Zotero.Prefs.set("libraryIconView.viewer", true);
// The item shown leaves the list: the closer look closes.
await ctl().select(items["C Harbour"].id, {});
press(" ");
await until(shown);
await items["C Harbour"].eraseTx();
await until(() => !shown(), 10000);
check("when its item leaves the list, the closer look closes", !shown());
// Switching to the list closes it.
await ctl().select(items["A Atlas"].id, {});
ctl().viewport.focus();
press(" ");
await until(shown);
ctl().toggle();
check("switching to the list closes it", !shown());
ctl().toggle();
await until(() => ctl().enabled);
same("no error is logged", errors(), []);
return results;
