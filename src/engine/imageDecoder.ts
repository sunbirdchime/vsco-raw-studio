import UTIF from 'utif2';
import exifr from 'exifr';
import { LoadedPhoto, PhotoMetadata } from '../types/editor';

const HEIC_EXTS = ['heic', 'heif', 'hif'];
const RAW_EXTS = ['dng', 'tif', 'tiff', 'cr2', 'cr3', 'nef', 'arw', 'orf', 'rw2', 'raf', 'pef', 'srw'];

export const ACCEPTED_FILE_TYPES =
  '.jpg,.jpeg,.png,.webp,.avif,.heic,.heif,.hif,.dng,.tif,.tiff,.cr2,.nef,.arw,.orf,.rw2,.raf,image/*';

function getExtension(fileName: string): string {
  const parts = fileName.toLowerCase().split('.');
  return parts.length > 1 ? parts[parts.length - 1] : '';
}

function formatShutterSpeed(exposureTime?: number): string | undefined {
  if (!exposureTime || exposureTime <= 0) return undefined;
  if (exposureTime >= 1) return `${exposureTime.toFixed(1)}s`;
  const denom = Math.round(1 / exposureTime);
  return `1/${denom}s`;
}

async function extractExif(file: File | Blob): Promise<Partial<PhotoMetadata>> {
  try {
    const data = await exifr.parse(file, {
      tiff: true,
      exif: true,
      gps: false,
      translateValues: true,
    });
    if (!data) return {};
    const make = data.Make ? String(data.Make).trim() : '';
    const model = data.Model ? String(data.Model).trim() : '';
    const camera =
      model && make && model.toLowerCase().startsWith(make.toLowerCase())
        ? model
        : [make, model].filter(Boolean).join(' ') || undefined;

    return {
      camera,
      lens: data.LensModel ? String(data.LensModel).trim() : undefined,
      iso: typeof data.ISO === 'number' ? data.ISO : undefined,
      aperture: typeof data.FNumber === 'number' ? `f/${data.FNumber.toFixed(1)}` : undefined,
      shutter: formatShutterSpeed(data.ExposureTime),
      focalLength:
        typeof data.FocalLength === 'number'
          ? `${Math.round(data.FocalLength)}mm`
          : undefined,
      dateTaken: data.DateTimeOriginal
        ? new Date(data.DateTimeOriginal).toLocaleDateString()
        : undefined,
    };
  } catch {
    return {};
  }
}

async function blobToCanvas(blob: Blob, maxDimension = 4096): Promise<HTMLCanvasElement> {
  const bitmap = await createImageBitmap(blob);
  const scale =
    Math.max(bitmap.width, bitmap.height) > maxDimension
      ? maxDimension / Math.max(bitmap.width, bitmap.height)
      : 1;
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const h = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close();
  return canvas;
}

/**
 * Scans raw binary bytes for the largest embedded JPEG stream (SOI 0xFFD8 .. EOI 0xFFD9).
 * Works reliably across Apple ProRAW DNG, Leica DNG, Adobe DNG, CR2, NEF, ARW, and RAF files!
 */
function extractLargestEmbeddedJpeg(bytes: Uint8Array): Blob | null {
  let bestStart = -1;
  let bestEnd = -1;
  let bestSize = 0;

  for (let i = 0; i < bytes.length - 4; i++) {
    // Look for JPEG SOI marker followed by APP0/APP1/DQT/DHT/SOF (0xFF 0xE0..0xFE or 0xDB/0xC0/0xC4)
    if (
      bytes[i] === 0xff &&
      bytes[i + 1] === 0xd8 &&
      bytes[i + 2] === 0xff &&
      (bytes[i + 3] >= 0xc0 && bytes[i + 3] <= 0xfe)
    ) {
      // Find matching EOI (0xFF 0xD9) scanning forward up to 25MB
      const maxSearch = Math.min(bytes.length - 1, i + 25_000_000);
      let j = i + 2;
      let valid = true;
      while (j < maxSearch - 1) {
        if (bytes[j] !== 0xff) {
          j++;
          continue;
        }
        const marker = bytes[j + 1];
        if (marker === 0xd9) {
          const end = j + 2;
          const size = end - i;
          if (size > bestSize && size > 8192) {
            bestSize = size;
            bestStart = i;
            bestEnd = end;
          }
          i = end - 1;
          break;
        }
        // Standalone markers
        if (marker === 0x00 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) {
          j += 2;
          continue;
        }
        // Start of scan (SOS) — scan directly for EOI skipping stuffed bytes
        if (marker === 0xda) {
          const len = (bytes[j + 2] << 8) | bytes[j + 3];
          j += 2 + len;
          while (j < maxSearch - 1) {
            if (bytes[j] === 0xff && bytes[j + 1] === 0xd9) {
              break;
            }
            j++;
          }
          continue;
        }
        // Standard length-prefixed segment
        if (j + 3 >= maxSearch) {
          valid = false;
          break;
        }
        const segLen = (bytes[j + 2] << 8) | bytes[j + 3];
        if (segLen < 2) {
          valid = false;
          break;
        }
        j += 2 + segLen;
      }
      if (!valid) continue;
    }
  }

  if (bestStart >= 0 && bestEnd > bestStart) {
    return new Blob([bytes.slice(bestStart, bestEnd)], { type: 'image/jpeg' });
  }
  return null;
}

