const express = require('express');
const { randomUUID } = require('node:crypto');
const router = express.Router();
const { authMiddleware } = require('../middleware/auth');
const { isMongo, memoryDb } = require('../db');
const { generateAssessment, evaluateAssessment } = require('../services/aiService');
const { calculateTopicMastery } = require('../utils/masteryCalculator');
const Assessment = require('../models/Assessment');
const AssessmentResult = require('../models/AssessmentResult');
const StudySession = require('../models/StudySession');
const TopicMastery = require('../models/TopicMastery');
const UserAnalytics = require('../models/UserAnalytics');

function canAssess(sessionId, userId) {
  const filter = { _id: sessionId, userId, status: 'INVALID' };
  return isMongo()
    ? StudySession.exists(filter).then(invalid => !invalid)
    : !memoryDb.studySessions.some(session => session._id === sessionId && session.userId === userId && session.status === 'INVALID');
}

function getSession(id, userId) {
  return isMongo() ? StudySession.findOne({ _id: id, userId })
    : memoryDb.studySessions.find(session => (session._id === id || session.id === id) && session.userId === userId);
}

function gradeQuiz(assessment, choices, word) {
  if (!Array.isArray(choices) || choices.length !== 4 ||
      choices.some(choice => !Number.isInteger(choice) || choice < 0 || choice > 3) ||
      typeof word !== 'string' || !/^\S{1,80}$/.test(word.trim())) return null;

  const answer = word.trim();
  const normalize = value => value.trim().normalize('NFKC').toLowerCase();
  const answerReview = assessment.questions.map((question, index) => ({
    prompt: question.prompt,
    submittedAnswer: question.options[choices[index]],
    correctAnswer: question.options[question.correctIndex],
    correct: choices[index] === question.correctIndex,
    explanation: question.explanation
  }));
  answerReview.push({
    prompt: assessment.oneWord.prompt,
    submittedAnswer: answer,
    correctAnswer: assessment.oneWord.answers[0],
    correct: assessment.oneWord.answers.some(expected => normalize(expected) === normalize(answer)),
    explanation: assessment.oneWord.explanation
  });
  const quizMarks = answerReview.filter(item => item.correct).length;
  return { quizAttempt: true, quizMarks, quizTotal: 5, score: quizMarks * 20, answerReview,
    feedback: `You answered ${quizMarks} of 5 questions correctly.` };
}

router.post('/generate', authMiddleware, async (req, res) => {
  try {
    const { sessionId } = req.body;
    const userId = req.user.id;
    if (typeof sessionId !== 'string' || !sessionId) return res.status(400).json({ error: 'A study session is required.' });
    const session = await getSession(sessionId, userId);
    if (!session) return res.status(404).json({ error: 'Session not found.' });
    if (!['COMPLETED', 'EARLY_COMPLETED'].includes(session.status)) {
      return res.status(409).json({ error: 'Complete a valid focus session before taking its quiz.' });
    }

    const { topic, subtopic, learningGoal } = session;
    const generated = await generateAssessment({ topic, subtopic, learningGoal });
    const fields = { userId, sessionId, topic, subtopic, assessmentType: 'quiz', difficulty: 'advanced', ...generated };
    let assessment;
    if (isMongo()) {
      assessment = await Assessment.create(fields);
      await StudySession.updateOne({ _id: sessionId, userId }, { $set: { assessmentId: assessment._id } });
    } else {
      const id = 'asm_' + randomUUID();
      assessment = { ...fields, _id: id, id, createdAt: new Date() };
      memoryDb.assessments.push(assessment);
      session.assessmentId = id;
    }

    return res.status(201).json({ assessment: {
      _id: assessment._id, topic, subtopic, assessmentType: 'quiz', difficulty: 'advanced',
      questions: assessment.questions.map(({ prompt, options }) => ({ prompt, options })),
      oneWord: { prompt: assessment.oneWord.prompt }
    } });
  } catch (err) {
    if (err.name === 'CastError') return res.status(404).json({ error: 'Session not found.' });
    console.error('[Generate Assessment Error]', err.message);
    return res.status(502).json({ error: 'Could not generate the quiz. Please try again.' });
  }
});

