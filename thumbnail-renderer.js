/* SPDX-License-Identifier: AGPL-3.0-or-later */
/* Runs in a dedicated document: PDF.js needs a DOM, canvas, and font loader.
   thumbnails.js opens that document (thumbnail-renderer.html) in a hidden
   browser, one for each of its render lanes, and calls
   window.LibraryThumbnailRenderer.render() there for a page of a PDF or for
   an image. PDF.js is Zotero's own copy, the one its reader uses: the
   addresses below belong to Zotero, not to this plugin, and may move. */
import * as pdfjsLib from "resource://zotero/reader/pdf/build/pdf.mjs";

// Where Zotero keeps PDF.js and what it needs: character maps, standard fonts,
// image decoders, colour profiles.
const PDF_ROOT = "resource://zotero/reader/pdf/";
pdfjsLib.GlobalWorkerOptions.workerSrc = PDF_ROOT + "build/pdf.worker.mjs";

// PDF.js's display renderer schedules drawing with requestAnimationFrame. Gecko
// throttles that API in this deliberately invisible document to roughly 1 Hz.
// This document has no displayed animation: use cancellable message tasks here
// so drawing still yields between chunks without waiting for a hidden repaint.
// Keep display intent (including optional-content layers) and leave every actual
// Zotero window's animation scheduler unchanged.
// The replacement is undone when the document unloads.
function installBackgroundFrameScheduler(targetWindow) {
  const channel = new targetWindow.MessageChannel();
  const callbacks = new Map();
  const originalRequest = targetWindow.requestAnimationFrame;
  const originalCancel = targetWindow.cancelAnimationFrame;
  let nextID = 0;
  let closed = false;
  const request = callback => {
    if (typeof callback !== "function") throw new TypeError("Animation callback must be a function");
    if (closed) return 0;
    const id = ++nextID;
    callbacks.set(id, callback);
    channel.port2.postMessage(id);
    return id;
  };
  const cancel = id => { callbacks.delete(Number(id)); };
  channel.port1.onmessage = event => {
    const callback = callbacks.get(event.data);
    if (!callback || closed) return;
    callbacks.delete(event.data);
    callback(targetWindow.performance.now());
  };
  const dispose = () => {
    if (closed) return;
    closed = true;
    callbacks.clear();
    channel.port1.onmessage = null;
    channel.port1.close();
    channel.port2.close();
    if (targetWindow.requestAnimationFrame === request) targetWindow.requestAnimationFrame = originalRequest;
    if (targetWindow.cancelAnimationFrame === cancel) targetWindow.cancelAnimationFrame = originalCancel;
    targetWindow.removeEventListener("unload", dispose);
  };
  targetWindow.requestAnimationFrame = request;
  targetWindow.cancelAnimationFrame = cancel;
  targetWindow.addEventListener("unload", dispose, { once: true });
}
installBackgroundFrameScheduler(window);

// One render at a time in this document. What is in progress is kept here so
// that cancelRendering() can stop it; renderGeneration counts the
// cancellations, so that a render knows it was cancelled while it waited.
let activeLoadingTask = null;
let activeRenderTask = null;
let activeRangeTransport = null;
let renderGeneration = 0;
let pdfWorker = null;

// The PDF.js worker of this document, started for the first PDF and again
// after one was destroyed.
function getPDFWorker() {
  if (!pdfWorker || pdfWorker.destroyed) {
    pdfWorker = new pdfjsLib.PDFWorker({ verbosity: 0 });
  }
  return pdfWorker;
}

// Stop a worker (the current one by default); the next PDF starts another.
function destroyPDFWorker(worker = pdfWorker) {
  if (pdfWorker === worker) pdfWorker = null;
  try { worker?.destroy(); } catch (_) {}
}

// Stop whatever is in progress. thumbnails.js calls it, as cancel(), when it
// gives up on a render or on this document; it also runs when the document
// unloads.
function cancelRendering() {
  renderGeneration++;
  activeRangeTransport?.abort();
  try { activeRenderTask?.cancel(); } catch (_) {}
  try { activeLoadingTask?.destroy().catch(() => {}); } catch (_) {}
  destroyPDFWorker();
}
window.addEventListener("unload", cancelRendering, { once: true });

// A canvas of whole pixels, at least one each way.
function canvasFor(width, height) {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.ceil(width));
  canvas.height = Math.max(1, Math.ceil(height));
  return canvas;
}

// One canvas as a data URL. The encoding is done off the main thread (toBlob):
// toDataURL holds that thread for some twenty milliseconds per WebP preview, and
// every other preview being made waits behind it. An encoder that lacks the
// type answers with PNG.
function dataURL(canvas, type, quality) {
  if (typeof canvas.toBlob !== "function" || typeof FileReader !== "function") {
    return Promise.resolve(quality === undefined ? canvas.toDataURL(type) : canvas.toDataURL(type, quality));
  }
  return new Promise((resolve, reject) => {
    const read = blob => {
      if (!blob) return reject(new Error("The preview could not be encoded"));
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(reader.error || new Error("The preview could not be encoded"));
      reader.readAsDataURL(blob);
    };
    // The pixels are copied when toBlob is called: the canvas may be reused at once.
    if (quality === undefined) canvas.toBlob(read, type);
    else canvas.toBlob(read, type, quality);
  });
}

