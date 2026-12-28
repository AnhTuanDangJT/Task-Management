const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const {
  getFailureLogPath,
  buildTrainingRowFromDoc,
  LABELING_CSV_HEADERS,
  escapeCsv,
  resolveTrainingIntent,
} = require('./nlu-failure-log.service');

const ML_DIR = path.join(__dirname, '../ml');
const LABELING_CSV = path.join(ML_DIR, 'data/labeling-template.csv');
const CONVERSATION_CSV = path.join(ML_DIR, 'data/conversation-template.csv');
const PYTHON = process.env.ML_PYTHON || (process.platform === 'win32' ? 'python' : 'python3');

const CONVERSATION_INTENTS = new Set([
  'greeting',
  'thanks',
  'goodbye',
  'bot_capabilities',
  'how_to',
  'small_talk',
]);

const CONVERSATION_HEADERS = [
  'text',
  'intent',
  'title',
  'estimated_minutes',
  'deadline_date',
  'deadline_time',
  'priority',
  'preferred_time',
  'date_reference',
  'notes',
];

const STAGES = {
  idle: { key: 'idle', label: 'Idle', percent: 0 },
  starting: { key: 'starting', label: 'Starting…', percent: 2 },
  merging: { key: 'merging', label: 'Converting queue into training data', percent: 8 },
  preparing: { key: 'preparing', label: 'Preparing training dataset', percent: 15 },
  training: { key: 'training', label: 'Training NLU model', percent: 20 },
  saving: { key: 'saving', label: 'Saving trained model', percent: 92 },
  clearing: { key: 'clearing', label: 'Clearing unrecognized chat queue', percent: 96 },
  done: { key: 'done', label: 'Training complete', percent: 100 },
  error: { key: 'error', label: 'Training failed', percent: 0 },
  cancelled: { key: 'cancelled', label: 'Training cancelled', percent: 0 },
};

let trainingStatus = {
  running: false,
  stage: 'idle',
  stageLabel: STAGES.idle.label,
  percent: 0,
  detail: '',
  iteration: null,
  totalIterations: null,
  result: null,
  error: null,
  startedAt: null,
  finishedAt: null,
};

let cancelRequested = false;
let activeChild = null;
let queueSnapshot = [];

function snapshotStatus() {
  return { ...trainingStatus };
}

function setProgress(stage, overrides = {}) {
  const base = STAGES[stage] || STAGES.starting;
  const terminal = stage === 'done' || stage === 'error' || stage === 'idle' || stage === 'cancelled';
  trainingStatus = {
    ...trainingStatus,
    running: !terminal,
    stage: base.key,
    stageLabel: overrides.stageLabel || base.label,
    percent: overrides.percent != null ? overrides.percent : base.percent,
    detail: overrides.detail != null ? overrides.detail : trainingStatus.detail,
    iteration: overrides.iteration !== undefined ? overrides.iteration : trainingStatus.iteration,
    totalIterations:
      overrides.totalIterations !== undefined
        ? overrides.totalIterations
        : trainingStatus.totalIterations,
    result: overrides.result !== undefined ? overrides.result : trainingStatus.result,
    error: overrides.error !== undefined ? overrides.error : trainingStatus.error,
    finishedAt: overrides.finishedAt !== undefined ? overrides.finishedAt : trainingStatus.finishedAt,
  };
}

function isTrainingInProgress() {
  return trainingStatus.running;
}

function throwIfCancelled() {
  if (!cancelRequested) return;
  const err = new Error('Training cancelled by admin');
  err.code = 'TRAINING_CANCELLED';
  throw err;
}

function killActiveChild() {
  if (!activeChild) return;
  try {
    activeChild.kill('SIGTERM');
    // Windows often needs a harder stop for Python children
    setTimeout(() => {
      try {
        if (activeChild && !activeChild.killed) activeChild.kill('SIGKILL');
      } catch {
        // ignore
      }
    }, 500);
  } catch {
    // ignore
  }
}

/**
 * Cancel in-progress training. Queue is never cleared on cancel.
 */
