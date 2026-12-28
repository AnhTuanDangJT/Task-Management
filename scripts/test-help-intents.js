/**
 * Help intent reply tests — run with: node scripts/test-help-intents.js
 */
const { buildCapabilitiesReply, buildHowToReply } = require('../logic/services/help-content.service');

let passed = 0;
let failed = 0;

function assert(condition, message) {
  if (!condition) {
    failed++;
    console.error(`  FAIL: ${message}`);
    return;
  }
  passed++;
}

console.log('Help intent content tests\n');

const capabilities = buildCapabilitiesReply();
assert(capabilities.includes('Create tasks'), 'capabilities mentions create tasks');
assert(capabilities.includes('Suggest times'), 'capabilities mentions suggest times');

const createGuide = buildHowToReply('how do I create a task');
assert(createGuide.includes('1.'), 'how_to includes numbered steps');
assert(createGuide.toLowerCase().includes('chat'), 'create how_to mentions chat');

const scheduleGuide = buildHowToReply('how do I view my schedule');
assert(scheduleGuide.toLowerCase().includes('schedule'), 'view schedule guide is topic-specific');

const generalGuide = buildHowToReply('getting started');
assert(generalGuide.includes('getting started') || generalGuide.includes('1.'), 'general guide has steps');

console.log(`\nPassed: ${passed}  Failed: ${failed}`);
if (failed > 0) process.exit(1);
console.log('\nAll help intent tests passed.');
