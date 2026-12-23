// Same downscale in Node and in the browser: area-average RGBA pixels so the longer side is at most 256.
// Feeding a 16-megapixel photo straight into MobileNet's 224 px bilinear resize aliases, and the result
// differs between tfjs backends (WebGL vs WASM); averaging first makes the two agree.
export function downscale({ data, width, height }, maxSide = 256) {
  const s = Math.max(width, height) / maxSide;
  if (s <= 1) return { data: new Uint8Array(data.buffer, data.byteOffset, data.byteLength), width, height };
  const w = Math.max(1, Math.round(width / s)), h = Math.max(1, Math.round(height / s));
  const out = new Uint8ClampedArray(w * h * 4), sx = width / w, sy = height / h;
  for (let y = 0; y < h; y++) {
    const y0 = Math.floor(y * sy), y1 = Math.max(y0 + 1, Math.floor((y + 1) * sy));
    for (let x = 0; x < w; x++) {
      const x0 = Math.floor(x * sx), x1 = Math.max(x0 + 1, Math.floor((x + 1) * sx));
      let r = 0, g = 0, b = 0, n = 0;
      for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) { const i = (yy * width + xx) * 4; r += data[i]; g += data[i + 1]; b += data[i + 2]; n++; }
      const o = (y * w + x) * 4; out[o] = r / n; out[o + 1] = g / n; out[o + 2] = b / n; out[o + 3] = 255;
    }
  }
  return { data: new Uint8Array(out.buffer), width: w, height: h }; // tfjs fromPixels wants Uint8Array
}