/**
 * Simple bilinear Bayer CFA demosaic for uncompressed 12/14/16-bit DNG sensor data
 * with auto gray-world white balance and filmic sRGB gamma transfer.
 */
function demosaicBayerToCanvas(
  rawBuf: Uint8Array,
  width: number,
  height: number,
  bitsPerSample: number,
  maxDimension = 4096
): HTMLCanvasElement {
  const is16 = bitsPerSample > 8;
  const maxVal = (1 << Math.min(16, bitsPerSample)) - 1;
  const view = is16 ? new DataView(rawBuf.buffer, rawBuf.byteOffset, rawBuf.byteLength) : null;

  const sampleAt = (x: number, y: number): number => {
    const cx = Math.max(0, Math.min(width - 1, x));
    const cy = Math.max(0, Math.min(height - 1, y));
    const idx = cy * width + cx;
    if (is16 && view && idx * 2 + 1 < rawBuf.byteLength) {
      return view.getUint16(idx * 2, true) / maxVal;
    }
    return (rawBuf[idx] ?? 0) / 255;
  };

  // Downsample step if sensor is huge
  const step = Math.max(1, Math.ceil(Math.max(width, height) / maxDimension));
  const outW = Math.floor(width / step);
  const outH = Math.floor(height / step);
  const rgbFloat = new Float32Array(outW * outH * 3);

  let sumR = 0;
  let sumG = 0;
  let sumB = 0;

  for (let oy = 0; oy < outH; oy++) {
    const y = oy * step;
    for (let ox = 0; ox < outW; ox++) {
      const x = ox * step;
      const evenY = (y & 1) === 0;
      const evenX = (x & 1) === 0;
      let r = 0, g = 0, b = 0;

      // RGGB Bayer pattern
      if (evenY && evenX) {
        r = sampleAt(x, y);
        g = (sampleAt(x - 1, y) + sampleAt(x + 1, y) + sampleAt(x, y - 1) + sampleAt(x, y + 1)) * 0.25;
        b = (sampleAt(x - 1, y - 1) + sampleAt(x + 1, y - 1) + sampleAt(x - 1, y + 1) + sampleAt(x + 1, y + 1)) * 0.25;
      } else if (evenY && !evenX) {
        g = sampleAt(x, y);
        r = (sampleAt(x - 1, y) + sampleAt(x + 1, y)) * 0.5;
        b = (sampleAt(x, y - 1) + sampleAt(x, y + 1)) * 0.5;
      } else if (!evenY && evenX) {
        g = sampleAt(x, y);
        r = (sampleAt(x, y - 1) + sampleAt(x, y + 1)) * 0.5;
        b = (sampleAt(x - 1, y) + sampleAt(x + 1, y)) * 0.5;
      } else {
        b = sampleAt(x, y);
        g = (sampleAt(x - 1, y) + sampleAt(x + 1, y) + sampleAt(x, y - 1) + sampleAt(x, y + 1)) * 0.25;
        r = (sampleAt(x - 1, y - 1) + sampleAt(x + 1, y - 1) + sampleAt(x - 1, y + 1) + sampleAt(x + 1, y + 1)) * 0.25;
      }

      const idx = (oy * outW + ox) * 3;
      rgbFloat[idx] = r;
      rgbFloat[idx + 1] = g;
      rgbFloat[idx + 2] = b;
      sumR += r;
      sumG += g;
      sumB += b;
    }
  }

  // Gentle auto white balance + sRGB gamma encoding
  const avg = (sumR + sumG + sumB) / 3;
  const gR = sumR > 1e-4 ? Math.min(2.2, Math.max(0.6, avg / sumR)) : 1;
  const gG = sumG > 1e-4 ? Math.min(2.2, Math.max(0.6, avg / sumG)) : 1;
  const gB = sumB > 1e-4 ? Math.min(2.2, Math.max(0.6, avg / sumB)) : 1;

  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d')!;
  const imgData = ctx.createImageData(outW, outH);
  const out = imgData.data;

  const toSRGB = (v: number) => {
    const c = Math.max(0, Math.min(1, v));
    return Math.round(Math.pow(c, 1 / 2.2) * 255);
  };

  for (let i = 0, j = 0; i < rgbFloat.length; i += 3, j += 4) {
    out[j] = toSRGB(rgbFloat[i] * gR);
    out[j + 1] = toSRGB(rgbFloat[i + 1] * gG);
    out[j + 2] = toSRGB(rgbFloat[i + 2] * gB);
    out[j + 3] = 255;
  }

  ctx.putImageData(imgData, 0, 0);
  return canvas;
}

