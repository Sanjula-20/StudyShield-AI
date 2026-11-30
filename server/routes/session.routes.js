const express = require('express');
const router = express.Router();
const { authMiddleware } = require('../middleware/auth');
const { isMongo, memoryDb } = require('../db');
const StudySession = require('../models/StudySession');
const UserAnalytics = require('../models/UserAnalytics');

// POST /api/sessions - Create new study session
router.post('/', authMiddleware, async (req, res) => {
  try {
    const { topic, subtopic, learningGoal, knowledgeLevel, plannedDuration, blockedApps, blockedWebsites } = req.body;
    if (!topic || !plannedDuration) {
      return res.status(400).json({ error: 'Topic and planned duration are required.' });
    }

    const userId = req.user.id;
    const validatedLevel = ['Beginner', 'Intermediate', 'Advanced'].includes(knowledgeLevel) ? knowledgeLevel : 'Beginner';

    if (isMongo()) {
      // Check if active session already exists
      const existingActive = await StudySession.findOne({ userId, status: 'ACTIVE' });
      if (existingActive) {
        return res.status(400).json({ error: 'You already have an active study session.', session: existingActive });
      }

      const session = await StudySession.create({
        userId,
        topic,
        subtopic: subtopic || '',
        learningGoal: learningGoal || '',
        knowledgeLevel: validatedLevel,
        plannedDuration: Number(plannedDuration),
        status: 'ACTIVE',
        blockedApps: blockedApps || ['Instagram', 'YouTube', 'Snapchat', 'Games'],
        blockedWebsites: blockedWebsites || ['instagram.com', 'tiktok.com'],
        startTime: new Date()
      });

      return res.status(201).json({ message: 'Session started successfully', session });
    } else {
      // Memory DB mode
      const existingActive = memoryDb.studySessions.find(s => s.userId === userId && s.status === 'ACTIVE');
      if (existingActive) {
        return res.status(400).json({ error: 'You already have an active study session.', session: existingActive });
      }

      const sessionId = 'session_' + Date.now();
      const session = {
        _id: sessionId,
        id: sessionId,
        userId,
        topic,
        subtopic: subtopic || '',
        learningGoal: learningGoal || '',
        knowledgeLevel: validatedLevel,
        plannedDuration: Number(plannedDuration),
        actualDuration: 0,
        status: 'ACTIVE',
        blockedApps: blockedApps || ['Instagram', 'YouTube', 'Snapchat', 'Games'],
        blockedWebsites: blockedWebsites || ['instagram.com', 'tiktok.com'],
        startTime: new Date(),
        createdAt: new Date()
      };

      memoryDb.studySessions.push(session);
      return res.status(201).json({ message: 'Session started successfully', session });
    }
  } catch (err) {
    console.error('[Create Session Error]', err);
    res.status(500).json({ error: 'Failed to create study session.' });
  }
});

// GET /api/sessions/active - Fetch active session
router.get('/active', authMiddleware, async (req, res) => {
  try {
    const userId = req.user.id;
    if (isMongo()) {
      const activeSession = await StudySession.findOne({ userId, status: 'ACTIVE' });
      return res.json({ session: activeSession || null });
    } else {
      const activeSession = memoryDb.studySessions.find(s => s.userId === userId && s.status === 'ACTIVE');
      return res.json({ session: activeSession || null });
    }
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch active session.' });
  }
});

// GET /api/sessions - List session history
router.get('/', authMiddleware, async (req, res) => {
  try {
    const userId = req.user.id;
    if (isMongo()) {
      const sessions = await StudySession.find({ userId }).sort({ createdAt: -1 });
      return res.json({ sessions });
    } else {
      const sessions = memoryDb.studySessions
        .filter(s => s.userId === userId)
        .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
      return res.json({ sessions });
    }
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch session history.' });
  }
});

// GET /api/sessions/:id - Get specific session
router.get('/:id', authMiddleware, async (req, res) => {
  try {
    const { id } = req.params;
    const userId = req.user.id;

    if (isMongo()) {
      const session = await StudySession.findOne({ _id: id, userId });
      if (!session) return res.status(404).json({ error: 'Session not found.' });
      return res.json({ session });
    } else {
      const session = memoryDb.studySessions.find(s => (s._id === id || s.id === id) && s.userId === userId);
      if (!session) return res.status(404).json({ error: 'Session not found.' });
      return res.json({ session });
    }
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch session.' });
  }
});

