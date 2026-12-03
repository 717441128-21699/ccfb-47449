// 冒烟测试：用 Playwright 打开生产构建，载入示例比赛、核对、切到成绩排名。
// 先 npm run build && npm run preview，然后 node scripts/e2e/smoke.mjs
import { chromium } from 'playwright';
const base = process.argv[2] ?? 'http://localhost:4173';
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
const problems = [];
page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
page.on('console', (m) => { if (m.type() === 'error') problems.push(`console: ${m.text()}`); });
await page.goto(base, { waitUntil: 'networkidle' });
await page.getByRole('button', { name: /载入示例比赛/ }).click();
await page.waitForTimeout(1500);
await page.getByRole('button', { name: /开始核对/ }).click();
await page.waitForSelector('.page-head h1:has-text("核对结果")', { timeout: 60000 });
const stats = await page.locator('.card.stat').allTextContents();
await page.getByRole('tab', { name: /成绩排名/ }).click();
await page.waitForTimeout(500);
const rows = await page.locator('tbody tr').count();
console.log('核对结果:', stats.map((s) => s.replace(/\s+/g, ' ')).join(' | '));
console.log('排名行数:', rows);
console.log('页面错误:', problems.length === 0 ? '无' : problems);
await browser.close();
if (problems.length > 0) process.exit(1);