async function decodeRawOrTiff(
  buffer: ArrayBuffer,
  ext: string
): Promise<{ canvas: HTMLCanvasElement; decodeNote: string }> {
  const bytes = new Uint8Array(buffer);

  // 1. Try UTIF2 TIFF/DNG IFD decoding first
  try {
    const ifds = UTIF.decode(buffer);
    if (ifds && ifds.length > 0) {
      // Pick the highest-resolution standard RGB IFD first (Photometric 2 = RGB, 6 = YCbCr)
      let bestRgbIfd: any = null;
      let bestRgbArea = 0;
      let bestCfaIfd: any = null;
      let bestCfaArea = 0;

      for (const rawIfd of ifds) {
        const ifd = rawIfd as any;
        const w = ifd.width || (Array.isArray(ifd.t256) ? ifd.t256[0] : Number(ifd.t256 || 0));
        const h = ifd.height || (Array.isArray(ifd.t257) ? ifd.t257[0] : Number(ifd.t257 || 0));
        const photo = Array.isArray(ifd.t262) ? ifd.t262[0] : Number(ifd.t262 ?? 2);
        const area = w * h;
        if (photo === 32803) {
          // CFA Bayer RAW IFD
          if (area > bestCfaArea) {
            bestCfaArea = area;
            bestCfaIfd = ifd;
          }
        } else if (area > bestRgbArea) {
          bestRgbArea = area;
          bestRgbIfd = ifd;
        }
      }

      // If we have a crisp high-res RGB/TIFF IFD (e.g. TIFF or ProRAW linear RGB DNG)
      if (bestRgbIfd && bestRgbArea >= 400 * 300) {
        try {
          UTIF.decodeImage(buffer, bestRgbIfd);
          const rgba = UTIF.toRGBA8(bestRgbIfd);
          if (rgba && rgba.length >= bestRgbIfd.width * bestRgbIfd.height * 4) {
            const rawCanvas = document.createElement('canvas');
            rawCanvas.width = bestRgbIfd.width;
            rawCanvas.height = bestRgbIfd.height;
            const ctx = rawCanvas.getContext('2d')!;
            const imgData = new ImageData(
              new Uint8ClampedArray(rgba.buffer, rgba.byteOffset, rgba.byteLength),
              bestRgbIfd.width,
              bestRgbIfd.height
            );
            ctx.putImageData(imgData, 0, 0);
            return {
              canvas: rawCanvas,
              decodeNote:
                ext === 'dng'
                  ? 'Decoded full-res DNG RGB image buffer'
                  : 'Decoded full-res TIFF raster',
            };
          }
        } catch {
          // Continue to embedded preview or CFA demosaic
        }
      }

      // 2. Check embedded full-resolution JPEG preview (Apple ProRAW DNG, Leica, Canon CR2, Sony ARW, Nikon NEF)
      const embeddedJpeg = extractLargestEmbeddedJpeg(bytes);
      if (embeddedJpeg) {
        try {
          const canvas = await blobToCanvas(embeddedJpeg);
          if (canvas.width >= 600 || !bestCfaIfd) {
            return {
              canvas,
              decodeNote: `Decoded ${ext.toUpperCase()} high-res RAW preview (${canvas.width}×${canvas.height})`,
            };
          }
        } catch {
          // Fall through to Bayer CFA demosaic
        }
      }

      // 3. Direct Bayer CFA demosaicing for uncompressed DNG sensor data
      if (bestCfaIfd) {
        UTIF.decodeImage(buffer, bestCfaIfd);
        const bps = bestCfaIfd.t258 ? bestCfaIfd.t258[0] : 16;
        if (bestCfaIfd.data && bestCfaIfd.width > 0 && bestCfaIfd.height > 0) {
          const canvas = demosaicBayerToCanvas(
            bestCfaIfd.data,
            bestCfaIfd.width,
            bestCfaIfd.height,
            bps
          );
          return {
            canvas,
            decodeNote: `Demosaiced ${bps}-bit Bayer CFA RAW (${bestCfaIfd.width}×${bestCfaIfd.height})`,
          };
        }
      }
    }
  } catch {
    // Fallback to raw embedded JPEG extraction
  }

  // Final fallback for proprietary RAW formats (CR3, RAF, ARW, etc.)
  const embedded = extractLargestEmbeddedJpeg(bytes);
  if (embedded) {
    const canvas = await blobToCanvas(embedded);
    return {
      canvas,
      decodeNote: `Extracted ${ext.toUpperCase()} embedded RAW preview`,
    };
  }

  throw new Error(
    `Could not decode ${ext.toUpperCase()} file. Please try an uncompressed/standard DNG, TIFF, HEIC, or JPEG.`
  );
}

