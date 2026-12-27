// Saved web pages drawn without their scripts and without the network, and the file an item previews.
errors();
win.resizeTo(1280, 900);
const t = (...args) => ctl().t(...args);
ctl().setSize(172);

// ---- The counting server can be reached from this Zotero: what follows is a real test ----
let before = await hits();
await hitsMark("06: control asked");
let control = await win.fetch(`http://127.0.0.1:${SERVER}/control`, { cache: "no-store" });
same("the counting server answers this Zotero", [control.status, await control.text()], [200, "counted"]);
await until(async () => (await hits()).includes("GET /control"));
check("and writes down what it receives", (await hits()).includes("GET /control") && (await hits()).includes("connection"), await hits());

// ---- A saved page that only the plugin opens ----
// It is not in Zotero's library and points at a server of its own: whatever that server
// receives, a mere connection included, was let out by the plugin.
let apartControl = await win.fetch(`http://127.0.0.1:${APART}/control`, { cache: "no-store" });
same("the second server answers too", apartControl.status, 200);
await until(async () => (await apartHits()).includes("GET /control"));
same("and has received the control alone", await apartHits(), ["connection", "GET /control"]);
let refused = ctl().pageRenderer.blocked;
let alone = await ctl().pageRenderer.render({ path: FILES["apart.html"], size: 800, type: "image/png" });
check("the page is drawn", alone?.src?.startsWith("data:image/png") && alone.width === 640 && alone.height === 800, alone && { ...alone, src: alone.src?.slice(0, 30) });
let aloneCorner = await colourAt(alone.src, 0.9, 0.9);
check("as it was saved, its scripts not run", near(aloneCorner, [207, 232, 255]), aloneCorner);
check("its requests were refused one by one", ctl().pageRenderer.blocked >= refused + 3, [refused, ctl().pageRenderer.blocked]);
let leavingAlone = await ctl().pageRenderer.render({ path: FILES["apart-leaving.html"], size: 800, type: "image/png" });
if (leavingAlone?.src) check("the page that sends itself elsewhere is drawn where it was", near(await colourAt(leavingAlone.src, 0.9, 0.9), [255, 233, 201]));
else same("the page that sends itself elsewhere is not drawn", leavingAlone?.failure, "failed");
// Late requests would have had time to arrive.
await sleep(2500);
same("the second server received nothing more: no request and no connection", await apartHits(), ["connection", "GET /control"]);

let { collection, items } = await stock("Pages", [["webpage", "A Saved page", "page.html"], ["webpage", "B Leaving page", "redirect.html"],
  ["book", "C Two files", ["atlas.pdf", "photo.png"]], ["book", "D Paper only", null], ["book", "E One file", "single.pdf"]]);
let blockedBefore = ctl().pageRenderer.blocked;
await hitsMark("06: the two saved pages are in the library");
await show(collection);
await ctl().setSort("title", 1);
await settled(60000);
await hitsMark("06: their previews are drawn");
let afterControl = (await hits()).filter(line => line !== "connection" && line !== "GET /control");
let page = cardOf("A Saved page");
check("the saved page has a preview", hasImage(page), describe(page));
let source = page._preview.querySelector("img").src;
let corner = await colourAt(source, 0.9, 0.9);
check("drawn with the page's own background", near(corner, [207, 232, 255]), corner);
check("which its script would have turned red", !near(corner, [255, 0, 0], 60), corner);
let heading = await colourAt(source, 0.5, 0.02);
check("the page is drawn from its top", near(heading, [207, 232, 255]), heading);
let shape = page._preview.querySelector("img");
same("as a sheet of 4 by 5", [shape.naturalWidth, shape.naturalHeight], [640, 800]);
check("the page tried to reach the network, and every attempt was refused", ctl().pageRenderer.blocked > blockedBefore, [blockedBefore, ctl().pageRenderer.blocked]);
same("the server received nothing from it: no image, style, script, frame, fetch, beacon or preconnection",
  (await hits()).filter(line => line !== "GET /control").filter((line, index, all) => !(line === "connection" && index < before.length + 2)).filter(line => line !== "connection"), []);
