/**
 * Upsert the project admin account.
 * Run: node scripts/seed-admin.js
 * Needs ADMIN_PASSWORD in .env (at least 12 characters).
 */
require('dotenv').config();

const bcrypt = require('bcrypt');
const mongoose = require('mongoose');
const connectDB = require('../storage/db');
const User = require('../storage/models/User');
const UserPreference = require('../storage/models/UserPreference');

const ADMIN_EMAIL = 'dganhtuan.2k5@gmail.com';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD;
const ADMIN_NAME = 'Admin';

async function seedAdmin() {
  if (!ADMIN_PASSWORD || ADMIN_PASSWORD.length < 12) {
    throw new Error('Set ADMIN_PASSWORD in .env (at least 12 characters)');
  }

  await connectDB();

  const passwordHash = await bcrypt.hash(ADMIN_PASSWORD, 10);
  let user = await User.findOne({ email: ADMIN_EMAIL }).select('+passwordHash');

  if (user) {
    user.name = ADMIN_NAME;
    user.passwordHash = passwordHash;
    user.role = 'admin';
    user.sessionVersion = (user.sessionVersion || 0) + 1;
    user.resetPasswordToken = null;
    user.resetPasswordExpires = null;
    user.onboardingCompleted = true;
    await user.save();
    console.log(`Updated existing admin: ${ADMIN_EMAIL}`);
  } else {
    user = await User.create({
      name: ADMIN_NAME,
      email: ADMIN_EMAIL,
      passwordHash,
      role: 'admin',
      onboardingCompleted: true,
    });
    console.log(`Created admin: ${ADMIN_EMAIL}`);
  }

  await UserPreference.getOrCreate(user._id);

  console.log('Role: admin');
  console.log('Password set. You can log in now.');
  await mongoose.disconnect();
}

seedAdmin().catch(async (error) => {
  console.error('Seed failed:', error.message);
  try {
    await mongoose.disconnect();
  } catch {
    // ignore
  }
  process.exit(1);
});
