import { mkdirSync } from 'node:fs';
import path from 'node:path';
import multer from 'multer';

export const uploadDirectory = path.resolve(process.env.UPLOAD_DIR || 'uploads');
mkdirSync(uploadDirectory, { recursive: true });

const extensionsByMime = new Map([
  ['image/jpeg', '.jpg'],
  ['image/png', '.png'],
  ['image/webp', '.webp'],
]);

export const uploadPoster = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
  fileFilter(_request, file, callback) {
    if (!extensionsByMime.has(file.mimetype)) {
      const error = new Error('Poster must be a JPEG, PNG, or WebP image');
      error.status = 400;
      callback(error);
      return;
    }
    callback(null, true);
  },
}).single('poster');
