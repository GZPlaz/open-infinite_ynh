/**
 * Read an uploaded image into a size-capped data URL (it is saved inside the
 * document, so it works offline and in exported .json files).
 */
import type { EmbeddedImage } from '../engine/branding';

export const ACCEPT_IMAGES = 'image/png,image/jpeg,image/gif,image/webp';

export class ImageError extends Error {}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new ImageError('This image could not be read.'));
    img.src = url;
  });
}

/**
 * Downscale to at most `maxDim` px on the long side and re-encode until the
 * data URL fits in `maxChars` (PNG first when `preferPng`, to keep transparency; then JPEG).
 */
export async function imageFromFile(file: File, opts: { maxDim: number; maxChars: number; preferPng?: boolean }): Promise<EmbeddedImage> {
  if (!/^image\/(png|jpeg|gif|webp)$/.test(file.type)) throw new ImageError('Choose a PNG, JPEG, GIF or WebP image.');
  if (file.size > 25_000_000) throw new ImageError('This image is too large (over 25 MB).');
  const url = URL.createObjectURL(file);
  try {
    const img = await loadImage(url);
    const w0 = img.naturalWidth;
    const h0 = img.naturalHeight;
    if (!w0 || !h0) throw new ImageError('This image is empty.');
    let scale = Math.min(1, opts.maxDim / Math.max(w0, h0));
    for (let attempt = 0; attempt < 8; attempt++) {
      const w = Math.max(1, Math.round(w0 * scale));
      const h = Math.max(1, Math.round(h0 * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new ImageError('Images are not supported in this browser.');
      if (opts.preferPng && attempt < 3) {
        ctx.drawImage(img, 0, 0, w, h);
        const png = canvas.toDataURL('image/png');
        if (png.length <= opts.maxChars) return { src: png, w, h };
      }
      // JPEG has no transparency: put it on white paper first
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);
      const jpeg = canvas.toDataURL('image/jpeg', attempt < 2 ? 0.86 : 0.75);
      if (jpeg.length <= opts.maxChars) return { src: jpeg, w, h };
      scale *= 0.75;
    }
    throw new ImageError('This image is too detailed to embed. Try a smaller one.');
  } finally {
    URL.revokeObjectURL(url);
  }
}
