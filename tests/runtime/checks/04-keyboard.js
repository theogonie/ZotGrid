// The keyboard and the mouse: typing a title, page keys, the list-or-grid shortcut, and a
// rectangle drawn from the empty space. Keys are real key events sent to whatever has focus.
errors();
win.resizeTo(1280, 900);
ctl().setSize(172);
let names = ["Abeille", "Baleine", "Belette", "Castor", "Daim", "Écureuil", "Élan", "« Faucon »", "Girafe", "Hérisson", "Ibis", "Jaguar",
  "Koala", "Loutre", "Marmotte", "Narval", "Okapi", "Pingouin", "Quetzal", "Renard", "Sanglier", "Tortue", "Urubu", "Vison", "Wapiti",
  "Xérus", "Yack", "Zèbre", "Zibeline", "Zorille", "2 éléphants", "Œil-de-bœuf"];
let { collection, items } = await stock("Keys", names.map(name => ["book", name, null]));
await show(collection);
await ctl().setSort("title", 1);
await until(() => ctl().items.length === names.length);
let order = ctl().items.map(item => item.getDisplayTitle());
let press = typist();
let selected = () => selectedTitles().join(", ");
let focusGrid = async () => { ctl().viewport.focus(); await ctl().select(ctl().items[0].id, {}); await frame(); };
await focusGrid();
check("the grid has the keyboard", ctl().root.contains(doc.activeElement), doc.activeElement?.id || doc.activeElement?.className);

// ---- Typing the start of a title ----
press("c");
await until(() => selected() === "Castor");
same("one letter goes to the first title that starts with it", selected(), "Castor");
await sleep(1100);
press("b"); press("e");
await until(() => selected() === "Belette");
same("letters typed in a row make a longer start", selected(), "Belette");
await sleep(1100);
press("e");
await until(() => selected() === "Écureuil");
same("accents do not matter", selected(), "Écureuil");
press("e");
await until(() => selected() === "Élan");
same("the same letter again goes to the next title that starts with it", selected(), "Élan");
press("e");
await until(() => selected() === "Écureuil");
same("and round again", selected(), "Écureuil");
await sleep(1100);
press("f");
await until(() => selected() === "« Faucon »");
same("what comes before the first letter is passed over", selected(), "« Faucon »");
await sleep(1100);
press("o"); press("e"); press("i");
await until(() => selected() === "Œil-de-bœuf");
same("œ is typed as oe", selected(), "Œil-de-bœuf");
await sleep(1100);
press("2");
await sleep(300);
check("a digit is left to Zotero's coloured tags when it handles it, or goes to a title", ["Œil-de-bœuf", "2 éléphants"].includes(selected()), selected());
await sleep(1100);
press("z"); press("i");
await until(() => selected() === "Zibeline");
same("a title further down is scrolled into view", selected(), "Zibeline");
let card = () => mounted().find(candidate => candidate.getAttribute("aria-selected") === "true");
let inView = () => { let rect = card().getBoundingClientRect(), port = ctl().viewport.getBoundingClientRect(); return rect.top >= port.top - 1 && rect.bottom <= port.bottom + 1; };
check("and its card is entirely visible", inView(), [card()?.getBoundingClientRect().top, ctl().viewport.getBoundingClientRect().top]);
await sleep(1100);
press("x");
await until(() => selected() === "Xérus");
press("q");
await sleep(300);
same("a start that no title has changes nothing", selected(), "Xérus");
await sleep(1100);

// ---- Page keys ----
press("Home");
await until(() => selected() === order[0]);
let layout = ctl().layout, columns = layout.columns;
let pageRows = Math.max(1, Math.floor(ctl().viewport.clientHeight / layout.rowHeight));
check("the test window holds several columns and more than one page of rows", columns >= 3 && Math.ceil(order.length / columns) > pageRows, [columns, pageRows, order.length]);
press("ArrowRight");
await until(() => selected() === order[1]);
press("PageDown");
await until(() => selected() !== order[1]);
same("Page Down moves down by the rows that fit, in the same column", selected(), order[1 + pageRows * columns]);
check("the card reached is visible", inView());
press("PageUp");
await until(() => selected() === order[1]);
same("Page Up comes back", selected(), order[1]);
for (let step = 0; step < 12; step++) press("PageDown");
await sleep(300);
let lastRow = Math.floor((order.length - 1) / columns);
same("Page Down stops in the last row, same column when there is a card there",
  selected(), order[Math.min(order.length - 1, lastRow * columns + 1)]);
