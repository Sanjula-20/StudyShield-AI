const express = require('express');
const router = express.Router();
const mongoose = require('mongoose');
const { authMiddleware } = require('../middleware/auth');
const { askAiTutor } = require('../services/aiService');
const { isMongo, memoryDb } = require('../db');
const ChatMessage = require('../models/ChatMessage');
const StudySession = require('../models/StudySession');

const isValidObjectId = (id) => id && mongoose.Types.ObjectId.isValid(id);

// POST /api/tutor/chat - Send message to AI Tutor
router.post('/chat', authMiddleware, async (req, res) => {
  try {
    const { topic, subtopic, learningGoal, knowledgeLevel, message, sessionId } = req.body;
    if (typeof message !== 'string' || !message.trim()) {
      return res.status(400).json({ error: 'Message content is required.' });
    }

    const userId = req.user.id;

    // Resolve session context if sessionId is provided
    let session = null;
    const validSessionId = isValidObjectId(sessionId) ? sessionId : undefined;
    if (sessionId) {
      if (isMongo() && validSessionId) {
        session = await StudySession.findOne({ _id: validSessionId, userId });
      } else if (!isMongo()) {
        session = (memoryDb.studySessions || []).find(s => String(s.userId) === String(userId) && (s._id === sessionId || s.id === sessionId));
      }
    }

    if (sessionId && !session) {
      return res.status(404).json({ error: 'Study session not found.' });
    }

    const currentTopic = session?.topic || topic || 'General Academic Studies';
    const currentSubtopic = session?.subtopic ?? subtopic ?? '';
    const currentGoal = session?.learningGoal ?? learningGoal ?? '';
    const currentLevel = knowledgeLevel || (session && session.knowledgeLevel) || 'Beginner';

    // 1. Fetch conversation history for multi-turn context (DB used only for message history)
    let history = [];
    if (isMongo() && isValidObjectId(userId)) {
      try {
        const query = { userId, sessionId: validSessionId || null };
        history = (await ChatMessage.find(query).sort({ createdAt: -1, _id: -1 }).limit(20)).reverse();
      } catch (_) {
        history = [];
      }
    } else {
      history = (memoryDb.chatMessages || []).filter(m => String(m.userId) === String(userId) && (m.sessionId || null) === (sessionId || null)).slice(-20);
    }

    const aiResponse = await askAiTutor({
      topic: currentTopic,
      subtopic: currentSubtopic,
      learningGoal: currentGoal,
      knowledgeLevel: currentLevel,
      userMessage: message.trim(),
      history
    });

    const messages = [
      { userId, sessionId, role: 'user', content: message.trim() },
      { userId, sessionId, role: 'assistant', content: aiResponse.reply }
    ];

    if (isMongo() && isValidObjectId(userId)) {
      await ChatMessage.insertMany(messages);
    } else {
      memoryDb.chatMessages.push(...messages.map(entry => ({
        ...entry,
        _id: new mongoose.Types.ObjectId().toString(),
        createdAt: new Date()
      })));
    }

    return res.json({
      reply: aiResponse.reply,
      role: 'assistant',
      timestamp: new Date()
    });
  } catch (err) {
    console.error('[AI Tutor Error]', err.message);
    const status = err.status || 500;
    return res.status(status).json({
      error: err.userMessage || err.message || 'AI Tutor experienced an error. Please try again.'
    });
  }
});

// GET /api/tutor/history - Get chat history
router.get('/history', authMiddleware, async (req, res) => {
  try {
    const { sessionId } = req.query;
    const userId = req.user.id;
    const validSessionId = isValidObjectId(sessionId) ? sessionId : undefined;
    if (isMongo() && sessionId && !validSessionId) return res.json({ messages: [] });

    if (isMongo() && isValidObjectId(userId)) {
      try {
        const query = { userId, sessionId: validSessionId || null };
        const messages = await ChatMessage.find(query).sort({ createdAt: 1, _id: 1 });
        return res.json({ messages });
      } catch (_) {
        const messages = (memoryDb.chatMessages || []).filter(m => String(m.userId) === String(userId) && (m.sessionId || null) === (sessionId || null));
        return res.json({ messages });
      }
    } else {
      const messages = (memoryDb.chatMessages || []).filter(m => String(m.userId) === String(userId) && (m.sessionId || null) === (sessionId || null));
      return res.json({ messages });
    }
  } catch (err) {
    console.error('[Tutor History Error]', err.message);
    return res.status(500).json({ error: 'Failed to fetch chat history.' });
  }
});

module.exports = router;
