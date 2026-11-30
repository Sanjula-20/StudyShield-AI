const path = require('path');
const dotenv = require('dotenv');

// Ensure server/.env is loaded regardless of current working directory
if (!process.env.GEMINI_API_KEY) {
  dotenv.config({ path: path.resolve(__dirname, '../.env') });
  dotenv.config();
}

const { GoogleGenAI } = require('@google/genai');

const PRIMARY_MODEL = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
const FALLBACK_MODELS = ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite'];

let genAIClient = null;

const getGenAI = () => {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || !apiKey.trim()) {
    const error = new Error('Gemini API configuration is missing. Please set GEMINI_API_KEY in server/.env.');
    error.status = 500;
    error.userMessage = 'Gemini API configuration is missing. Please set GEMINI_API_KEY in server/.env.';
    throw error;
  }
  if (!genAIClient) {
    genAIClient = new GoogleGenAI({ apiKey: apiKey.trim() });
  }
  return genAIClient;
};

/**
 * Sanitize and format Gemini API errors without exposing keys.
 */
const formatGeminiError = (err) => {
  if (!err) return new Error('Unknown Gemini API error occurred.');
  const errMsg = err.message || String(err);
  const status = err.status || 500;

  if (status === 429 || errMsg.includes('429') || errMsg.includes('RESOURCE_EXHAUSTED') || errMsg.toLowerCase().includes('rate limit')) {
    const error = new Error('The Gemini API rate limit has been reached. Please wait a moment before sending another message.');
    error.status = 429;
    error.userMessage = error.message;
    return error;
  }

  if (status === 503 || errMsg.includes('503') || errMsg.includes('UNAVAILABLE') || errMsg.toLowerCase().includes('high demand')) {
    const error = new Error('The Gemini AI service is currently experiencing high demand. Please try again in a few moments.');
    error.status = 503;
    error.userMessage = error.message;
    return error;
  }

  if (status === 401 || status === 403 || errMsg.includes('API_KEY_INVALID') || errMsg.includes('UNAUTHENTICATED')) {
    const error = new Error('Gemini API authentication failed. Please verify your GEMINI_API_KEY in server/.env.');
    error.status = 401;
    error.userMessage = error.message;
    return error;
  }

  if (errMsg.includes('timed out') || status === 504) {
    const error = new Error('The AI Tutor request timed out after 25 seconds. Please try asking again.');
    error.status = 504;
    error.userMessage = error.message;
    return error;
  }

  if (errMsg === 'fetch failed') {
    const error = new Error('The AI Tutor could not reach Gemini. Please try again shortly.');
    error.status = 503;
    error.userMessage = error.message;
    return error;
  }

  if (errMsg.includes('GEMINI_API_KEY in server/.env')) {
    const error = new Error('Gemini API configuration is missing. Please set GEMINI_API_KEY in server/.env.');
    error.status = 500;
    error.userMessage = error.message;
    return error;
  }

  const safeMessage = errMsg.replace(/AIza[0-9A-Za-z_-]{35}/g, '***');
  const error = new Error(`Gemini AI service error: ${safeMessage}`);
  error.status = status >= 400 && status < 600 ? status : 500;
  error.userMessage = error.message;
  return error;
};

const callGemini = async ({ contents, systemInstruction, responseMimeType }) => {
  const ai = getGenAI();
  const models = [...new Set([PRIMARY_MODEL, ...FALLBACK_MODELS])];
  const signal = AbortSignal.timeout(25000);
  let lastError;

  for (const model of models) {
    try {
      const response = await ai.models.generateContent({
        model,
        contents,
        config: { systemInstruction, responseMimeType, abortSignal: signal }
      });
      const text = response.text?.trim();
      if (text) return text;

      const reason = response.promptFeedback?.blockReason || response.candidates?.[0]?.finishReason;
      const error = new Error('Gemini returned no reply. Try rephrasing your question.');
      error.status = ['SAFETY', 'BLOCKLIST', 'PROHIBITED_CONTENT', 'RECITATION'].includes(reason) ? 422 : 502;
      throw error;
    } catch (err) {
      if (signal.aborted) {
        throw formatGeminiError(Object.assign(new Error('Gemini request timed out'), { status: 504 }));
      }
      lastError = err;
      if (![404, 429, 502, 503].includes(Number(err.status))) break;
    }
  }

  throw formatGeminiError(lastError);
};

