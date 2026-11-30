const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const rateLimit = require('express-rate-limit');
const { createHash, randomBytes, randomUUID } = require('node:crypto');
const { OAuth2Client } = require('google-auth-library');
const { JWT_SECRET, authMiddleware, profileFields, publicUser } = require('../middleware/auth');
const { isMongo, memoryDb } = require('../db');
const User = require('../models/User');
const UserAnalytics = require('../models/UserAnalytics');

const router = express.Router();
const google = new OAuth2Client();
const rememberDuration = '7d';
const resetLifetimeMs = 30 * 60 * 1000;
const resetResponse = { message: 'If an account can be reset for that email, you’ll receive a reset link.' };
const limitAuth = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  message: { error: 'Too many attempts. Please try again later.' }
});

const cleanEmail = value => typeof value === 'string' ? value.trim().toLowerCase() : '';
const validEmail = email => email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
const validPassword = password => typeof password === 'string' && password.length >= 8 && Buffer.byteLength(password) <= 72;
const digest = token => createHash('sha256').update(token).digest('hex');
const findUser = filter => isMongo()
  ? User.findOne(filter)
  : memoryDb.users.find(user => Object.entries(filter).every(([key, value]) => user[key] === value));

function readProfileFields(body) {
  const fields = {};
  for (const [field, limit] of Object.entries({ name: 100, institution: 120, program: 120, bio: 500, phone: 32 })) {
    if (!Object.hasOwn(body || {}, field)) continue;
    const value = typeof body[field] === 'string' ? body[field].trim() : null;
    if (field === 'phone') {
      const phone = value?.replace(/[\s().-]/g, '');
      if (value === null || value.length > limit || (value && !/^\+?\d{7,15}$/.test(phone))) {
        return { error: 'Enter a phone number with 7 to 15 digits. You can include a country code.' };
      }
      fields.phone = phone;
    } else {
      if (value === null || value.length > limit || (field === 'name' && !value)) {
        return { error: field === 'name'
          ? 'Enter a name between 1 and 100 characters.'
          : 'Enter a ' + field + ' of up to ' + limit + ' characters.' };
      }
      fields[field] = value;
    }
  }
  return { fields };
}

async function createUser(fields) {
  if (isMongo()) {
    const user = await User.create(fields);
    await UserAnalytics.create({ userId: user._id });
    return user;
  }
  if (memoryDb.users.some(user => user.email === fields.email ||
      (fields.googleSubject && user.googleSubject === fields.googleSubject))) {
    throw Object.assign(new Error('Account already exists'), { code: 11000 });
  }
  const id = 'user_' + randomUUID();
  const user = { ...fields, id, _id: id, createdAt: new Date() };
  memoryDb.users.push(user);
  memoryDb.userAnalytics.push({
    id: 'analytics_' + id,
    userId: id,
    totalFocusedTime: 0,
    sessionsCompleted: 0,
    interruptedSessions: 0,
    averageScore: 0,
    streak: 0
  });
  return user;
}

function signIn(res, account, rememberMe, status = 200) {
  const user = publicUser(account);
  const { id, email, name } = user;
  const token = jwt.sign({ id, email, name, version: account.authVersion || 0 }, JWT_SECRET, {
    expiresIn: rememberMe === true ? rememberDuration : '12h'
  });
  return res.status(status).json({ user, token });
}

router.get('/options', (_req, res) => {
  res.json({ googleClientId: process.env.GOOGLE_CLIENT_ID || '' });
});

router.post('/register', limitAuth, async (req, res) => {
  try {
    const { fields, error } = readProfileFields(req.body);
    if (error) return res.status(400).json({ error });
    const email = cleanEmail(req.body.email);
    const { password, rememberMe } = req.body;
    if (!fields.phone) return res.status(400).json({ error: 'Enter your phone number.' });
    if (!fields.name || !validEmail(email) || !validPassword(password)) {
      return res.status(400).json({ error: 'Enter a name, valid email, and a password of at least 8 characters and at most 72 bytes.' });
    }
    if (await findUser({ email })) {
      return res.status(409).json({ error: 'An account with this email already exists.' });
    }
    const account = await createUser({ ...fields, email, passwordHash: await bcrypt.hash(password, 10) });
    return signIn(res, account, rememberMe, 201);
  } catch (err) {
    if (err.code === 11000) return res.status(409).json({ error: 'An account with this email already exists.' });
    console.error('[Registration]', err.name);
    return res.status(500).json({ error: 'Could not create your account.' });
  }
});

