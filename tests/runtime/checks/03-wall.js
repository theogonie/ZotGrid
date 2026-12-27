// The wall of images: without titles, previews fill each row from edge to edge at one height.
errors();
win.resizeTo(1280, 900);
let rows = [["artwork", "A Panorama", "wide.png"], ["artwork", "B Tower", "tall.png"], ["artwork", "C Harbour", "photo.png"],
  ["book", "D Atlas", "atlas.pdf"], ["journalArticle", "E Article", "article.pdf"], ["book", "F Cover", "cover.png"],
  ["book", "G Jacket", "jacket.png"], ["book", "H Novel", "book.epub"], ["book", "I Paper only", null],
  ["artwork", "J Panorama again", "wide.png"], ["artwork", "K Harbour again", "photo.png"], ["report", "L Report", "report.pdf"],
  ["artwork", "M Tower again", "tall.png"], ["book", "N One page", "single.pdf"], ["artwork", "O Last harbour", "photo.png"],
  ["artwork", "P Last panorama", "wide.png"], ["book", "Q Last atlas", "atlas.pdf"]];
let { collection, items } = await stock("Wall", rows);
await show(collection);
await ctl().setSort("title", 1);
await settled();
same("17 items are listed, by title", ctl().items.map(item => item.getDisplayTitle()), rows.map(row => row[1]));
same("with titles, every card has the same box", [...new Set(boxes().map(box => box.width + "x" + box.height))].length, 1);

// Through the options button.
ctl().openOptionsMenu();
[...ctl().optionsMenu.children].find(child => child.getAttribute("data-ziv-option") === "wall").dispatchEvent(new win.Event("command", { bubbles: true }));
await until(() => Zotero.Prefs.get("libraryIconView.wall") === true, 10000);
ctl().optionsMenu.hidePopup?.();
await frame();
same("asking for the wall hides the titles", [Zotero.Prefs.get("libraryIconView.wall"), Zotero.Prefs.get("libraryIconView.showTitles"), ctl().captions], [true, false, false]);
same("the grid is marked as a wall", [ctl().root.getAttribute("data-wall"), ctl().root.getAttribute("data-captions")], ["true", "false"]);
await settled();
// Shapes arrive with the images; the rows settle a moment later.
await sleep(600); await frame(); await frame();
let byRow = () => {
  let groups = new Map();
  for (let box of boxes()) groups.set(box.y, [...(groups.get(box.y) || []), box]);
  return [...groups.entries()].sort((a, b) => a[0] - b[0]).map(([y, cards]) => cards.sort((a, b) => a.x - b.x));
};
let width = () => ctl().viewport.clientWidth;
let wallChecks = label => {
  let lines = byRow(), full = lines.slice(0, -1);
  check(`${label}: several rows`, lines.length >= 3, lines.map(line => line.length));
  check(`${label}: one height per row`, lines.every(line => new Set(line.map(box => box.height)).size === 1), lines.map(line => line.map(box => box.height)));
  check(`${label}: each row starts at the left edge`, lines.every(line => line[0].x === 4), lines.map(line => line[0].x));
  check(`${label}: each full row ends at the right edge`, full.every(line => Math.abs(line.at(-1).x + line.at(-1).width - (width() - 4)) < 0.01),
    full.map(line => [line.at(-1).x + line.at(-1).width, width() - 4]));
  check(`${label}: neighbours are 4 px apart, with no seam and no overlap`,
    lines.every(line => line.every((box, index) => !index || Math.abs(box.x - line[index - 1].x - line[index - 1].width - 4) < 0.01)),
    lines.map(line => line.map((box, index) => index ? box.x - line[index - 1].x - line[index - 1].width : 0)));
  check(`${label}: rows are 4 px apart`, lines.every((line, index) => !index || Math.abs(line[0].y - lines[index - 1][0].y - lines[index - 1][0].height - 4) < 1.01),
    lines.map((line, index) => index ? line[0].y - lines[index - 1][0].y - lines[index - 1][0].height : 0));
  check(`${label}: heights stay near the size asked for`, full.every(line => line[0].height >= ctl().size * 0.6 && line[0].height <= ctl().size * 1.6),
    [ctl().size, lines.map(line => line[0].height)]);
  // Unless its images happen to fill the width, the last row keeps the size asked for and stays to the left.
  let tail = lines.at(-1), ends = tail.at(-1).x + tail.at(-1).width;
  check(`${label}: the last row is not stretched to fill`, Math.abs(ends - (width() - 4)) < 0.01 || tail[0].height <= ctl().size + 0.5,
    [tail[0].height, ends, width()]);
  return lines;
};
let lines = wallChecks("at 172 px");
// Wider images take more room, in proportion.
let shape = title => { let box = boxes().find(candidate => candidate.title === title); return box.width / box.height; };
check("a panorama is 2.5 times as wide as high (the widest allowed)", Math.abs(shape("A Panorama") - 2.5) < 0.12, shape("A Panorama"));
check("a tower is narrow", Math.abs(shape("B Tower") - 300 / 700) < 0.05, shape("B Tower"));
check("a harbour photograph keeps its 640 × 420", Math.abs(shape("C Harbour") - 640 / 420) < 0.1, shape("C Harbour"));
check("a PDF page keeps its 420 × 560", Math.abs(shape("D Atlas") - 0.75) < 0.05, shape("D Atlas"));
check("an item without a preview takes a page's place", Math.abs(shape("I Paper only") - 0.75) < 0.05, shape("I Paper only"));
// The image fills its card.
let filled = mounted().filter(hasImage).map(card => {
  let outer = card.getBoundingClientRect(), inner = card._preview.querySelector("img").getBoundingClientRect();
  return Math.abs(outer.width - inner.width) + Math.abs(outer.height - inner.height) + Math.abs(outer.x - inner.x) + Math.abs(outer.y - inner.y);
});
check("every image fills its card exactly", filled.length === 16 && filled.every(gap => gap < 0.6), filled);
same("images are cropped to fill, not letterboxed", win.getComputedStyle(cardOf("C Harbour")._preview.querySelector("img")).objectFit, "cover");

