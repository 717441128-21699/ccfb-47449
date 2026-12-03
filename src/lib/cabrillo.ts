import { bandFromFreqKhz, normalizeMode } from './bands';
import { callKeyOf } from './prefix';
import type { Band, LogIssue, ParsedLog, QsoRecord } from './types';

const HEADER_KEYS = new Set([
  'START-OF-LOG',
  'CONTEST',
  'CALLSIGN',
  'CLUB',
  'LOCATION',
  'OPERATORS',
  'NAME',
  'ADDRESS',
  'ADDRESS-CITY',
  'ADDRESS-POSTALCODE',
  'ADDRESS-COUNTRY',
  'EMAIL',
  'CATEGORY-OPERATOR',
  'CATEGORY-TRANSMITTER',
  'CATEGORY-BAND',
  'CATEGORY-MODE',
  'CATEGORY-POWER',
  'CATEGORY-ASSISTED',
  'CATEGORY-STATION',
  'CATEGORY-TIME',
  'CLAIMED-SCORE',
  'CREATED-BY',
  'SOAPBOX',
  'END-OF-LOG',
  'GRID-LOCATOR',
  'OFFTIME',
  'X-',
]);

function parseDate(raw: string): { iso: string; dayIndex: number } | null {
  const s = raw.trim();
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m) {
    const year = Number(m[1]);
    const month = Number(m[2]);
    const day = Number(m[3]);
    if (!valid(year, month, day)) return null;
    return { iso: dateIso(year, month, day), dayIndex: Date.UTC(year, month - 1, day) / 86400000 };
  }
  m = s.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (m) {
    const year = Number(m[1]);
    const month = Number(m[2]);
    const day = Number(m[3]);
    if (!valid(year, month, day)) return null;
    return { iso: dateIso(year, month, day), dayIndex: Date.UTC(year, month - 1, day) / 86400000 };
  }
  // dd/mm/yy 或 dd/mm/yyyy
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
  if (m) {
    const day = Number(m[1]);
    const month = Number(m[2]);
    let year = Number(m[3]);
    if (year < 100) year += year >= 70 ? 1900 : 2000;
    if (!valid(year, month, day)) return null;
    return { iso: dateIso(year, month, day), dayIndex: Date.UTC(year, month - 1, day) / 86400000 };
  }
  return null;
}

function valid(year: number, month: number, day: number): boolean {
  if (year < 1970 || year > 2100) return false;
  if (month < 1 || month > 12) return false;
  if (day < 1 || day > 31) return false;
  const d = new Date(Date.UTC(year, month - 1, day));
  return d.getUTCMonth() === month - 1 && d.getUTCDate() === day;
}

