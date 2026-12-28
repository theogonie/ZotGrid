// The pictures of the README, from made-up items only. Run with:
//   python3 tests/runtime/run.py --locale en-US --captures docs/images
// Forget what was logged before; errors() at the end then returns what this script caused.
errors();
win.resizeTo(1500, 1040);
await sleep(400);
const out = {};
// Write a picture of an element into the folder asked for, and note its name in the result.
const shot = async (name, element) => { out[name] = PathUtils.filename(await snapshot(PathUtils.join(CAPTURES, name), element)); };

// ---- A made-up reading room ----
let room = await newCollection("Reading room");
// A new item in the made-up collection, with one of the gallery's files when a name is given.
let add = async (type, title, file, options = {}) => {
  let item = await newItem(type, title, { ...options, collections: [room.id] });
  if (file) await attach(GALLERY[file], item);
  return item;
};
let books = [["Atlas of Quiet Rivers", "Lindqvist", "2021", "cover-0.pdf", ["maps"]], ["The Ledger of Seasons", "Moreau", "2020", "cover-1.pdf", ["to read"]],
  ["Field Notes on Glass", "Tanaka", "2017", "cover-2.pdf", []], ["Harbours and Basins", "Singh", "2015", "cover-3.pdf", ["maps", "to read"]],
  ["A Short Index of Ridges", "Alvarez", "2023", "cover-4.pdf", []], ["Margins", "Okafor", "2019", "cover-5.pdf", ["method"]]];
let items = {};
for (let [title, creator, date, file, tags] of books) {
  items[title] = await add("book", title, file, { creator, date, tags, fields: { publisher: "Imaginary Press" } });
}
let scenes = ["Ridge at Dawn", "Delta, Evening", "Island Study No. 3", "Channel Light", "Valley in Three Layers", "Shoreline", "Basin in Autumn", "Meander"];
for (let [index, title] of scenes.entries()) {
  items[title] = await add("artwork", title, `scene-${index}.png`, { creator: ["Haddad", "Ivanova", "Castillo", "Novak"][index % 4], date: String(2008 + index) });
}
let papers = [["Estimating Seasonal Flow in Made-up Basins", "Novak", "2022", "Journal of Synthetic Hydrology"],
  ["A Method for Sampling Margins", "Haddad", "2018", "Annals of Imaginary Surveys"], ["Station Records, 1950–1975", "Ivanova", "2016", "Review of Invented Archives"]];
for (let [index, [title, creator, date, publication]] of papers.entries()) {
  items[title] = await add("journalArticle", title, `paper-${index}.pdf`, { creator, date, tags: ["method"], fields: { publicationTitle: publication } });
}
items.plates = await add("book", "Plates of an Imaginary Survey", "plates.pdf", { creator: "Mercator", date: "1595", tags: ["maps"] });
items.page = await add("webpage", "Notes from a River That Does Not Exist", "saved.html", { creator: "Dupont", date: "2024", fields: { websiteTitle: "The Made-up Gazette" } });
items.paper = await add("book", "Paper-Only Edition", null, { creator: "Castillo", date: "2011" });
let note = new Zotero.Item("note");
note.libraryID = userLibrary;
note.setNote("<p>Reading notes</p><p>Rivers that do not exist still need names.</p><p>First: the Quiet Meander and its tributaries.</p><p>Compare with the atlas, plate 3.</p>");
note.setCollections([room.id]);
await note.saveTx();

// More room for the grid: Zotero's item pane is folded away.
let itemPane = doc.getElementById("zotero-item-pane");
if (itemPane) itemPane.collapsed = true;
await show(room);
if (!ctl().enabled) ctl().toggle();
await ctl().setSort("title", 1);
ctl().setCaptions(true);
ctl().setWall(false);
ctl().setSize(172);
ctl().setFields(["creator", "year", "publication"]);
await settled(60000);
await sleep(600);

// 1. Titles, with the publication under author and year; one item selected.
await ctl().select(items["Atlas of Quiet Rivers"].id, {});
ctl().viewport.scrollTop = 0;
await sleep(500);
await shot("grid-titles.png", ctl().root);

// 2. The closer look, on the third page of a PDF.
await ctl().select(items.plates.id, {});
ctl().viewport.focus();
typist()(" ");
await until(() => ctl().viewer?.open && ctl().viewer.stage.querySelector("img[data-large]")?.naturalWidth > 0, 20000);
typist()("ArrowDown"); typist()("ArrowDown");
await until(() => ctl().viewer.page === 3 && ctl().viewer.stage.querySelector("img[data-large]")?.naturalWidth > 0, 20000);
await sleep(700);
await shot("viewer.png", ctl().root);
typist()("Escape");
await until(() => !ctl().viewer.open);

// 3. Without titles: square cells.
ctl().setCaptions(false);
ctl().setSize(200);
await sleep(400);
ctl().view.selection.clearSelection();
ctl().syncSelection?.();
// The keys typed above left the keyboard's mark on a card.
doc.activeElement?.blur?.();
ctl().viewport.scrollTop = 0;
await settled(60000);
await sleep(600);
await shot("grid-minimal.png", ctl().root);

// 4. The wall of images.
ctl().setWall(true);
ctl().setSize(270);
await ctl().setSort("itemType", 1);
await settled(60000);
await sleep(900);
ctl().viewport.scrollTop = 0;
await sleep(300);
await shot("grid-wall.png", ctl().root);
ctl().setWall(false);
ctl().setCaptions(true);
ctl().setSize(172);
ctl().setFields(["creator", "year"]);
await ctl().setSort("title", 1);

// 5. The page of Zotero's settings.
let settings = Zotero.Utilities.Internal.openPreferences(ctl().constructor.paneID);
await until(() => settings?.document?.getElementById("ziv-prefs")?.querySelector("#ziv-prefs-usage")?.getAttribute("value"), 30000);
settings.resizeTo(900, 1000);
await sleep(900);
let pane = settings.document.getElementById("ziv-prefs");
pane.scrollIntoView?.({ block: "start" });
// A margin around the page, for the picture only.
pane.style.padding = "6px 22px 18px";
await sleep(400);
await shot("settings.png", pane);
pane.style.padding = "";
settings.close();
out.errors = errors();
return out;
