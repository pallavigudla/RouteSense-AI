import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { config } from '../config/env.js';
import { findUserById, isUserPremiumActive } from '../services/subscriptionStore.js';

export const AUTH_COOKIE_NAME = 'routesense_access_token';
const BCRYPT_ROUNDS = 10;

export async function hashPassword(password) {
  return bcrypt.hash(String(password), BCRYPT_ROUNDS);
}

export async function verifyPassword(password, storedHash) {
  if (!password || !storedHash) return false;
  return bcrypt.compare(String(password), storedHash);
}

export function hashResetToken(rawToken) {
  return crypto.createHash('sha256').update(String(rawToken)).digest('hex');
}

export function signAccessToken(userId, { isDemo = false, rememberMe = false } = {}) {
  return jwt.sign(
    { sub: userId, demo: Boolean(isDemo) },
    config.jwtSecret,
    { expiresIn: rememberMe ? config.jwtRememberExpiresIn : config.jwtExpiresIn }
  );
}

export function verifyAccessToken(token) {
  if (!token || typeof token !== 'string') return null;
  try {
    return jwt.verify(token, config.jwtSecret);
  } catch {
    return null;
  }
}

export function setAuthCookie(res, token, rememberMe = false) {
  res.cookie(AUTH_COOKIE_NAME, token, {
    httpOnly: true,
    secure: config.cookieSecure,
    sameSite: 'lax',
    maxAge: rememberMe ? 7 * 24 * 60 * 60 * 1000 : 2 * 60 * 60 * 1000,
    path: '/',
  });
}

export function clearAuthCookie(res) {
  res.clearCookie(AUTH_COOKIE_NAME, {
    httpOnly: true,
    secure: config.cookieSecure,
    sameSite: 'lax',
    path: '/',
  });
}

function extractToken(req) {
  // Prefer HttpOnly cookie; also accept Authorization Bearer header for API/test clients
  const cookieToken = req.cookies?.[AUTH_COOKIE_NAME];
  if (cookieToken) return cookieToken;
  const authHeader = req.headers.authorization || '';
  if (authHeader.startsWith('Bearer ')) return authHeader.slice(7).trim();
  return '';
}

export async function requireAuth(req, res, next) {
  try {
    const token = extractToken(req);
    const decoded = verifyAccessToken(token);
    if (!decoded?.sub) {
      return res.status(401).json({ error: 'Please sign in to access this feature.' });
    }
    // Always derive authenticated user identity from the verified server-side JWT
    const user = await findUserById(decoded.sub);
    if (!user) {
      return res.status(401).json({ error: 'Account not found. Please sign in again.' });
    }
    req.user = user;
    next();
  } catch (err) {
    next(err);
  }
}

export async function optionalAuth(req, _res, next) {
  try {
    const token = extractToken(req);
    const decoded = verifyAccessToken(token);
    if (decoded?.sub) {
      req.user = await findUserById(decoded.sub);
    }
    next();
  } catch {
    next();
  }
}

/**
 * Strictly enforce active, non-expired Premium access on the backend.
 * Pending or Rejected payment requests NEVER grant Premium access.
 */
export function requirePremium(req, res, next) {
  if (!isUserPremiumActive(req.user)) {
    return res.status(403).json({
      error: 'An active Premium subscription is required for this feature.',
      subscriptionPlan: req.user?.subscriptionPlan || 'free',
      subscriptionStatus: req.user?.subscriptionStatus || 'none',
    });
  }
  next();
}

// Login rate limiter (10 attempts per 15 minutes per IP + email key)
const loginAttempts = new Map();
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const MAX_LOGIN_ATTEMPTS = 10;

export function loginRateLimiter(req, res, next) {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const key = `${req.ip || 'ip'}::${email}`;
  const now = Date.now();
  const recent = (loginAttempts.get(key) || []).filter((ts) => now - ts < LOGIN_WINDOW_MS);

  if (recent.length >= MAX_LOGIN_ATTEMPTS) {
    return res.status(429).json({
      error: 'Too many login attempts. Please wait a few minutes and try again.',
    });
  }
  recent.push(now);
  loginAttempts.set(key, recent);
  next();
}
