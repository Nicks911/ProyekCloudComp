import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Storage } from '@google-cloud/storage';

export const uploadDirectory = path.resolve(process.env.UPLOAD_DIR || 'uploads');

let storageClient;

function getBucketName() {
  return (process.env.GCS_BUCKET_NAME || '').trim();
}

function getStorageClient() {
  if (!storageClient) {
    storageClient = new Storage(
      process.env.GOOGLE_CLOUD_PROJECT ? { projectId: process.env.GOOGLE_CLOUD_PROJECT } : {},
    );
  }
  return storageClient;
}

export function getStorageMode() {
  return getBucketName() ? 'gcs' : 'local';
}

export function ensureLocalUploadDir() {
  mkdirSync(uploadDirectory, { recursive: true });
}

export async function savePoster({ eventId, buffer, mimeType, extension, storage = null }) {
  const safeExtension = extension === 'jpeg' ? '.jpg' : extension.startsWith('.') ? extension : `.${extension}`;
  const filename = `${randomUUID()}${safeExtension}`;
  const bucketName = getBucketName();

  if (!bucketName) {
    ensureLocalUploadDir();
    const filePath = path.join(uploadDirectory, filename);
    await writeFile(filePath, buffer, { flag: 'wx' });
    return {
      posterUrl: `/uploads/${filename}`,
      posterObjectPath: filename,
      storageBackend: 'local',
    };
  }

  const gcs = storage || getStorageClient();
  const objectPath = `posters/${eventId}/${filename}`;
  const file = gcs.bucket(bucketName).file(objectPath);

  await file.save(buffer, {
    resumable: false,
    contentType: mimeType,
    metadata: {
      cacheControl: 'public, max-age=31536000, immutable',
    },
  });

  const urlMode = (process.env.GCS_PUBLIC_URL_MODE || 'proxy').trim().toLowerCase();
  let posterUrl;
  if (urlMode === 'public') {
    const publicBase = (process.env.GCS_PUBLIC_BASE_URL || `https://storage.googleapis.com/${bucketName}`).replace(/\/+$/, '');
    posterUrl = `${publicBase}/${objectPath}`;
  } else if (urlMode === 'signed') {
    const ttlDays = Math.min(7, Math.max(1, Number(process.env.GCS_SIGNED_URL_DAYS || 7)));
    const [signedUrl] = await file.getSignedUrl({
      version: 'v4',
      action: 'read',
      expires: Date.now() + ttlDays * 24 * 60 * 60 * 1000,
    });
    posterUrl = signedUrl;
  } else {
    posterUrl = `/api/media/posters/${eventId}/${filename}`;
  }

  return {
    posterUrl,
    posterObjectPath: objectPath,
    storageBackend: 'gcs',
  };
}

export async function deletePosterObject(objectPath, storage = null) {
  if (!objectPath) return;
  const bucketName = getBucketName();

  if (!bucketName || !objectPath.startsWith('posters/')) {
    const localPath = path.resolve(uploadDirectory, path.basename(objectPath));
    if (localPath.startsWith(uploadDirectory)) {
      await unlink(localPath).catch(() => {});
    }
    return;
  }

  const gcs = storage || getStorageClient();
  await gcs.bucket(bucketName).file(objectPath).delete({ ignoreNotFound: true }).catch(() => {});
}

export async function streamPosterFromGcs({ eventId, filename }, response, next, storage = null) {
  const bucketName = getBucketName();
  if (!bucketName) {
    response.status(404).json({ error: 'Poster not found' });
    return;
  }

  const objectPath = `posters/${eventId}/${filename}`;
  const gcs = storage || getStorageClient();
  const file = gcs.bucket(bucketName).file(objectPath);

  try {
    const [exists] = await file.exists();
    if (!exists) {
      response.status(404).json({ error: 'Poster not found' });
      return;
    }

    const [metadata] = await file.getMetadata();
    response.setHeader('Content-Type', metadata.contentType || 'application/octet-stream');
    response.setHeader('Cache-Control', metadata.cacheControl || 'public, max-age=31536000, immutable');
    response.setHeader('X-Content-Type-Options', 'nosniff');

    const readStream = file.createReadStream();
    readStream.on('error', (error) => {
      if (!response.headersSent) {
        next(error);
      } else {
        response.destroy(error);
      }
    });
    readStream.pipe(response);
  } catch (error) {
    next(error);
  }
}