// POST /api/assessments/:id/submit - Submit answer & evaluate
router.post('/:id/submit', authMiddleware, async (req, res) => {
  try {
    const { id } = req.params;
    const { answer, choices, word } = req.body;

    const userId = req.user.id;

    let assessmentObj = null;

    if (isMongo()) {
      assessmentObj = await Assessment.findOne({ _id: id, userId });
    } else {
      assessmentObj = memoryDb.assessments.find(a => (a._id === id || a.id === id) && a.userId === userId);
    }

    if (!assessmentObj) {
      return res.status(404).json({ error: 'Assessment not found.' });
    }

    if (!await canAssess(assessmentObj.sessionId, userId)) {
      return res.status(409).json({ error: 'Invalid sessions cannot be assessed.' });
    }

    const isQuiz = assessmentObj.assessmentType === 'quiz';
    const quizKey = { assessmentId: assessmentObj._id, userId, quizAttempt: true };
    if (isQuiz) {
      const previous = isMongo() ? await AssessmentResult.findOne(quizKey)
        : memoryDb.assessmentResults.find(result => result.assessmentId === quizKey.assessmentId && result.userId === userId);
      if (previous) {
        const topicMastery = isMongo() ? await TopicMastery.findOne({ userId, topic: assessmentObj.topic })
          : memoryDb.topicMastery.find(item => item.userId === userId && item.topic === assessmentObj.topic);
        return res.json({ result: previous, topicMastery });
      }
    }

    let evalResult;
    if (isQuiz) {
      evalResult = gradeQuiz(assessmentObj, choices, word);
      if (!evalResult) return res.status(400).json({ error: 'Choose one option for each multiple-choice question and enter one word for the last question.' });
    } else {
      if (typeof answer !== 'string' || !answer.trim()) return res.status(400).json({ error: 'An answer is required.' });
      evalResult = await evaluateAssessment({
        question: assessmentObj.question,
        expectedConcepts: assessmentObj.expectedConcepts || [],
        studentAnswer: answer,
        topic: assessmentObj.topic,
        subtopic: assessmentObj.subtopic
      });
    }

    const savedAnswer = isQuiz ? JSON.stringify({ choices, word: word.trim() }) : answer;
    const scoreFields = { score: evalResult.score };
    if (isQuiz) Object.assign(scoreFields, { quizMarks: evalResult.quizMarks, quizTotal: evalResult.quizTotal });

    if (isMongo()) {
      let resultDoc;
      try {
        resultDoc = await AssessmentResult.create({ assessmentId: assessmentObj._id, userId, answer: savedAnswer, ...evalResult });
      } catch (error) {
        if (!isQuiz || error.code !== 11000) throw error;
        const [result, topicMastery] = await Promise.all([
          AssessmentResult.findOne(quizKey), TopicMastery.findOne({ userId, topic: assessmentObj.topic })
        ]);
        return res.json({ result, topicMastery });
      }

      // Update study session score
      await StudySession.findByIdAndUpdate(assessmentObj.sessionId, { $set: scoreFields });

      // Update Topic Mastery using Multi-Factor Formula (09_PROGRESS_AND_ANALYTICS.md)
      let mastery = await TopicMastery.findOne({ userId, topic: assessmentObj.topic });
      const currentSession = await StudySession.findById(assessmentObj.sessionId);
      const sessionDur = currentSession ? currentSession.actualDuration || 0 : 0;

      const prevMasteryScore = mastery ? mastery.masteryScore : 0;
      const totalSessCount = mastery ? (mastery.totalSessions + 1) : 1;
      const totalFocMins = mastery ? (mastery.totalFocusedMinutes + sessionDur) : sessionDur;

      const calcResult = calculateTopicMastery({
        assessmentScore: evalResult.score,
        previousMastery: prevMasteryScore,
        totalSessions: totalSessCount,
        totalFocusedMinutes: totalFocMins
      });

      if (!mastery) {
        mastery = await TopicMastery.create({
          userId,
          topic: assessmentObj.topic,
          masteryScore: calcResult.masteryScore,
          previousScore: calcResult.previousScore,
          trend: calcResult.trend,
          totalSessions: calcResult.totalSessions,
          totalFocusedMinutes: calcResult.totalFocusedMinutes,
          averageScore: calcResult.averageScore
        });
      } else {
        mastery.previousScore = calcResult.previousScore;
        mastery.masteryScore = calcResult.masteryScore;
        mastery.trend = calcResult.trend;
        mastery.totalSessions = calcResult.totalSessions;
        mastery.totalFocusedMinutes = calcResult.totalFocusedMinutes;
        mastery.averageScore = calcResult.averageScore;
        await mastery.save();
      }

      // Update average score in UserAnalytics
      const userResults = await AssessmentResult.find({ userId });
      const avgScore = Math.round(userResults.reduce((acc, curr) => acc + curr.score, 0) / userResults.length);
      await UserAnalytics.findOneAndUpdate({ userId }, { averageScore: avgScore });

      return res.json({
        message: 'Assessment evaluated successfully',
        result: resultDoc,
        topicMastery: mastery
      });
    } else {
      // Memory DB processing
      const resultId = 'res_' + Date.now();
      const resultDoc = {
        _id: resultId,
        id: resultId,
        assessmentId: assessmentObj._id || assessmentObj.id,
        userId,
        answer: savedAnswer,
        ...evalResult,
        createdAt: new Date()
      };
      memoryDb.assessmentResults.push(resultDoc);

      const session = memoryDb.studySessions.find(s => s._id === assessmentObj.sessionId || s.id === assessmentObj.sessionId);
      if (session) Object.assign(session, scoreFields);
      const sessionDur = session ? session.actualDuration || 0 : 0;

      let mastery = memoryDb.topicMastery.find(m => m.userId === userId && m.topic === assessmentObj.topic);
      const prevMasteryScore = mastery ? mastery.masteryScore : 0;
      const totalSessCount = mastery ? ((mastery.totalSessions || 0) + 1) : 1;
      const totalFocMins = mastery ? ((mastery.totalFocusedMinutes || 0) + sessionDur) : sessionDur;

      const calcResult = calculateTopicMastery({
        assessmentScore: evalResult.score,
        previousMastery: prevMasteryScore,
        totalSessions: totalSessCount,
        totalFocusedMinutes: totalFocMins
      });

      if (!mastery) {
        mastery = {
          id: 'tm_' + Date.now(),
          userId,
          topic: assessmentObj.topic,
          masteryScore: calcResult.masteryScore,
          previousScore: calcResult.previousScore,
          trend: calcResult.trend,
          totalSessions: calcResult.totalSessions,
          totalFocusedMinutes: calcResult.totalFocusedMinutes,
          averageScore: calcResult.averageScore
        };
        memoryDb.topicMastery.push(mastery);
      } else {
        mastery.previousScore = calcResult.previousScore;
        mastery.masteryScore = calcResult.masteryScore;
        mastery.trend = calcResult.trend;
        mastery.totalSessions = calcResult.totalSessions;
        mastery.totalFocusedMinutes = calcResult.totalFocusedMinutes;
        mastery.averageScore = calcResult.averageScore;
      }

      // Update analytics average
      const userResList = memoryDb.assessmentResults.filter(r => r.userId === userId);
      const avgScore = Math.round(userResList.reduce((acc, curr) => acc + curr.score, 0) / userResList.length);
      let userAnal = memoryDb.userAnalytics.find(a => a.userId === userId);
      if (userAnal) userAnal.averageScore = avgScore;

      return res.json({
        message: 'Assessment evaluated successfully',
        result: resultDoc,
        topicMastery: mastery
      });
    }
  } catch (err) {
    console.error('[Submit Assessment Error]', err);
    res.status(500).json({ error: 'Failed to evaluate assessment submission.' });
  }
});

// GET /api/assessments/:id/result - Get result
router.get('/:id/result', authMiddleware, async (req, res) => {
  try {
    const { id } = req.params;
    const userId = req.user.id;

    if (isMongo()) {
      const result = await AssessmentResult.findOne({ assessmentId: id, userId });
      if (!result) return res.status(404).json({ error: 'Assessment result not found.' });
      return res.json({ result });
    } else {
      const result = memoryDb.assessmentResults.find(r => r.assessmentId === id && r.userId === userId);
      if (!result) return res.status(404).json({ error: 'Assessment result not found.' });
      return res.json({ result });
    }
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch assessment result.' });
  }
});

module.exports = router;
