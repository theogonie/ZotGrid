// What Zotero does by itself, with the plugin switched off. Run it with:
//   python3 tests/runtime/run.py --script tests/runtime/zotero-alone.js
// 1. Forty items are created and a file is imported into each at once, as the checks do.
//    Zotero selects each new item and lists its files while the import is still saving
//    them, and its item pane then logs errors of its own. The checks leave those messages
//    out (see errors() in lib.js); this is the evidence that they do not come from the plugin.
// 2. Saved web pages are added and selected, as a person would. Zotero opens each of them by
//    itself twice: its item pane previews the selected file, and it reads the text of a file
//    just added in a hidden browser, to index it. Either can let a request that the page
//    makes reach the web, so the checks replace both by stand-ins (zoteroPreview and
//    zoteroIndexing in lib.js) and count what the plugin lets out. Here both are put back.
//    Connections that carry no request are counted as well.
// It returns how many of each message were logged and what the counting server received;
// both vary from run to run, and a slow or busy computer shows more.
const { AddonManager } = ChromeUtils.importESModule("resource://gre/modules/AddonManager.sys.mjs");
let addon = await AddonManager.getAddonByID(PLUGIN_ID);
await addon.disable();
await until(() => !win.ZoteroIconView);
win.resizeTo(1500, 1100);
// Zotero's own preview and indexing are put back for this script, and the setting that closes the preview reopened.
zoteroPreview.on();
zoteroIndexing.on();
Zotero.Prefs.set("showAttachmentPreview", true);
let out = { pluginActive: (await AddonManager.getAddonByID(PLUGIN_ID)).isActive, grid: !!doc.getElementById("ziv-root"),
  rounds: 0, newItemSelectedByZotero: 0, logged: {} };
let collection = await newCollection("Alone");
let pane = win.ZoteroPane;
await pane.collectionsView.selectCollection(collection.id);
await sleep(500);
let seen = Zotero.__zotgridSeen = Math.max(0, ...Services.console.getMessageArray().map(message => message.microSecondTimeStamp));
let files = ["atlas.pdf", "article.pdf", "photo.png", "wide.png", "tall.png", "book.epub", "page.html", "locked.pdf"];
for (let round = 0; round < 40; round++) {
  let item = await newItem(round % 2 ? "book" : "artwork", "Alone " + round, { collections: [collection.id] });
  let file = attach(FILES[files[round % files.length]], item);
  if (pane.getSelectedItems().some(selected => selected.id === item.id)) out.newItemSelectedByZotero++;
  await file;
  await sleep(round % 4 ? 0 : 120);
  out.rounds++;
}
await sleep(1500);
// Read unfiltered, straight from the console.
for (let message of Services.console.getMessageArray()) {
  if (message.microSecondTimeStamp <= seen) continue;
  let text = String(message.message);
  if (!/attachmentRow\.js|Failed to load preview for attachment/.test(text)) continue;
  let kind = text.replace(/1\/[A-Z0-9]{8}/g, "1/KEY").split("\n")[0].replace(/ \{file.*/, "").slice(0, 140);
  out.logged[kind] = (out.logged[kind] || 0) + 1;
}

// ---- 2. Saved web pages, created and selected as the checks do ----
// Observed on 27 December 2026, in Zotero 10.0.11 on macOS:
// - With the plugin switched off, one round in forty of this script had the counting server
//   receive "GET /pixel.png", an image the saved page names, while Zotero logged that its
//   preview's Content-Security-Policy had blocked the page's style sheet and images. Seen in
//   each of three runs; either the preview or the indexing may have let it out.
// - In two of fifteen runs of the whole checks, where the plugin is active and the preview
//   already replaced, the server received the same request at the moment a saved page was added. The log of the server (printed when a
//   check fails) showed that it had been opened by the hidden browser in which Zotero reads
//   the page's text, 12 ms after that browser started, while the plugin was drawing nothing
//   and had refused every request of the pages it had drawn. Repeating the same steps alone
//   did not show it again: 300 pages added with the plugin switched off, 220 with it on.
out.savedPages = { rounds: 0, roundsWithARequest: 0, received: {}, connections: 0, blockedByZoterosPreview: 0 };
let received = (await hits()).length;
errors();
for (let round = 0; round < 40; round++) {
  let item = await newItem("webpage", "Alone page " + round, { collections: [collection.id] });
  let attached = await attach(FILES["page.html"], item);
  // Half of the rounds leave the selection to Zotero, which selects what was just added.
  if (round % 2) await pane.selectItem(round % 4 === 1 ? item.id : attached.id);
  await sleep(round % 3 ? 700 : 2200);
  let lines = (await hits()).slice(received);
  received += lines.length;
  let requests = lines.filter(line => line !== "connection");
  // A connection that carries no request is counted too: the page asks for one in its head.
  out.savedPages.connections += lines.length - requests.length;
  out.savedPages.rounds++;
  if (requests.length) out.savedPages.roundsWithARequest++;
  for (let line of requests) out.savedPages.received[line] = (out.savedPages.received[line] || 0) + 1;
}
out.savedPages.blockedByZoterosPreview = errors().filter(line => line.includes("Content-Security-Policy")).length;
// Zotero indexes the text of each file a few seconds after it was added: the last ones are waited for.
await sleep(9000);
out.savedPages.connections += (await hits()).slice(received).filter(line => line === "connection").length;
Zotero.Prefs.set("showAttachmentPreview", false);
zoteroPreview.off();
zoteroIndexing.off();
await addon.enable();
await until(() => ctl()?.root, 20000);
return out;
