// 不经过浏览器，直接用核对逻辑跑一遍示例数据，打印判定分布与前几名。
// 用法：node scripts/check-sample.mjs
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const server = await createServer({ root, server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' });
try {
  const { runCheck } = await server.ssrLoadModule('/src/lib/checker.ts');
  const dataset = JSON.parse(readFileSync(path.join(root, 'public/sample/dataset.json'), 'utf8'));
  const result = runCheck(dataset, { now: new Date('2026-03-08T06:00:00Z') });
  console.log(`核对用时 ${(result.durationMs / 1000).toFixed(2)} 秒`);
  console.log(`日志 ${result.summary.submittedLogs} 份（采用 ${result.summary.parsedLogs} 份），通联 ${result.summary.totalQso} 条，有效 ${result.summary.validQso} 条，总分 ${result.summary.totalPoints}`);
  for (const [verdict, n] of Object.entries(result.summary.verdictCounts)) {
    if (n > 0) console.log(`  ${verdict.padEnd(20)} ${n}`);
  }
  for (const category of ['SINGLE-OP', 'MULTI-OP']) {
    console.log(`\n${category} 前 5 名：`);
    for (const row of result.standings[category].slice(0, 5)) {
      console.log(`  ${String(row.rank).padStart(2)} ${row.call.padEnd(8)} ${row.countryName.padEnd(6)} 有效 ${String(row.validQso).padStart(3)}  总分 ${String(row.points).padStart(4)}`);
    }
  }
} finally {
  await server.close();
}