const closedFocusSession = session => session.status === 'INVALID' || (session.status === 'INTERRUPTED' && session.endTime);
const openFocusFilter = { $nor: [{ status: 'INVALID' }, { status: 'INTERRUPTED', endTime: { $ne: null } }] };

// Record the violation outcome even if the user leaves before dismissing the warning.
router.post(['/:id/invalidate', '/:id/interrupt'], authMiddleware, async (req, res) => {
  try {
    const { id } = req.params;
    const { actualDuration, violationCount } = req.body;
    const userId = req.user.id;
    const isInterrupt = /\/interrupt\/?$/.test(req.path);
    const status = isInterrupt ? 'INTERRUPTED' : 'INVALID';
    const allowedCount = isInterrupt ? [1, 2] : [3];
    if (!Number.isFinite(actualDuration) || actualDuration < 0 || !allowedCount.includes(violationCount)) {
      return res.status(400).json({ error: 'Invalid focus violation record.' });
    }

    const allowed = ['ACTIVE', 'PAUSED', 'INTERRUPTED', 'RECOVERING', 'PREPARING'];
    const now = new Date();
    const outcome = { status, violationCount, actualDuration, endTime: now, updatedAt: now };
    let session;
    if (isMongo()) {
      session = await StudySession.findOneAndUpdate(
        { _id: id, userId, status: { $in: allowed }, ...openFocusFilter }, { $set: outcome }, { new: true, runValidators: true }
      );
      if (!session) session = await StudySession.findOne({ _id: id, userId });
    } else {
      session = memoryDb.studySessions.find(s => (s._id === id || s.id === id) && s.userId === userId);
      if (session && allowed.includes(session.status) && !closedFocusSession(session)) Object.assign(session, outcome);
    }
    if (!session) return res.status(404).json({ error: 'Session not found.' });
    if (session.status !== status || !session.endTime) return res.status(409).json({ error: 'This session has already ended.' });
    return res.json({ session });
  } catch (err) {
    if (err.name === 'CastError') return res.status(404).json({ error: 'Session not found.' });
    return res.status(500).json({ error: 'Failed to save the session outcome.' });
  }
});

// POST /api/sessions/:id/complete - Complete session
router.post('/:id/complete', authMiddleware, async (req, res) => {
  try {
    const { id } = req.params;
    const { actualDuration, earlyCompletion } = req.body;
    const userId = req.user.id;
    const finalStatus = earlyCompletion ? 'EARLY_COMPLETED' : 'COMPLETED';

    if (isMongo()) {
      const session = await StudySession.findOne({ _id: id, userId });
      if (!session) return res.status(404).json({ error: 'Session not found.' });
      if (closedFocusSession(session)) return res.status(409).json({ error: 'This focus session has ended.' });

      const now = new Date();
      const changes = { status: finalStatus, actualDuration: actualDuration ?? session.plannedDuration, endTime: now, updatedAt: now };
      const updated = await StudySession.findOneAndUpdate({ _id: id, userId, ...openFocusFilter },
        { $set: changes }, { new: true, runValidators: true });
      if (!updated) return res.status(409).json({ error: 'This focus session has ended.' });

      // Update user analytics
      let analytics = await UserAnalytics.findOne({ userId });
      if (!analytics) {
        analytics = await UserAnalytics.create({ userId });
      }
      analytics.totalFocusedTime += updated.actualDuration;
      analytics.sessionsCompleted += 1;
      analytics.streak += 1;
      analytics.lastSessionDate = new Date();
      await analytics.save();

      return res.json({ message: 'Session completed successfully', session: updated, analytics });
    } else {
      const session = memoryDb.studySessions.find(s => (s._id === id || s.id === id) && s.userId === userId);
      if (!session) return res.status(404).json({ error: 'Session not found.' });
      if (closedFocusSession(session)) return res.status(409).json({ error: 'This focus session has ended.' });

      session.status = finalStatus;
      session.actualDuration = actualDuration ?? session.plannedDuration;
      session.endTime = new Date();

      let analytics = memoryDb.userAnalytics.find(a => a.userId === userId);
      if (!analytics) {
        analytics = {
          id: 'analytics_' + userId,
          userId,
          totalFocusedTime: 0,
          sessionsCompleted: 0,
          interruptedSessions: 0,
          averageScore: 0,
          streak: 0
        };
        memoryDb.userAnalytics.push(analytics);
      }

      analytics.totalFocusedTime += session.actualDuration;
      analytics.sessionsCompleted += 1;
      analytics.streak += 1;

      return res.json({ message: 'Session completed successfully', session, analytics });
    }
  } catch (err) {
    console.error('[Complete Session Error]', err);
    res.status(500).json({ error: 'Failed to complete session.' });
  }
});

