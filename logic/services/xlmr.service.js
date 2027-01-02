const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const readline = require('readline');

const ML_DIR = path.join(__dirname, '../ml');
const WORKER = path.join(ML_DIR, 'xlmr/worker.py');
const MODEL = path.join(ML_DIR, 'models/xlmr-v5/model.pt');
const VENV_PYTHON = path.join(
  ML_DIR,
  process.platform === 'win32' ? 'venv/Scripts/python.exe' : 'venv/bin/python'
);
const PYTHON = process.env.ML_XLMR_PYTHON || VENV_PYTHON;
const STARTUP_MS = 120000;
const REQUEST_MS = 30000;

let worker = null; // { child, ready, waiting: [] }

function stop(error) {
  if (!worker) return;
  const { child, waiting } = worker;
  worker = null;
  waiting.splice(0).forEach((w) => w.reject(error || new Error('Model worker stopped')));
  child.kill();
}

function start() {
  if (worker) return worker.ready;
  if (!fs.existsSync(MODEL)) {
    return Promise.reject(new Error(`Model file not found: ${MODEL}`));
  }

  const child = spawn(PYTHON, [WORKER, MODEL], { cwd: ML_DIR, windowsHide: true });
  const current = { child, waiting: [] };
  worker = current;

  current.ready = new Promise((resolve, reject) => {
    const timer = setTimeout(() => stop(new Error('Model took too long to load')), STARTUP_MS);
    current.waiting.push({
      resolve: ({ model }) => {
        console.log(`[xlmr] model loaded: ${model}`);
        clearTimeout(timer);
        resolve();
      },
      reject: (error) => {
        clearTimeout(timer);
        reject(error);
      },
    });
  });

  readline.createInterface({ input: child.stdout }).on('line', (line) => {
    // The worker answers in order, one line per request.
    let payload;
    try {
      payload = JSON.parse(line);
    } catch {
      return;
    }
    const next = current.waiting.shift();
    if (!next) return;
    if (payload.error) next.reject(new Error(payload.error));
    else next.resolve(payload);
  });
  child.stderr.on('data', (chunk) => console.error('[xlmr]', chunk.toString().trim()));
  child.stdin.on('error', () => {});
  child.on('error', (error) => stop(error));
  child.on('exit', (code) => {
    if (worker === current) stop(new Error(`Model worker exited with code ${code}`));
  });

  return current.ready;
}

/** @returns {Promise<{intent: string, confidence: number, tags: object}>} */
async function understand(text, pending = false) {
  await start();
  const current = worker;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => stop(new Error('Model took too long to answer')), REQUEST_MS);
    current.waiting.push({
      resolve: (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      reject: (error) => {
        clearTimeout(timer);
        reject(error);
      },
    });
    current.child.stdin.write(`${JSON.stringify({ text, pending })}\n`);
  });
}

process.on('exit', () => stop());

module.exports = { start, stop, understand };
