const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const path = require('path');
const dotenv = require('dotenv');
const { connectDB, isMongoReady } = require('./db');

dotenv.config({ path: path.join(__dirname, '.env') });
dotenv.config();

const app = express();
const production = process.env.NODE_ENV === 'production';
if (process.env.RENDER === 'true') app.set('trust proxy', 1);
const DEFAULT_PORT = parseInt(process.env.PORT || '5000', 10);

// Security & Middleware
app.use(helmet({ contentSecurityPolicy: false }));

const allowedOrigins = (process.env.CORS_ORIGIN || '').split(',').map(origin => origin.trim()).filter(Boolean);

app.use(cors({
  origin: (origin, callback) => {
    const local = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin || '');
    callback(null, !origin || allowedOrigins.includes(origin) ||
      (!production && (local || allowedOrigins.includes('*'))));
  },
  credentials: true
}));

app.use(express.json());

// Rate Limiter
const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 500,
  message: { error: 'Too many requests, please try again later.' }
});
app.use('/api/', apiLimiter);

// Healthcheck Route
app.get('/health', (req, res) => {
  const ready = !production || isMongoReady();
  res.status(ready ? 200 : 503).json({
    status: ready ? 'online' : 'database unavailable',
    app: 'StudyShield API',
    timestamp: new Date()
  });
});

// Register Routes
app.use('/api/auth', require('./routes/auth.routes'));
app.use('/api/sessions', require('./routes/session.routes'));
app.use('/api/tutor', require('./routes/tutor.routes'));
app.use('/api/youtube', require('./routes/youtube.routes'));
app.use('/api/resources', require('./routes/resources.routes'));
app.use('/api/notes', require('./routes/notes.routes'));
app.use('/api/assessments', require('./routes/assessment.routes'));
app.use('/api/analytics', require('./routes/analytics.routes'));
if (!production) app.use('/api/proxy', require('./routes/proxy.routes'));

// 404 Handler
app.use((req, res) => {
  res.status(404).json({ error: 'Endpoint not found.' });
});

// Error Handling Middleware
app.use((err, req, res, next) => {
  if (err.code === 'ECONNABORTED' || err.type === 'request.aborted') {
    return; // Ignore client request aborts
  }
  console.error('[Unhandled Server Error]', err);
  res.status(500).json({ error: 'An unexpected internal server error occurred.' });
});

// Connect DB & Start Server with automatic port fallback
if (require.main === module) {
  const start = async () => {
    if (production && (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32 ||
        process.env.JWT_SECRET === 'studyshield_super_secret_jwt_key_2026')) {
      throw new Error('Set JWT_SECRET to a unique random secret with at least 32 characters.');
    }
    await connectDB();
    const startServerOnPort = (portToTry) => {
      const server = app.listen(portToTry, '0.0.0.0', () => {
        console.log(`[StudyShield Server] Running on http://127.0.0.1:${portToTry}`);
      });

      server.on('error', (err) => {
        if (!production && err.code === 'EADDRINUSE') {
          console.warn(`[StudyShield Server] Port ${portToTry} in use, trying port ${portToTry + 1}...`);
          startServerOnPort(portToTry + 1);
        } else {
          console.error('[StudyShield Server Listen Error]', err.code || err.name);
          process.exitCode = 1;
        }
      });
    };

    startServerOnPort(DEFAULT_PORT);
  };
  start().catch(error => {
    console.error('[StudyShield Startup]', error.message);
    process.exitCode = 1;
  });
}

module.exports = app;
