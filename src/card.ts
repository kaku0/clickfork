import { GIFEncoder, applyPalette, quantize } from "gifenc";
import type { Entry } from "./report.js";

const colors = {
  broken: "#ff9792",
  same: "#80deae",
  changed: "#fac476",
  uncertain: "#c3afff",
  skipped: "#a6acb4",
};
const paper = "#111316";
const ink = "#f3f5f7";
const lime = "#ccf774";
const subtle = "#bac1cb";

async function image(base64: string) {
  const img = new Image();
  img.src = "data:image/jpeg;base64," + base64;
  await img.decode();
  return img;
}

// A shareable clip contains only these painted pixels. Never serialize the
// original report, the rest of the exploration, prompts or local run settings.
export async function makeCard(frames: Entry[], format: "gif" | "png", signal: AbortSignal): Promise<Blob> {
  const last = frames.at(-1)!;
  await document.fonts.ready;
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d", { alpha: false, willReadFrequently: format === "gif" })!;
  const gif = format === "gif" ? GIFEncoder() : null;
  const margin = 36;
  const gap = 22;
  const top = 144;
  const caption = 54;
  let panel = 0;
  let height = 0;

  function text(
    value: string,
    x: number,
    y: number,
    size: number,
    weight: number,
    color: string,
    width: number,
    right = false
  ) {
    ctx.fillStyle = color;
    ctx.font = `${weight} ${size}px Geist, sans-serif`;
    ctx.textBaseline = "middle";
    ctx.textAlign = right ? "right" : "left";
    if (ctx.measureText(value).width > width) {
      const letters = Array.from(value);
      let lo = 0,
        hi = letters.length;
      while (lo < hi) {
        const mid = Math.ceil((lo + hi) / 2);
        if (ctx.measureText(letters.slice(0, mid).join("") + "…").width <= width) lo = mid;
        else hi = mid - 1;
      }
      value = letters.slice(0, lo).join("") + "…";
    }
    ctx.fillText(value, x, y);
  }

  function paintPanel(img: HTMLImageElement, frame: Entry, side: "Before" | "After") {
    const left = side === "Before";
    const x = left ? margin : margin + panel + gap;
    const color = left ? subtle : colors[frame.grade];
    const facts = left ? frame.left : frame.right;
    const fact = (facts.find((f) => f.kind === "added" && f.different) ?? facts[0])?.text;
    const outcome =
      !frame.steps.length && frame.grade === "same"
        ? ""
        : (fact ?? (frame.title === "Click stopped working" && !left ? "No visible effect" : frame.title));
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(x, top, panel, height + caption, 16);
    ctx.clip();
    ctx.fillStyle = "#212429";
    ctx.fillRect(x, top, panel, height + caption);
    text(side, x + 20, top + 28, 19, 650, ink, 76);
    text(outcome, x + panel - 18, top + 28, 17, 510, color, panel - 120, true);
    const scale = Math.min(panel / img.width, height / img.height);
    const w = Math.round(img.width * scale),
      h = Math.round(img.height * scale);
    ctx.drawImage(img, x + (panel - w) / 2, top + caption + (height - h) / 2, w, h);
    ctx.restore();
  }

  const sequence = gif ? frames : [last];
  for (const [index, frame] of sequence.entries()) {
    signal.throwIfAborted();
    if (!frame.before || !frame.after) throw new Error("Missing image pair");
    const [before, after] = await Promise.all([image(frame.before), image(frame.after)]);
    if (!index) {
      const narrow = before.height > before.width;
      panel = narrow ? 412 : 633;
      height = Math.min(narrow ? 890 : 620, Math.round((before.height * panel) / before.width));
      canvas.width = margin * 2 + panel * 2 + gap;
      canvas.height = top + height + caption + margin;
      ctx.imageSmoothingQuality = "high";
    }
    const width = canvas.width;
    ctx.fillStyle = paper;
    ctx.fillRect(0, 0, width, canvas.height);
    ctx.fillStyle = lime;
    ctx.save();
    ctx.translate(margin, 28);
    ctx.fill(new Path2D("M2 2 27 13l-11 3L12 28Z M17 19l3-3 9 9-3 3Z M22 2h3v6h-3zm5 6 4-4 2 2-4 4z"));
    ctx.restore();
    text("clickfork", margin + 39, 45, 28, 710, ink, 140);
    const path = last.steps.join("  →  ") || "Open page";
    text(path, width - margin, 45, 20, 520, subtle, width - 295, true);
    const label = frame.steps.at(-1);
    const step = frame.steps.length;
    const heading = label ? `${step}.  ${label}` : "Open page";
    text(heading, margin, 103, 37, 650, ink, width - 385);
    text(frame.title, width - margin, 103, 23, 620, colors[frame.grade], 285, true);
    paintPanel(before, frame, "Before");
    paintPanel(after, frame, "After");

    if (gif) {
      const pixels = ctx.getImageData(0, 0, width, canvas.height).data;
      const palette = quantize(pixels, 256);
      gif.writeFrame(applyPalette(pixels, palette), width, canvas.height, {
        palette,
        delay: frame === last ? 3200 : 1400,
      });
      // Give the dialog a chance to repaint or cancel between frames.
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  }
  signal.throwIfAborted();
  if (gif) {
    gif.finish();
    return new Blob([gif.bytes()], { type: "image/gif" });
  }
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("Could not encode PNG"))), "image/png")
  );
}
