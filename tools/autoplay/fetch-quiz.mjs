// One-time download of the wiki quiz bank -> tools/autoplay/data/quiz-<type>.json
import { page } from './wikiq.mjs';
import fs from 'node:fs';
const out = new URL('./data/', import.meta.url);
fs.mkdirSync(out, { recursive: true });
for (const type of ['四選一', '每日', '排序']) {
  const max = parseInt((await page(`模板:題庫/${type}`)).trim(), 10);
  const rows = [];
  for (let i = 1; i <= Math.ceil(max / 500); i++) {
    const t = await page(`模板:題庫/${type}/${i}`);
    for (const line of (t || '').split('\n')) { const f = line.split('|'); if (/^\d+$/.test(f[0])) rows.push(f); }
    process.stderr.write(`${type} ${i}\r`);
  }
  fs.writeFileSync(new URL(`quiz-${type}.json`, out), JSON.stringify(rows));
  console.log(type, 'max', max, 'rows', rows.length);
}
