import { constants } from 'node:fs';
import { lstat, open } from 'node:fs/promises';
import { fail } from './paths.js';

export const sourceLimit = 20 * 1024 * 1024;
export const pixelLimit = 24_000_000;
export const sideLimit = 8192;
export const storedSide = 1600;
export const preferredBytes = 500_000;
export const storedBytes = 1_000_000;

const invalid = () => fail('imageInvalid');
const pngSignature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const jpegFrame = marker => marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker);

function png(data) {
  if (data.length < 45 || data.readUInt32BE(8) !== 13 || data.toString('latin1', 12, 16) !== 'IHDR') {
    throw invalid();
  }
  let hasPixels = false;
  for (let at = 8; at + 12 <= data.length;) {
    const size = data.readUInt32BE(at);
    const kind = data.toString('latin1', at + 4, at + 8);
    at += size + 12;
    if (at > data.length || (kind === 'IHDR' && at !== 33)) throw invalid();
    if (['acTL', 'fcTL', 'fdAT'].includes(kind)) throw fail('imageAnimated');
    if (kind === 'IDAT' && size) hasPixels = true;
    if (kind === 'IEND' && size === 0 && at === data.length && hasPixels) {
      return [data.readUInt32BE(16), data.readUInt32BE(20)];
    }
  }
  throw invalid();
}

function jpeg(data) {
  if (data.length < 16 || data.readUInt16BE(data.length - 2) !== 0xffd9) throw invalid();
  let dimensions;
  for (let at = 2; at + 4 <= data.length;) {
    if (data[at++] !== 0xff) throw invalid();
    while (data[at] === 0xff) at++;
    const marker = data[at++];
    if (!marker || at + 2 > data.length) throw invalid();
    const length = data.readUInt16BE(at);
    if (length < 2 || at + length > data.length) throw invalid();
    if (marker === 0xda && dimensions && length >= 6) return dimensions;
    if (marker === 0xe2 && length >= 6 && data.toString('latin1', at + 2, at + 6) === 'MPF\0') {
      throw fail('imageAnimated');
    }
    if (jpegFrame(marker)) {
      if (dimensions || length < 8 || ![0xc0, 0xc1, 0xc2].includes(marker)) throw invalid();
      dimensions = [data.readUInt16BE(at + 5), data.readUInt16BE(at + 3)];
    }
    at += length;
  }
  throw invalid();
}

function webp(data, managed) {
  if (data.length < 20 || data.readUInt32LE(4) !== data.length - 8) throw invalid();
  let canvas;
  let frame;
  let at = 12;
  for (; at + 8 <= data.length;) {
    const kind = data.toString('latin1', at, at + 4);
    const size = data.readUInt32LE(at + 4);
    const start = at + 8;
    at = start + size + size % 2;
    if (at > data.length) throw invalid();
    if (kind === 'ANIM' || kind === 'ANMF') throw fail('imageAnimated');
    if (managed && !['VP8X', 'ALPH', 'VP8 ', 'VP8L'].includes(kind)) throw invalid();
    if (kind === 'VP8X') {
      if (size !== 10 || canvas || start !== 20) throw invalid();
      if (data[start] & 2) throw fail('imageAnimated');
      canvas = [1 + data.readUIntLE(start + 4, 3), 1 + data.readUIntLE(start + 7, 3)];
    }
    if (kind === 'VP8 ' || kind === 'VP8L') {
      if (frame) throw invalid();
      if (kind === 'VP8 ' && size >= 10 && !(data[start] & 1) &&
        data.readUIntBE(start + 3, 3) === 0x9d012a) {
        frame = [data.readUInt16LE(start + 6) & 0x3fff, data.readUInt16LE(start + 8) & 0x3fff];
      } else if (kind === 'VP8L' && size >= 5 && data[start] === 0x2f) {
        const bits = data.readUInt32LE(start + 1);
        frame = [1 + (bits & 0x3fff), 1 + ((bits >>> 14) & 0x3fff)];
      } else throw invalid();
    }
  }
  if (at !== data.length || !frame || (canvas && canvas.some((size, index) => size !== frame[index]))) {
    throw invalid();
  }
  return frame;
}

export function inspectImage(data, { managed = false } = {}) {
  if (data.length > (managed ? storedBytes : sourceLimit)) throw fail('imageTooLarge');
  let dimensions;
  let type;
  if (data.toString('latin1', 0, 4) === 'RIFF' && data.toString('latin1', 8, 12) === 'WEBP') {
    type = 'image/webp';
    dimensions = webp(data, managed);
  } else if (!managed && data.subarray(0, 8).equals(pngSignature)) {
    type = 'image/png';
    dimensions = png(data);
  } else if (!managed && data[0] === 0xff && data[1] === 0xd8) {
    type = 'image/jpeg';
    dimensions = jpeg(data);
  } else throw invalid();
  const [width, height] = dimensions;
  if (!width || !height) throw invalid();
  if (Math.max(width, height) > (managed ? storedSide : sideLimit) || width * height > pixelLimit) {
    throw fail('imageTooLarge');
  }
  return { type, width, height };
}

// Chromium can embed a generated color profile even when no source metadata
// is copied. The canvas is sRGB, so retain only the raster and alpha chunks.
export function stripWebpMetadata(data) {
  if (inspectImage(data).type !== 'image/webp') throw invalid();
  const header = Buffer.from(data.subarray(0, 12));
  const chunks = [header];
  let length = header.length;
  for (let at = 12; at < data.length;) {
    const kind = data.toString('latin1', at, at + 4);
    const size = data.readUInt32LE(at + 4);
    const end = at + 8 + size + size % 2;
    if (['VP8X', 'ALPH', 'VP8 ', 'VP8L'].includes(kind)) {
      const chunk = Buffer.from(data.subarray(at, end));
      if (kind === 'VP8X') chunk[8] &= ~0x2c;
      chunks.push(chunk);
      length += chunk.length;
    }
    at = end;
  }
  header.writeUInt32LE(length - 8, 4);
  return Buffer.concat(chunks, length);
}

export async function readImageSource(location) {
  const before = await lstat(location);
  if (!before.isFile()) throw invalid();
  const file = await open(location, constants.O_RDONLY | constants.O_NONBLOCK | (constants.O_NOFOLLOW || 0));
  try {
    const info = await file.stat();
    if (!info.isFile() || info.ino !== before.ino || info.dev !== before.dev) throw invalid();
    if (info.size > sourceLimit) throw fail('imageTooLarge');
    const data = Buffer.alloc(info.size + 1);
    let offset = 0;
    while (offset < data.length) {
      const { bytesRead } = await file.read(data, offset, data.length - offset, offset);
      if (!bytesRead) break;
      offset += bytesRead;
    }
    const after = await file.stat();
    if (offset !== info.size || after.ctimeMs !== info.ctimeMs || after.mtimeMs !== info.mtimeMs) {
      throw fail('conflict');
    }
    return data.subarray(0, offset);
  } finally {
    await file.close();
  }
}
