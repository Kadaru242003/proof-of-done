// Fails CI if the manifest adds anything that would break Runs on Atlassian eligibility.
import { readFileSync } from 'node:fs';

const path = process.argv[2] || 'app/manifest.yml';
const text = readFileSync(path, 'utf8');
const banned = [
  { re: /^remotes:/m, why: 'remotes (outbound calls to non-Atlassian servers)' },
  { re: /^\s*external:/m, why: 'external permissions (fetch, images, scripts or other egress)' },
  { re: /^\s*fetch:/m, why: 'fetch egress permissions' },
];
const hits = banned.filter((b) => b.re.test(text));
if (hits.length) {
  for (const h of hits) console.error(`Not allowed in ${path}: ${h.why}`);
  process.exit(1);
}
console.log(`${path}: no remotes or external egress declared.`);