function dateIso(year: number, month: number, day: number): string {
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function parseTime(raw: string): number | null {
  const m = raw.trim().match(/^(\d{1,2})(\d{2})?$/);
  if (!m) return null;
  const hour = Number(m[1] ?? '0');
  const minute = Number(m[2] ?? '0');
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
  return hour * 60 + minute;
}

export interface ParseOptions {
  fileName: string;
}

export function parseCabrillo(text: string, options: ParseOptions): ParsedLog {
  const issues: LogIssue[] = [];
  const header: Record<string, string> = {};
  const qsos: QsoRecord[] = [];
  const seenQsoKeys = new Map<string, number>();

  const lines = text.split(/\r\n|\r|\n/);
  let qsoCounter = 0;

  lines.forEach((rawLine, i) => {
    const lineNo = i + 1;
    const line = rawLine.trim();
    if (!line) return;
    if (line.startsWith('#')) return;

    const qsoMatch = line.match(/^QSO\s*:\s*(.*)$/i);
    if (qsoMatch) {
      const fields = (qsoMatch[1] ?? '').trim().split(/\s+/);
      if (fields.length < 10) {
        issues.push({
          line: lineNo,
          severity: 'error',
          message: `QSO 行字段不足（需要 10 个：频率、模式、日期、时间、本方呼号、本方信号报告、本方分区、对方呼号、对方信号报告、对方分区），实际 ${fields.length} 个`,
        });
        return;
      }
      const [freqRaw, modeRaw, dateRaw, timeRaw, myCallRaw, myRst, myExch, theirCallRaw, theirRst, theirExch] =
        fields as [string, string, string, string, string, string, string, string, string, string];

      const freq = Number(freqRaw.replace(/,/g, ''));
      if (!Number.isFinite(freq) || freq <= 0) {
        issues.push({ line: lineNo, severity: 'error', message: `频率无法识别：${freqRaw}` });
        return;
      }
      const date = parseDate(dateRaw);
      if (!date) {
        issues.push({ line: lineNo, severity: 'error', message: `日期无法识别：${dateRaw}` });
        return;
      }
      const time = parseTime(timeRaw);
      if (time === null) {
        issues.push({ line: lineNo, severity: 'error', message: `时间无法识别（应为 HHMM UTC）：${timeRaw}` });
        return;
      }

      const { mode } = normalizeMode(modeRaw);
      if (!mode) {
        issues.push({ line: lineNo, severity: 'warning', message: `模式“${modeRaw}”不在常用模式表中，按 DIGI 处理` });
      }
      const band = bandFromFreqKhz(freq);

      const myZone = parseZone(myExch);
      const theirZone = parseZone(theirExch);

      const record: QsoRecord = {
        logKey: options.fileName,
        index: qsoCounter,
        line: lineNo,
        date: date.iso,
        time: `${String(Math.floor(time / 60)).padStart(2, '0')}${String(time % 60).padStart(2, '0')}`,
        utcMinutes: date.dayIndex * 1440 + time,
        freqKhz: freq,
        band,
        mode: mode ?? 'DIGI',
        rawMode: modeRaw.toUpperCase(),
        myCall: normalizeCall(myCallRaw),
        myRst,
        myExchangeZone: myExch,
        myZone,
        theirCall: normalizeCall(theirCallRaw),
        theirRst,
        theirExchangeZone: theirExch,
        theirZone,
      };
      qsoCounter += 1;

      if (!band) {
        issues.push({ line: lineNo, severity: 'warning', message: `频率 ${freq} kHz 不属于任何常用竞赛频段` });
      }
      if (record.myZone === null) {
        issues.push({ line: lineNo, severity: 'warning', message: `本方交换字段“${myExch}”不是可用分区号` });
      }
      if (record.theirZone === null) {
        issues.push({ line: lineNo, severity: 'warning', message: `对方交换字段“${theirExch}”不是可用分区号` });
      }

      const dupeKey = `${record.theirCall}|${record.band ?? freq}|${record.mode}|${record.date}`;
      const firstLine = seenQsoKeys.get(dupeKey);
      if (firstLine !== undefined) {
        issues.push({
          line: lineNo,
          severity: 'warning',
          message: `与第 ${firstLine} 行重复：对方 ${record.theirCall}，同频段同模式同一天`,
        });
      } else {
        seenQsoKeys.set(dupeKey, lineNo);
      }

      qsos.push(record);
      return;
    }

    const headerMatch = line.match(/^([A-Z0-9-]+)\s*:\s*(.*)$/);
    if (headerMatch) {
      const key = (headerMatch[1] ?? '').toUpperCase();
      const value = (headerMatch[2] ?? '').trim();
      if (HEADER_KEYS.has(key) || key.startsWith('X-')) {
        header[key] = value;
      } else {
        issues.push({ line: lineNo, severity: 'warning', message: `无法识别的行：${key}` });
      }
      return;
    }

    issues.push({ line: lineNo, severity: 'warning', message: `无法解析的行：${line.slice(0, 60)}` });
  });

  const headerCall = header['CALLSIGN'] ? normalizeCall(header['CALLSIGN']) : null;
  if (!headerCall) {
    issues.push({ severity: 'error', message: '日志头缺少 CALLSIGN 字段' });
  }
  if (qsos.length === 0) {
    issues.push({ severity: 'error', message: '日志中没有任何 QSO 行' });
  }

  // 文件头呼号与 QSO 行里的本方呼号不一致时给出提示
  if (headerCall) {
    const headerKey = callKeyOf(headerCall);
    const mismatched = qsos.filter((q) => callKeyOf(q.myCall) !== headerKey);
    if (mismatched.length > 0) {
      issues.push({
        severity: 'warning',
        message: `${mismatched.length} 条 QSO 行的本方呼号与日志头 CALLSIGN（${headerCall}）不一致，例如第 ${mismatched[0]!.line} 行 ${mismatched[0]!.myCall}`,
      });
    }
  }

  const call = headerCall ?? (qsos[0]?.myCall || options.fileName.replace(/\.[^.]+$/, ''));
  const claimed = header['CLAIMED-SCORE'] ? Number(header['CLAIMED-SCORE'].replace(/,/g, '')) : null;
  const categoryRaw = (header['CATEGORY-OPERATOR'] ?? '').toUpperCase();
  header['CATEGORY-OPERATOR'] = /MULTI/.test(categoryRaw) ? 'MULTI-OP' : /SINGLE/.test(categoryRaw) ? 'SINGLE-OP' : header['CATEGORY-OPERATOR'] ?? '';

  return {
    key: options.fileName,
    fileName: options.fileName,
    headerCall,
    call,
    callKey: callKeyOf(call),
    header,
    qsos,
    issues,
    claimedScore: Number.isFinite(claimed) ? (claimed as number) : null,
  };
}

function normalizeCall(raw: string): string {
  return raw.toUpperCase().trim().replace(/\s+/g, '');
}

/** 交换分区号：CW/SSB 是 CQ 分区，数字模式有时用州/省或网格，这里优先取数字 */
export function parseZone(raw: string): number | null {
  const s = raw.trim();
  if (/^\d{1,2}$/.test(s)) {
    const n = Number(s);
    if (n >= 1 && n <= 40) return n;
    return null;
  }
  // 形如 "05" 或 "599" 的信号报告被误填进分区栏时，尝试后两位
  return null;
}

export function bandOf(q: QsoRecord): Band | null {
  return q.band;
}
