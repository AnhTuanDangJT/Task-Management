/**
 * Make the secret for Microsoft Authenticator and the backup codes. Run once:
 *   node control/setup.js           (add --reset to replace them, e.g. after losing your phone)
 * Run it yourself and keep the output private.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { toBase32, hashBackupCode } = require('./totp');

const FILE = path.join(__dirname, '.env');

if (fs.existsSync(FILE) && !process.argv.includes('--reset')) {
  console.log('Already set up. To replace the secret and backup codes: node control/setup.js --reset');
  process.exit(0);
}

const secret = toBase32(crypto.randomBytes(20));
const backups = Array.from({ length: 5 }, () => crypto.randomBytes(5).toString('hex'));
fs.writeFileSync(
  FILE,
  `CONTROL_TOTP_SECRET=${secret}\nCONTROL_BACKUP_HASHES=${backups.map(hashBackupCode).join(',')}\n`
);

console.log(`
In Microsoft Authenticator:
  1. Press + and choose "Other account".
  2. Choose "Or enter code manually".
  3. Account name: Schedule Responsibility
     Secret key:   ${secret.match(/.{1,4}/g).join(' ')}

Backup codes, for when you do not have your phone. Each works once.
Write them on paper; they are not shown again.
  ${backups.join('\n  ')}
`);
