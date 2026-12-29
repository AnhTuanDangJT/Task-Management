/**
 * Save the admin's chat messages to a file, so they can be labelled and sorted.
 * The file stays on this computer (it is ignored by Git).
 */
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');
const NluLog = require('../storage/models/NluLog');

const OUT = path.join(__dirname, '../logic/ml/data/v2/messages/messages.jsonl');

async function main() {
  await mongoose.connect(process.env.MONGODB_URI);
  const logs = await NluLog.find().sort({ createdAt: 1 }).lean();
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  const lines = logs.map((l) =>
    JSON.stringify({
      text: l.text,
      pending: l.pending,
      intent: l.intent,
      confidence: Number(l.confidence.toFixed(3)),
      tags: l.tags,
      wrong: l.correction?.intent ? { meant: l.correction.intent, note: l.correction.note } : null,
      at: l.createdAt,
    })
  );
  fs.writeFileSync(OUT, lines.map((line) => `${line}\n`).join(''), 'utf8');
  const wrong = logs.filter((l) => l.correction?.intent).length;
  console.log(`Saved ${logs.length} messages (${wrong} marked wrong) to ${OUT}`);
  await mongoose.disconnect();
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
