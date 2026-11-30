const mongoose = require('mongoose');

const userSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  phone: { type: String, trim: true, maxlength: 16, default: '' },
  institution: { type: String, trim: true, maxlength: 120, default: '' },
  program: { type: String, trim: true, maxlength: 120, default: '' },
  bio: { type: String, trim: true, maxlength: 500, default: '' },
  passwordHash: { type: String, required: function () { return !this.googleSubject; } },
  googleSubject: { type: String, unique: true, sparse: true },
  authVersion: { type: Number, default: 0 },
  resetTokenHash: { type: String, sparse: true, index: true },
  resetExpiresAt: Date,
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now }
});

userSchema.pre('save', function(next) {
  this.updatedAt = Date.now();
  next();
});

module.exports = mongoose.model('User', userSchema);
