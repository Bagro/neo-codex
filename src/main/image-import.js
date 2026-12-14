import { BrowserWindow, session } from 'electron';
import { inspectImage, preferredBytes, readImageSource, stripWebpMetadata, storedBytes, storedSide } from './image-format.js';
import { fail } from './paths.js';

const page = 'data:text/html,' + encodeURIComponent(
  '<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src \'none\'">');

async function encode(source, { type, width, height }, maxSide, preferred, hardLimit) {
  const bytes = Uint8Array.fromBase64(source);
  const bitmap = await createImageBitmap(new Blob([bytes], { type }), { imageOrientation: 'from-image' });
  try {
    // Orientation can swap the preflight dimensions.
    if (!(bitmap.width === width && bitmap.height === height) &&
      !(bitmap.width === height && bitmap.height === width)) return null;
    const canvas = new OffscreenCanvas(1, 1);
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
    for (const factor of [1, 0.85, 0.7, 0.55]) {
      canvas.width = Math.max(1, Math.round(bitmap.width * scale * factor));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale * factor));
      const context = canvas.getContext('2d');
      context.imageSmoothingQuality = 'high';
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      for (const quality of [0.85, 0.78, 0.71]) {
        const image = await canvas.convertToBlob({ type: 'image/webp', quality });
        if (image.type !== 'image/webp') return null;
        if (image.size <= preferred || (factor === 0.55 && image.size <= hardLimit)) {
          return new Uint8Array(await image.arrayBuffer()).toBase64();
        }
      }
    }
    return null;
  } finally {
    bitmap.close();
  }
}

export async function optimizeImage(location) {
  const data = await readImageSource(location);
  const format = inspectImage(data);
  const isolated = session.fromPartition('image-import', { cache: false });
  isolated.setPermissionCheckHandler(() => false);
  isolated.setPermissionRequestHandler((_contents, _permission, respond) => respond(false));
  isolated.webRequest.onBeforeRequest((request, respond) => respond({ cancel: request.url !== page }));
  const decoder = new BrowserWindow({
    show: false,
    webPreferences: { session: isolated, sandbox: true, contextIsolation: true, nodeIntegration: false }
  });
  const contents = decoder.webContents;
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));
  contents.on('will-navigate', event => event.preventDefault());
  let timer;
  try {
    const args = [data.toString('base64'), format, storedSide, preferredBytes, storedBytes];
    const convert = async () => {
      await decoder.loadURL(page);
      return contents.executeJavaScript(`(${encode})(...${JSON.stringify(args)})`);
    };
    const encoded = await Promise.race([
      convert(),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(fail('timeout')), 20_000);
        contents.once('render-process-gone', () => reject(fail('imageInvalid')));
      })
    ]);
    if (typeof encoded !== 'string' || encoded.length > Math.ceil(storedBytes / 3) * 4) throw fail('imageInvalid');
    const optimized = stripWebpMetadata(Buffer.from(encoded, 'base64'));
    inspectImage(optimized, { managed: true });
    return optimized;
  } catch (error) {
    if (error.code === 'timeout') throw error;
    throw fail('imageInvalid');
  } finally {
    clearTimeout(timer);
    decoder.destroy();
  }
}
