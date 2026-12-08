import multer from 'multer';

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