function cancelTraining() {
  if (!trainingStatus.running && !activeChild) {
    const err = new Error('No training is in progress');
    err.status = 400;
    throw err;
  }

  cancelRequested = true;
  killActiveChild();

  setProgress('cancelled', {
    detail: 'Training stopped. Unrecognized chats remain in the queue.',
    error: null,
    result: { cancelled: true, queuePreserved: true },
    finishedAt: new Date().toISOString(),
    percent: trainingStatus.percent || 0,
  });
  trainingStatus.running = false;

  return snapshotStatus();
}

/**
 * If cancel somehow raced past a queue clear, put pending items back.
 */
async function ensureQueueRestored(NluFailure) {
  if (!queueSnapshot.length) return;
  const pendingCount = await NluFailure.countDocuments({ status: 'pending' });
  if (pendingCount > 0) return;

  const docs = queueSnapshot.map((doc) => {
    const { _id, __v, createdAt, updatedAt, ...rest } = doc;
    return {
      ...rest,
      status: 'pending',
      text: doc.text,
      intent: doc.intent,
    };
  });
  if (docs.length) {
    await NluFailure.insertMany(docs, { ordered: false }).catch((error) => {
      console.error('[nlu-train] restore queue:', error.message);
    });
  }
}

function parseCsvTexts(filePath) {
  const seen = new Set();
  if (!fs.existsSync(filePath)) return seen;
  const content = fs.readFileSync(filePath, 'utf8');
  const lines = content.split(/\r?\n/).filter(Boolean);
  for (let i = 1; i < lines.length; i += 1) {
    const line = lines[i];
    let text = '';
    if (line.startsWith('"')) {
      const end = line.indexOf('"', 1);
      text = end > 0 ? line.slice(1, end).replace(/""/g, '"') : line;
    } else {
      text = line.split(',')[0] || '';
    }
    if (text.trim()) seen.add(text.trim().toLowerCase());
  }
  return seen;
}

function appendCsvRows(filePath, headers, rows) {
  if (rows.length === 0) return 0;

  const exists = fs.existsSync(filePath);
  let content = exists ? fs.readFileSync(filePath, 'utf8') : `${headers.join(',')}\n`;
  if (!content.endsWith('\n')) content += '\n';
  if (!exists || !content.trim()) {
    content = `${headers.join(',')}\n`;
  }

  for (const row of rows) {
    content += `${headers.map((h) => escapeCsv(row[h] ?? '')).join(',')}\n`;
  }
  fs.writeFileSync(filePath, content, 'utf8');
  return rows.length;
}

function runPython(scriptRelative, args = [], timeoutMs = 15 * 60 * 1000, onLine = null) {
  return new Promise((resolve, reject) => {
    throwIfCancelled();

    const scriptPath = path.join(ML_DIR, scriptRelative);
    const child = spawn(PYTHON, ['-u', scriptPath, ...args], {
      cwd: ML_DIR,
      windowsHide: true,
      env: { ...process.env, PYTHONUNBUFFERED: '1' },
    });
    activeChild = child;

    let stdout = '';
    let stderr = '';
    let lineBuf = '';

    const timer = setTimeout(() => {
      child.kill();
      reject(new Error(`Timed out running ${scriptRelative}`));
    }, timeoutMs);

    const cleanup = () => {
      clearTimeout(timer);
      if (activeChild === child) activeChild = null;
    };

    const handleChunk = (chunk, isErr) => {
      const text = chunk.toString();
      if (isErr) stderr += text;
      else stdout += text;

      if (!onLine) return;
      lineBuf += text;
      const parts = lineBuf.split(/\r?\n/);
      lineBuf = parts.pop() || '';
      for (const line of parts) {
        if (line.trim()) onLine(line.trim());
      }
    };

    child.stdout.on('data', (chunk) => handleChunk(chunk, false));
    child.stderr.on('data', (chunk) => handleChunk(chunk, true));
    child.on('error', (err) => {
      cleanup();
      reject(err);
    });
    child.on('close', (code) => {
      cleanup();
      if (lineBuf.trim() && onLine) onLine(lineBuf.trim());

      if (cancelRequested) {
        const err = new Error('Training cancelled by admin');
        err.code = 'TRAINING_CANCELLED';
        reject(err);
        return;
      }

      if (code !== 0) {
        reject(
          new Error(
            `${scriptRelative} failed (exit ${code}): ${(stderr || stdout).trim().slice(0, 800)}`
          )
        );
        return;
      }
      resolve({ stdout, stderr });
    });
  });
}

