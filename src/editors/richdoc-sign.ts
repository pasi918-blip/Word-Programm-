// A drawn signature for Word and OpenDocument texts. richdoc has no such command, so a button
// joins its bottom bar (in reach on a phone), opens the pad the PDF editor uses, and hands the
// drawing over as a pasted picture: richdoc then places, sizes, undoes and saves it like any other.

import { t } from "../i18n";
import { el, injectStyle } from "./ui/dom";
import { signaturePad, type DrawnSignature } from "./ui/dialogs";

/** The subset of a richdoc editor this needs. */
interface Signable {
  isReadOnly(): boolean;
  focus(): void;
}

/** The largest a new signature is on the page, in CSS px: about 5 by 2.4 cm. */
const MAX_W = 190;
const MAX_H = 90;
/** Drawn finer than it is shown, so it prints clean. */
const SCALE = 4;
const PAD = 4;
const INK = "#0b1f5c";

const ICON =
  '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15.5 3.5l3 3L9 16l-4 1 1-4z"/><path d="M4 21c3-2 5-2 7-.5s4 1.5 9-.5"/></svg>';

/** The size a drawing takes on the page: as wide as allowed, unless it is tall. */
export function signatureSize(ratio: number): { width: number; height: number } {
  const width = Math.min(MAX_W, MAX_H / Math.max(ratio, 0.001));
  return { width: Math.max(1, Math.round(width)), height: Math.max(1, Math.round(width * ratio)) };
}

/** The strokes as a PNG with a clear background, and the size to show it at. */
function toPicture(drawn: DrawnSignature): { url: string; width: number; height: number } | null {
  const ink = signatureSize(drawn.ratio);
  const width = ink.width + 2 * PAD;
  const height = ink.height + 2 * PAD;
  const canvas = el("canvas");
  canvas.width = width * SCALE;
  canvas.height = height * SCALE;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.scale(SCALE, SCALE);
  ctx.translate(PAD, PAD);
  ctx.lineWidth = 1.8;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.strokeStyle = INK;
  for (const stroke of drawn.strokes) {
    const pts = stroke.map(([x, y]) => [x * ink.width, y * ink.width] as const);
    const [first] = pts;
    if (!first) continue;
    ctx.beginPath();
    ctx.moveTo(first[0], first[1]);
    // Through the midpoints, which rounds off the corners a finger's few samples leave.
    for (let i = 1; i < pts.length - 1; i++) {
      const [a, b] = [pts[i]!, pts[i + 1]!];
      ctx.quadraticCurveTo(a[0], a[1], (a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
    }
    const last = pts[pts.length - 1]!;
    ctx.lineTo(last[0] + (pts.length === 1 ? 0.1 : 0), last[1]);
    ctx.stroke();
  }
  return { url: canvas.toDataURL("image/png"), width, height };
}

/** The signature button of one open document. */
export class RichdocSign {
  private button: HTMLButtonElement | null = null;
  /** Where the caret last was in the document; opening the pad may take it away. */
  private caret: Range | null = null;
  private open = false;
  private disposed = false;

  constructor(private container: HTMLElement, private editor: Signable) {
    const bar = container.querySelector(".docxedit-bottombar-left");
    if (!bar) return;
    // On a narrow phone the word count gives way, or the button would slide under the zoom.
    injectStyle("omnitext-richdoc-sign-style", `
      .docxedit-bottombar-left > .ot-sign-btn, .docxedit-bottombar-left > .docxedit-bottombar-btn { flex: none; }
      .docxedit-bottombar-left:has(> .ot-sign-btn) > .docxedit-count { flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    `);
    const b = (this.button = el("button", "docxedit-bottombar-btn ot-sign-btn"));
    b.type = "button";
    b.title = t("pdfcraft.signDraw");
    b.setAttribute("aria-label", t("pdfcraft.signDraw"));
    b.innerHTML = ICON;
    b.addEventListener("mousedown", (e) => e.preventDefault()); // the caret stays in the text
    b.addEventListener("click", () => void this.sign());
    bar.appendChild(b);
    document.addEventListener("selectionchange", this.remember);
  }

  /** Android Back: closes the pad when it is open. */
  back(): boolean {
    const pad = this.container.querySelector(".ot-pcd");
    if (!this.open || !pad) return false;
    pad.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    return true;
  }

  private remember = (): void => {
    const sel = document.getSelection();
    if (this.open || !sel?.rangeCount) return;
    const range = sel.getRangeAt(0);
    if (this.regionOf(range)) this.caret = range.cloneRange();
  };

  /** The editable part of the document (body, header or footer) that holds a range. */
  private regionOf(range: Range): HTMLElement | null {
    const at = range.startContainer;
    const node = at instanceof Element ? at : at.parentElement;
    const region = node?.closest<HTMLElement>(".docxedit-doc, .docxedit-header, .docxedit-footer") ?? null;
    return region && this.container.contains(region) ? region : null;
  }

  private async sign(): Promise<void> {
    if (this.open || this.editor.isReadOnly()) return;
    this.remember();
    this.open = true;
    let drawn: DrawnSignature | null;
    try {
      drawn = await signaturePad(this.container, {
        title: t("pdfcraft.drawTitle"),
        hint: t("pdfcraft.drawHint"),
        ok: t("pdfcraft.ok"),
        cancel: t("pdfcraft.cancel"),
        clear: t("pdfcraft.clear"),
      });
    } finally {
      this.open = false;
    }
    const picture = drawn && toPicture(drawn);
    if (picture && !this.disposed && !this.editor.isReadOnly()) this.insert(picture);
  }

  private insert(picture: { url: string; width: number; height: number }): void {
    const wrap = this.container.querySelector<HTMLElement>(".docxedit-wrap");
    const sel = document.getSelection();
    if (!wrap || !sel) return;
    let range = this.caret?.startContainer.isConnected ? this.caret : null;
    let region = range && this.regionOf(range);
    if (!range || !region) {
      // Never tapped in the text: after its last words.
      const docs = this.container.querySelectorAll<HTMLElement>(".docxedit-doc");
      region = docs[docs.length - 1] ?? null;
      const last = region && Array.from(region.querySelectorAll<HTMLElement>("p, h1, h2, h3, h4, h5, h6, li")).pop();
      if (!region) return;
      range = document.createRange();
      range.selectNodeContents(last ?? region);
    }
    range.collapse(false); // beside selected words, not in their place
    this.editor.focus();
    sel.removeAllRanges();
    sel.addRange(range);
    const img = el("img");
    img.src = picture.url;
    img.alt = t("pdfcraft.signature");
    img.width = picture.width;
    img.height = picture.height;
    const data = new DataTransfer();
    data.setData("text/html", img.outerHTML);
    // While changes are being suggested richdoc leaves a paste to its tracker, which only takes
    // text. Its own Insert > Picture goes in untracked, and so does this.
    const suggesting = wrap.dataset.rdocSuggesting;
    delete wrap.dataset.rdocSuggesting;
    try {
      region.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
    } finally {
      if (suggesting !== undefined) wrap.dataset.rdocSuggesting = suggesting;
    }
  }

  dispose(): void {
    this.disposed = true;
    document.removeEventListener("selectionchange", this.remember);
    this.button?.remove();
    this.button = null;
    this.caret = null;
  }
}
