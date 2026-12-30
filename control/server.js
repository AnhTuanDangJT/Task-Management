/**
 * The control website: run the main site from outside it. It runs apart from the main site.
 *   npm run control      then open http://localhost:5100
 * A 6-digit code opens it for 30 minutes. Everything here keeps working while the admin is frozen.
 */
const path = require('path');
const crypto = require('crypto');
const dotenv = require('dotenv');
dotenv.config({ path: path.join(__dirname, '.env') });
dotenv.config({ path: path.join(__dirname, '../.env') });

const express = require('express');
const helmet = require('helmet');
const mongoose = require('mongoose');
const rateLimit = require('express-rate-limit');
const connectDB = require('../storage/db');
const AdminLock = require('../storage/models/AdminLock');
const AdminAction = require('../storage/models/AdminAction');
const Announcement = require('../storage/models/Announcement');
const User = require('../storage/models/User');
const { deleteUserAndData } = require('../logic/services/delete-user.service');
const { matchStep, hashBackupCode } = require('./totp');

const SESSION_MS = 30 * 60 * 1000;
const LOCK = { _id: 'admin' };

/** Accepts the current 6-digit code or an unused backup code, and uses it up. */
async function useCode(input) {
  const code = String(input || '').replace(/\s/g, '');
  await AdminLock.updateOne(LOCK, { $setOnInsert: LOCK }, { upsert: true });

  const step = matchStep(process.env.CONTROL_TOTP_SECRET, code);
  if (step !== null) {
    const used = await AdminLock.updateOne({ ...LOCK, lastStep: { $lt: step } }, { lastStep: step });
    return used.modifiedCount ? 'ok' : 'used';
  }

  const hash = hashBackupCode(code.toLowerCase());
  if ((process.env.CONTROL_BACKUP_HASHES || '').split(',').includes(hash)) {
    const used = await AdminLock.updateOne(
      { ...LOCK, usedBackupCodes: { $ne: hash } },
      { $push: { usedBackupCodes: hash } }
    );
    return used.modifiedCount ? 'ok' : 'used';
  }
  return 'wrong';
}

const record = (req, action, detail = '') =>
  AdminAction.create({ actorEmail: 'control page', action, detail, ip: req.ip || '' });

const signEveryoneOut = () => User.updateMany({}, { $inc: { sessionVersion: 1 } });

// So a thrown error in a route reaches the error handler.
const route = (handler) => (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);

