const jwt = require('jsonwebtoken');
const { isMongo, memoryDb } = require('../db');
const User = require('../models/User');

const JWT_SECRET = process.env.JWT_SECRET || 'studyshield_super_secret_jwt_key_2026';

const profileFields = 'name email phone institution program bio';
const publicUser = account => ({
  id: String(account._id),
  name: account.name,
  email: account.email,
  phone: account.phone || '',
  institution: account.institution || '',
  program: account.program || '',
  bio: account.bio || ''
});

const authMiddleware = async (req, res, next) => {
  const authHeader = req.headers.authorization;
  if (!authHeader?.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Authentication required. No token provided.' });
  }

  let decoded;
  try {
    decoded = jwt.verify(authHeader.slice(7), JWT_SECRET, { algorithms: ['HS256'] });
  } catch {
    return res.status(401).json({ error: 'Invalid or expired token.' });
  }

  try {
    const account = isMongo()
      ? await User.findById(decoded.id).select(profileFields + ' authVersion').lean()
      : memoryDb.users.find(user => user._id === decoded.id);
    if (!account || (account.authVersion || 0) !== (decoded.version || 0)) {
      return res.status(401).json({ error: 'Your session has expired. Please sign in again.' });
    }
    req.user = publicUser(account);
    return next();
  } catch (err) {
    if (err.name === 'CastError') return res.status(401).json({ error: 'Invalid session.' });
    return res.status(503).json({ error: 'Could not verify your session. Try again shortly.' });
  }
};

module.exports = { authMiddleware, JWT_SECRET, profileFields, publicUser };