async function decodeHeic(file: File): Promise<{ canvas: HTMLCanvasElement; decodeNote: string }> {
  // 1. Try native browser decoding first (macOS Safari decodes HEIC natively at full speed)
  try {
    const canvas = await blobToCanvas(file);
    return { canvas, decodeNote: 'Native HEIC/HEIF hardware decode' };
  } catch {
    // 2. Fallback to heic2any WASM converter (Chrome / Firefox / Edge)
    const mod = await import('heic2any');
    const heic2any = mod.default;
    const converted = await heic2any({
      blob: file,
      toType: 'image/jpeg',
      quality: 0.96,
    });
    const outBlob = Array.isArray(converted) ? converted[0] : converted;
    const canvas = await blobToCanvas(outBlob);
    return { canvas, decodeNote: 'Decoded HEIC/HEIF via WASM libheif' };
  }
}

export async function decodeImageFile(file: File): Promise<LoadedPhoto> {
  const ext = getExtension(file.name);
  const exif = await extractExif(file);

  let canvas: HTMLCanvasElement;
  let format = ext ? ext.toUpperCase() : 'IMAGE';
  let isRaw = false;
  let decodeNote: string | undefined;

  if (HEIC_EXTS.includes(ext) || file.type === 'image/heic' || file.type === 'image/heif') {
    format = ext === 'heif' ? 'HEIF' : 'HEIC';
    const res = await decodeHeic(file);
    canvas = res.canvas;
    decodeNote = res.decodeNote;
  } else if (RAW_EXTS.includes(ext) || file.type.includes('dng') || file.type.includes('tiff')) {
    isRaw = ext !== 'tif' && ext !== 'tiff';
    format = ext.toUpperCase();
    const buffer = await file.arrayBuffer();
    const res = await decodeRawOrTiff(buffer, ext || 'dng');
    canvas = res.canvas;
    decodeNote = res.decodeNote;
  } else {
    // Standard JPEG / PNG / WebP / AVIF
    if (ext === 'jpg' || ext === 'jpeg' || file.type === 'image/jpeg') format = 'JPEG';
    else if (ext === 'png' || file.type === 'image/png') format = 'PNG';
    else if (ext === 'webp' || file.type === 'image/webp') format = 'WEBP';
    canvas = await blobToCanvas(file);
  }

  const previewUrl = canvas.toDataURL('image/jpeg', 0.85);

  return {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    source: canvas,
    previewUrl,
    metadata: {
      fileName: file.name,
      format,
      isRaw,
      width: canvas.width,
      height: canvas.height,
      fileSize: file.size,
      decodeNote,
      ...exif,
    },
  };
}

export async function loadImageFromUrl(
  url: string,
  meta: Partial<PhotoMetadata> & { fileName: string; format: string }
): Promise<LoadedPhoto> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Failed to fetch sample image: ${url}`);
  const blob = await res.blob();
  const canvas = await blobToCanvas(blob, 2400);
  return {
    id: `sample-${meta.fileName}`,
    source: canvas,
    previewUrl: url,
    metadata: {
      isRaw: meta.isRaw ?? false,
      width: canvas.width,
      height: canvas.height,
      fileSize: blob.size,
      ...meta,
    },
  };
}
