import type { CheckResult, ContestConfig, Dataset, Registration, Verdict } from '../lib/types';
import { VERDICT_LABELS } from '../lib/checker';

export const DEFAULT_CONTEST: ContestConfig = {
  id: 'SPRING-SPRINT',
  name: '春季通联赛',
  startUtc: '2026-03-07T00:00:00Z',
  endUtc: '2026-03-08T00:00:00Z',
  allowedBands: ['160', '80', '40', '20', '15', '10'],
  allowedModes: ['CW', 'SSB', 'RTTY'],
  timeToleranceMin: 5,
  restWindows: [],
  points: { sameCountry: 1, sameContinent: 2, otherContinent: 3 },
};

export function verdictTone(verdict: Verdict): 'good' | 'bad' | 'warn' | 'neutral' {
  if (verdict === 'VALID') return 'good';
  if (verdict === 'DUPE') return 'warn';
  if (verdict === 'NO_LOG' || verdict === 'NOT_IN_LOG') return 'bad';
  return 'bad';
}

export function verdictLabel(verdict: Verdict): string {
  return VERDICT_LABELS[verdict];
}

/** 按严重程度给问题分类：直接扣分的、只提示的 */
export function isPenalty(verdict: Verdict): boolean {
  return verdict !== 'VALID';
}

export function formatNumber(n: number): string {
  return n.toLocaleString('zh-CN');
}

export function formatUtc(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const pad = (v: number) => String(v).padStart(2, '0');
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}Z`;
}

export function parseRegistrationsCsv(text: string): { registrations: Registration[]; problems: string[] } {
  const problems: string[] = [];
  const registrations: Registration[] = [];
  const lines = text.split(/\r\n|\r|\n/).filter((l) => l.trim());
  if (lines.length === 0) return { registrations, problems: ['文件为空'] };
  const header = splitCsv(lines[0]!).map((c) => c.trim().toLowerCase());
  const find = (...names: string[]) => {
    for (const name of names) {
      const index = header.indexOf(name);
      if (index >= 0) return index;
    }
    return -1;
  };
  const callIdx = find('call', 'callsign', '呼号');
  const zoneIdx = find('zone', 'cqzone', 'cq zone', '分区');
  const categoryIdx = find('category', '类别', '组别');
  const nameIdx = find('name', '姓名');
  const clubIdx = find('club', '协会');
  if (callIdx < 0 || zoneIdx < 0) {
    problems.push('CSV 需要包含 call（或 callsign）与 zone（分区）两列');
    return { registrations, problems };
  }
  lines.slice(1).forEach((line, i) => {
    const cells = splitCsv(line);
    const call = (cells[callIdx] ?? '').trim().toUpperCase();
    const zone = Number((cells[zoneIdx] ?? '').trim());
    if (!call) return;
    if (!Number.isFinite(zone) || zone < 1 || zone > 40) {
      problems.push(`第 ${i + 2} 行 ${call} 的分区“${cells[zoneIdx] ?? ''}”不是 1–40 的数字`);
      return;
    }
    const categoryRaw = (cells[categoryIdx] ?? '').trim().toUpperCase();
    registrations.push({
      call,
      zone,
      category: /MULTI/.test(categoryRaw) ? 'MULTI-OP' : 'SINGLE-OP',
      ...(nameIdx >= 0 ? { name: cells[nameIdx]?.trim() ?? '' } : {}),
      ...(clubIdx >= 0 ? { club: cells[clubIdx]?.trim() ?? '' } : {}),
    });
  });
  if (registrations.length === 0) problems.push('没有解析到任何报名记录');
  return { registrations, problems };
}

function splitCsv(line: string): string[] {
  const out: string[] = [];
  let current = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if (ch === '"') {
      if (quoted && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        quoted = !quoted;
      }
      continue;
    }
    if (ch === ',' && !quoted) {
      out.push(current);
      current = '';
      continue;
    }
    current += ch;
  }
  out.push(current);
  return out;
}

export function makeDataset(contest: ContestConfig, registrations: Registration[], logs: Dataset['logs']): Dataset {
  return { contest, registrations, logs };
}

export function emptyResult(): CheckResult | null {
  return null;
}
