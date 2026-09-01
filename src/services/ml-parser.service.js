const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const readline = require('readline');
const { extractSlotsFromText } = require('./parser.service');
const { INTENTS } = require('../nlu/schema');

const ML_DIR = path.join(__dirname, '../../ml');
const MODEL_DIR = path.join(ML_DIR, 'models/schedule-nlu');
const WORKER_SCRIPT = path.join(ML_DIR, 'inference_worker.py');
const CLI_SCRIPT = path.join(ML_DIR, 'inference.py');

const PYTHON = process.env.ML_PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
const MIN_CONFIDENCE = parseFloat(process.env.NLU_MODEL_MIN_CONFIDENCE || '0.65', 10);
const WORKER_STARTUP_MS = parseInt(process.env.ML_WORKER_STARTUP_MS || '60000', 10);
const INFERENCE_TIMEOUT_MS = parseInt(process.env.ML_INFERENCE_TIMEOUT_MS || '30000', 10);

const VALID_MODEL_INTENTS = new Set(
  Object.values(INTENTS).filter((intent) => intent !== INTENTS.CLARIFY)
);

let workerProcess = null;
let workerReady = null;
let workerQueue = Promise.resolve();

function isModelAvailable() {
  return fs.existsSync(path.join(MODEL_DIR, 'meta.json'));
}

function parseModelIntent(rawIntent) {
  if (!rawIntent || !VALID_MODEL_INTENTS.has(rawIntent)) {
    return INTENTS.UNKNOWN;
  }
  return rawIntent;
}

function spawnWorker() {
  if (workerProcess) {
    return workerReady;
  }

  workerReady = new Promise((resolve, reject) => {
    const child = spawn(PYTHON, [WORKER_SCRIPT], {
      cwd: ML_DIR,
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    });

    let settled = false;
    const rl = readline.createInterface({ input: child.stdout });

    const fail = (error) => {
      if (settled) return;
      settled = true;
      workerProcess = null;
      workerReady = null;
      rl.close();
      reject(error);
    };

    const timer = setTimeout(() => {
      fail(new Error('ML worker startup timed out'));
      child.kill();
    }, WORKER_STARTUP_MS);

    rl.once('line', (line) => {
      clearTimeout(timer);
      try {
        const payload = JSON.parse(line);
        if (payload.status !== 'ready') {
          fail(new Error('ML worker did not report ready'));
          child.kill();
          return;
        }
        settled = true;
        workerProcess = child;
        child.stderr.on('data', (chunk) => {
          console.error('[ml-parser]', chunk.toString().trim());
        });
        child.on('exit', () => {
          workerProcess = null;
          workerReady = null;
        });
        resolve(child);
      } catch (error) {
        fail(error);
        child.kill();
      }
    });

    child.on('error', fail);
    child.stdin.on('error', () => {});
  });

  return workerReady;
}

function predictWithWorker(text) {
  return new Promise((resolve, reject) => {
    workerQueue = workerQueue
      .then(() => spawnWorker())
      .then((child) => {
        const rl = readline.createInterface({ input: child.stdout });
        const timer = setTimeout(() => {
          rl.close();
          reject(new Error('ML inference timed out'));
        }, INFERENCE_TIMEOUT_MS);

        rl.once('line', (line) => {
          clearTimeout(timer);
          rl.close();
          try {
            const payload = JSON.parse(line);
            if (payload.error) {
              reject(new Error(payload.error));
              return;
            }
            resolve(payload);
          } catch (error) {
            reject(error);
          }
        });

        child.stdin.write(`${text}\n`);
      })
      .catch(reject);

    workerQueue.catch(() => {});
  });
}

async function predictWithCli(text) {
  const { execFile } = require('child_process');
  const { promisify } = require('util');
  const execFileAsync = promisify(execFile);

  const { stdout } = await execFileAsync(PYTHON, [CLI_SCRIPT, text], {
    cwd: ML_DIR,
    timeout: INFERENCE_TIMEOUT_MS,
    maxBuffer: 1024 * 1024,
    windowsHide: true,
  });

  return JSON.parse(stdout.trim());
}

async function predictIntent(text) {
  if (!isModelAvailable()) {
    return null;
  }

  try {
    if (process.env.ML_USE_CLI === '1') {
      return await predictWithCli(text);
    }
    return await predictWithWorker(text);
  } catch (error) {
    console.error('[ml-parser] inference failed:', error.message);
    workerProcess = null;
    workerReady = null;
    return null;
  }
}

/**
 * Model intent + rule-based slot filling (hybrid).
 */
async function parseWithModel(text, context = {}) {
  const prediction = await predictIntent(text);
  if (!prediction) return null;

  const confidence = Number(prediction.confidence) || 0;
  if (confidence < MIN_CONFIDENCE) {
    return null;
  }

  const intent = parseModelIntent(prediction.intent);
  const slots = extractSlotsFromText(text, context);

  return {
    intent,
    slots,
    confidence,
    modelScores: prediction.scores || null,
  };
}

function shutdownWorker() {
  if (workerProcess?.stdin?.writable) {
    workerProcess.stdin.write('quit\n');
    workerProcess.stdin.end();
  }
  workerProcess = null;
  workerReady = null;
}

process.on('exit', shutdownWorker);

module.exports = {
  parseWithModel,
  predictIntent,
  isModelAvailable,
  shutdownWorker,
  MIN_CONFIDENCE,
};
