/* Pure layout/selection helpers, shared with the dependency-free tests.
   Nothing here touches Zotero or the document: grid.js gives sizes, positions
   and plain values, and gets back where the cards go, which card a key or a
   click leads to, and how the choices kept in preferences are read and
   written. Also loaded into the settings page (prefs-pane.js).
   A "layout" is what layout() or wall() returns. The grid of equal cells has
   columns, cellWidth and rowHeight; the wall of images has rows of unequal
   cards instead. The functions that take a layout accept either. */
var LibraryGridModel = {
  // The items that get a card: no annotation, and no child (an attachment or a
  // note) whose parent is in the list too, since an expanded row of Zotero's
  // list belongs to its parent's card. A child listed alone keeps its own card.
  topLevel(items) {
    let ids = new Set(items.map(item => item.id));
    return items.filter(item => item.id && !item.isAnnotation?.()
      && (!item.parentItemID || !ids.has(item.parentItemID)));
  },
  // Thumbnail cell width in CSS pixels. Previews are rendered up to 800 px, so
  // the largest cell remains sharp on a 2x display.
  minSize: 80, maxSize: 400, defaultSize: 172,
  // A usable cell width: the default for anything but a positive number,
  // otherwise the value brought within the bounds.
  clampSize(value) {
    value = Number(value);
    if (!Number.isFinite(value) || value <= 0) value = this.defaultSize;
    return Math.max(this.minSize, Math.min(this.maxSize, value));
  },
  // Wheel and trackpad zoom are multiplicative, so equal gestures give equal
  // visual steps at every size. Gecko reports a macOS pinch as ctrl+wheel in
  // pixel mode with deltaY = -100 per unit of magnification, already in log
  // space; a held modifier with ordinary scrolling moves much farther per event.
  // deltaY and deltaMode are those of the wheel event (pixels, lines or pages);
  // pinch says that Ctrl came with the event, as it does for a trackpad pinch.
  // Returns the factor to multiply the size by, between about 0.74 and 1.35.
  zoomFactor(deltaY, deltaMode, pinch) {
    let pixels = deltaMode === 1 ? deltaY * 20 : deltaMode === 2 ? deltaY * 400 : deltaY;
    let step = -pixels * (pinch && deltaMode === 0 ? 0.01 : 0.003);
    return Math.exp(Math.max(-0.3, Math.min(0.3, step)));
  },
  // The grid of equal cells: count cards in a viewport `width` wide and `height`
  // tall, scrolled to scrollTop, with cells of `size`. captions says whether
  // titles are shown, lines how many lines follow the title. Returns the
  // geometry (columns, cellWidth, rowHeight, gap, padding, left), the height of
  // the whole canvas, and start and end: the cards to mount, which are the rows
  // in view and two more on each side.
  layout(count, width, size, scrollTop, height, captions = true, lines = 1) {
    // Without captions each card is a bare square cell in a tighter grid.
    let gap = captions ? 16 : 12, padding = captions ? 20 : 16;
    let columns = Math.max(1, Math.floor((width - padding * 2 + gap) / (size + gap)));
    // Grow cards continuously with the slider instead of stretching each row to
    // fill its width, which kept card widths fixed then jumped at column changes.
    let cellWidth = Math.max(64, Math.min(size, width - padding * 2));
    let left = Math.max(padding, (width - columns * cellWidth - (columns - 1) * gap) / 2);
    // Under the preview: the title on two lines, then one line per kind of
    // information asked for (author and year share theirs).
    let rowHeight = size + (captions ? 85 + 15 * Math.max(0, Math.min(3, lines)) : gap);
    let rows = Math.ceil(count / columns);
    let first = Math.max(0, Math.floor(scrollTop / rowHeight) - 2);
    let last = Math.min(rows, Math.ceil((scrollTop + height) / rowHeight) + 2);
    return { columns, cellWidth, rowHeight, gap, padding, left,
      start: Math.min(count, first * columns), end: Math.min(count, last * columns),
      height: rows * rowHeight + padding * 2 };
  },
  // What to remember before a layout changes, so that the same card is at the
  // top of the viewport afterwards: the first card of the first row in view
  // (index), and where that row is relative to the top of the viewport (offset,
  // negative when it is partly scrolled out). restoreAnchor() turns it back into
  // a scroll position. Null without a layout or without cards, and for a wall
  // that has no rows: one laid out while the place was empty, and asked about
  // items that came since, before it was laid out again.
  captureAnchor(layout, scrollTop, count) {
    if (!layout || !count) return null;
    if (layout.rows) {
      let found = layout.rows[this.rowAt(layout, scrollTop)];
      if (!found) return null;
      // A row whose images are above the viewport, with only its gap showing, is gone.
      if (found.top + found.height <= scrollTop && found.end < count) found = layout.rows[this.rowAt(layout, scrollTop) + 1] || found;
      return { index: found.start, offset: found.top - scrollTop };
    }
    let row = Math.max(0, Math.floor((scrollTop - layout.padding) / layout.rowHeight));
    // If the viewport starts in a row's bottom gap, that row's cards are already
    // entirely offscreen. Anchor the next row, whose first card is actually visible.
    let withinRow = scrollTop - layout.padding - row * layout.rowHeight;
    if (withinRow >= layout.rowHeight - layout.gap) row++;
    let index = Math.min(count - 1, row * layout.columns);
    let top = layout.padding + Math.floor(index / layout.columns) * layout.rowHeight;
    return { index, offset: top - scrollTop };
  },
  // Anchor the point under the pointer: the card there, and how far down its
  // row the pointer is. Zooming then keeps that row under the pointer instead of
  // pinning the top of the viewport.
  // x and y are relative to the viewport. fraction is how far down its row the
  // point is, from 0 to 1.
  captureAnchorAt(layout, scrollTop, count, x, y) {
    if (!layout || !count) return null;
    if (layout.rows) {
      let found = layout.rows[this.rowAt(layout, scrollTop + y)];
      if (!found) return null;
      let fraction = Math.max(0, Math.min(1, (scrollTop + y - found.top) / (found.height + layout.gap)));
      return { index: this.at(layout, x, scrollTop + y, count), fraction,
        offset: found.top + fraction * (found.height + layout.gap) - scrollTop };
    }
    let rows = Math.ceil(count / layout.columns);
    let position = (scrollTop + y - layout.padding) / layout.rowHeight;
    let row = Math.max(0, Math.min(rows - 1, Math.floor(position)));
    let fraction = Math.max(0, Math.min(1, position - row));
    let column = Math.max(0, Math.min(layout.columns - 1,
      Math.floor((x - layout.left) / (layout.cellWidth + layout.gap))));
    let index = Math.min(count - 1, row * layout.columns + column);
    // Outside the rows the anchored point is clamped, so record where it really is.
    return { index, fraction, offset: layout.padding + (row + fraction) * layout.rowHeight - scrollTop };
  },
  // The scroll position that puts an anchored card back where it was, in a new
  // layout, kept within what can be scrolled.
  restoreAnchor(anchor, layout, viewportHeight) {
    if (!anchor) return 0;
    if (layout.rows) {
      let found = layout.rows[this.rowOf(layout, anchor.index)];
      if (!found) return 0;
      let place = found.top + (anchor.fraction || 0) * (found.height + layout.gap);
      return Math.max(0, Math.min(place - anchor.offset, Math.max(0, layout.height - viewportHeight)));
    }
    let top = layout.padding
      + (Math.floor(anchor.index / layout.columns) + (anchor.fraction || 0)) * layout.rowHeight;
    return Math.max(0, Math.min(top - anchor.offset, Math.max(0, layout.height - viewportHeight)));
  },
  // ---- A wall of images: rows as wide as the grid, each at one height ----

  // The shape of a preview, width over height. A shape nobody knows yet is a
  // page; a banner or a strip is kept within what a row can hold.
  defaultRatio: 0.75, minRatio: 0.4, maxRatio: 2.5,
  clampRatio(value) {
    value = Number(value);
    if (!Number.isFinite(value) || value <= 0) return this.defaultRatio;
    return Math.max(this.minRatio, Math.min(this.maxRatio, value));
  },
  // Cut the previews into rows. Each row is closed where its height comes
  // closest to the size asked for, then stretched or shrunk to the full width;
  // the last row keeps that size and stays to the left.
  // ratios holds the width over height of each card. Returns the rows, each as
  // {start, end, top, height} (cards start to end, end excluded), with what
  // wall() and rowBoxes() need. A row may be up to 1.6 times as tall as asked
  // for; one that would be taller is left short of the right edge instead.
  wallRows(ratios, width, size) {
    let gap = 4, padding = 4;
    let available = Math.max(64, width - padding * 2);
    let rows = [], top = padding, start = 0, sum = 0;
    // Close the row that runs from start to end. total is the sum of its ratios:
    // the height is the one at which they fill the width, within the limits.
    let close = (end, total, last) => {
      let fit = (available - gap * (end - start - 1)) / total;
      let height = Math.max(24, Math.min(last ? Math.min(size, fit) : fit, size * 1.6));
      rows.push({ start, end, top, height });
      top += height + gap;
      start = end;
      sum = 0;
    };
    for (let index = 0; index < ratios.length; index++) {
      let ratio = ratios[index], held = index - start;
      // At the size asked for, this card would overflow the row: close the row
      // before it or after it, whichever leaves the height nearer to that size.
      if (held && (sum + ratio) * size + gap * held >= available) {
        let withIt = (available - gap * held) / (sum + ratio);
        let without = (available - gap * (held - 1)) / sum;
        if (Math.abs(without - size) < Math.abs(withIt - size) && without <= size * 1.6) close(index, sum, false);
        else { close(index + 1, sum + ratio, false); continue; }
      }
      // One image as wide as the grid is a row of its own.
      if (index === start && ratio * size >= available) { close(index + 1, ratio, false); continue; }
      sum += ratio;
    }
    if (start < ratios.length) close(ratios.length, sum, true);
    return { rows, ratios, gap, padding, available, size, height: rows.length ? top - gap + padding : padding * 2 };
  },
  // The part of a wall to draw: the rows in view and two rows' worth around them.
  // shape is what wallRows() returned. The result is a layout marked `wall`,
  // with start and end as in layout().
  wall(shape, scrollTop, height) {
    let rows = shape.rows, margin = 2 * (shape.size + shape.gap);
    let layout = { ...shape, wall: true, start: 0, end: 0, columns: 1 };
    if (!rows.length) return layout;
    let first = this.rowAt(layout, scrollTop - margin), last = this.rowAt(layout, scrollTop + height + margin);
    layout.start = rows[first].start;
    layout.end = rows[last].end;
    // What a page of arrow keys moves by, for callers that count in columns.
    layout.columns = Math.max(1, Math.round(shape.ratios.length / rows.length));
    return layout;
  },
  // The row of a wall that a height falls in (a row owns the gap beneath it),
  // or the nearest row for a height outside them all. Found by bisection.
  rowAt(layout, y) {
    let rows = layout.rows, low = 0, high = rows.length - 1;
    while (low < high) {
      let middle = (low + high) >> 1;
      if (rows[middle].top + rows[middle].height + layout.gap <= y) low = middle + 1;
      else high = middle;
    }
    return low;
  },
  // The row a card is in, in the grid or in the wall.
  rowOf(layout, index) {
    if (!layout.rows) return Math.floor(index / layout.columns);
    let rows = layout.rows, low = 0, high = rows.length - 1;
    while (low < high) {
      let middle = (low + high) >> 1;
      if (rows[middle].end <= index) low = middle + 1;
      else high = middle;
    }
    return low;
  },
  // Where each card of a wall's row is, from left to right: [{x, width}],
  // computed once and kept on the row. Whole pixels, so that neighbours never
  // leave a seam or overlap; the last card of a full row ends at the right edge.
  rowBoxes(layout, row) {
    if (row.boxes) return row.boxes;
    let boxes = [], x = layout.padding;
    let stretched = row.height * layout.ratios.slice(row.start, row.end).reduce((sum, ratio) => sum + ratio, 0)
      + layout.gap * (row.end - row.start - 1) >= layout.available - 1;
    for (let index = row.start; index < row.end; index++) {
      let next = x + layout.ratios[index] * row.height + layout.gap;
      let left = Math.round(x), right = index === row.end - 1 && stretched
        ? layout.padding + layout.available : Math.round(next) - layout.gap;
      boxes.push({ x: left, width: Math.max(1, right - left) });
      x = next;
    }
    return row.boxes = boxes;
  },
  // Where a card is drawn, in the grid or in the wall: its box, and the top and
  // full height of its row (the gap beneath included).
  rect(layout, index) {
    if (layout.rows) {
      let row = layout.rows[this.rowOf(layout, index)];
      let box = this.rowBoxes(layout, row)[index - row.start];
      return { x: box.x, y: Math.round(row.top), width: box.width, height: Math.round(row.height),
        top: row.top, span: row.height + layout.gap };
    }
    let top = layout.padding + Math.floor(index / layout.columns) * layout.rowHeight;
    return { x: layout.left + (index % layout.columns) * (layout.cellWidth + layout.gap), y: top,
      width: layout.cellWidth, height: layout.rowHeight - layout.gap, top, span: layout.rowHeight };
  },
  // The index of the card nearest to a point of the canvas, or -1 without cards.
  at(layout, x, y, count) {
    if (!count) return -1;
    if (!layout.rows) {
      let rows = Math.ceil(count / layout.columns);
      let row = Math.max(0, Math.min(rows - 1, Math.floor((y - layout.padding) / layout.rowHeight)));
      let column = Math.max(0, Math.min(layout.columns - 1,
        Math.floor((x - layout.left) / (layout.cellWidth + layout.gap))));
      return Math.min(count - 1, row * layout.columns + column);
    }
    let row = layout.rows[this.rowAt(layout, y)];
    // A wall without rows holds no card, whatever the count says.
    if (!row) return -1;
    let boxes = this.rowBoxes(layout, row);
    let best = 0, distance = Infinity;
    boxes.forEach((box, offset) => {
      let gap = x < box.x ? box.x - x : x > box.x + box.width ? x - box.x - box.width : 0;
      if (gap < distance) { distance = gap; best = offset; }
    });
    return Math.min(count - 1, row.start + best);
  },
  // The card an arrow key or a page key leads to. Up and down keep the column
  // in the grid, and in the wall go to the card above or below the middle of
  // this one.
  // index is the current card, or -1 for none (the answer is then the first
  // card, or the last for End); key is the name of the key, and viewportHeight
  // what a page key moves by. Returns an index, or -1 without cards.
  move(layout, index, key, count, viewportHeight = 0) {
    if (!count) return -1;
    let last = count - 1;
    if (index < 0) return key === "End" ? last : 0;
    if (key === "ArrowRight") return Math.min(last, index + 1);
    if (key === "ArrowLeft") return Math.max(0, index - 1);
    if (key === "Home") return 0;
    if (key === "End") return last;
    let direction = key === "ArrowDown" || key === "PageDown" ? 1 : -1;
    let paging = key === "PageDown" || key === "PageUp";
    // A wall without rows has no card above or below: stay.
    if (layout.rows && !layout.rows.length) return index;
    let here = this.rect(layout, index);
    if (!layout.rows) {
      let rows = paging ? Math.max(1, Math.floor(viewportHeight / layout.rowHeight)) : 1;
      let next = index + direction * rows * layout.columns;
      // Past either end, a page key stops in the first or last row, same column.
      if (paging && next < 0) next = index % layout.columns;
      if (paging && next > last) {
        next = Math.floor(last / layout.columns) * layout.columns + index % layout.columns;
        if (next > last) next = last;
      }
      return Math.max(0, Math.min(last, next));
    }
    let row = this.rowOf(layout, index), target;
    if (paging) {
      target = this.rowAt(layout, here.top + direction * Math.max(here.span, viewportHeight - here.span));
      if (target === row) target = row + direction;
    }
    else target = row + direction;
    if (target < 0) return paging ? this.at(layout, here.x + here.width / 2, layout.rows[0].top, count) : 0;
    if (target >= layout.rows.length) {
      return paging ? this.at(layout, here.x + here.width / 2, layout.rows[layout.rows.length - 1].top, count) : last;
    }
    return this.at(layout, here.x + here.width / 2, layout.rows[target].top, count);
  },
  // The cards a rectangle drawn on the canvas touches, as indexes in order.
  // box is {left, top, right, bottom}, its corners given in any order.
  within(layout, box, count) {
    let left = Math.min(box.left, box.right), right = Math.max(box.left, box.right);
    let top = Math.min(box.top, box.bottom), bottom = Math.max(box.top, box.bottom);
    let found = [];
    if (!count) return found;
    if (layout.rows) {
      let first = this.rowAt(layout, top), end = this.rowAt(layout, bottom);
      for (let number = first; number <= end; number++) {
        let row = layout.rows[number];
        if (!row || row.top > bottom || row.top + row.height < top) continue;
        // Never a card past the count: the wall may have been laid out for a longer list.
        this.rowBoxes(layout, row).forEach((cell, offset) => {
          if (cell.x <= right && cell.x + cell.width >= left && row.start + offset < count) found.push(row.start + offset);
        });
      }
      return found;
    }
    let rows = Math.ceil(count / layout.columns);
    let firstRow = Math.max(0, Math.floor((top - layout.padding) / layout.rowHeight));
    let lastRow = Math.min(rows - 1, Math.floor((bottom - layout.padding) / layout.rowHeight));
    for (let row = firstRow; row <= lastRow; row++) {
      let rowTop = layout.padding + row * layout.rowHeight;
      if (rowTop + layout.rowHeight - layout.gap < top) continue;
      for (let column = 0; column < layout.columns; column++) {
        let x = layout.left + column * (layout.cellWidth + layout.gap), index = row * layout.columns + column;
        if (index < count && x <= right && x + layout.cellWidth >= left) found.push(index);
      }
    }
    return found;
  },

  // ---- What is written under a card ----

  // Author and year share a line; the publication and the tags have their own.
  captionFields: ["creator", "year", "publication", "tags"],
  defaultCaptionFields: "creator,year",
  // The fields named in the preference, a comma-separated list, in the fixed
  // order above. Unknown names are dropped; no preference at all is the default.
  parseFields(text) {
    let wanted = String(text ?? this.defaultCaptionFields).split(",").map(part => part.trim());
    return this.captionFields.filter(field => wanted.includes(field));
  },
  // The same list with one field switched on or off.
  withField(fields, field, shown) {
    return this.captionFields.filter(name => name === field ? shown : fields.includes(name));
  },
  // How many lines the fields take under the title.
  captionLineCount(fields) {
    return (fields.includes("creator") || fields.includes("year") ? 1 : 0)
      + (fields.includes("publication") ? 1 : 0) + (fields.includes("tags") ? 1 : 0);
  },
  // One string per line asked for, empty when the item has nothing to say there.
  captionLines(fields, { creator = "", year = "", publication = "", tags = [] } = {}) {
    let lines = [];
    if (fields.includes("creator") || fields.includes("year")) {
      lines.push([fields.includes("creator") ? creator : "", fields.includes("year") ? year : ""].filter(Boolean).join(" · "));
    }
    if (fields.includes("publication")) lines.push(String(publication || ""));
    if (fields.includes("tags")) lines.push((tags || []).filter(Boolean).join(" · "));
    return lines;
  },

  // ---- Typing a title to go to it ----

  // Lower case, without accents, and without what comes before the first letter or digit.
  typeKey(text) {
    return String(text || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
      .replace(/œ/g, "oe").replace(/æ/g, "ae").replace(/^[^\p{L}\p{N}]+/u, "");
  },
  // The first title that starts with what was typed. The same letter typed
  // again and again goes through the titles that start with it, after `from`.
  // Returns an index into titles, or -1.
  typeAhead(titles, typed, from = -1) {
    let prefix = this.typeKey(typed);
    if (!prefix) return -1;
    let keys = titles.map(title => this.typeKey(title));
    let found = keys.findIndex(key => key.startsWith(prefix));
    let letters = Array.from(prefix);
    if (found < 0 && letters.length > 1 && letters.every(letter => letter === letters[0])) {
      for (let step = 1; step <= keys.length; step++) {
        let index = (Math.max(-1, from) + step) % keys.length;
        if (keys[index].startsWith(letters[0])) return index;
      }
    }
    return found;
  },

  // ---- Choices kept as JSON in a preference ----

  // A preference read as {"key": value}, keeping only the values the test
  // accepts; text that cannot be read gives an empty map. Entries stay in the
  // order they were set, the most recent last, which withEntry() relies on.
  parseMap(text, accept = () => true) {
    let map = {};
    try {
      let stored = JSON.parse(text || "{}");
      if (stored && typeof stored === "object" && !Array.isArray(stored)) {
        for (let [key, value] of Object.entries(stored)) if (key && accept(value)) map[key] = value;
      }
    }
    catch (_) {}
    return map;
  },
  // A preference is no place for a long text: Zotero's engine warns past 4 KiB.
  // The oldest entries are dropped until the JSON fits well within that.
  maxMapBytes: 3600,
  // A copy of the map with key set to value, or removed when value is null or
  // undefined. The key goes to the end, as the most recent. `bytes` is counted
  // in characters of the JSON, which are bytes for the keys used here.
  withEntry(map, key, value, bytes = this.maxMapBytes) {
    let next = { ...map };
    delete next[key];
    if (value !== undefined && value !== null && key) next[key] = value;
    let keys = Object.keys(next), size = JSON.stringify(next).length;
    for (let old of keys) {
      if (size <= bytes || old === key) break;
      size -= JSON.stringify(old).length + JSON.stringify(next[old]).length + 2;
      delete next[old];
    }
    return next;
  },
  // The view of each collection: {"C12": true} is the grid, false the list.
  parseModes(text) { return this.parseMap(text, value => typeof value === "boolean"); },
  // The file each item previews: {"libraryID/itemKey": "attachmentKey"}.
  parseChoices(text) { return this.parseMap(text, value => typeof value === "string" && /^[A-Z0-9]{8}$/.test(value)); },

  // ---- ISBN ----

  // The first valid ISBN of a field as 13 digits, or "": the check digit is verified.
  // An ISBN of ten digits is given in its 978 form.
  isbn(text) {
    for (let candidate of String(text || "").toUpperCase().match(/(?:97[89][\s-]?)?(?:\d[\s-]?){9}[\dX]/g) || []) {
      let digits = candidate.replace(/[\s-]/g, "");
      if (digits.length === 10) {
        let sum = 0;
        for (let place = 0; place < 10; place++) sum += (digits[place] === "X" ? 10 : Number(digits[place])) * (10 - place);
        if (sum % 11 || /X/.test(digits.slice(0, 9))) continue;
        let body = "978" + digits.slice(0, 9), check = 0;
        for (let place = 0; place < 12; place++) check += Number(body[place]) * (place % 2 ? 3 : 1);
        return body + String((10 - check % 10) % 10);
      }
      if (digits.length === 13 && !/X/.test(digits)) {
        let sum = 0;
        for (let place = 0; place < 13; place++) sum += Number(digits[place]) * (place % 2 ? 3 : 1);
        if (sum % 10 === 0) return digits;
      }
    }
    return "";
  },

  // The selection after a click on `target`. ids is the order of the grid,
  // selected the selection before the click, anchor the card a Shift-click
  // extends from. toggle (Cmd or Ctrl) adds or removes the target and keeps the
  // rest; range (Shift) selects from the anchor to the target. Returns the ids.
  selection(ids, selected, target, anchor, toggle, range) {
    let result = new Set(toggle ? selected : []);
    if (range && ids.includes(anchor)) {
      let a = ids.indexOf(anchor), b = ids.indexOf(target);
      for (let id of ids.slice(Math.min(a, b), Math.max(a, b) + 1)) result.add(id);
    }
    else if (toggle && result.has(target)) result.delete(target);
    else result.add(target);
    return [...result];
  },
  // Number of previews kept on disk (the libraryIconView.cacheLimit preference).
  // An unusable value is the default; a usable one is brought within the bounds.
  minCacheLimit: 100, maxCacheLimit: 20000, defaultCacheLimit: 2000,
  clampCacheLimit(value) {
    value = Math.floor(Number(value));
    if (!Number.isFinite(value) || value <= 0) return this.defaultCacheLimit;
    return Math.max(this.minCacheLimit, Math.min(this.maxCacheLimit, value));
  },
  // A 1-based PDF page, at most the page count when it is known.
  clampPage(value, pages) {
    value = Math.floor(Number(value));
    if (!Number.isFinite(value) || value < 1) value = 1;
    return Number.isFinite(pages) && pages >= 1 ? Math.min(value, Math.floor(pages)) : value;
  },
  // Chosen preview pages, kept as JSON in a preference: {"libraryID/key": page}.
  // The first page is the default and is never stored.
  parsePages(text) {
    let pages = {};
    try {
      let stored = JSON.parse(text || "{}");
      if (stored && typeof stored === "object" && !Array.isArray(stored)) {
        for (let [key, page] of Object.entries(stored)) {
          if (this.clampPage(page) > 1) pages[key] = this.clampPage(page);
        }
      }
    }
    catch (_) {}
    return pages;
  },
  // The same map with a page chosen for an attachment; page one removes the entry.
  withPage(pages, key, page) {
    page = this.clampPage(page);
    return this.withEntry(pages, key, page > 1 ? page : null);
  },
  // Sort choices offered above the grid: the list's visible columns in their
  // order, then common fields the list can sort by while their column is hidden,
  // and the field currently in use.
  commonSortFields: ["title", "firstCreator", "date", "dateAdded", "dateModified", "itemType"],
  // columns are those of Zotero's list, each with a dataKey and perhaps hidden
  // or disabled; current is the field the list is sorted by. Returns dataKeys.
  sortFields(columns, current) {
    columns = (columns || []).filter(column => column?.dataKey && !column.disabled);
    let keys = columns.filter(column => !column.hidden).map(column => column.dataKey);
    for (let key of [...this.commonSortFields, current]) {
      if (key && !keys.includes(key) && columns.some(column => column.dataKey === key)) keys.push(key);
    }
    return keys;
  },
  // Plain text of a note's HTML for its card, without a DOM: the end of a block
  // is a line break, tags and entities are resolved, and a long note is cut.
  noteText(html, limit = 600) {
    let named = { amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'", nbsp: " " };
    let text = String(html || "")
      .replace(/<(style|script)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, "")
      .replace(/<br\s*\/?>|<\/(?:p|div|h[1-6]|li|tr|blockquote|pre)\s*>/gi, "\n")
      .replace(/<[^>]*>/g, "")
      .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, name) => {
        if (name[0] !== "#") return named[name.toLowerCase()] ?? match;
        let code = /^#x/i.test(name) ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
        try { return String.fromCodePoint(code); } catch (_) { return match; }
      })
      .replace(/[^\S\n]+/g, " ").replace(/ ?\n ?/g, "\n").replace(/\n{2,}/g, "\n").trim();
    let characters = Array.from(text);
    return characters.length > limit ? characters.slice(0, limit).join("").trimEnd() + "…" : text;
  },
  // What a file without a preview is: a key of the strings table and, for an
  // ordinary file, its extension.
  fileKind({ mime, filename, snapshot } = {}) {
    mime = String(mime || "").toLowerCase();
    let extension = (String(filename || "").match(/\.([A-Za-z0-9]{1,8})$/)?.[1] || "").toUpperCase();
    if (mime === "application/pdf") return { key: "kindPDF" };
    if (mime === "application/epub+zip") return { key: "kindEPUB" };
    if (mime.startsWith("image/")) return { key: "kindImage" };
    if (snapshot) return { key: "kindSnapshot" };
    if (/^application\/(?:msword|rtf|vnd\.ms-|vnd\.openxmlformats-officedocument\.|vnd\.oasis\.opendocument\.)|^text\/rtf$/.test(mime)
      || /^(?:DOCX?|XLSX?|PPTX?|OD[TSP]|RTF)$/.test(extension)) return { key: "kindOffice" };
    return extension ? { key: "kindFileType", value: extension } : { key: "kindFile" };
  },
  // Why a card has no preview, as a key of the strings table. A web page is
  // named as such: it is left out on purpose, not an unknown kind of file.
  reasonKey({ reason, mime, snapshot } = {}) {
    let html = snapshot || /^(?:text\/html|application\/xhtml\+xml)$/i.test(String(mime || ""));
    return { noAttachment: "reasonNoAttachment", link: "reasonLink",
      unsupported: html ? "reasonSnapshot" : "reasonUnsupported", missing: "reasonMissing",
      empty: "reasonEmpty", tooLarge: "reasonTooLarge", encrypted: "reasonEncrypted",
      damaged: "reasonDamaged", noCover: "reasonNoCover", failed: "reasonFailed" }[reason] || "noPreview";
  }
};
// For the tests, which load this file in Node.
if (typeof module !== "undefined") module.exports = LibraryGridModel;