// The image a drawn canvas is kept as: its data URL in the requested type (WebP
// when the engine asks for it), and, when a small size is asked for, a second,
// reduced copy for dense grids. The two are encoded at the same time.
async function encoded(canvas, { type = "image/png", quality, smallSize = 0 } = {}) {
  const width = canvas.width, height = canvas.height;
  const full = dataURL(canvas, type, quality);
  const longest = Math.max(width, height);
  let small = null;
  const made = [];
  try {
    if (smallSize > 0 && longest > smallSize) {
      // Halve until the last step is less than a halving: a single large reduction
      // drops detail that text pages need.
      let current = canvas;
      for (;;) {
        const side = Math.max(current.width, current.height);
        const scale = side / 2 > smallSize ? 0.5 : smallSize / side;
        const next = canvasFor(Math.max(1, Math.round(current.width * scale)), Math.max(1, Math.round(current.height * scale)));
        made.push(next);
        const context = next.getContext("2d", { alpha: false });
        context.imageSmoothingEnabled = true;
        context.imageSmoothingQuality = "high";
        context.drawImage(current, 0, 0, next.width, next.height);
        current = next;
        if (scale !== 0.5) break;
      }
      small = { src: dataURL(current, type, quality), width: current.width, height: current.height };
      small.src.catch(() => {});
    }
    const result = { src: await full, width, height };
    if (small) result.small = { ...small, src: await small.src };
    return result;
  }
  finally { for (const each of made) each.width = each.height = 0; }
}

// A PDF over 512 KiB is read in pieces of 64 KiB, as PDF.js asks for them; a
// smaller one is read whole. Reading by pieces takes IOUtils, which only a
// privileged document has, and the range transport of PDF.js.
const PDF_RANGE_CHUNK_SIZE = 64 * 1024;
const PDF_SMALL_FILE_LIMIT = 512 * 1024;
const supportsLocalPDFRange = typeof IOUtils !== "undefined"
  && typeof IOUtils.read === "function" && typeof pdfjsLib.PDFDataRangeTransport === "function";

// What PDF.js is given to read a local file: {data} for a small one, or a
// transport that reads the pieces it asks for. path and size are those
// thumbnails.js found; onError is called when a piece cannot be read. A read
// shorter than expected means that the file changed meanwhile.
async function localPDFSource(path, size, onError) {
  if (typeof path !== "string" || !Number.isSafeInteger(size) || size <= 0 || size > 256 * 1024 * 1024) {
    throw new Error("Invalid local PDF source");
  }
  // Several tiny range requests cost more than one read for ordinary short
  // articles. Reserve demand loading for files large enough to benefit from it.
  const initialLength = size <= PDF_SMALL_FILE_LIMIT ? size : PDF_RANGE_CHUNK_SIZE;
  const initialData = await IOUtils.read(path, { maxBytes: initialLength });
  if (initialData.length !== initialLength) throw new Error("PDF file changed while reading");
  if (initialData.length === size) return { data: initialData };
  const range = new class extends pdfjsLib.PDFDataRangeTransport {
    constructor() { super(size, initialData, true); this.aborted = false; }
    requestDataRange(begin, end) {
      if (this.aborted) return;
      if (!Number.isSafeInteger(begin) || !Number.isSafeInteger(end) || begin < 0 || end <= begin || end > size) {
        onError(new Error("Invalid PDF byte range"));
        return;
      }
      IOUtils.read(path, { offset: begin, maxBytes: end - begin }).then(bytes => {
        if (this.aborted) return;
        if (bytes.length !== end - begin) throw new Error("PDF file changed while reading");
        this.onDataRange(begin, bytes);
      }).catch(error => { if (!this.aborted) onError(error); });
    }
    abort() { this.aborted = true; }
  }();
  // Without both switches PDF.js eagerly fetches the rest of the book even
  // though a thumbnail only needs page one. Damaged PDFs can still request more.
  return { range, rangeChunkSize: PDF_RANGE_CHUNK_SIZE, disableStream: true, disableAutoFetch: true };
}