router.post('/login', limitAuth, async (req, res) => {
  try {
    const { password, rememberMe } = req.body;
    const email = cleanEmail(req.body.email);
    if (!validEmail(email) || typeof password !== 'string' || !password) {
      return res.status(400).json({ error: 'Enter your email and password.' });
    }
    const account = await findUser({ email });
    const passwordHash = account?.passwordHash;
    if (!passwordHash || !await bcrypt.compare(password, passwordHash) || account.passwordHash !== passwordHash) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }
    return signIn(res, account, rememberMe);
  } catch (err) {
    console.error('[Login]', err.name);
    return res.status(500).json({ error: 'Could not sign you in.' });
  }
});

router.post('/google', limitAuth, async (req, res) => {
  const audience = process.env.GOOGLE_CLIENT_ID;
  if (!audience) return res.status(503).json({ error: 'Google sign-in is currently unavailable.' });
  const { credential, rememberMe, password, profile } = req.body;
  if (typeof credential !== 'string' || !credential || credential.length > 8192) {
    return res.status(400).json({ error: 'A Google credential is required.' });
  }

  let identity;
  try {
    identity = (await google.verifyIdToken({ idToken: credential, audience })).getPayload();
  } catch {
    return res.status(401).json({ error: 'Google could not verify this sign-in. Please try again.' });
  }

  const email = cleanEmail(identity?.email);
  if (!identity?.sub || identity.email_verified !== true || !validEmail(email)) {
    return res.status(401).json({ error: 'Use a Google account with a verified email address.' });
  }

  try {
    const googleSubject = identity.sub;
    let account = await findUser({ googleSubject });
    if (account) return signIn(res, account, rememberMe);

    account = await findUser({ email });
    if (!account) {
      if (!profile) {
        return res.status(409).json({ code: 'GOOGLE_PROFILE_REQUIRED', error: 'Complete your personal details to create an account.' });
      }
      const { fields, error } = readProfileFields(profile);
      if (error || !fields.name) return res.status(400).json({ error: error || 'Enter your full name.' });
      if (!fields.phone) return res.status(400).json({ error: 'Enter your phone number.' });
      account = await createUser({ ...fields, email, googleSubject });
      return signIn(res, account, rememberMe, 201);
    }
    if (account.googleSubject && account.googleSubject !== googleSubject) {
      return res.status(409).json({ error: 'This StudyShield account already has a different Google sign-in linked.' });
    }
    if (account.googleSubject === googleSubject) return signIn(res, account, rememberMe);
    const passwordHash = account.passwordHash;
    if (typeof password !== 'string' || !passwordHash || !await bcrypt.compare(password, passwordHash) ||
        account.passwordHash !== passwordHash) {
      return res.status(409).json({
        code: 'LINK_PASSWORD_REQUIRED',
        error: password ? 'That password was incorrect. Try again or reset it.' : 'Enter your StudyShield password to link your existing account.'
      });
    }

    if (isMongo()) {
      const linked = await User.findOneAndUpdate(
        { _id: account._id, googleSubject: null, passwordHash },
        { $set: { googleSubject } }, { new: true }
      );
      if (!linked) return res.status(409).json({ error: 'Your account changed. Please try Google sign-in again.' });
      account = linked;
    } else {
      if (account.googleSubject && account.googleSubject !== googleSubject) {
        return res.status(409).json({ error: 'Your account changed. Please try Google sign-in again.' });
      }
      account.googleSubject = googleSubject;
    }
    return signIn(res, account, rememberMe);
  } catch (err) {
    if (err.code === 11000) return res.status(409).json({ error: 'Your account changed. Please try Google sign-in again.' });
    console.error('[Google sign-in]', err.name);
    return res.status(500).json({ error: 'Could not complete Google sign-in.' });
  }
});