function createApp() {
  const app = express();
  // upgrade-insecure-requests would break plain http on this computer.
  app.use(helmet({ contentSecurityPolicy: { directives: { 'upgrade-insecure-requests': null } } }));
  app.use(express.json({ limit: '16kb' }));
  app.use(express.static(path.join(__dirname, 'public')));

  const sessions = new Map();

  // Five wrong codes block further tries for 15 minutes.
  const limiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 5,
    skipSuccessfulRequests: true,
    requestWasSuccessful: (_req, res) => res.statusCode !== 403,
    message: { message: 'Too many wrong codes. Try again in 15 minutes.' },
  });

  /** True if the request carries a good code; otherwise it answers and returns false. */
  async function checkCode(req, res, purpose) {
    const result = await useCode(req.body?.code);
    if (result === 'ok') return true;
    await record(req, `Refused: ${result} code`, purpose);
    res.status(403).json({
      message: result === 'used' ? 'That code was already used. Wait for the next one.' : 'Wrong code.',
    });
    return false;
  }

  app.post('/api/login', limiter, route(async (req, res) => {
    if (!(await checkCode(req, res, 'Open the control page'))) return;
    const token = crypto.randomBytes(32).toString('hex');
    sessions.set(token, Date.now() + SESSION_MS);
    await record(req, 'Opened the control page');
    res.json({ token });
  }));

  // Everything below needs an open session.
  app.use('/api', (req, res, next) => {
    const token = (req.headers.authorization || '').replace('Bearer ', '');
    if (!(sessions.get(token) > Date.now())) {
      sessions.delete(token);
      return res.status(401).json({ message: 'The page closed. Enter a code to open it again.' });
    }
    req.sessionToken = token;
    return next();
  });

  app.post('/api/logout', (req, res) => {
    sessions.delete(req.sessionToken);
    res.json({});
  });

  app.get('/api/overview', route(async (_req, res) => {
    const [lock, users, announcements, actions] = await Promise.all([
      AdminLock.findById('admin').lean(),
      User.find().select('name email role createdAt').sort({ createdAt: -1 }).lean(),
      Announcement.find().sort({ createdAt: -1 }).limit(50).lean(),
      AdminAction.find().sort({ createdAt: -1 }).limit(100).lean(),
    ]);
    res.json({
      frozen: Boolean(lock?.frozen),
      maintenance: Boolean(lock?.maintenance),
      users,
      announcements,
      actions,
    });
  }));

  app.post('/api/freeze', route(async (req, res) => {
    await AdminLock.updateOne(LOCK, { frozen: true, changedAt: new Date() }, { upsert: true });
    // Freezing also signs everyone out, including whoever got in.
    await signEveryoneOut();
    await record(req, 'Froze the admin and signed everyone out');
    res.json({ message: 'The admin is frozen and everyone is signed out.' });
  }));

  app.post('/api/unfreeze', limiter, route(async (req, res) => {
    if (!(await checkCode(req, res, 'Unfreeze the admin'))) return;
    await AdminLock.updateOne(LOCK, { frozen: false, changedAt: new Date() });
    await record(req, 'Unfroze the admin');
    res.json({ message: 'The admin is unfrozen.' });
  }));

  app.post('/api/maintenance', route(async (req, res) => {
    const on = req.body?.on === true;
    await AdminLock.updateOne(LOCK, { maintenance: on }, { upsert: true });
    await record(req, on ? 'Closed the site for maintenance' : 'Opened the site again');
    res.json({ message: on ? 'The site is closed to everyone.' : 'The site is open.' });
  }));

  app.post('/api/signout-all', route(async (req, res) => {
    await signEveryoneOut();
    await record(req, 'Signed everyone out');
    res.json({ message: 'Everyone is signed out.' });
  }));

  const findUser = async (req, res) => {
    const user = mongoose.Types.ObjectId.isValid(req.params.id) && (await User.findById(req.params.id));
    if (!user) res.status(404).json({ message: 'That account no longer exists.' });
    return user || null;
  };

  // Giving admin rights needs a new code; taking them away does not, so it is quick in an attack.
  app.put('/api/users/:id/role', limiter, route(async (req, res) => {
    const user = await findUser(req, res);
    if (!user) return;
    const role = req.body?.role === 'admin' ? 'admin' : 'user';
    if (role === 'admin' && !(await checkCode(req, res, `Make ${user.email} an admin`))) return;
    user.role = role;
    await user.save();
    await record(req, role === 'admin' ? 'Made an admin' : 'Removed an admin', user.email);
    res.json({ message: `${user.email} is now ${role === 'admin' ? 'an admin' : 'a regular user'}.` });
  }));

  app.delete('/api/users/:id', limiter, route(async (req, res) => {
    const user = await findUser(req, res);
    if (!user) return;
    if (!(await checkCode(req, res, `Delete ${user.email}`))) return;
    await deleteUserAndData(user._id);
    await record(req, 'Deleted an account', user.email);
    res.json({ message: `Deleted ${user.email}.` });
  }));

  app.post('/api/announcements', route(async (req, res) => {
    const title = String(req.body?.title || '').trim();
    const body = String(req.body?.body || '').trim();
    if (!title || !body || title.length > 120 || body.length > 4000) {
      return res.status(400).json({ message: 'Write a title (up to 120 characters) and a message (up to 4000).' });
    }
    await Announcement.create({ title, body });
    await record(req, 'Published an announcement', title);
    return res.json({ message: 'Published.' });
  }));

  app.delete('/api/announcements/:id', route(async (req, res) => {
    const found = mongoose.Types.ObjectId.isValid(req.params.id)
      && (await Announcement.findByIdAndDelete(req.params.id));
    if (!found) return res.status(404).json({ message: 'That announcement no longer exists.' });
    await record(req, 'Deleted an announcement', found.title);
    return res.json({ message: 'Deleted.' });
  }));

  app.use((error, _req, res, _next) => {
    console.error('[control]', error.message);
    res.status(500).json({ message: 'Something went wrong. Check the control server window.' });
  });

  return app;
}

async function start() {
  if (!process.env.CONTROL_TOTP_SECRET) {
    console.error('Set it up first: npm run control:setup');
    process.exit(1);
  }
  await connectDB();
  // Only this computer can reach it. Putting it online needs HTTPS and a password as well.
  const port = process.env.CONTROL_PORT || 5100;
  createApp().listen(port, '127.0.0.1', () => console.log(`Control page on http://localhost:${port}`));
}

if (require.main === module) start();

module.exports = { createApp };
