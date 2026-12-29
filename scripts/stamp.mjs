// Writes a hash of the app's files into sw.js. Run this before every deploy.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = new URL('../', import.meta.url);
const worker = new URL('sw.js', root);

export function cachedFiles() {
  const list = readFileSync(worker, 'utf8').match(/const FILES = \[(.*?)\]/s)[1];
  return [...list.matchAll(/'\.\/(.+?)'/g)].map((m) => m[1]);
}

export function currentVersion() {
  return readFileSync(worker, 'utf8').match(/const VERSION = '(.*?)'/)[1];
}

export function expectedVersion() {
  const hash = createHash('sha256');
  hash.update(readFileSync(worker, 'utf8').replace(/const VERSION = '.*?'/, ''));
  for (const file of cachedFiles()) hash.update(file).update(readFileSync(new URL(file, root)));
  return hash.digest('hex').slice(0, 12);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const version = expectedVersion();
  writeFileSync(worker, readFileSync(worker, 'utf8').replace(/const VERSION = '.*?'/, `const VERSION = '${version}'`));
  console.log(`Stamped sw.js with ${version}`);
}
