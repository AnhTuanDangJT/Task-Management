process.env.NLU_MODE = process.env.NLU_MODE || 'hybrid'; // this test is for the old engine
require('dotenv').config();

const { MongoMemoryServer } = require('mongodb-memory-server');
const mongoose = require('mongoose');
const connectDB = require('../storage/db');
const app = require('../logic/server');

const PORT = 5099;
const BASE = `http://127.0.0.1:${PORT}`;

let server;
let mongod;

async function request(method, path, body = null, token = null) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(`${BASE}${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });

  const data = await res.json();
  return { status: res.status, data };
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function runTests() {
  console.log('Starting in-memory MongoDB...');
  mongod = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongod.getUri();
  process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret';
  process.env.PORT = String(PORT);

  await connectDB();

  server = app.listen(PORT);
  await new Promise((resolve) => server.once('listening', resolve));
  console.log(`Test server listening on port ${PORT}`);

  const email = `test-${Date.now()}@example.com`;
  let token;

  console.log('\n1. Register');
  const register = await request('POST', '/api/auth/register', {
    name: 'Test User',
    email,
    password: 'password123',
  });
  assert(register.status === 201, `Register failed: ${JSON.stringify(register.data)}`);
  assert(register.data.success, 'Register success flag missing');
  token = register.data.data.token;
  assert(token, 'Token not returned');
  console.log('   OK');

  console.log('2. Login');
  const login = await request('POST', '/api/auth/login', {
    email,
    password: 'password123',
  });
  assert(login.status === 200, `Login failed: ${JSON.stringify(login.data)}`);
  token = login.data.data.token;
  console.log('   OK');

  console.log('3. Update preferences');
  const prefs = await request(
    'PUT',
    '/api/preferences',
    {
      wakeUpTime: '07:00',
      sleepTime: '23:00',
      preferredWorkStart: '09:00',
      preferredWorkEnd: '20:00',
      maxTaskHoursPerDay: 5,
      breakDurationMinutes: 15,
      timezone: 'America/Montreal',
      busyBlocks: [
        {
          type: 'recurring',
          dayOfWeek: 3,
          startTime: '12:00',
          endTime: '13:00',
          label: 'Lunch',
        },
      ],
    },
    token
  );
  assert(prefs.status === 200, `Preferences failed: ${JSON.stringify(prefs.data)}`);
  console.log('   OK');

  console.log('4. Create manual task');
  const manualTask = await request(
    'POST',
    '/api/tasks',
    {
      title: 'Write project report',
      description: 'Quarterly report',
      deadlineDate: '2026-06-20',
      deadlineTime: '17:00',
      estimatedMinutes: 120,
      priority: 'high',
    },
    token
  );
  assert(manualTask.status === 201, `Manual task failed: ${JSON.stringify(manualTask.data)}`);
  console.log('   OK');

  console.log('5. Create conversation and send chat message');
  const conv = await request('POST', '/api/chat/conversations', { title: 'Test Chat' }, token);
  assert(conv.status === 201, `Create conversation failed: ${JSON.stringify(conv.data)}`);
  const conversationId = conv.data.data.conversation._id;

  const chat = await request(
    'POST',
    '/api/chat/message',
    {
      content: 'I need to study COMP 348 for 10 hours before next Friday',
      conversationId,
    },
    token
  );
  assert(chat.status === 200, `Chat failed: ${JSON.stringify(chat.data)}`);
  assert(chat.data.data.parsedIntent.intent === 'create_task', 'Parser intent wrong');
  assert(chat.data.data.parsedIntent.title === 'study COMP 348', 'Parser title wrong');
  assert(chat.data.data.parsedIntent.estimatedMinutes === 600, 'Parser duration wrong');
  assert(chat.data.data.task, 'Task not created from chat');
  assert(chat.data.data.scheduleBlocks.length > 0, 'Schedule blocks not generated');
  console.log('   OK - parser extracted task and schedule generated');

  console.log('6. GET schedule/week');
  const week = await request('GET', '/api/schedule/week', null, token);
  assert(week.status === 200, `Schedule week failed: ${JSON.stringify(week.data)}`);
  assert(week.data.data.blocks.length > 0, 'No blocks in week schedule');
  console.log(`   OK - ${week.data.data.blocks.length} block(s) in week view`);

  console.log('7. GET chat history');
  const history = await request('GET', `/api/chat/conversations/${conversationId}/history`, null, token);
  assert(history.status === 200, `History failed: ${JSON.stringify(history.data)}`);
  assert(history.data.data.messages.length >= 2, 'Chat history missing messages');

  console.log('8. List and delete conversations');
  const list = await request('GET', '/api/chat/conversations', null, token);
  assert(list.status === 200, `List conversations failed: ${JSON.stringify(list.data)}`);
  assert(list.data.data.conversations.length >= 1, 'No conversations listed');

  const del = await request('DELETE', `/api/chat/conversations/${conversationId}`, null, token);
  assert(del.status === 200, `Delete conversation failed: ${JSON.stringify(del.data)}`);
  console.log('   OK');

  console.log('\nAll API tests passed.');
}

async function cleanup() {
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
  await mongoose.disconnect();
  if (mongod) await mongod.stop();
}

runTests()
  .then(() => cleanup())
  .then(() => process.exit(0))
  .catch(async (err) => {
    console.error('\nTest failed:', err.message);
    await cleanup();
    process.exit(1);
  });