press("PageUp"); press("PageUp"); press("PageUp"); press("PageUp"); press("PageUp"); press("PageUp");
await sleep(300);
same("Page Up stops in the first row", selected(), order[1]);
press("End");
await until(() => selected() === order.at(-1));
press("Home");
await until(() => selected() === order[0]);
same("Home and End still go to both ends", selected(), order[0]);

// ---- List or grid, with one shortcut ----
same("the shortcut is the letter J by default", Zotero.Prefs.get("libraryIconView.shortcutKey"), "J");
check("the button's tooltip names it", ctl().button.title.endsWith("(⇧⌘J)"), ctl().button.title);
press("j", { meta: true, shift: true });
await until(() => !ctl().enabled);
same("⇧⌘J switches to the list", [ctl().enabled, ctl().root.hidden], [false, true]);
doc.getElementById("zotero-items-tree").querySelector("[tabindex]")?.focus();
press("j", { meta: true, shift: true });
await until(() => ctl().enabled);
same("and back to the grid, from the list", [ctl().enabled, ctl().root.hidden], [true, false]);
check("the grid takes the keyboard back", ctl().root.contains(doc.activeElement));
press("j", { meta: true });
press("j", { shift: true });
await sleep(200);
same("the letter alone, or with one modifier only, does nothing", ctl().enabled, true);
Zotero.Prefs.set("libraryIconView.shortcutKey", "u");
press("j", { meta: true, shift: true });
await sleep(200);
same("another letter can be chosen: the old one stops working", ctl().enabled, true);
press("u", { meta: true, shift: true });
await until(() => !ctl().enabled);
same("and the new one works", ctl().enabled, false);
press("u", { meta: true, shift: true });
await until(() => ctl().enabled);
Zotero.Prefs.set("libraryIconView.shortcutKey", "");
press("u", { meta: true, shift: true });
await sleep(200);
same("no letter, no shortcut", ctl().enabled, true);
check("and the tooltip no longer names one", !/⇧⌘/.test((ctl().applyMode(), ctl().button.title)), ctl().button.title);
Zotero.Prefs.clearUserPref?.("extensions.zotero.libraryIconView.shortcutKey") ?? Zotero.Prefs.set("libraryIconView.shortcutKey", "J");
Zotero.Prefs.set("libraryIconView.shortcutKey", "J");
ctl().applyMode();
await show(collection);
await until(() => ctl().items.length === names.length);

// ---- A rectangle drawn from the empty space ----
ctl().viewport.scrollTop = 0;
await frame(); await frame();
let port = ctl().viewport.getBoundingClientRect();
let places = boxes();
let pointer = (type, x, y, extra = {}) => ctl().canvas.dispatchEvent(new win.PointerEvent(type, { bubbles: true, cancelable: true,
  pointerId: 7, button: 0, buttons: type === "pointerup" ? 0 : 1, clientX: port.left + x, clientY: port.top + y, ...extra }));
// From the margin above the first card to the middle of the third card of the second row.
let target = places[columns + 2];
await ctl().select(ctl().items[5].id, {});
pointer("pointerdown", 4, 4);
pointer("pointermove", 6, 6);
same("a small movement is not yet a rectangle", [!!ctl().canvas.querySelector(".ziv-marquee"), ctl().marquee?.moved], [false, false]);
pointer("pointermove", target.x + target.width / 2, target.y + target.height / 2);
let box = ctl().canvas.querySelector(".ziv-marquee");
check("the rectangle is drawn", !!box && Math.abs(box.getBoundingClientRect().width - (target.x + target.width / 2 - 4)) < 1.5
  && Math.abs(box.getBoundingClientRect().height - (target.y + target.height / 2 - 4)) < 1.5, box && [box.getBoundingClientRect().width, box.getBoundingClientRect().height]);
