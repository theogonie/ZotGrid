// Zotero 11's library tabs: each has a grid of its own, which comes and goes with it.
errors();
if (typeof win.ZoteroPane.getLibraryView !== "function") {
  check("(this Zotero has one library pane and no library tabs: nothing to check here)", true);
}
else {
  let tabs = win.Zotero_Tabs, pane = win.ZoteroPane;
  let grids = () => [...win.ZoteroIconViews.values()];
  let tabKey = typist();
  let shortcut = () => tabKey("j", { meta: true, shift: true });
  let first = pane.libraryView, firstGrid = ctl();
  if (!firstGrid.enabled) firstGrid.toggle();
  await until(() => firstGrid.enabled && firstGrid.items.length > 0);
  same("one library tab, one grid, and it is the one the window gives", [pane.libraryViews.length, grids().length, firstGrid.libraryView === first, firstGrid.enabled], [1, 1, true, true]);
  let shownFirst = firstGrid.items.length;

  // A second library tab.
  pane.newLibraryTab();
  let secondID = tabs.selectedID;
  let second = await pane.waitForLibraryView(secondID);
  await until(() => grids().length === 2 && ctl()?.libraryView === second && ctl().root?.isConnected, 10000);
  let secondGrid = ctl();
  check("a second library tab gets a grid of its own, in its own pane", grids().length === 2 && secondGrid !== firstGrid
    && second.contains(secondGrid.root) && first.contains(firstGrid.root) && !first.contains(secondGrid.root),
    [grids().length, second.contains(secondGrid.root)]);
  check("with its own button in its own toolbar", second.contains(secondGrid.button) && secondGrid.button !== firstGrid.button);
  await until(() => secondGrid.enabled && secondGrid.items.length > 0 && secondGrid.root.getClientRects().length > 0, 10000);
  same("it shows the grid, with the documents of its library", [secondGrid.enabled, secondGrid.items.length], [true, shownFirst]);
  check("and it follows the list of its own tab, not that of the first", secondGrid.view === second.itemsView && firstGrid.view === first.itemsView && second.itemsView !== first.itemsView);

  // The shortcut is taken by the tab in front only: were both grids to act on it, the
  // choice would be switched twice and nothing would change. List or grid is one choice
  // for every place (unless a view is kept for each collection), so the other tab follows.
  let was = [firstGrid.enabled, secondGrid.enabled];
  shortcut();
  await sleep(300);
  same("the shortcut switches to the list once, and the other library tab follows", [firstGrid.enabled, secondGrid.enabled, Zotero.Prefs.get("libraryIconView.enabled")], [!was[0], !was[1], false]);
  shortcut();
  await sleep(300);
  same("and back to the grid", [firstGrid.enabled, secondGrid.enabled], was);

  // What is chosen in one tab is the choice of the other: here the size of the cards.
  let sizeWas = secondGrid.size, sizeNew = sizeWas === 200 ? 240 : 200;
  secondGrid.setSize(sizeNew);
  await until(() => firstGrid.size === sizeNew && Zotero.Prefs.get("libraryIconView.size") === sizeNew, 5000);
  same("the size chosen in one library tab becomes that of the other, and the one stored", [firstGrid.size, secondGrid.size, Zotero.Prefs.get("libraryIconView.size")], [sizeNew, sizeNew, sizeNew]);
  secondGrid.setSize(sizeWas);
  await until(() => firstGrid.size === sizeWas && Zotero.Prefs.get("libraryIconView.size") === sizeWas, 5000);
  same("and back", [firstGrid.size, secondGrid.size], [sizeWas, sizeWas]);

  // Put to sleep and woken up, as Zotero does with tabs left alone for long.
  tabs.select(first.tabID);
  await sleep(400);
  tabs.unload(secondID);
  await until(() => grids().length === 1, 5000);
  // Zotero 11 itself throws when a tab is shown again in the very instant it was put to
  // sleep, with or without the plugin: a person cannot be that quick, so a moment passes.
  await sleep(300);
  check("a library tab put to sleep takes its grid with it", grids().length === 1 && secondGrid.dead && !secondGrid.root.isConnected, [grids().length, secondGrid.dead]);
  check("the first tab keeps its grid", ctl() === firstGrid && !firstGrid.dead && firstGrid.root.isConnected && firstGrid.items.length === shownFirst);
  tabs.select(secondID);
  let woken = await pane.waitForLibraryView(secondID);
  await until(() => grids().length === 2 && ctl()?.libraryView === woken && ctl().items.length > 0, 10000);
  check("woken up, it has a grid again", grids().length === 2 && ctl() !== firstGrid && !ctl().dead && ctl().items.length === shownFirst, grids().length);

  // Closed.
  let last = ctl();
  tabs.close(secondID);
  await until(() => grids().length === 1, 5000);
  check("closed, it leaves nothing behind", grids().length === 1 && last.dead && doc.querySelectorAll("#ziv-root").length === 1 && doc.querySelectorAll("#ziv-toggle").length === 1,
    [grids().length, doc.querySelectorAll("#ziv-root").length]);
  await until(() => pane.libraryView === first && tabs.selectedID === first.tabID, 5000);
  check("and the first library is in front again, with its grid", ctl() === firstGrid && firstGrid.enabled && firstGrid.root.getClientRects().length > 0);

  // Zotero keeps the last library view of a window loaded, whatever is in front: the grid stays with it.
  let item = (await Zotero.Items.getAll(Zotero.Libraries.userLibraryID)).find(one => one.isPDFAttachment?.() && one.attachmentFilename === "atlas.pdf");
  check("(the library has an open PDF to show: the one of the atlas)", !!item);
  if (item) {
    await Zotero.Reader.open(item.id);
    await until(() => tabs.selectedID !== first.tabID, 10000);
    await sleep(500);
    let readerTab = tabs.selectedID;
    tabs.unload(first.tabID);
    await sleep(500);
    same("behind a document, the only library tab is not put to sleep and keeps its grid", [pane.libraryViews.length, grids().length, ctl() === firstGrid, firstGrid.dead === true, firstGrid.root.isConnected], [1, 1, true, false, true]);
    tabs.close(readerTab);
    await until(() => tabs.selectedID === first.tabID, 5000);
    await sleep(300);
    check("back in front, it shows its documents as before", firstGrid.enabled && firstGrid.items.length === shownFirst && firstGrid.root.getClientRects().length > 0, firstGrid.items.length);
  }
}
same("no error is logged", errors(), []);
return results;