let connections = (await hits()).filter(line => line === "connection").length;
same("not even a connection, beyond the control's own", connections, (await hits()).filter(line => line === "GET /control").length);
// The page that redirects itself: it may be drawn as saved or not at all, but it does not leave.
let leaving = cardOf("B Leaving page");
check("a page that sends itself elsewhere goes nowhere", !(await hits()).some(line => line.includes("/refresh")), await hits());
if (hasImage(leaving)) {
  let colour = await colourAt(leaving._preview.querySelector("img").src, 0.9, 0.9);
  check("and is drawn as it was saved", near(colour, [255, 233, 201]), colour);
}
else same("or is left without a preview", leaving._placeholder.lastChild.textContent, t("reasonFailed"));
same("Zotero itself stays online", Services.io.offline, false);
same("the engine says what the card shows", [ctl().engine.status(items["A Saved page"].id).mime, ctl().engine.status(items["A Saved page"].id).reason], ["text/html", null]);

// Switched off in the settings, saved pages are named and not drawn.
Zotero.Prefs.set("libraryIconView.snapshots", false);
await until(() => cardOf("A Saved page") && !hasImage(cardOf("A Saved page")) && cardOf("A Saved page")._previewReady, 15000);
same("switched off, a saved page says what it is", [hasImage(cardOf("A Saved page")), cardOf("A Saved page")._placeholder.lastChild.textContent], [false, t("reasonSnapshot")]);
check("other previews are untouched", hasImage(cardOf("E One file")));
Zotero.Prefs.set("libraryIconView.snapshots", true);
await until(() => hasImage(cardOf("A Saved page")), 30000);
check("switched on again, it is drawn again", hasImage(cardOf("A Saved page")));
same("still without a request", (await hits()).filter(line => line !== "connection" && line !== "GET /control"), []);
same("and the second server has heard nothing since", await apartHits(), ["connection", "GET /control"]);
// Zotero's own preview of the selected file and its indexing of a saved page's text are
// replaced by stand-ins in these checks (lib.js): the servers heard the plugin alone.
check("Zotero's own preview stayed closed", typeof Zotero.Reader.openPreview.own === "function", zoteroPreview.asked().length);
let pageFiles = [items["A Saved page"], items["B Leaving page"]].flatMap(item => item.getAttachments());
check("and Zotero's own reading of the two pages, to index their text",
  typeof Zotero.FullText.indexItems.own === "function" && pageFiles.every(id => zoteroIndexing.left().includes(id)), [pageFiles, zoteroIndexing.left()]);
let otherFiles = [items["C Two files"], items["E One file"]].flatMap(item => item.getAttachments());
check("while the other files were handed to Zotero's indexing as usual", otherFiles.every(id => zoteroIndexing.passed().includes(id)), [otherFiles, zoteroIndexing.passed()]);

// ---- Which file an item previews ----
let two = items["C Two files"];
let children = two.getAttachments().map(id => Zotero.Items.get(id));
let pdf = children.find(file => file.attachmentContentType === "application/pdf"), picture = children.find(file => file.attachmentContentType === "image/png");
let ratio = title => { let image = cardOf(title)._preview.querySelector("img"); return Math.round(image.naturalWidth / image.naturalHeight * 100) / 100; };
same("by default, the file Zotero would open: the PDF", [ctl().engine.status(two.id).attachmentID, ratio("C Two files")], [pdf.id, 0.75]);
let openMenu = async item => {
  await ctl().select(item.id, {});
  ctl().itemMenu.dispatchEvent(new win.Event("popupshowing"));
  await frame();
};
let entries = () => [...ctl().filePopup.children].map(child => child.localName === "menuseparator" ? "---"
  : (child.getAttribute("checked") === "true" ? "● " : "") + child.getAttribute("label"));
