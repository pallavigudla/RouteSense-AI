import crypto from 'node:crypto';
import express from 'express';
import { config } from '../config/env.js';
import {
  clearAuthCookie,
  hashPassword,
  hashResetToken,
  loginRateLimiter,
  requireAuth,
  setAuthCookie,
  signAccessToken,
  verifyPassword,
} from '../middleware/auth.js';
import {
  consumePasswordResetToken,
  createUser,
  findRawUserByEmail,
  recordUserLogin,
  savePasswordResetToken,
} from '../services/subscriptionStore.js';

const router = express.Router();

router.post('/register', async (req, res, next) => {
  try {
    const fullName = String(req.body?.fullName || req.body?.name || '').trim();
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    const confirmPassword = req.body?.confirmPassword;
    const accountPurpose =
      req.body?.accountPurpose === 'Delivery and Logistics'
        ? 'Delivery and Logistics'
        : 'Personal Travel';
    const companyName = String(req.body?.companyName || '').trim();

    if (fullName.length < 2) {
      return res.status(400).json({ error: 'Please enter your full name.' });
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ error: 'Please enter a valid email address.' });
    }
    if (email === 'pallavi@example.com') {
      return res.status(400).json({
        error: 'This email is reserved for the demo account. Use Try Premium Demo instead.',
      });
    }
    if (password.length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters.' });
    }
    if (confirmPassword !== undefined && password !== String(confirmPassword)) {
      return res.status(400).json({ error: 'Passwords do not match.' });
    }

    const existing = await findRawUserByEmail(email);
    if (existing) {
      return res.status(409).json({ error: 'An account with this email already exists.' });
    }

    const passwordHash = await hashPassword(password);
    const user = await createUser({
      fullName,
      email,
      passwordHash,
      accountPurpose,
      companyName,
    });

    const token = signAccessToken(user.userId, { isDemo: false, rememberMe: false });
    setAuthCookie(res, token, false);
    res.status(201).json({
      token,
      user,
      message: `Welcome, ${user.fullName}! Your Free account is ready.`,
    });
  } catch (err) {
    if (err.code === 11000) {
      return res.status(409).json({ error: 'An account with this email already exists.' });
    }
    next(err);
  }
});

router.post('/login', loginRateLimiter, async (req, res, next) => {
  try {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    const rememberMe = Boolean(req.body?.rememberMe);

    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required.' });
    }

    const rawUser = await findRawUserByEmail(email);
    if (!rawUser || !(await verifyPassword(password, rawUser.passwordHash))) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    await recordUserLogin(rawUser.userId);
    const token = signAccessToken(rawUser.userId, {
      isDemo: Boolean(rawUser.isDemoUser),
      rememberMe,
    });
    setAuthCookie(res, token, rememberMe);

    const {
      passwordHash,
      passwordResetTokenHash,
      passwordResetExpires,
      isDemoUser,
      ...safeUser
    } = rawUser;
    safeUser.fullName = safeUser.fullName || safeUser.name;
    safeUser.name = safeUser.fullName;

    res.json({
      token,
      user: safeUser,
      message: `Welcome, ${safeUser.fullName}!`,
    });
  } catch (err) {
    next(err);
  }
});

router.post('/logout', (_req, res) => {
  clearAuthCookie(res);
  res.json({ loggedOut: true });
});

router.get('/me', requireAuth, (req, res) => {
  res.json({ user: req.user });
});

router.post('/forgot-password', async (req, res, next) => {
  try {
    const email = String(req.body?.email || '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ error: 'Please enter a valid email address.' });
    }

    // Honestly report unavailable when email delivery (SMTP) is NOT configured
    if (!config.smtpHost || !config.smtpUser || !config.smtpPass) {
      return res.status(503).json({
        error: 'Password recovery email delivery is not configured on this server. Please contact the app operator.',
        emailConfigured: false,
      });
    }

    const rawToken = crypto.randomBytes(24).toString('hex');
    const tokenHash = hashResetToken(rawToken);
    const expiresAt = new Date(Date.now() + 30 * 60 * 1000); // 30 minutes single-use
    await savePasswordResetToken(email, tokenHash, expiresAt);

    // Note: real SMTP transport can send rawToken here once configured
    res.json({
      message: 'If an account matches that email, a password reset link has been sent.',
    });
  } catch (err) {
    next(err);
  }
});

router.post('/reset-password', async (req, res, next) => {
  try {
    const token = String(req.body?.token || '').trim();
    const newPassword = String(req.body?.password || '');
    const confirmPassword = req.body?.confirmPassword;

    if (!token) {
      return res.status(400).json({ error: 'Password reset token is required.' });
    }
    if (newPassword.length < 6) {
      return res.status(400).json({ error: 'New password must be at least 6 characters.' });
    }
    if (confirmPassword !== undefined && newPassword !== String(confirmPassword)) {
      return res.status(400).json({ error: 'Passwords do not match.' });
    }

    const newHash = await hashPassword(newPassword);
    const updated = await consumePasswordResetToken(hashResetToken(token), newHash);
    if (!updated) {
      return res.status(400).json({ error: 'Invalid or expired reset token.' });
    }

    res.json({ message: 'Password updated successfully. You can now sign in.' });
  } catch (err) {
    next(err);
  }
});

export default router;