// One page of a PDF as an image. Resolves to what encoded() returns, with page
// (the page drawn) and pages (how many the document has), or to
// {failure: "encrypted" | "damaged"}. Rejects for any other error, and when
// the render is cancelled.
async function renderPDF({ bytes, path, size, page }, maxWidth, maxHeight, output) {
  let canvas;
  let task;
  let rejectRead;
  const generation = renderGeneration;
  // Rejects when a piece of the file cannot be read: PDF.js would wait for it.
  const readFailure = new Promise((_, reject) => { rejectRead = reject; });
  const source = supportsLocalPDFRange && path ? await localPDFSource(path, size, rejectRead) : { data: bytes };
  if (generation !== renderGeneration) {
    source.range?.abort();
    throw new Error("Thumbnail render cancelled");
  }
  activeRangeTransport = source.range || null;
  const worker = getPDFWorker();
  try {
    task = pdfjsLib.getDocument({
      ...source,
      // Each renderer handles one document at a time. Retain its worker between
      // jobs, avoiding worker startup and PDF.js initialization for every card.
      worker,
      cMapUrl: PDF_ROOT + "web/cmaps/",
      cMapPacked: true,
      standardFontDataUrl: PDF_ROOT + "web/standard_fonts/",
      wasmUrl: PDF_ROOT + "web/wasm/",
      iccUrl: PDF_ROOT + "web/iccs/",
      // Previews never execute PDF actions, scripting, or external requests.
      isEvalSupported: false,
      enableXfa: false,
      useWorkerFetch: false,
      stopAtErrors: false,
      verbosity: 0,
      maxImageSize: 32 * 1024 * 1024
    });
    activeLoadingTask = task;
    return await Promise.race([readFailure, (async () => {
      // Password-protected files produce a placeholder without asking for a password.
      const pdf = await task.promise;
      // The first page unless another was chosen; past the end, the last page.
      const pages = Number.isInteger(pdf.numPages) && pdf.numPages > 0 ? pdf.numPages : null;
      const number = Math.max(1, Math.min(pages ?? Infinity, Math.floor(Number(page)) || 1));
      const pdfPage = await pdf.getPage(number);
      const original = pdfPage.getViewport({ scale: 1 });
      const scale = Math.min(maxWidth / original.width, maxHeight / original.height);
      const viewport = pdfPage.getViewport({ scale });
      canvas = canvasFor(viewport.width, viewport.height);
      activeRenderTask = pdfPage.render({
        canvasContext: canvas.getContext("2d", { alpha: false }),
        viewport,
        background: "rgb(255,255,255)",
        annotationMode: pdfjsLib.AnnotationMode.DISABLE
      });
      await activeRenderTask.promise;
      return { ...(await encoded(canvas, output)), page: number, pages };
    })()]);
  }
  catch (error) {
    // Two outcomes the grid can explain on the card; anything else stays an error.
    if (generation === renderGeneration) {
      if (error?.name === "PasswordException") return { failure: "encrypted" };
      if (error?.name === "InvalidPDFException") return { failure: "damaged" };
    }
    throw error;
  }
  finally {
    source.range?.abort();
    if (activeRangeTransport === source.range) activeRangeTransport = null;
    activeRenderTask = null;
    if (activeLoadingTask === task) activeLoadingTask = null;
    if (canvas) canvas.width = canvas.height = 0;
    // An explicitly supplied PDFWorker is not owned by the loading task. This
    // releases PDF bytes, pages, fonts, and canvases while keeping the worker warm.
    try { await task?.destroy(); }
    catch (_) {
      // Never reuse a worker whose document resources could not be released.
      destroyPDFWorker(worker);
    }
  }
}

// An image scaled down to fit, never enlarged, on white. Resolves to what
// encoded() returns, to {failure: "damaged"} for an image that cannot be
// decoded, or to null for one without dimensions or over 32 megapixels.
async function renderImage(bytes, mime, maxWidth, maxHeight, output) {
  const url = URL.createObjectURL(new Blob([bytes], { type: mime }));
  let canvas;
  try {
    const image = new Image();
    image.src = url;
    try { await image.decode(); }
    catch (_) { return { failure: "damaged" }; }
    if (!image.naturalWidth || !image.naturalHeight
      || image.naturalWidth * image.naturalHeight > 32 * 1024 * 1024) return null;
    const scale = Math.min(maxWidth / image.naturalWidth, maxHeight / image.naturalHeight, 1);
    canvas = canvasFor(image.naturalWidth * scale, image.naturalHeight * scale);
    const ctx = canvas.getContext("2d", { alpha: false });
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    return await encoded(canvas, output);
  }
  finally {
    URL.revokeObjectURL(url);
    if (canvas) canvas.width = canvas.height = 0;
  }
}

// What thumbnails.js calls, through the window of this document.
window.LibraryThumbnailRenderer = {
  supportsLocalPDFRange,
  // Resolves to {src, width, height} (plus page and pages for a PDF, and small:
  // {src, width, height} when smallSize is given and the image is larger), to
  // {failure: "encrypted" | "damaged"} for a file that cannot be drawn, or to null.
  // type and quality choose the encoding of src: PNG unless asked otherwise.
  async render({ bytes, path, size, mime, page = 1, maxWidth = 360, maxHeight = 480, type, quality, smallSize }) {
    const output = { type: type || "image/png", quality, smallSize: Number(smallSize) || 0 };
    if (mime === "application/pdf") return renderPDF({ bytes, path, size, page }, maxWidth, maxHeight, output);
    if (mime.startsWith("image/")) return renderImage(bytes, mime, maxWidth, maxHeight, output);
    return null;
  },
  cancel: cancelRendering
};
// Says that the object above exists, for whoever listens. thumbnails.js itself
// waits for the document to load, then looks for the object.
window.dispatchEvent(new Event("library-thumbnail-renderer-ready"));