const buildSystemInstruction = ({ topic, subtopic, learningGoal, knowledgeLevel }) => {
  const studyContext = JSON.stringify({ topic, subtopic, learningGoal, knowledgeLevel });
  return `You are the StudyShield AI Tutor. Use this student-provided study context to tailor your teaching:
${studyContext}

Answer the latest question directly. Address each part when the student asks several questions.
Use the selected topic, subtopic, learning goal, and knowledge level to interpret ambiguous questions and tailor examples.
If the student clearly asks about another subject, answer that question directly too.
Use earlier turns to resolve follow-ups such as "explain that" or "show the code". If no concept has been discussed yet,
use the selected subtopic or topic for requests for an example, hint, explanation, code, or practice question.
Match the student's requested depth and format. Start with the answer and add steps, examples, code, or equations when helpful.
Use standard Markdown lists and fenced code blocks. Ask a follow-up question only when it helps the student proceed.`;
};

/**
 * Format conversation history into valid Gemini API contents array.
 */
const formatGeminiContents = (history, userMessage) => {
  const contents = [];

  if (Array.isArray(history)) {
    for (const msg of history) {
      if (!msg || !['user', 'assistant'].includes(msg.role) || !msg.content || typeof msg.content !== 'string' || !msg.content.trim()) continue;

      // Skip default initial greeting if in history
      if (msg.role === 'assistant' && msg.content.includes("I'm your StudyShield AI Tutor")) {
        continue;
      }

      const role = msg.role === 'assistant' ? 'model' : 'user';
      if (!contents.length && role === 'model') continue;

      if (contents.length > 0 && contents[contents.length - 1].role === role) {
        contents[contents.length - 1].parts[0].text += `\n\n${msg.content.trim()}`;
      } else {
        contents.push({
          role,
          parts: [{ text: msg.content.trim() }]
        });
      }
    }
  }

  // Append current user message
  if (contents.length > 0 && contents[contents.length - 1].role === 'user') {
    contents[contents.length - 1].parts[0].text += `\n\n${userMessage.trim()}`;
  } else {
    contents.push({
      role: 'user',
      parts: [{ text: userMessage.trim() }]
    });
  }

  return contents;
};

/**
 * Main AI Tutor Entry Point (Pure Gemini API)
 */
const askAiTutor = async ({
  topic,
  subtopic,
  learningGoal,
  knowledgeLevel = 'Beginner',
  userMessage,
  history = []
}) => {
  const rawMsg = userMessage ? userMessage.trim() : '';
  if (!rawMsg) {
    throw Object.assign(new Error('Message content is required.'), { status: 400 });
  }

  // 1. Build personalized system instruction
  const systemInstruction = buildSystemInstruction({
    topic,
    subtopic,
    learningGoal,
    knowledgeLevel
  });

  // 2. Format multi-turn conversation history
  const contents = formatGeminiContents(history, rawMsg);

  // 3. Generate response directly from Gemini API
  const replyText = await callGemini({
    contents,
    systemInstruction
  });

  return {
    reply: replyText,
    role: 'assistant',
    timestamp: new Date()
  };
};

/**
 * Assessment Generation Engine (Pure Gemini with robust fallback)
 */
