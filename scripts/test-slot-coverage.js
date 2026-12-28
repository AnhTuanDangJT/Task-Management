/**
 * Spot-check title + duration extraction on common free-form phrases.
 * Run: node scripts/test-slot-coverage.js
 */
const { extractSlotsFromText } = require('../logic/services/parser.service');

const REFERENCE_DATE = new Date('2026-06-30T12:00:00.000Z');

const cases = [
  ['finish the report for 2 hours by Friday', ['finish', 'report'], 120],
  ['study math 2h tomorrow', ['study', 'math'], 120],
  ['review notes half an hour today', ['review', 'notes'], 30],
  ['emergency fix payment bug 1 hour by today', ['fix', 'payment', 'bug'], 60],
  ['gotta finish essay for 3 hours before Thursday', ['finish', 'essay'], 180],
  ['call mom for an hour tomorrow', ['call', 'mom'], 60],
  ['"finish the report" 2 hours by Friday', ['finish', 'the', 'report'], 120],
  ['Block 2 hours tomorrow for gym', ['gym'], 120],
  ['I need to study COMP 348 for 10 hours before next Friday', ['study', 'comp', '348'], 600],
  ['Schedule 3 hours for essay by Thursday', ['essay'], 180],
  ['Fit in 90 minutes of reading tonight', ['reading'], 90],
  ['work on database assignment 2 hrs Friday', ['work', 'database', 'assignment'], 120],
  ['top priority write proposal 45 minutes by July 4', ['write', 'proposal'], 45],
  ['ASAP submit homework 30m today', ['submit', 'homework'], 30],
  ['please schedule 1.5 hours for presentation tomorrow', ['presentation'], 90],
  ['remind me to clean room for 20 minutes this week', ['clean', 'room'], 20],
  ['I have to call dentist tomorrow', ['call', 'dentist'], null],
  ['add task to buy groceries for 1 hour Saturday', ['buy', 'groceries'], 60],
  ['complete lab report hour and a half by Monday', ['complete', 'lab', 'report'], 90],
  ['study for midterm 3h by next week', ['study', 'midterm'], 180],
];

let passed = 0;

for (const [text, expectedTokens, expectedMinutes] of cases) {
  const slots = extractSlotsFromText(text, { referenceDate: REFERENCE_DATE });
  const got = (slots.title || '').toLowerCase();
  const titleOk = expectedTokens.every((token) => got.includes(token.toLowerCase()));
  const durationOk = slots.estimatedMinutes === expectedMinutes;
  const ok = titleOk && durationOk;

  if (ok) {
    passed += 1;
  } else {
    console.error(
      `FAIL: ${JSON.stringify(text)}\n  got title="${slots.title}" minutes=${slots.estimatedMinutes}\n  expected tokens=${expectedTokens.join('+')} minutes=${expectedMinutes}`
    );
  }
}

const pct = Math.round((100 * passed) / cases.length);
console.log(`${'─'.repeat(40)}`);
console.log(`Slot coverage: ${passed}/${cases.length} (${pct}%)`);

if (passed < cases.length) process.exit(1);