await openMenu(two);
same("the item menu offers the choice", [ctl().fileMenu.hidden, ctl().fileMenu.getAttribute("label"), ctl().pageSeparator.hidden], [false, t("fileMenu"), false]);
let label = file => `${file.getField("title")} — ${file.attachmentFilename}`;
same("automatic first, adding a cover last", [entries()[0], entries().slice(-2)], ["● " + t("fileAutomatic"), ["---", t("fileAddCover")]]);
same("between them, each file that can be drawn, by its title and its name", entries().slice(1, -2).sort(), [label(pdf), label(picture)].sort());
check("the names tell the files apart", label(pdf).endsWith("atlas.pdf") && label(picture).endsWith("photo.png"), [label(pdf), label(picture)]);
same("the page menu is there too, for the PDF", ctl().pageMenu.hidden, false);
// A command sent to a menu entry is delivered a moment later: its effect is waited for.
let command = async value => {
  let before = Zotero.Prefs.get("libraryIconView.previewFiles");
  [...ctl().filePopup.children].find(child => child.getAttribute("data-ziv-file") === value).dispatchEvent(new win.Event("command", { bubbles: true }));
  await until(() => Zotero.Prefs.get("libraryIconView.previewFiles") !== before, 10000);
};
await command(String(picture.id));
await until(() => ctl().engine.status(two.id)?.attachmentID === picture.id && hasImage(cardOf("C Two files")) && ratio("C Two files") === 1.52, 15000);
same("choosing the image makes it the preview", [ctl().engine.status(two.id).attachmentID, ratio("C Two files")], [picture.id, 1.52]);
same("the choice is kept by library and key", JSON.parse(Zotero.Prefs.get("libraryIconView.previewFiles")), { [`${two.libraryID}/${two.key}`]: picture.key });
await openMenu(two);
same("the menu shows it", entries().filter(entry => entry.startsWith("● ")), ["● " + label(picture)]);
same("the page menu is gone: the preview is no longer a PDF", ctl().pageMenu.hidden, true);
// The closer look follows the choice.
ctl().viewport.focus();
typist()(" ");
await until(() => ctl().viewer?.open && ctl().viewer.stage.querySelector("img[data-large]")?.naturalWidth > 0, 15000);
same("the closer look shows the chosen file", [ctl().viewer.stage.querySelector("img[data-large]").naturalWidth, ctl().viewer.pages], [640, null]);
typist()("Escape");
await openMenu(two);
await command("auto");
await until(() => ctl().engine.status(two.id)?.attachmentID === pdf.id && ratio("C Two files") === 0.75, 15000);
same("automatic brings the PDF back", [ctl().engine.status(two.id).attachmentID, Zotero.Prefs.get("libraryIconView.previewFiles")], [pdf.id, "{}"]);
// A chosen file that is deleted: the item goes back to the automatic choice.
await openMenu(two);
await command(String(picture.id));
await until(() => ctl().engine.status(two.id)?.attachmentID === picture.id, 15000);
await picture.eraseTx();
await until(() => ctl().engine.status(two.id)?.attachmentID === pdf.id && hasImage(cardOf("C Two files")), 15000);
same("when the chosen file is deleted, the item previews what Zotero would open", ctl().engine.status(two.id).attachmentID, pdf.id);

// ---- An image of one's own as the cover ----
let paper = items["D Paper only"];
check("an item without a file has no preview", !hasImage(cardOf("D Paper only")));
await openMenu(paper);
same("its menu offers only to add a cover", entries(), ["● " + t("fileAutomatic"), "---", t("fileAddCover")]);
same("and no page menu", ctl().pageMenu.hidden, true);
// The file dialog cannot be driven here: the image is given directly.
let cover = await ctl().addCoverImage(paper, FILES["jacket.png"]);
await until(() => hasImage(cardOf("D Paper only")), 15000);
check("the image becomes a file of the item", cover?.parentItemID === paper.id && cover.attachmentContentType === "image/png", cover?.id);
same("named as a cover", cover.getField("title"), t("coverTitle"));
same("and its preview", [ctl().engine.status(paper.id).attachmentID, ratio("D Paper only")], [cover.id, 0.67]);
same("the choice is kept", JSON.parse(Zotero.Prefs.get("libraryIconView.previewFiles"))[`${paper.libraryID}/${paper.key}`], cover.key);

// ---- Where the menu is not offered ----
await ctl().view.selectItems([two.id, paper.id]);
ctl().itemMenu.dispatchEvent(new win.Event("popupshowing"));
same("not for several items", [ctl().fileMenu.hidden, ctl().pageMenu.hidden, ctl().pageSeparator.hidden], [true, true, true]);
ctl().toggle();
await ctl().view.selectItems([two.id]);
ctl().itemMenu.dispatchEvent(new win.Event("popupshowing"));
same("nor in the list view", [ctl().fileMenu.hidden, ctl().pageMenu.hidden], [true, true]);
ctl().toggle();
await until(() => ctl().enabled);
same("no error is logged", errors(), []);
return results;