const generateAssessment = async ({ topic, subtopic, learningGoal }) => {
  const content = await callGemini({
    systemInstruction: `Create an advanced academic quiz using the selected topic and its most specific relevant subtopic.
Write four distinct, difficult multiple-choice questions requiring reasoning or application. Each must have four plausible
options and exactly one unambiguous correct option. Vary the correct option positions. End with one question whose answer
is exactly one word, with one or more equivalent single-word spellings if appropriate. Write a brief explanation for each answer.
Return only JSON in this shape:
{"questions":[{"prompt":"...","options":["...","...","...","..."],"correctIndex":0,"explanation":"..."}],
 "oneWord":{"prompt":"...","answers":["..."],"explanation":"..."}}`,
    contents: [{ role: 'user', parts: [{ text: JSON.stringify({ topic, subtopic, learningGoal }) }] }],
    responseMimeType: 'application/json'
  });

  const quiz = JSON.parse(content);
  const isText = value => typeof value === 'string' && Boolean(value.trim());
  const validQuestions = Array.isArray(quiz.questions) && quiz.questions.length === 4 &&
    quiz.questions.every(q => q && isText(q.prompt) && isText(q.explanation) && Array.isArray(q.options) &&
      q.options.length === 4 && q.options.every(isText) &&
      new Set(q.options.map(option => option.trim().toLowerCase())).size === 4 &&
      Number.isInteger(q.correctIndex) && q.correctIndex >= 0 && q.correctIndex < 4) &&
    new Set(quiz.questions.map(q => q.prompt.trim().toLowerCase())).size === 4;
  const word = quiz.oneWord;
  if (!validQuestions || !word || !isText(word.prompt) || !isText(word.explanation) ||
      !Array.isArray(word.answers) || !word.answers.length ||
      !word.answers.every(answer => isText(answer) && /^\S+$/.test(answer.trim()))) {
    throw new Error('Gemini returned an incomplete quiz.');
  }
  return { questions: quiz.questions, oneWord: word };
};

