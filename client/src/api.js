/**
 * StudyShield API Client
 */

const API_BASE = (
  (typeof import.meta !== 'undefined' && import.meta.env && (import.meta.env.VITE_API_BASE_URL || import.meta.env.VITE_API_URL)) ||
  '/api'
).replace(/\/$/, '');

const tokenKey = 'studyshield_token';

export const getStoredToken = () => sessionStorage.getItem(tokenKey) || localStorage.getItem(tokenKey);
export function removeStoredToken() {
  sessionStorage.removeItem(tokenKey);
  localStorage.removeItem(tokenKey);
}
export function setStoredToken(token, rememberMe) {
  removeStoredToken();
  const storage = rememberMe ? localStorage : sessionStorage;
  storage.setItem(tokenKey, token);
}

const request = async (endpoint, options = {}) => {
  const token = getStoredToken();
  const headers = {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...options.headers
  };

  try {
    const response = await fetch(`${API_BASE}${endpoint}`, {
      ...options,
      headers
    });

    const text = await response.text();
    let data = {};
    if (text && text.trim()) {
      try {
        data = JSON.parse(text);
      } catch (jsonErr) {
        data = { error: `Server error (${response.status})` };
      }
    }

    if (!response.ok) {
      const errorObj = new Error(data.error || `Request failed with status ${response.status}`);
      errorObj.code = data.code;
      if (data.session) errorObj.session = data.session;
      throw errorObj;
    }
    return data;
  } catch (err) {
    if (err.message && (err.message.includes('Unexpected end') || err.message.includes('JSON'))) {
      throw new Error('Server returned invalid response. Please try again.');
    }
    throw err;
  }
};

export const api = {
  // Auth
  getAuthOptions: () => request('/auth/options'),
  register: (details) => request('/auth/register', { method: 'POST', body: JSON.stringify(details) }),
  login: (email, password, rememberMe) => request('/auth/login', { method: 'POST', body: JSON.stringify({ email, password, rememberMe }) }),
  googleLogin: (credential, rememberMe, password, profile) => request('/auth/google', { method: 'POST', body: JSON.stringify({ credential, rememberMe, password, profile }) }),
  forgotPassword: (email) => request('/auth/forgot-password', { method: 'POST', body: JSON.stringify({ email }) }),
  resetPassword: (token, password) => request('/auth/reset-password', { method: 'POST', body: JSON.stringify({ token, password }) }),
  getMe: () => request('/auth/me'),
  updateProfile: (details) => request('/auth/me', { method: 'PATCH', body: JSON.stringify(details) }),

  // Sessions
  createSession: (data) => request('/sessions', { method: 'POST', body: JSON.stringify(data) }),
  getActiveSession: () => request('/sessions/active'),
  getSessions: () => request('/sessions'),
  getSession: (id) => request(`/sessions/${id}`),
  updateSessionStatus: (id, status, actualDuration) => request(`/sessions/${id}/status`, { method: 'PATCH', body: JSON.stringify({ status, actualDuration }) }),
  completeSession: (id, actualDuration, earlyCompletion = false) => request(`/sessions/${id}/complete`, { method: 'POST', body: JSON.stringify({ actualDuration, earlyCompletion }) }),
  invalidateSession: (id, actualDuration, violationCount) => request(`/sessions/${id}/invalidate`, {
    method: 'POST', keepalive: true, body: JSON.stringify({ actualDuration, violationCount })
  }),
  interruptSession: (id, actualDuration, violationCount) => request(`/sessions/${id}/interrupt`, {
    method: 'POST', keepalive: true, body: JSON.stringify({ actualDuration, violationCount })
  }),
  cancelSession: (id, actualDuration = 0) => request(`/sessions/${id}/cancel`, { method: 'POST', body: JSON.stringify({ actualDuration }) }),

  // AI Tutor
  sendTutorMessage: (data, options = {}) => request('/tutor/chat', { method: 'POST', body: JSON.stringify(data), ...options }),
  getTutorHistory: (sessionId) => request(`/tutor/history?sessionId=${sessionId || ''}`),

  // YouTube
  searchYouTube: (query, topic, subtopic) => request(`/youtube/search?q=${encodeURIComponent(query || '')}&topic=${encodeURIComponent(topic || '')}&subtopic=${encodeURIComponent(subtopic || '')}`),

  getStudyResources: (query, signal) => request(`/resources?${new URLSearchParams({ q: query })}`, { signal }),
  getStudyArticle: (url, signal) => request(`/resources/article?${new URLSearchParams({ url })}`, { signal }),

  // Notes
  getNotes: (sessionId, topic) => request(`/notes?sessionId=${sessionId || ''}&topic=${encodeURIComponent(topic || '')}`),
  createNote: (data) => request('/notes', { method: 'POST', body: JSON.stringify(data) }),
  updateNote: (id, data) => request(`/notes/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  deleteNote: (id) => request(`/notes/${id}`, { method: 'DELETE' }),

  // Assessment
  generateAssessment: (data) => request('/assessments/generate', { method: 'POST', body: JSON.stringify(data) }),
  submitAssessment: (id, answers) => request(`/assessments/${id}/submit`, { method: 'POST', body: JSON.stringify(answers) }),
  getAssessmentResult: (id) => request(`/assessments/${id}/result`),

  // Analytics
  getAnalytics: () => request('/analytics'),
  getTopicMastery: () => request('/analytics/topics'),
  getHistory: (status = '', search = '', options = {}) =>
    request(`/analytics/history?${new URLSearchParams({ status, search, ...options })}`),

  // In-App Browser & Proxy
  checkFraming: (url) => request(`/proxy/check-framing?url=${encodeURIComponent(url)}`),
  searchWeb: (query) => request(`/proxy/search?q=${encodeURIComponent(query)}`)
};
