// Image checks that can run honestly in the browser, without the trained model.
//
// Two things this module will NOT do:
//  - predict a disease (the ResNet50 weights are not in the repo, so demo mode never shows a diagnosis);
//  - compute NDVI. NDVI = (NIR - Red) / (NIR + Red) needs a near-infrared band, which an ordinary
//    RGB photo does not record. What it reports instead is VARI, a visible-band greenness index
//    (Gitelson et al. 2002), and the UI labels it as VARI.

export interface PixelImage {
  width: number;
  height: number;
  data: Uint8ClampedArray | number[]; // RGBA, row-major
}

export interface QualityReport {
  greenCoverage: number; // share of pixels with excess-green > 0.05 (chromatic coordinates)
  sharpness: number; // variance of the 4-neighbour Laplacian of the grey image
  clipped: number; // share of pixels at either end of the range
  meanLuma: number;
  problems: string[];
  accepted: boolean;
}

// Heuristic gates, not tuned on the apple dataset (it is not in the repo).
export const GATES = { minGreenCoverage: 0.15, minSharpness: 25, maxClipped: 0.2 };

const luma = (r: number, g: number, b: number) => 0.299 * r + 0.587 * g + 0.114 * b;

function excessGreen(r: number, g: number, b: number): number {
  const s = r + g + b;
  if (s === 0) return 0;
  return (2 * g - r - b) / s;
}

export function quality(img: PixelImage): QualityReport {
  const { width: w, height: h, data } = img;
  const n = w * h;
  const grey = new Float64Array(n);
  let green = 0, clipped = 0, sum = 0;
  for (let i = 0; i < n; i++) {
    const r = data[4 * i], g = data[4 * i + 1], b = data[4 * i + 2];
    const y = luma(r, g, b);
    grey[i] = y;
    sum += y;
    if (excessGreen(r, g, b) > 0.05) green++;
    if (y >= 250 || y <= 5) clipped++;
  }
  let lsum = 0, lsq = 0, m = 0;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const lap = grey[i - 1] + grey[i + 1] + grey[i - w] + grey[i + w] - 4 * grey[i];
      lsum += lap; lsq += lap * lap; m++;
    }
  }
  const sharpness = m ? lsq / m - (lsum / m) ** 2 : 0;
  const rep = { greenCoverage: green / n, sharpness, clipped: clipped / n, meanLuma: sum / n };
  const problems: string[] = [];
  if (rep.greenCoverage < GATES.minGreenCoverage) problems.push(`only ${(rep.greenCoverage * 100).toFixed(0)}% of the frame is leaf-green (gate ${GATES.minGreenCoverage * 100}%): move closer or check this is a leaf`);
  if (rep.sharpness < GATES.minSharpness) problems.push(`the image looks blurred (Laplacian variance ${rep.sharpness.toFixed(0)}, gate ${GATES.minSharpness})`);
  if (rep.clipped > GATES.maxClipped) problems.push(`${(rep.clipped * 100).toFixed(0)}% of pixels are blown out or black (gate ${GATES.maxClipped * 100}%)`);
  return { ...rep, problems, accepted: problems.length === 0 };
}

export interface VariStats { mean: number; std: number; min: number; max: number; pixels: number }

/** VARI = (G - R) / (G + R - B) over leaf-green pixels; pixels with a near-zero denominator are skipped. */
export function vari(img: PixelImage): VariStats {
  const { width: w, height: h, data } = img;
  const vals: number[] = [];
  for (let i = 0; i < w * h; i++) {
    const r = data[4 * i] / 255, g = data[4 * i + 1] / 255, b = data[4 * i + 2] / 255;
    if (excessGreen(r, g, b) <= 0.05) continue;
    const den = g + r - b;
    if (Math.abs(den) < 0.02) continue;
    vals.push(Math.max(-1, Math.min(1, (g - r) / den)));
  }
  if (!vals.length) return { mean: 0, std: 0, min: 0, max: 0, pixels: 0 };
  const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
  const std = Math.sqrt(vals.reduce((a, v) => a + (v - mean) ** 2, 0) / vals.length);
  return { mean, std, min: Math.min(...vals), max: Math.max(...vals), pixels: vals.length };
}

/** Decode a File into pixels, downscaled so the longest side is at most `maxSide`. Browser only. */
export async function decode(file: Blob, maxSide = 256): Promise<PixelImage> {
  const bmp = await createImageBitmap(file);
  const s = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
  const w = Math.max(1, Math.round(bmp.width * s)), h = Math.max(1, Math.round(bmp.height * s));
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(bmp, 0, 0, w, h);
  return { width: w, height: h, data: ctx.getImageData(0, 0, w, h).data };
}
