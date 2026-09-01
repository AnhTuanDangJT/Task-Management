const { startTrainFromQueueBackground, isTrainingInProgress } = require('./nlu-train.service');
const { countSafeForAutoTrain } = require('./nlu-failure-log.service');

const AUTO_TRAIN_ENABLED =
  process.env.NLU_AUTO_TRAIN_ENABLED === '1' || process.env.NLU_AUTO_TRAIN_ENABLED === 'true';
const AUTO_TRAIN_THRESHOLD = parseInt(process.env.NLU_AUTO_TRAIN_THRESHOLD || '20', 10);

let autoTrainCheckScheduled = false;

/**
 * Phase B: Auto-train when enough safe (non-unknown) suggestions are queued.
 */
async function maybeTriggerAutoTrain() {
  if (!AUTO_TRAIN_ENABLED) return;
  if (isTrainingInProgress()) return;

  try {
    const safeCount = await countSafeForAutoTrain();
    if (safeCount < AUTO_TRAIN_THRESHOLD) return;

    console.log(
      `[nlu-auto-train] ${safeCount} safe items queued (threshold ${AUTO_TRAIN_THRESHOLD}) — starting training`
    );
    startTrainFromQueueBackground();
  } catch (error) {
    console.error('[nlu-auto-train]', error.message);
  }
}

function scheduleAutoTrainCheck() {
  if (!AUTO_TRAIN_ENABLED || autoTrainCheckScheduled) return;
  autoTrainCheckScheduled = true;

  setImmediate(() => {
    autoTrainCheckScheduled = false;
    maybeTriggerAutoTrain().catch((error) => {
      console.error('[nlu-auto-train]', error.message);
    });
  });
}

module.exports = {
  maybeTriggerAutoTrain,
  scheduleAutoTrainCheck,
  AUTO_TRAIN_ENABLED,
  AUTO_TRAIN_THRESHOLD,
};