router.post('/forgot-password', limitAuth, async (req, res) => {
  const email = cleanEmail(req.body.email);
  if (!validEmail(email)) return res.status(400).json({ error: 'Enter a valid email address.' });

  const { RESEND_API_KEY, PASSWORD_RESET_FROM, APP_URL } = process.env;
  let link;
  try {
    link = new URL(APP_URL);
    if (!['http:', 'https:'].includes(link.protocol) || link.username || link.password) throw new Error();
  } catch {
    return res.status(503).json({ error: 'Password reset email is currently unavailable.' });
  }
  if (!RESEND_API_KEY || !PASSWORD_RESET_FROM) {
    return res.status(503).json({ error: 'Password reset email is currently unavailable.' });
  }

  try {
    const account = await findUser({ email });
    if (!account?.passwordHash) return res.json(resetResponse);

    const token = randomBytes(32).toString('hex');
    link.hash = new URLSearchParams({ reset: token }).toString();
    const fields = { resetTokenHash: digest(token), resetExpiresAt: new Date(Date.now() + resetLifetimeMs) };
    if (isMongo()) await User.updateOne({ _id: account._id }, { $set: fields });
    else Object.assign(account, fields);

    const delivery = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + RESEND_API_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: PASSWORD_RESET_FROM,
        to: [account.email],
        subject: 'Reset your StudyShield password',
        text: 'Open this link within 30 minutes to reset your StudyShield password:\n\n' + link.href +
          '\n\nIf you did not request this, you can ignore this email.'
      }),
      signal: AbortSignal.timeout(8000)
    });
    if (!delivery.ok) console.error('[Password reset delivery] HTTP', delivery.status);
  } catch (err) {
    console.error('[Password reset delivery]', err.name);
  }
  return res.json(resetResponse);
});

router.post('/reset-password', limitAuth, async (req, res) => {
  const { token, password } = req.body;
  if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token) || !validPassword(password)) {
    return res.status(400).json({ error: 'Use a valid reset link and a password of at least 8 characters and at most 72 bytes.' });
  }

  try {
    const resetTokenHash = digest(token);
    const passwordHash = await bcrypt.hash(password, 10);
    if (isMongo()) {
      const updated = await User.updateOne({ resetTokenHash, resetExpiresAt: { $gt: new Date() } }, {
        $set: { passwordHash },
        $inc: { authVersion: 1 },
        $unset: { resetTokenHash: '', resetExpiresAt: '' }
      });
      if (updated.modifiedCount) return res.json({ message: 'Password updated. Sign in with your new password.' });
    } else {
      const account = await findUser({ resetTokenHash });
      if (account?.resetTokenHash === resetTokenHash && account.resetExpiresAt > new Date()) {
        account.passwordHash = passwordHash;
        account.authVersion = (account.authVersion || 0) + 1;
        delete account.resetTokenHash;
        delete account.resetExpiresAt;
        return res.json({ message: 'Password updated. Sign in with your new password.' });
      }
    }
    return res.status(400).json({ error: 'This reset link is invalid or has expired. Request a new one.' });
  } catch (err) {
    console.error('[Password reset]', err.name);
    return res.status(500).json({ error: 'Could not reset your password. Please try again.' });
  }
});

router.get('/me', authMiddleware, (req, res) => res.json({ user: req.user }));

router.patch('/me', authMiddleware, async (req, res) => {
  const { fields, error } = readProfileFields(req.body);
  if (error) return res.status(400).json({ error });
  if (!Object.keys(fields).length) return res.status(400).json({ error: 'No profile fields were provided.' });

  try {
    let account;
    if (isMongo()) {
      account = await User.findByIdAndUpdate(req.user.id, { $set: { ...fields, updatedAt: new Date() } },
        { new: true, runValidators: true }).select(profileFields).lean();
    } else {
      account = memoryDb.users.find(user => user._id === req.user.id);
      if (account) Object.assign(account, fields, { updatedAt: new Date() });
    }
    if (!account) return res.status(404).json({ error: 'Account not found.' });
    return res.json({ user: publicUser(account) });
  } catch (error) {
    console.error('[Update profile]', error.name);
    return res.status(500).json({ error: 'Could not save your profile. Please try again.' });
  }
});

module.exports = router;
