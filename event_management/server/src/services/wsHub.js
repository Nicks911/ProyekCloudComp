import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { getJwtSecret } from '../middleware/auth.js';
import { UserModel } from '../models/UserModel.js';

const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const userSockets = new Map();

function encodeFrame(opcode, payloadBuffer) {
  const length = payloadBuffer.length;
  let header;
  if (length < 126) {
    header = Buffer.alloc(2);
    header[0] = 0x80 | opcode;
    header[1] = length;
  } else if (length < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x80 | opcode;
    header[1] = 126;
    header.writeUInt16BE(length, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x80 | opcode;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(length), 2);
  }
  return Buffer.concat([header, payloadBuffer]);
}

function sendJson(socket, payload) {
  if (socket.destroyed || !socket.writable) return;
  const data = Buffer.from(JSON.stringify(payload), 'utf8');
  socket.write(encodeFrame(0x1, data));
}

function parseFrames(buffer, onFrame) {
  let offset = 0;
  while (offset + 2 <= buffer.length) {
    const firstByte = buffer[offset];
    const secondByte = buffer[offset + 1];
    const opcode = firstByte & 0x0f;
    const masked = (secondByte & 0x80) !== 0;
    let payloadLength = secondByte & 0x7f;
    let cursor = offset + 2;

    if (payloadLength === 126) {
      if (cursor + 2 > buffer.length) break;
      payloadLength = buffer.readUInt16BE(cursor);
      cursor += 2;
    } else if (payloadLength === 127) {
      if (cursor + 8 > buffer.length) break;
      payloadLength = Number(buffer.readBigUInt64BE(cursor));
      cursor += 8;
    }

    const maskSize = masked ? 4 : 0;
    if (cursor + maskSize + payloadLength > buffer.length) break;

    let payload = buffer.subarray(cursor + maskSize, cursor + maskSize + payloadLength);
    if (masked) {
      const mask = buffer.subarray(cursor, cursor + 4);
      const unmasked = Buffer.alloc(payloadLength);
      for (let index = 0; index < payloadLength; index += 1) {
        unmasked[index] = payload[index] ^ mask[index % 4];
      }
      payload = unmasked;
    }

    onFrame(opcode, payload);
    offset = cursor + maskSize + payloadLength;
  }
  return buffer.subarray(offset);
}

function registerSocket(userId, socket) {
  if (!userSockets.has(userId)) {
    userSockets.set(userId, new Set());
  }
  userSockets.get(userId).add(socket);

  const cleanup = () => {
    const sockets = userSockets.get(userId);
    if (!sockets) return;
    sockets.delete(socket);
    if (!sockets.size) userSockets.delete(userId);
  };
  socket.once('close', cleanup);
  socket.once('error', cleanup);
}

export function pushToUser(userId, payload) {
  const sockets = userSockets.get(userId);
  if (!sockets || !sockets.size) return 0;
  let delivered = 0;
  for (const socket of sockets) {
    sendJson(socket, payload);
    delivered += 1;
  }
  return delivered;
}

export function getWsStats() {
  let totalConnections = 0;
  for (const sockets of userSockets.values()) {
    totalConnections += sockets.size;
  }
  return {
    activeUsers: userSockets.size,
    totalConnections,
  };
}

export function attachWebSocketServer(httpServer) {
  httpServer.on('upgrade', async (request, socket) => {
    try {
      const requestUrl = new URL(request.url || '/', `http://${request.headers.host || 'localhost'}`);
      if (requestUrl.pathname !== '/ws') {
        socket.destroy();
        return;
      }

      const key = request.headers['sec-websocket-key'];
      const token = requestUrl.searchParams.get('token');
      if (!key || !token) {
        socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
        socket.destroy();
        return;
      }

      const payload = jwt.verify(token, getJwtSecret());
      const user = await UserModel.findById(payload.sub);
      if (!user || !user.isActive) {
        socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
        socket.destroy();
        return;
      }

      const acceptKey = crypto
        .createHash('sha1')
        .update(`${key}${WS_GUID}`)
        .digest('base64');

      socket.write([
        'HTTP/1.1 101 Switching Protocols',
        'Upgrade: websocket',
        'Connection: Upgrade',
        `Sec-WebSocket-Accept: ${acceptKey}`,
        '\r\n',
      ].join('\r\n'));

      registerSocket(user.id, socket);
      sendJson(socket, {
        type: 'session.connected',
        userId: user.id,
        role: user.role,
        activeConnections: userSockets.get(user.id)?.size || 1,
      });

      let pending = Buffer.alloc(0);
      socket.on('data', (chunk) => {
        pending = parseFrames(Buffer.concat([pending, chunk]), (opcode, framePayload) => {
          if (opcode === 0x8) {
            socket.write(encodeFrame(0x8, Buffer.alloc(0)));
            socket.end();
            return;
          }
          if (opcode === 0x9) {
            socket.write(encodeFrame(0xa, framePayload));
            return;
          }
          if (opcode === 0x1) {
            try {
              const message = JSON.parse(framePayload.toString('utf8'));
              if (message?.type === 'ping') {
                sendJson(socket, { type: 'pong', timestamp: Date.now() });
              }
            } catch {
              // Ignore non-JSON frames from client
            }
          }
        });
      });
    } catch {
      if (!socket.destroyed) {
        socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
        socket.destroy();
      }
    }
  });
}