// ---- Arrow keys follow what is seen ----
ctl().viewport.focus();
let press = typist();
await ctl().select(items["A Panorama"].id, {});
let first = lines[0], second = lines[1];
press("ArrowDown");
await until(() => selectedTitles()[0] !== "A Panorama");
let below = boxes().find(box => box.title === selectedTitles()[0]);
let centre = first[0].x + first[0].width / 2;
check("the down arrow goes to the card under the middle of this one", second.some(box => box.title === below.title)
  && below.x <= centre && below.x + below.width + 4 >= centre, [centre, below]);
press("ArrowUp");
await until(() => selectedTitles()[0] === "A Panorama");
same("the up arrow comes back", selectedTitles(), ["A Panorama"]);
press("ArrowRight");
await until(() => selectedTitles()[0] === "B Tower");
same("right goes to the next card", selectedTitles(), ["B Tower"]);
press("End");
await until(() => selectedTitles()[0] === "Q Last atlas");
same("End goes to the last", selectedTitles(), ["Q Last atlas"]);
press("ArrowDown");
await sleep(150);
same("down in the last row stays on the last card", selectedTitles(), ["Q Last atlas"]);
press("Home");
await until(() => selectedTitles()[0] === "A Panorama");

// ---- The wall follows the size and the width ----
ctl().setSize(260);
await sleep(400); await settled(); await sleep(300); await frame();
wallChecks("at 260 px");
check("larger rows hold fewer cards", byRow()[0].length < first.length, [byRow()[0].length, first.length]);
ctl().setSize(110);
await sleep(400); await settled(); await sleep(300); await frame();
wallChecks("at 110 px");
win.resizeTo(900, 900);
await sleep(500); await frame(); await frame();
wallChecks("in a narrower window");
win.resizeTo(1280, 900);
ctl().setSize(172);
await sleep(500); await settled(); await sleep(300); await frame();
wallChecks("back at 172 px");

// ---- Shapes are kept, so the rows are right at once next time ----
check("the shape of each of the 16 previews is known", rows.filter(row => row[2]).every(row => ctl().ratios.has(items[row[1]].id)), [...ctl().ratios]);
ctl().saveRatios();
let shapesPath = ctl().ratiosPath();
await until(() => IOUtils.exists(shapesPath));
let stored = await IOUtils.readJSON(shapesPath);
check("and written beside the cache", Math.abs(stored[items["A Panorama"].id] - 3) < 0.01 && Math.abs(stored[items["D Atlas"].id] - 0.75) < 0.01, stored);

// ---- Titles and wall ----
ctl().captionButton.click();
await sleep(300); await frame();
same("showing the titles leaves the wall", [ctl().captions, ctl().root.getAttribute("data-wall"), Zotero.Prefs.get("libraryIconView.wall")], [true, "false", true]);
same("cards are equal again", [...new Set(boxes().map(box => box.width + "x" + box.height))].length, 1);
ctl().captionButton.click();
await sleep(300); await frame();
same("hiding them brings it back", [ctl().captions, ctl().root.getAttribute("data-wall")], [false, "true"]);
wallChecks("after the titles came and went");
ctl().setWall(false);
await sleep(300); await frame();
same("without the wall, bare previews sit in equal square cells", [ctl().root.getAttribute("data-wall"), [...new Set(boxes().map(box => box.width + "x" + box.height))]], ["false", ["172x172"]]);
ctl().setCaptions(true);
await sleep(200); await frame();
same("no error is logged", errors(), []);
return results;
