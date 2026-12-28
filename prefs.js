// Default values of the plugin's preferences, which Zotero reads from this file
// when the plugin starts. The names keep the "libraryIconView" of the original
// plugin, so that settings survive the change of name. The code names them
// without "extensions.zotero.", which Zotero.Prefs adds.

// The grid is shown (true) or Zotero's list (false): the last choice made with
// the button or the shortcut.
pref("extensions.zotero.libraryIconView.enabled", true);
// Width of a cell in pixels, from 80 to 400.
pref("extensions.zotero.libraryIconView.size", 172);
// Titles and captions under the cards.
pref("extensions.zotero.libraryIconView.showTitles", true);
// Previews kept on disk, from 100 to 20000.
pref("extensions.zotero.libraryIconView.cacheLimit", 2000);
// PDF pages chosen as previews: {"libraryID/attachmentKey": page}.
pref("extensions.zotero.libraryIconView.previewPages", "{}");
// What is written under a card besides its title: creator, year, publication, tags.
pref("extensions.zotero.libraryIconView.captionFields", "creator,year");
// Without titles, previews fill each row from edge to edge.
pref("extensions.zotero.libraryIconView.wall", false);
// Items without a preview are left out of the grid.
pref("extensions.zotero.libraryIconView.hideNoPreview", false);
// List or grid, remembered for each collection: {"C12": true}.
pref("extensions.zotero.libraryIconView.perCollection", true);
pref("extensions.zotero.libraryIconView.viewModes", "{}");
// The file an item previews when it is not the one Zotero opens: {"libraryID/itemKey": "attachmentKey"}.
pref("extensions.zotero.libraryIconView.previewFiles", "{}");
// Book covers from Open Library: sends the ISBN of books that have no file. Off unless asked for.
pref("extensions.zotero.libraryIconView.onlineCovers", false);
// Saved web pages are drawn with their scripts and the network switched off.
pref("extensions.zotero.libraryIconView.snapshots", true);
// Previews of the collection shown are made ahead while the computer is idle.
pref("extensions.zotero.libraryIconView.prepare", true);
// The space bar shows a closer look; quickLook leaves it to the Zotero7QuickLook plugin.
pref("extensions.zotero.libraryIconView.viewer", true);
pref("extensions.zotero.libraryIconView.quickLook", false);
// List or grid: this letter with Shift and Cmd (Ctrl elsewhere). Empty for no shortcut.
pref("extensions.zotero.libraryIconView.shortcutKey", "J");