let touched = () => mounted().filter(candidate => candidate.getAttribute("data-marquee") === "true").map(candidate => candidate._title.textContent);
let expected = [0, 1, 2, columns, columns + 1, columns + 2].map(index => order[index]);
same("the cards it touches are marked while it is drawn", touched(), expected);
same("the selection has not changed yet", selected(), order[5]);
pointer("pointerup", target.x + target.width / 2, target.y + target.height / 2);
await until(() => selectedTitles().length === 6);
same("released, they are the selection", selectedTitles(), [...expected].sort());
same("the rectangle and the marks are gone", [!!ctl().canvas.querySelector(".ziv-marquee"), touched().length, ctl().marquee], [false, 0, null]);
await until(() => mounted().filter(candidate => candidate.getAttribute("aria-selected") === "true").length === 6, 2000);
same("the selected cards show it", mounted().filter(candidate => candidate.getAttribute("aria-selected") === "true").map(candidate => candidate._title.textContent), expected);
// With ⌘, the rectangle adds what is not selected and removes what is.
pointer("pointerdown", places[2].x + places[2].width + 8, 4, { metaKey: true });
pointer("pointermove", places[2].x + places[2].width / 2, places[2].y + 40, { metaKey: true });
pointer("pointermove", places[1].x + places[1].width / 2, places[1].y + 40, { metaKey: true });
pointer("pointerup", places[1].x + places[1].width / 2, places[1].y + 40, { metaKey: true });
await sleep(300);
same("with ⌘, cards already selected leave the selection and the others join it",
  selectedTitles(), [order[0], order[columns], order[columns + 1], order[columns + 2]].sort());
// With Shift, it only adds: here the third card, and the first one stays.
pointer("pointerdown", places[2].x + places[2].width + 8, 4, { shiftKey: true });
pointer("pointermove", places[2].x + places[2].width / 2, places[2].y + 40, { shiftKey: true });
pointer("pointerup", places[2].x + places[2].width / 2, places[2].y + 40, { shiftKey: true });
await until(() => selectedTitles().length === 5);
same("with Shift, cards are added", selectedTitles(), [order[0], order[2], order[columns], order[columns + 1], order[columns + 2]].sort());
// A click on the empty space, without movement, clears the selection.
pointer("pointerdown", 4, 4);
pointer("pointerup", 4, 4);
await until(() => selectedTitles().length === 0);
same("a click on the empty space selects nothing", selectedTitles(), []);
// A press on a card is not the start of a rectangle: cards are dragged.
let cardElement = mounted()[0];
cardElement.dispatchEvent(new win.PointerEvent("pointerdown", { bubbles: true, pointerId: 8, button: 0, buttons: 1,
  clientX: port.left + places[0].x + 20, clientY: port.top + places[0].y + 20 }));
same("a press on a card starts no rectangle", ctl().marquee ?? null, null);
// Drawing towards the bottom edge scrolls the grid.
pointer("pointerdown", 4, 4);
pointer("pointermove", 300, ctl().viewport.clientHeight - 4);
let atFirst = ctl().marquee.ids.size;
await until(() => ctl().viewport.scrollTop > 100 && ctl().marquee.ids.size > atFirst, 8000);
check("near the bottom edge, the grid scrolls under the pointer", ctl().viewport.scrollTop > 100, ctl().viewport.scrollTop);
check("and the rectangle takes in the cards that arrive", ctl().marquee.ids.size > atFirst, [atFirst, ctl().marquee.ids.size]);
let taken = ctl().marquee.ids.size;
pointer("pointerup", 300, ctl().viewport.clientHeight - 4);
await until(() => selectedTitles().length === taken);
check("released, all of them are selected, the first card included", selectedTitles().length === taken && selectedTitles().includes(order[0]), [taken, selectedTitles().length]);
ctl().viewport.scrollTop = 0;
win.ZoteroPane.itemsView.selection.clearSelection();
same("no error is logged", errors(), []);
return results;
