import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const data = JSON.parse(fs.readFileSync(path.join(__dirname, '../shared/questions-data.json'), 'utf8'));
const counts = {};
for (const q of data) {
  counts[q.packId] = (counts[q.packId] || 0) + 1;
  if (!q.optionA || !q.optionB || !q.title) {
    throw new Error(`incomplete question ${q.id}`);
  }
}
const required = ['mild', 'romance', 'friends', 'money', 'imagination', 'extreme', 'moral', 'adult', 'absurd', 'philosophy'];
for (const id of required) {
  if ((counts[id] || 0) < 30) {
    throw new Error(`${id} has ${counts[id] || 0} questions`);
  }
}
console.log('question counts', counts, 'total', data.length);