const evaluateAssessment = async ({ question, expectedConcepts, studentAnswer, topic, subtopic, learningGoal }) => {
  const rawAnswer = studentAnswer ? studentAnswer.trim() : '';
  const answerLen = rawAnswer.length;
  const lowerAnswer = rawAnswer.toLowerCase();

  const LOW_EFFORT_PHRASES = [
    'hi', 'hello', 'hey', 'idk', 'no', 'yes', 'ok', 'okay', 'test', 'a', 'b', 'c',
    'dunno', 'dont know', "don't know", 'nothing', 'na', 'n/a', 'whatever', 'bye', 'pls'
  ];

  if (answerLen < 15 || LOW_EFFORT_PHRASES.includes(lowerAnswer)) {
    return {
      score: 0,
      metrics: { accuracy: 0, understanding: 0, application: 0, reasoning: 0, completeness: 0, relevance: 0 },
      strengths: [],
      weaknesses: [
        'Submission was too brief or non-substantive (0% awarded)',
        'Failed to address the scenario prompt and topic concepts'
      ],
      missingConcepts: expectedConcepts || [topic],
      suggestions: [
        `Write a complete response explaining your technical approach to ${topic}`,
        'Address the specific question prompt and expected concepts to earn points'
      ],
      feedback: `❌ **Score: 0% — Non-Substantive Submission**\n\nYour answer was too short or non-substantive to demonstrate subject mastery for **${topic}**.`
    };
  }

  try {
    const ai = getGenAI();
    const prompt = `You are an expert academic evaluator. Evaluate this student's assessment submission.

Topic: "${topic}" ${subtopic ? `(${subtopic})` : ''}
Question: "${question}"
Expected Key Concepts: ${JSON.stringify(expectedConcepts || [])}
Student Answer: "${rawAnswer}"

Output ONLY a JSON object with this exact schema:
{
  "score": <integer 0-100>,
  "metrics": {
    "accuracy": <integer 0-100>,
    "understanding": <integer 0-100>,
    "application": <integer 0-100>,
    "reasoning": <integer 0-100>,
    "completeness": <integer 0-100>,
    "relevance": <integer 0-100>
  },
  "strengths": ["<string>"],
  "weaknesses": ["<string>"],
  "missingConcepts": ["<string>"],
  "suggestions": ["<string>"],
  "feedback": "<markdown formatted detailed feedback>"
}`;

    const res = await ai.models.generateContent({
      model: PRIMARY_MODEL,
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      config: {
        responseMimeType: 'application/json'
      }
    });

    if (res && res.text) {
      const parsed = JSON.parse(res.text.trim());
      if (typeof parsed.score === 'number' && parsed.metrics) {
        return parsed;
      }
    }
  } catch (err) {
    // Fall back to deterministic calculation
    console.warn('[AI Tutor Evaluation] Falling back to rubric assessment:', err.message);
  }

  // Deterministic Fallback
  const fullContext = `${topic} ${subtopic || ''} ${learningGoal || ''} ${question || ''} ${(expectedConcepts || []).join(' ')}`.toLowerCase();
  const STOP_WORDS = new Set(['what', 'how', 'why', 'with', 'this', 'that', 'from', 'your', 'have', 'would', 'will', 'using', 'which', 'about', 'step', 'goal', 'core', 'main', 'also', 'solution', 'approach', 'system', 'implement', 'design']);
  const topicKeywords = Array.from(new Set(
    fullContext.split(/[\s\/,&().\-:]+/)
      .filter(w => w.length > 3 && !STOP_WORDS.has(w))
  ));

  const answerWords = lowerAnswer.split(/[\s\/,&().\-:]+/);
  const matchedTopicWords = answerWords.filter(w => w.length > 3 && topicKeywords.some(kw => kw.includes(w) || w.includes(kw)));

  const matchedConcepts = [];
  const missingConcepts = [];

  (expectedConcepts || []).forEach(concept => {
    const conceptWords = concept.toLowerCase().split(/[\s\/,&]+/);
    const matched = conceptWords.some(w => w.length > 3 && lowerAnswer.includes(w));
    if (matched) matchedConcepts.push(concept);
    else missingConcepts.push(concept);
  });

  if (matchedTopicWords.length === 0 && matchedConcepts.length === 0) {
    return {
      score: 0,
      metrics: { accuracy: 0, understanding: 0, application: 0, reasoning: 0, completeness: 0, relevance: 0 },
      strengths: [],
      weaknesses: [
        `Answer is completely off-topic or irrelevant to ${topic}`,
        'Contains zero relevant technical concepts or topic terminology'
      ],
      missingConcepts: expectedConcepts || [topic],
      suggestions: [
        `Provide a relevant response addressing ${topic} and the scenario question`,
        'Use topic-specific terminology and step-by-step reasoning'
      ],
      feedback: `❌ **Score: 0% — Irrelevant Response**\n\nYour answer does not contain any relevant concepts or terminology related to **${topic}**.`
    };
  }

  const conceptRatio = (expectedConcepts && expectedConcepts.length > 0)
    ? (matchedConcepts.length / expectedConcepts.length)
    : (matchedTopicWords.length > 2 ? 0.6 : 0.3);

  const hasReasoning = lowerAnswer.includes('because') || lowerAnswer.includes('due to') || lowerAnswer.includes('step') || lowerAnswer.includes('therefore') || lowerAnswer.includes('however');

  const accuracyScore = Math.min(100, Math.round((conceptRatio * 60) + (matchedTopicWords.length * 10) + (answerLen > 100 ? 20 : 10)));
  const understandingScore = Math.min(100, Math.round((conceptRatio * 70) + (matchedTopicWords.length * 8)));
  const applicationScore = Math.min(100, Math.round((conceptRatio * 60) + (answerLen > 120 ? 30 : 15)));
  const reasoningScore = Math.min(100, Math.round((hasReasoning ? 40 : 10) + (conceptRatio * 40) + (answerLen > 100 ? 20 : 10)));
  const completenessScore = Math.min(100, Math.round(answerLen > 180 ? 95 : answerLen > 100 ? 75 : answerLen > 40 ? 50 : 25));
  const relevanceScore = Math.min(100, Math.round(40 + (conceptRatio * 40) + (matchedTopicWords.length * 10)));

  const metrics = { accuracy: accuracyScore, understanding: understandingScore, application: applicationScore, reasoning: reasoningScore, completeness: completenessScore, relevance: relevanceScore };

  const finalScore = Math.min(100, Math.max(0, Math.round(
    metrics.accuracy * 0.25 + metrics.understanding * 0.20 + metrics.application * 0.20 +
    metrics.reasoning * 0.15 + metrics.completeness * 0.10 + metrics.relevance * 0.10
  )));

  return {
    score: finalScore,
    metrics,
    strengths: [`Demonstrated relevant understanding of ${topic}`],
    weaknesses: missingConcepts.length > 0 ? missingConcepts.map(c => `Needs deeper elaboration on ${c}`) : ['Could include more quantitative details'],
    missingConcepts: expectedConcepts || [topic],
    suggestions: [`Review core ${topic} edge cases`, 'Practice writing step-by-step technical explanations'],
    feedback: `🎯 **Assessment Evaluation Complete (Score: ${finalScore}%)**\n\nYour response demonstrated a ${finalScore >= 85 ? 'strong' : finalScore >= 70 ? 'good' : 'developing'} grasp of **${topic}**.`
  };
};