function parseTrainProgressLine(line) {
  const m = line.match(/^PROGRESS\s+(\d+)\s*\/\s*(\d+)/i);
  if (m) {
    return { iteration: Number(m[1]), total: Number(m[2]) };
  }
  const start = line.match(/Training on\s+(\d+)\s+examples for\s+(\d+)\s+iterations/i);
  if (start) {
    return { total: Number(start[2]), started: true, examples: Number(start[1]) };
  }
  return null;
}

/**
 * Merge pending queue into ML CSVs, prepare data, train model, reload worker, clear queue.
 */
async function trainFromQueue() {
  if (trainingStatus.running) {
    const err = new Error('Training is already in progress');
    err.status = 409;
    throw err;
  }

  const NluFailure = require('../../storage/models/NluFailure');
  cancelRequested = false;
  activeChild = null;
  queueSnapshot = [];

  trainingStatus = {
    running: true,
    stage: 'starting',
    stageLabel: STAGES.starting.label,
    percent: 2,
    detail: 'Loading unrecognized chats…',
    iteration: null,
    totalIterations: null,
    result: null,
    error: null,
    startedAt: new Date().toISOString(),
    finishedAt: null,
  };

  try {
    throwIfCancelled();
    setProgress('starting', { detail: 'Loading unrecognized chats…' });

    const pending = await NluFailure.find({ status: 'pending' }).sort({ createdAt: -1 }).lean();
    if (pending.length === 0) {
      const err = new Error('Training queue is empty');
      err.status = 400;
      throw err;
    }
    queueSnapshot = pending;

    throwIfCancelled();
    setProgress('merging', {
      detail: `Converting ${pending.length} chat${pending.length === 1 ? '' : 's'} into training rows…`,
    });

    const labelingSeen = parseCsvTexts(LABELING_CSV);
    const conversationSeen = parseCsvTexts(CONVERSATION_CSV);
    const labelingRows = [];
    const conversationRows = [];
    const usedTexts = new Set();
    const trainedDocIds = [];

    for (const doc of pending) {
      throwIfCancelled();
      const text = (doc.text || '').trim();
      if (!text) continue;
      const key = text.toLowerCase();
      if (usedTexts.has(key)) continue;

      const trainingIntent = resolveTrainingIntent(doc);
      if (!trainingIntent || trainingIntent === 'unknown') {
        continue;
      }

      usedTexts.add(key);
      trainedDocIds.push(doc._id);

      const row = buildTrainingRowFromDoc(doc);
      if (CONVERSATION_INTENTS.has(row.intent)) {
        if (conversationSeen.has(key)) continue;
        conversationSeen.add(key);
        conversationRows.push({
          text: row.text,
          intent: row.intent,
          title: row.title,
          estimated_minutes: row.estimated_minutes,
          deadline_date: row.deadline_date,
          deadline_time: row.deadline_time,
          priority: row.priority,
          preferred_time: row.preferred_time,
          date_reference: row.date_reference,
          notes: row.notes,
        });
      } else {
        if (labelingSeen.has(key)) continue;
        labelingSeen.add(key);
        labelingRows.push(row);
      }
    }

    if (trainedDocIds.length === 0) {
      const err = new Error(
        'No trainable items in queue — label intents or wait for better suggestions (unknown-only rows are skipped)'
      );
      err.status = 400;
      throw err;
    }

    throwIfCancelled();
    const addedLabeling = appendCsvRows(LABELING_CSV, LABELING_CSV_HEADERS, labelingRows);
    const addedConversation = appendCsvRows(
      CONVERSATION_CSV,
      CONVERSATION_HEADERS,
      conversationRows
    );

    throwIfCancelled();
    setProgress('preparing', {
      detail: `Merged +${addedLabeling} labeling / +${addedConversation} conversation rows. Building dataset…`,
      percent: 15,
    });

    const prepare = await runPython('scripts/prepare_data.py', [], 5 * 60 * 1000, (line) => {
      if (cancelRequested) return;
      setProgress('preparing', {
        detail: line.slice(0, 160),
        percent: 18,
      });
    });

    throwIfCancelled();
    setProgress('training', {
      detail: 'Starting model training…',
      percent: 20,
      iteration: 0,
      totalIterations: null,
    });

    const train = await runPython('train.py', [], 20 * 60 * 1000, (line) => {
      if (cancelRequested) return;
      const parsed = parseTrainProgressLine(line);
      if (parsed?.started) {
        setProgress('training', {
          detail: `Training on ${parsed.examples} examples (${parsed.total} iterations)…`,
          percent: 22,
          iteration: 0,
          totalIterations: parsed.total,
        });
        return;
      }
      if (parsed?.iteration && parsed?.total) {
        const ratio = parsed.iteration / parsed.total;
        const percent = Math.min(90, Math.round(20 + ratio * 70));
        setProgress('training', {
          detail: `Training iteration ${parsed.iteration} of ${parsed.total}`,
          percent,
          iteration: parsed.iteration,
          totalIterations: parsed.total,
        });
        return;
      }
      if (/Saved best|Model saved/i.test(line)) {
        setProgress('saving', { detail: line.slice(0, 160), percent: 93 });
      }
    });

    throwIfCancelled();
    setProgress('saving', {
      detail: 'Reloading model worker…',
      percent: 94,
    });

    try {
      const { shutdownWorker } = require('./ml-parser.service');
      shutdownWorker();
    } catch (error) {
      console.error('[nlu-train] worker reload:', error.message);
    }

    try {
      const { reloadCorpus } = require('./similarity-rescue.service');
      reloadCorpus();
    } catch (error) {
      console.error('[nlu-train] similarity reload:', error.message);
    }

    throwIfCancelled();
    setProgress('clearing', {
      detail: 'Clearing unrecognized chat queue…',
      percent: 97,
    });

    // Final cancel check — never clear the queue if cancelled
    throwIfCancelled();
    await NluFailure.deleteMany({ _id: { $in: trainedDocIds } });

    const logPath = getFailureLogPath();
    try {
      fs.writeFileSync(logPath, '', 'utf8');
    } catch (error) {
      console.error('[nlu-train] clear jsonl:', error.message);
    }

    const result = {
      queued: pending.length,
      trained: trainedDocIds.length,
      skippedUnknown: pending.length - trainedDocIds.length,
      addedToLabeling: addedLabeling,
      addedToConversation: addedConversation,
      prepareSummary: (prepare.stdout || '').trim().split('\n').slice(-6).join('\n'),
      trainSummary: (train.stdout || '').trim().split('\n').slice(-8).join('\n'),
      cleared: true,
    };

    setProgress('done', {
      detail: `Trained on ${pending.length} chats. Queue cleared.`,
      percent: 100,
      result,
      error: null,
      finishedAt: new Date().toISOString(),
    });
    trainingStatus.running = false;
    queueSnapshot = [];
    cancelRequested = false;

    return result;
  } catch (error) {
    const cancelled = error.code === 'TRAINING_CANCELLED' || cancelRequested;

    if (cancelled) {
      await ensureQueueRestored(NluFailure);
      setProgress('cancelled', {
        detail: 'Training stopped. Unrecognized chats remain in the queue.',
        error: null,
        result: { cancelled: true, queuePreserved: true, queued: queueSnapshot.length },
        finishedAt: new Date().toISOString(),
        percent: trainingStatus.percent || 0,
      });
      trainingStatus.running = false;
      cancelRequested = false;
      activeChild = null;
      return trainingStatus.result;
    }

    setProgress('error', {
      stageLabel: 'Training failed',
      detail: error.message,
      error: error.message,
      result: null,
      finishedAt: new Date().toISOString(),
      percent: trainingStatus.percent || 0,
    });
    trainingStatus.running = false;
    cancelRequested = false;
    activeChild = null;
    throw error;
  }
}

/**
 * Start training in the background and return current status immediately.
 */
function startTrainFromQueueBackground() {
  if (trainingStatus.running) {
    const err = new Error('Training is already in progress');
    err.status = 409;
    throw err;
  }

  setImmediate(() => {
    trainFromQueue().catch((error) => {
      if (error?.code !== 'TRAINING_CANCELLED') {
        console.error('[nlu-train]', error.message);
      }
    });
  });

  return snapshotStatus();
}

module.exports = {
  trainFromQueue,
  startTrainFromQueueBackground,
  cancelTraining,
  isTrainingInProgress,
  getTrainingStatus: snapshotStatus,
};
