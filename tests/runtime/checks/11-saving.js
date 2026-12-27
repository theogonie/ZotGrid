// While Zotero saves a file, the grid must not ask Zotero's database about it: that makes
// Zotero load a half-saved copy of the file, which its own item pane then fails to show
// ("Item data not loaded"). Every look-up of an item Zotero does not hold yet is counted.
errors();
win.resizeTo(1280, 900);
if (!ctl().enabled) ctl().toggle();
let Items = Zotero.Items, asked = [], direct = [];
// Every question the plugin itself puts to Zotero's database about an item's files.
let questions = ["getBestAttachment", "getBestAttachments", "getBestAttachmentState"].map(name => {
  let own = Zotero.Item.prototype[name];
  Zotero.Item.prototype[name] = function (...args) {
    let stack = new Error().stack;
    if (/thumbnails\.js|grid\.js|covers\.js|viewer\.js|snapshot\.js/.test(stack)) direct.push({ name, by: stack.split("\n").slice(1, 4).map(line => line.replace(/@.*\//, "@")).join(" < ") });
    return own.apply(this, args);
  };
  return [name, own];
});
let original = Object.getOwnPropertyDescriptor(Items, "getAsync");
Items.getAsync = function (ids, options) {
  let missing = [].concat(ids).filter(id => !this._objectCache[id]);
  if (missing.length) asked.push({ ids: missing, by: new Error().stack.split("\n").slice(1, 4).map(line => line.replace(/@.*\//, "@")).join(" < ") });
  return Object.getPrototypeOf(Items).getAsync.call(this, ids, options);
};
try {
  let collection = await newCollection("Saving");
  await show(collection);
  ctl().setHideMissing(true);
  // An item appears, and its file follows at once: the grid hears of the item while the file is being saved.
  let made = [];
  for (let round = 0; round < 12; round++) {
    let item = await newItem("book", "Saved " + String(round).padStart(2, "0"), { collections: [collection.id] });
    if (round % 3 === 0) await ctl().select(item.id, {}).catch(() => {});
    let files = [attach(FILES[round % 2 ? "tall.png" : "article.pdf"], item)];
    // Two files at once, now and then.
    if (round % 4 === 1) files.push(attach(FILES["photo.png"], item));
    // The grid is asked to look again in the middle of the save.
    for (let wait of [0, 1, 3, 8]) { await sleep(wait); ctl().refresh(true); ctl().engine.get(item).catch(() => {}); }
    made.push({ item, files: await Promise.all(files) });
  }
  await until(() => ctl().items.length === 12, 20000);
  await settled(60000);
  same("every item shows the preview of its file", mounted().filter(card => hasImage(card)).length, mounted().length);
  check("the files Zotero holds are whole", made.every(({ files }) => files.every(file => {
    let held = Zotero.Items.get(file.id);
    return held === file && held._loaded.itemData && held.getField("title") && held.attachmentContentType;
  })));
  same("the grid never made Zotero load a file it was still saving", asked.filter(entry => /getBestAttachments/.test(entry.by)), []);
  same("and never put that question to Zotero's database at all", direct, []);
  // The file Zotero would open is still the one shown: a PDF before an image added earlier.
  let two = made[1];
  let pdf = await attach(FILES["atlas.pdf"], two.item);
  await until(() => ctl().engine.status(two.item.id)?.attachmentID === pdf.id, 20000);
  let zotero = await two.item.getBestAttachment();
  same("the preview is of the file Zotero itself would open", [ctl().engine.status(two.item.id).attachmentID, zotero.id], [pdf.id, pdf.id]);
  for (let { item } of made.slice(2, 6)) {
    let own = await ctl().engine._bestAttachment(item), theirs = await item.getBestAttachment();
    same("as for " + item.getDisplayTitle(), own.id, theirs.id);
  }
}
finally {
  for (let [name, own] of questions) Zotero.Item.prototype[name] = own;
  if (original) Object.defineProperty(Items, "getAsync", original);
  else delete Items.getAsync;
  ctl().setHideMissing(false);
}
same("Zotero's own look-up is back in place", Items.getAsync, Object.getPrototypeOf(Items).getAsync);
same("no error is logged", errors(), []);
return results;
