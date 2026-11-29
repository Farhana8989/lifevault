// Scanned copies: validate, shrink photos, and store them on the document. Files stay on this device.

import { addFile } from './db.js';

export const MAX_FILE_BYTES = 10 * 1024 * 1024;
const MAX_EDGE = 1600;
const JPEG_QUALITY = 0.8;

export const ACCEPT = 'image/*,application/pdf';

// Attaches a photo or PDF to a document. Photos are resized and saved as JPEG; PDFs are stored unchanged.
export async function attachFile(docId, file) {
  if (file.size > MAX_FILE_BYTES) {
    throw new Error(`${file.name} is larger than 10 MB. Choose a smaller file.`);
  }

  if (file.type === 'application/pdf') {
    return addFile({ docId, name: file.name, mimeType: 'application/pdf', blob: file });
  }

  if (file.type.startsWith('image/')) {
    const blob = await shrinkImage(file);
    return addFile({ docId, name: jpegName(file.name), mimeType: 'image/jpeg', blob });
  }

  throw new Error('Choose a photo (JPEG, PNG or WebP) or a PDF.');
}

// Scales the longest edge down to MAX_EDGE and re-encodes as JPEG. Transparent areas become white.
async function shrinkImage(file) {
  let bitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error(`${file.name} could not be read. Try a JPEG or PNG photo.`);
  }

  const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);

  const context = canvas.getContext('2d');
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();

  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('The photo could not be processed.'))),
      'image/jpeg',
      JPEG_QUALITY,
    );
  });
}

function jpegName(name) {
  const base = name.replace(/\.[^.]+$/, '');
  return `${base || 'scan'}.jpg`;
}

export function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