// PATCH /api/sessions/:id/status - Update session status (PAUSED, ACTIVE, INTERRUPTED, RECOVERING)
router.patch('/:id/status', authMiddleware, async (req, res) => {
  try {
    const { id } = req.params;
    const { status, actualDuration } = req.body;
    const userId = req.user.id;

    const VALID_STATUSES = ['ACTIVE', 'PAUSED', 'INTERRUPTED', 'RECOVERING', 'PREPARING'];
    if (!VALID_STATUSES.includes(status)) {
      return res.status(400).json({ error: 'Invalid session status.' });
    }

    if (isMongo()) {
      const session = await StudySession.findOne({ _id: id, userId });
      if (!session) return res.status(404).json({ error: 'Session not found.' });
      if (closedFocusSession(session)) return res.status(409).json({ error: 'This focus session has ended.' });

      const changes = { status, updatedAt: new Date() };
      if (actualDuration !== undefined) changes.actualDuration = actualDuration;
      const updated = await StudySession.findOneAndUpdate({ _id: id, userId, ...openFocusFilter },
        { $set: changes }, { new: true, runValidators: true });
      if (!updated) return res.status(409).json({ error: 'This focus session has ended.' });
      return res.json({ message: `Session status updated to ${status}`, session: updated });
    } else {
      const session = memoryDb.studySessions.find(s => (s._id === id || s.id === id) && s.userId === userId);
      if (!session) return res.status(404).json({ error: 'Session not found.' });
      if (closedFocusSession(session)) return res.status(409).json({ error: 'This focus session has ended.' });

      session.status = status;
      if (actualDuration !== undefined) session.actualDuration = actualDuration;

      return res.json({ message: `Session status updated to ${status}`, session });
    }
  } catch (err) {
    res.status(500).json({ error: 'Failed to update session status.' });
  }
});

// POST /api/sessions/:id/cancel - Cancel session
router.post('/:id/cancel', authMiddleware, async (req, res) => {
  try {
    const { id } = req.params;
    const { actualDuration } = req.body;
    const userId = req.user.id;

    if (isMongo()) {
      const session = await StudySession.findOne({ _id: id, userId });
      if (!session) return res.status(404).json({ error: 'Session not found.' });
      if (closedFocusSession(session)) return res.status(409).json({ error: 'This focus session has ended.' });

      const now = new Date();
      const updated = await StudySession.findOneAndUpdate({ _id: id, userId, ...openFocusFilter },
        { $set: { status: 'CANCELLED', actualDuration: actualDuration || 0, endTime: now, updatedAt: now } },
        { new: true, runValidators: true });
      if (!updated) return res.status(409).json({ error: 'This focus session has ended.' });
      return res.json({ message: 'Session cancelled', session: updated });
    } else {
      const session = memoryDb.studySessions.find(s => (s._id === id || s.id === id) && s.userId === userId);
      if (!session) return res.status(404).json({ error: 'Session not found.' });
      if (closedFocusSession(session)) return res.status(409).json({ error: 'This focus session has ended.' });

      session.status = 'CANCELLED';
      session.actualDuration = actualDuration || 0;
      session.endTime = new Date();

      return res.json({ message: 'Session cancelled', session });
    }
  } catch (err) {
    res.status(500).json({ error: 'Failed to cancel session.' });
  }
});

module.exports = router;
