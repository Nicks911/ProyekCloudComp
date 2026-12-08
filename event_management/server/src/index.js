import 'dotenv/config';
import net from 'node:net';
import { loadRuntimeSecrets } from './config/gcpSecrets.js';

function checkHostPortAvailable(port, host) {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once('error', (error) => {
      if (error.code === 'EAFNOSUPPORT' || error.code === 'EADDRNOTAVAIL') {
        resolve();
        return;
      }
      reject(error);
    });
    probe.listen(port, host, () => {
      probe.close(() => resolve());
    });
  });
}

async function assertPortAvailable(port) {
  if (process.env.HOST) return;
  try {
    await checkHostPortAvailable(port, '127.0.0.1');
    await checkHostPortAvailable(port, '::1');
  } catch (error) {
    if (error.code === 'EADDRINUSE') {
      throw new Error(
        `Port ${port} is already in use on localhost (for example by Firebase Emulator UI). `
        + `Stop the conflicting process or change PORT in .env.`,
      );
    }
    throw error;
  }
}

async function startServer() {
  const secretSummary = await loadRuntimeSecrets();
  if (secretSummary.enabled && secretSummary.loadedKeys.length) {
    console.log(`Loaded runtime secrets from Secret Manager: ${secretSummary.loadedKeys.join(', ')}`);
  }

  const { default: app } = await import('./app.js');
  const { getDbMode } = await import('./db/index.js');
  const { getStorageMode } = await import('./services/storage.js');
  const { getAiMode } = await import('./services/vertexAi.js');
  const { getPubSubMode } = await import('./services/pubsub.js');
  const { attachWebSocketServer } = await import('./services/wsHub.js');

  const port = Number(process.env.PORT || 4000);
  if (process.env.NODE_ENV !== 'production') {
    await assertPortAvailable(port);
  }

  const server = process.env.HOST
    ? app.listen(port, process.env.HOST, onListening)
    : app.listen(port, onListening);
  attachWebSocketServer(server);

  function onListening() {
    console.log(
      `CampusEvents API listening on http://localhost:${port} `
      + `[db=${getDbMode()}, storage=${getStorageMode()}, ai=${getAiMode()}, pubsub=${getPubSubMode()}]`,
    );
  }

  function shutdown(signal) {
    console.log(`Received ${signal}; shutting down gracefully...`);
    server.close(() => {
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10000).unref();
  }

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

startServer().catch((error) => {
  console.error('Failed to start CampusEvents API:', error);
  process.exit(1);
});
