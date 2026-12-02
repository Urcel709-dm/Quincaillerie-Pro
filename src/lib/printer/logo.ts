// Logo en points noir et blanc pour l'imprimante à tickets (image « raster » ESC/POS).

export type Raster = {
  /** Largeur en points, multiple de 8. */
  width: number;
  height: number;
  /** Un bit par point, ligne par ligne, 1 = noir. */
  data: Uint8Array;
};

/** Dimensions maximales du logo, en points, selon le papier (58 mm : 384 points utiles, 80 mm : 576). */
export function logoBox(paperWidth: 58 | 80): { width: number; height: number } {
  return paperWidth === 58 ? { width: 192, height: 96 } : { width: 288, height: 112 };
}

/**
 * Convertit des pixels RGBA en points noirs et blancs. Un pixel transparent ou
 * clair reste blanc ; seuls les pixels sombres sont imprimés.
 */
export function toRaster(rgba: ArrayLike<number>, width: number, height: number): Raster {
  const bytesPerRow = Math.ceil(width / 8);
  const data = new Uint8Array(bytesPerRow * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const alpha = (rgba[i + 3] ?? 0) / 255;
      // Mélange avec un fond blanc, puis luminance.
      const mix = (value: number) => value * alpha + 255 * (1 - alpha);
      const luminance = 0.299 * mix(rgba[i] ?? 255) + 0.587 * mix(rgba[i + 1] ?? 255) + 0.114 * mix(rgba[i + 2] ?? 255);
      if (luminance < 160) data[y * bytesPerRow + (x >> 3)]! |= 0x80 >> (x & 7);
    }
  }
  return { width: bytesPerRow * 8, height, data };
}

/** Lit un logo (data URL) et le prépare pour le papier choisi. Nul si l'image est illisible. */
export async function logoRaster(dataUrl: string, paperWidth: 58 | 80): Promise<Raster | null> {
  if (!dataUrl.startsWith('data:image/')) return null;
  try {
    const image = new Image();
    image.src = dataUrl;
    await image.decode();
    const box = logoBox(paperWidth);
    const scale = Math.min(box.width / image.naturalWidth, box.height / image.naturalHeight, 1);
    // Largeur arrondie au multiple de 8 : l'image est alors dessinée sans bande en trop.
    const width = Math.max(8, Math.floor((image.naturalWidth * scale) / 8) * 8);
    const height = Math.max(1, Math.round((image.naturalHeight * width) / image.naturalWidth));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) return null;
    context.fillStyle = '#fff';
    context.fillRect(0, 0, width, height);
    context.drawImage(image, 0, 0, width, height);
    return toRaster(context.getImageData(0, 0, width, height).data, width, height);
  } catch {
    return null;
  }
}
