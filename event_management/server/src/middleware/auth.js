import jwt from 'jsonwebtoken';
import { UserModel } from '../models/UserModel.js';

const authCookieName = 'campus_events_token';

export function getJwtSecret() {
  if (!process.env.JWT_SECRET) {
    throw new Error('JWT_SECRET is required to use authentication');
  }
  return process.env.JWT_SECRET;
}

export function createAuthToken(user) {
  return jwt.sign({ sub: user.id, role: user.role }, getJwtSecret(), { expiresIn: '1d' });
}

export function setAuthCookie(response, token) {
  response.cookie(authCookieName, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: 24 * 60 * 60 * 1000,
  });
}

export function clearAuthCookie(response) {
  response.clearCookie(authCookieName, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
  });
}

export async function requireAuth(request, response, next) {
  try {
    const authHeader = request.headers.authorization;
    const bearerToken = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;
    const token = bearerToken || request.cookies?.[authCookieName];
    if (!token) {
      response.status(401).json({ error: 'Authentication required' });
      return;
    }

    const payload = jwt.verify(token, getJwtSecret());
    const user = await UserModel.findById(payload.sub);
    if (!user || !user.isActive) {
      response.status(401).json({ error: 'Authentication required' });
      return;
    }

    request.user = user;
    next();
  } catch (error) {
    if (error.name === 'JsonWebTokenError' || error.name === 'TokenExpiredError') {
      response.status(401).json({ error: 'Authentication required' });
      return;
    }
    next(error);
  }
}

export function requireRole(...roles) {
  return (request, response, next) => {
    if (!request.user || !roles.includes(request.user.role)) {
      response.status(403).json({ error: 'Insufficient permissions' });
      return;
    }
    next();
  };
}
