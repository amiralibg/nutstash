/// <reference lib="webworker" />
// Decodes an image and makes the size variants off the main thread.

const SIZES = [256, 1024, 2560];

self.onmessage = async (e: MessageEvent<{ id: number; file: Blob }>) => {
  const { id, file } = e.data;
  try {
    const bitmap = await createImageBitmap(file);
    const { width, height } = bitmap;
    const longest = Math.max(width, height);
    const variants: { px: number; blob: Blob }[] = [];
    for (const px of SIZES) {
      const k = Math.min(1, px / longest);
      const w = Math.max(1, Math.round(width * k)),
        h = Math.max(1, Math.round(height * k));
      const canvas = new OffscreenCanvas(w, h);
      canvas.getContext("2d")?.drawImage(bitmap, 0, 0, w, h);
      variants.push({
        px,
        blob: await canvas.convertToBlob({ type: "image/webp", quality: px > 1024 ? 0.9 : 0.82 }),
      });
      if (k === 1) break; // the original is smaller than the next size
    }
    bitmap.close();
    self.postMessage({ id, ok: true, width, height, variants });
  } catch (err) {
    self.postMessage({ id, ok: false, error: String(err) });
  }
};
