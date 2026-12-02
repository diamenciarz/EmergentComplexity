// Prints the CHANGELOG.md section for a version (default: package.json's), for release notes.
import { readFileSync } from 'node:fs';

const version = process.argv[2] ?? JSON.parse(readFileSync('package.json', 'utf8')).version;
const lines = readFileSync('CHANGELOG.md', 'utf8').split(/\r?\n/);
const start = lines.findIndex((l) => new RegExp(`^## +${version.replace(/\./g, '\\.')}\\b`).test(l));
if (start < 0) { console.error(`CHANGELOG.md has no section for ${version}`); process.exit(1); }
let end = lines.findIndex((l, i) => i > start && /^## /.test(l));
if (end < 0) end = lines.length;
const title = lines[start].split('·').slice(2).join('·').trim();
const body = lines.slice(start + 1, end).join('\n').trim();
console.log([title ? `**${title}**` : '', body].filter(Boolean).join('\n\n'));
