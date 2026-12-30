// Run locally by the maintainer. Never run in public CI or shared terminal logs.
import { randomBytes, createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const code = randomBytes(24).toString('base64url');
const secrets = {
  ADMIN_CODE_SHA256: createHash('sha256').update(code).digest('hex'),
  SESSION_SECRET: randomBytes(32).toString('base64url')
};
for (const [name, value] of Object.entries(secrets)) {
  const result = spawnSync(process.platform === 'win32' ? 'npx.cmd' : 'npx', ['--no-install', 'wrangler', 'secret', 'put', name], {
    cwd: fileURLToPath(new URL('.', import.meta.url)), input: value + '\n', stdio: ['pipe', 'inherit', 'inherit'], shell: false
  });
  if (result.status !== 0 || result.error) {
    console.error('Could not install ' + name + '. Check your Cloudflare login and rerun this script. A partially completed rotation may require admins to sign in again.');
    process.exit(1);
  }
}
console.log('\nNew admin access code (save privately; do not commit or share in public):\n\n' + code + '\n');
console.log('Previous access codes and sessions have been revoked.');
