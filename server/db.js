const mongoose = require('mongoose');

// In-Memory Database Store for fallback mode when MongoDB is not connected
const memoryDb = {
  users: [],
  studySessions: [],
  blockedApps: [],
  studyNotes: [],
  chatMessages: [],
  assessments: [],
  assessmentResults: [],
  topicMastery: [],
  userAnalytics: []
};

let isConnectedToMongo = false;

const connectDB = async () => {
  const production = process.env.NODE_ENV === 'production';
  if (production && !process.env.MONGODB_URI?.trim()) {
    throw new Error('MONGODB_URI is required in production.');
  }
  const mongoURI = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/studyshield';
  try {
    mongoose.set('strictQuery', false);
    await mongoose.connect(mongoURI, {
      serverSelectionTimeoutMS: 8000
    });
    isConnectedToMongo = true;
    console.log('[StudyShield DB] Connected to MongoDB.');
  } catch (error) {
    isConnectedToMongo = false;
    if (production) {
      throw new Error('Could not connect to MongoDB. Check the connection string, database credentials, and network allowlist.');
    }
    console.log('[StudyShield DB] MongoDB connection unavailable:', error.name);
    console.log('[StudyShield DB] Operating in high-performance Memory DB mode as fallback.');
  }
};

const isMongo = () => isConnectedToMongo;

module.exports = {
  connectDB,
  isMongo,
  isMongoReady: () => mongoose.connection.readyState === 1,
  memoryDb
};