/**
 * Universal Prerequisite Helper
 */
const detectPrerequisites = (topicName) => {
  const t = (topicName || '').toLowerCase();

  if (t.includes('dynamic programming')) {
    return ['Arrays & Data Structures', 'Recursion & Call Stack', 'Recurrence Relations', 'Time & Space Complexity Analysis'];
  }
  if (t.includes('machine learning') || t.includes('deep learning')) {
    return ['Basic Python Programming', 'Linear Algebra (Matrices & Vectors)', 'Probability & Statistics', 'Basic Calculus (Derivatives & Gradients)'];
  }
  if (t.includes('operating system') || t.includes('os')) {
    return ['Basic C / Programming Concepts', 'Computer Organization & CPU Registers', 'Basic Data Structures (Queues & Stacks)'];
  }
  if (t.includes('react')) {
    return ['HTML5 Structure & Semantic Tags', 'CSS Fundamentals & Flexbox', 'JavaScript ES6+ (Arrow functions, Promises, Array methods)'];
  }
  if (t.includes('dbms') || t.includes('database')) {
    return ['Basic Set Theory & Logic', 'Data Modeling Concepts', 'Basic Data Types'];
  }
  if (t.includes('computer networks')) {
    return ['Basic Computer Hardware Concepts', 'Binary & Decimal Conversions', 'System Architecture Fundamentals'];
  }

  return [`Basic foundational knowledge in ${topicName}`, 'Fundamental logical reasoning'];
};

/**
 * Universal Dynamic Roadmap Generator
 */
const generateTopicRoadmap = (topicName) => {
  const t = (topicName || '').toLowerCase();

  if (t.includes('operating system') || t.includes('os')) {
    return [
      { level: 1, title: 'Foundations & Architecture', subtopics: ['What is an OS?', 'Kernel Mode vs User Mode', 'System Calls', 'OS Architecture'] },
      { level: 2, title: 'Process Management', subtopics: ['Program vs Process', 'Process States & PCB', 'Context Switching', 'Threads'] },
      { level: 3, title: 'CPU Scheduling', subtopics: ['Preemptive vs Non-Preemptive', 'FCFS & SJF', 'Round Robin', 'Multilevel Feedback Queue'] },
      { level: 4, title: 'Process Synchronization', subtopics: ['Critical Section Problem', 'Race Conditions', 'Mutex & Semaphores', 'Monitors'] },
      { level: 5, title: 'Deadlocks', subtopics: ['4 Coffman Conditions', 'Deadlock Prevention & Avoidance', 'Banker\'s Algorithm', 'Detection & Recovery'] },
      { level: 6, title: 'Memory Management', subtopics: ['Address Binding', 'Paging & Segmentation', 'Virtual Memory', 'Page Replacement (LRU, FIFO)'] }
    ];
  }

  return [
    { level: 1, title: `Foundations of ${topicName}`, subtopics: [`Overview & Definition of ${topicName}`, `Core Purpose & Why It Matters`, `Basic Terminology`, `Real-world Context`] },
    { level: 2, title: `Core Mechanisms & Principles`, subtopics: [`Primary Operating Components`, `Basic Working Flow`, `Fundamental Rules & Laws`, `Simple Practical Examples`] },
    { level: 3, title: `Intermediate Concepts & Methods`, subtopics: [`Key Algorithms & Operations`, `Implementation Techniques`, `Common Standard Problems`, `Comparative Analysis`] },
    { level: 4, title: `Advanced Working & Internal Details`, subtopics: [`Internal Architecture & Edge Cases`, `Trade-off Analysis`, `Optimization Strategies`, `Systemic Integration`] },
    { level: 5, title: `Topic Mastery & Critical Thinking`, subtopics: [`System Design & Architecture Questions`, `Interview / Exam Level Challenges`, `Independent Application`, `Mastery Synthesis`] }
  ];
};

module.exports = {
  askAiTutor,
  generateAssessment,
  evaluateAssessment,
  detectPrerequisites,
  generateTopicRoadmap
};
