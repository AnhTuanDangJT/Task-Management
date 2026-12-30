require('dotenv').config();

const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const connectDB = require('../storage/db');
const errorHandler = require('./middleware/errorHandler');
const { sendError } = require('./utils/response.utils');
const { isInMaintenance, maintenanceGate } = require('./middleware/maintenance');

const authRoutes = require('./routes/auth.routes');
const preferenceRoutes = require('./routes/preference.routes');
const taskRoutes = require('./routes/task.routes');
const scheduleRoutes = require('./routes/schedule.routes');
const chatRoutes = require('./routes/chat.routes');
const adminRoutes = require('./routes/admin.routes');
const announcementRoutes = require('./routes/announcement.routes');

const app = express();
const PORT = process.env.PORT || 5000;

app.use(helmet());
app.use(
  cors({
    origin: process.env.FRONTEND_URL || 'http://localhost:5173',
    credentials: true,
  })
);
app.use(express.json());

app.get('/api/health', async (_req, res, next) => {
  try {
    res.json({
      success: true,
      message: 'Schedule Responsibility API is running',
      maintenance: await isInMaintenance(),
    });
  } catch (error) {
    next(error);
  }
});

app.use('/api', maintenanceGate);

app.use('/api/auth', authRoutes);
app.use('/api/preferences', preferenceRoutes);
app.use('/api/tasks', taskRoutes);
app.use('/api/schedule', scheduleRoutes);
app.use('/api/chat', chatRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/announcements', announcementRoutes);

app.use((_req, res) => {
  sendError(res, 'Route not found', 'The requested endpoint does not exist', 404);
});

app.use(errorHandler);

async function start() {
  await connectDB();

  if (process.env.NLU_MODE === 'xlmr') {
    // Load the model now, so the first message does not wait for it.
    require('./services/xlmr.service')
      .start()
      .then(() => console.log('Language model loaded'))
      .catch((error) => console.error('Language model failed to load:', error.message));
  }

  const server = app.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
  });

  server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
      console.error(`\nPort ${PORT} is already in use.`);
      console.error('Fix: run "npm run kill-port" then start again.');
      console.error('Or use a different PORT in your .env file.\n');
      process.exit(1);
    }
    console.error('Server error:', err);
    process.exit(1);
  });
}

if (require.main === module) {
  start();
}

module.exports = app;
