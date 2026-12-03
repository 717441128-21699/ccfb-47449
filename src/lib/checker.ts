import { parseCabrillo } from './cabrillo';
import { identifyCall } from './prefix';
import type {
  CheckResult,
  ContestConfig,
  Dataset,
  LogReport,
  ParsedLog,
  QsoCheck,
  QsoRecord,
  Registration,
  StandingRow,
  StationResult,
  Verdict,
  Band,
} from './types';
import { formatSignedMinutes, isoToMinutes, looksLikeTypo } from './util';

export const VERDICT_LABELS: Record<Verdict, string> = {
  VALID: '有效',
  DUPE: '重复通联',
  CALL_MISMATCH: '呼号抄错',
  COUNTERPART_TYPO: '对方抄错本方呼号',
  TIME_MISMATCH: '时间差太多',
  BAND_MISMATCH: '频段不一致',
  MODE_MISMATCH: '模式不一致',
  NOT_IN_LOG: '对方日志无此条',
  NO_LOG: '对方未交日志',
  ZONE_MISMATCH: '交换分区不符',
  BAND_NOT_ALLOWED: '频段不在允许范围',
  MODE_NOT_ALLOWED: '模式不在允许范围',
  REST_PERIOD: '休息时段',
  OUT_OF_WINDOW: '比赛时间之外',
  TRANSMITTER_CONFLICT: '发射机冲突',
  EXCHANGE_INVALID: '交换字段无效',
  EXCHANGE_MISMATCH: '本方分区与报名不符',
  UNKNOWN_PREFIX: '呼号前缀未知',
};

export const VERDICT_HINTS: Record<Verdict, string> = {
  VALID: '双方日志中都能找到这一条，按对方国家/洲计分',
  DUPE: '本方日志里同一呼号、同频段、同模式、同一天已经记过一次',
  CALL_MISMATCH: '对方日志里对应记录用的是另一个相近呼号',
  COUNTERPART_TYPO: '对方日志记了同一时刻的通联，但把本方的呼号抄错了',
  TIME_MISMATCH: '双方都记了这一条，但 UTC 时间差异超出容差',
  BAND_MISMATCH: '双方都记了这一条，但记在不同频段',
  MODE_MISMATCH: '双方都记了这一条，但记在不同模式',
  NOT_IN_LOG: '对方提交了日志，但其中找不到与本方这一条对应的记录',
  NO_LOG: '对方根本没有提交日志',
  ZONE_MISMATCH: '双方日志中记录的对方分区不一致',
  BAND_NOT_ALLOWED: '该频段不在本次比赛的允许频段列表中',
  MODE_NOT_ALLOWED: '该模式不在本次比赛的允许模式列表中',
  REST_PERIOD: '记录时间落在比赛规定的休息时段内，按规则不计',
  OUT_OF_WINDOW: '记录时间不在比赛开始与结束之间',
  TRANSMITTER_CONFLICT: '违反单机单频段 / 多机同频段单发射机的限制',
  EXCHANGE_INVALID: '交换字段不是 1–40 的分区号，无法核对',
  EXCHANGE_MISMATCH: '本方在日志里填的交换分区与报名登记的分区不一致',
  UNKNOWN_PREFIX: '呼号前缀不在国际电联前缀分配表中，无法判定国家与洲',
};

export const PENALTY_VERDICTS: Verdict[] = [
  'DUPE',
  'CALL_MISMATCH',
  'COUNTERPART_TYPO',
  'TIME_MISMATCH',
  'BAND_MISMATCH',
  'MODE_MISMATCH',
  'NOT_IN_LOG',
  'NO_LOG',
  'ZONE_MISMATCH',
  'BAND_NOT_ALLOWED',
  'MODE_NOT_ALLOWED',
  'REST_PERIOD',
  'OUT_OF_WINDOW',
  'TRANSMITTER_CONFLICT',
  'EXCHANGE_INVALID',
  'EXCHANGE_MISMATCH',
  'UNKNOWN_PREFIX',
];

export function emptyVerdictCounts(): Record<Verdict, number> {
  return {
    VALID: 0,
    DUPE: 0,
    CALL_MISMATCH: 0,
    COUNTERPART_TYPO: 0,
    TIME_MISMATCH: 0,
    BAND_MISMATCH: 0,
    MODE_MISMATCH: 0,
    NOT_IN_LOG: 0,
    NO_LOG: 0,
    ZONE_MISMATCH: 0,
    BAND_NOT_ALLOWED: 0,
    MODE_NOT_ALLOWED: 0,
    REST_PERIOD: 0,
    OUT_OF_WINDOW: 0,
    TRANSMITTER_CONFLICT: 0,
    EXCHANGE_INVALID: 0,
    EXCHANGE_MISMATCH: 0,
    UNKNOWN_PREFIX: 0,
  };
}

const restRangesCache = new WeakMap<ContestConfig, Array<{ start: number; end: number }>>();

function restRanges(config: ContestConfig): Array<{ start: number; end: number }> {
  const cached = restRangesCache.get(config);
  if (cached) return cached;
  const ranges = config.restWindows.map((w) => ({
    start: isoToMinutes(`${w.from}:00Z`),
    end: isoToMinutes(`${w.to}:00Z`),
  }));
  restRangesCache.set(config, ranges);
  return ranges;
}

interface Candidate {
  record: QsoRecord;
  log: ParsedLog;
  timeDelta: number;
  bandEq: boolean;
  modeEq: boolean;
}

interface LogIndex {
  byCall: Map<string, ParsedLog[]>;
  allCallKeys: string[];
}

function buildIndex(logs: ParsedLog[]): LogIndex {
  const byCall = new Map<string, ParsedLog[]>();
  for (const log of logs) {
    const list = byCall.get(log.callKey);
    if (list) list.push(log);
    else byCall.set(log.callKey, [log]);
  }
  const allCallKeys = [...byCall.keys()];
  return { byCall, allCallKeys };
}

/** 在对方的日志中找出本方这一条的候选记录 */
function candidatesFor(index: LogIndex, me: QsoRecord, myCallKey: string): Candidate[] {
  const logs = index.byCall.get(me.theirCall) ?? index.byCall.get(me.theirCall.split('/')[0] ?? '');
  if (!logs) return [];
  const out: Candidate[] = [];
  for (const log of logs) {
    for (const record of log.qsos) {
      if (record.theirCall !== me.myCall && record.theirCall !== myCallKey) continue;
      out.push({
        record,
        log,
        timeDelta: Math.abs(record.utcMinutes - me.utcMinutes),
        bandEq: record.band === me.band,
        modeEq: record.mode === me.mode,
      });
    }
  }
  return out;
}

function pickBest(candidates: Candidate[], toleranceMin: number): Candidate | null {
  let best: Candidate | null = null;
  let bestScore = Infinity;
  // 只有“时间在容差内”或“时间相近（容差+30 分钟内）且频段模式一致”才算同一条
  for (const c of candidates) {
    const timeClose = c.timeDelta <= toleranceMin;
    const nearTime = c.timeDelta <= toleranceMin + 30;
    if (!timeClose && !(nearTime && c.bandEq && c.modeEq)) continue;
    let score: number;
    if (c.bandEq && c.modeEq) score = c.timeDelta;
    else score = 1000 + (c.bandEq ? 0 : 100) + (c.modeEq ? 0 : 10) + c.timeDelta;
    if (score < bestScore) {
      bestScore = score;
      best = c;
    }
  }
  return best;
}

/** 找“可能是这个呼号但被抄错”的对方日志 */
function findTypo(index: LogIndex, me: QsoRecord, myCallKey: string, toleranceMin: number): { call: string; candidate: Candidate } | null {
  const logged = me.theirCall;
  for (const candidateCall of index.allCallKeys) {
    if (candidateCall === logged) continue;
    if (!looksLikeTypo(logged, candidateCall)) continue;
    for (const log of index.byCall.get(candidateCall) ?? []) {
      for (const record of log.qsos) {
        if (record.theirCall !== me.myCall && record.theirCall !== myCallKey) continue;
        if (record.band !== me.band || record.mode !== me.mode) continue;
        if (Math.abs(record.utcMinutes - me.utcMinutes) > toleranceMin + 30) continue;
        return {
          call: candidateCall,
          candidate: {
            record,
            log,
            timeDelta: Math.abs(record.utcMinutes - me.utcMinutes),
            bandEq: true,
            modeEq: true,
          },
        };
      }
    }
  }
  return null;
}

function counterOf(c: Candidate | null): QsoCheck['counterpart'] | undefined {
  if (!c) return undefined;
  return {
    logCall: c.log.call,
    line: c.record.line,
    timeUtc: `${c.record.date} ${c.record.time.slice(0, 2)}:${c.record.time.slice(2, 4)}Z`,
    band: c.record.band ?? `${c.record.freqKhz} kHz`,
    mode: c.record.mode ?? '',
    theirCall: c.record.myCall,
    theirZone: c.record.myExchangeZone,
  };
}

/**
 * 对方日志里有同一时刻、同一频段模式的记录，但把本方的呼号抄错了。
 * 用于把「对方日志无此条」区分为“对方抄错本方呼号”。
 */
function findCounterpartTypo(
  index: LogIndex,
  me: QsoRecord,
  myCallKey: string,
  toleranceMin: number,
): Candidate | null {
  const logs = index.byCall.get(me.theirCall) ?? index.byCall.get(me.theirCall.split('/')[0] ?? '');
  if (!logs) return null;
  let best: Candidate | null = null;
  for (const log of logs) {
    for (const record of log.qsos) {
      if (record.band !== me.band || record.mode !== me.mode) continue;
      const timeDelta = Math.abs(record.utcMinutes - me.utcMinutes);
      if (timeDelta > toleranceMin) continue;
      if (!looksLikeTypo(record.theirCall, me.myCall) && !looksLikeTypo(record.theirCall, myCallKey)) continue;
      if (!best || timeDelta < best.timeDelta) {
        best = {
          record,
          log,
          timeDelta,
          bandEq: true,
          modeEq: true,
        };
      }
    }
  }
  return best;
}

export interface RunCheckOptions {
  now?: Date;
}

export function runCheck(dataset: Dataset, options: RunCheckOptions = {}): CheckResult {
  const startedAt = Date.now();
  const config = dataset.contest;

  // ---- 报名名单 ----
  const registrations = new Map<string, Registration>();
  for (const reg of dataset.registrations) {
    const identity = identifyCall(reg.call);
    registrations.set(identity.callKey, { ...reg, call: identity.call });
  }

  // ---- 解析日志 ----
  const parsedLogs: ParsedLog[] = [];
  const logReports: LogReport[] = [];
  for (const file of dataset.logs) {
    const parsed = parseCabrillo(file.text, { fileName: file.fileName });
    parsedLogs.push(parsed);
    const registration = registrations.get(parsed.callKey);
    logReports.push({
      fileName: file.fileName,
      call: parsed.call,
      category: registration?.category ?? (parsed.header['CATEGORY-OPERATOR'] === 'MULTI-OP' ? 'MULTI-OP' : 'SINGLE-OP'),
      qsoCount: parsed.qsos.length,
      issues: parsed.issues,
      used: false,
    });
  }

  // ---- 同一呼号多次提交：保留 QSO 最多的一份 ----
  const chosenByCall = new Map<string, ParsedLog>();
  const duplicateSubmissions: string[] = [];
  for (const log of parsedLogs) {
    const existing = chosenByCall.get(log.callKey);
    if (!existing) {
      chosenByCall.set(log.callKey, log);
    } else {
      duplicateSubmissions.push(`${log.call}：${[existing.fileName, log.fileName].join(' 与 ')}`);
      if (log.qsos.length > existing.qsos.length) chosenByCall.set(log.callKey, log);
    }
  }
  for (const report of logReports) {
    report.used = chosenByCall.get(
      parsedLogs.find((l) => l.fileName === report.fileName)?.callKey ?? '',
    )?.fileName === report.fileName;
  }
  const activeLogs = [...chosenByCall.values()];
  const index = buildIndex(activeLogs);

  const contestStart = isoToMinutes(config.startUtc);
  const contestEnd = isoToMinutes(config.endUtc);
  const rests = restRanges(config);
  // 休息时段按 [开始, 结束) 处理：结束时刻那一分钟已经可以重新操作
  const inRest = (minute: number) => rests.some((r) => minute >= r.start && minute < r.end);

  // ---- 每个电台的结果容器 ----
  const stations = new Map<string, StationResult>();
  const newStation = (log: ParsedLog): StationResult => {
    const identity = identifyCall(log.call);
    const registration = registrations.get(log.callKey);
    return {
      call: log.call,
      callKey: log.callKey,
      fileName: log.fileName,
      category: registration?.category ?? (log.header['CATEGORY-OPERATOR'] === 'MULTI-OP' ? 'MULTI-OP' : 'SINGLE-OP'),
      registered: Boolean(registration),
      zone: registration?.zone ?? null,
      countryCode: identity.countryCode,
      countryName: identity.countryName,
      continent: identity.continent,
      totalPoints: 0,
      validCount: 0,
      duplicateCount: 0,
      qsoCount: log.qsos.length,
      countriesWorked: [],
      continentsWorked: [],
      problemCounts: {},
      missingInOwnLog: 0,
      checks: [],
      notes: [],
    };
  };
  for (const log of activeLogs) stations.set(log.callKey, newStation(log));

  const hasLogFor = (callKey: string) => chosenByCall.has(callKey);

  let checkSeq = 0;

  // ---- 逐条核对 ----
  for (const log of activeLogs) {
    const station = stations.get(log.callKey)!;
    const myIdentity = identifyCall(log.call);
    const registration = registrations.get(log.callKey);

    // 发射机约束所需的按分钟索引
    const bandsPerMinute = new Map<number, Set<Band | string>>();
    const qsosPerMinuteBand = new Map<string, number>();
    for (const q of log.qsos) {
      const minuteBands = bandsPerMinute.get(q.utcMinutes) ?? new Set<Band | string>();
      minuteBands.add(q.band ?? `${q.freqKhz}k`);
      bandsPerMinute.set(q.utcMinutes, minuteBands);
      const key = `${q.utcMinutes}|${q.band ?? q.freqKhz}`;
      qsosPerMinuteBand.set(key, (qsosPerMinuteBand.get(key) ?? 0) + 1);
    }

    const seenLines = new Set<string>();

    for (const q of log.qsos) {
      const theirIdentity = identifyCall(q.theirCall);
      const candidates = candidatesFor(index, q, log.callKey);
      const best = pickBest(candidates, config.timeToleranceMin);

      const check: QsoCheck = {
        id: `q${checkSeq++}`,
        logCall: log.call,
        qsoIndex: q.index,
        line: q.line,
        timeUtc: `${q.date} ${q.time.slice(0, 2)}:${q.time.slice(2, 4)}Z`,
        band: q.band ?? `${q.freqKhz} kHz`,
        mode: q.mode ?? q.rawMode,
        myCall: q.myCall,
        theirCall: q.theirCall,
        myZone: q.myExchangeZone,
        theirZone: q.theirExchangeZone,
        verdict: 'VALID',
        points: 0,
        reason: '',
        counterpart: counterOf(best),
        pair: {
          myCountry: myIdentity.countryName,
          myContinent: myIdentity.continent,
          theirCountry: theirIdentity.countryName,
          theirContinent: theirIdentity.continent,
        },
      };

      const record = (verdict: Verdict, reason: string, extra?: Partial<QsoCheck>): void => {
        check.verdict = verdict;
        check.reason = reason;
        if (extra) Object.assign(check, extra);
        station.checks.push(check);
        station.problemCounts[verdict] = (station.problemCounts[verdict] ?? 0) + 1;
      };

      // 1) 本日志内重复
      const intraKey = `${q.theirCall}|${q.band ?? q.freqKhz}|${q.mode}|${q.date}`;
      if (seenLines.has(intraKey)) {
        record('DUPE', `与本节日志中更早的一条重复：对方 ${q.theirCall}，${q.band ?? q.freqKhz} ${q.mode}，${q.date}`);
        continue;
      }
      seenLines.add(intraKey);

      // 2) 是否落在比赛时间与休息时段
      if (q.utcMinutes < contestStart) {
        record('OUT_OF_WINDOW', `记录时间 ${check.timeUtc} 早于比赛开始 ${config.startUtc}`);
        continue;
      }
      // 结束时刻属于比赛结束的那一分钟，之后才算超出
      if (q.utcMinutes >= contestEnd) {
        record('OUT_OF_WINDOW', `记录时间 ${check.timeUtc} 已达到或超过比赛结束 ${config.endUtc}`);
        continue;
      }
      if (inRest(q.utcMinutes)) {
        record('REST_PERIOD', `记录时间 ${check.timeUtc} 落在规定的休息时段内，按规则不计分`);
        continue;
      }

      // 3) 频段与模式是否在允许范围
      if (!q.band || !config.allowedBands.includes(q.band)) {
        record('BAND_NOT_ALLOWED', `频段 ${q.band ?? `${q.freqKhz} kHz`} 不在允许的 ${config.allowedBands.map((b) => `${b}m`).join('/')} 内`);
        continue;
      }
      if (!q.mode || !config.allowedModes.includes(q.mode)) {
        record('MODE_NOT_ALLOWED', `模式 ${q.mode ?? q.rawMode} 不在允许的 ${config.allowedModes.join('/')} 内`);
        continue;
      }

      // 4) 交换字段与报名分区
      if (q.myZone === null || q.theirZone === null) {
        record('EXCHANGE_INVALID', `交换字段无法解析为分区号：本方“${q.myExchangeZone}”，对方“${q.theirExchangeZone}”`);
        continue;
      }
      if (registration && q.myZone !== registration.zone) {
        record('EXCHANGE_MISMATCH', `本方记录的交换分区 ${q.myZone} 与报名登记的 ${registration.zone} 不一致`);
        continue;
      }

      // 5) 发射机限制
      if (station.category === 'SINGLE-OP') {
        const minuteBands = bandsPerMinute.get(q.utcMinutes);
        if (minuteBands && minuteBands.size > 1) {
          record(
            'TRANSMITTER_CONFLICT',
            `单人单机组电台在同一分钟（${check.timeUtc.slice(-6)}）同时出现在 ${[...minuteBands].map((b) => (typeof b === 'string' ? b : `${b}m`)).join('、')} 上`,
          );
          continue;
        }
      } else {
        const key = `${q.utcMinutes}|${q.band ?? q.freqKhz}`;
        if ((qsosPerMinuteBand.get(key) ?? 0) > 1) {
          const minuteBands = bandsPerMinute.get(q.utcMinutes);
          const sameBandGroups = minuteBands ? [...minuteBands] : [];
          record(
            'TRANSMITTER_CONFLICT',
            `多人多机组在同一频段 ${q.band}m 的同一分钟（${check.timeUtc.slice(-6)}）记录了多条通联，超过一部发射机（该时刻频段：${sameBandGroups.map((b) => (typeof b === 'string' ? b : `${b}m`)).join('、')}）`,
          );
          continue;
        }
      }

      // 6) 对方是否交了日志
      if (!hasLogFor(q.theirCall) && !hasLogFor(q.theirCall.split('/')[0] ?? '')) {
        const typo = findTypo(index, q, log.callKey, config.timeToleranceMin);
        if (typo) {
          record(
            'CALL_MISMATCH',
            `没有收到 ${q.theirCall} 的日志，但 ${typo.call} 的日志里有与 ${q.myCall} 同一时刻的通联，疑似把 ${typo.call} 抄成了 ${q.theirCall}`,
            {
              suggestion: `把呼号改为 ${typo.call}，对方日志第 ${typo.candidate.record.line} 行`,
              counterpart: counterOf(typo.candidate),
            },
          );
          continue;
        }
        record('NO_LOG', `对方 ${q.theirCall} 没有提交日志`);
        continue;
      }
      // 7) 在对方日志里找对应记录
      if (!best) {
        const typo = findTypo(index, q, log.callKey, config.timeToleranceMin);
        if (typo) {
          record(
            'CALL_MISMATCH',
            `对方日志里没有 ${q.theirCall}，但 ${typo.call} 的日志有与 ${q.myCall} 同一时刻的通联，疑似抄错呼号`,
            {
              suggestion: `改为 ${typo.call}`,
              counterpart: counterOf(typo.candidate),
            },
          );
          continue;
        }
        const counterpartTypo = findCounterpartTypo(index, q, log.callKey, config.timeToleranceMin);
        if (counterpartTypo) {
          record(
            'COUNTERPART_TYPO',
            `对方日志中有 ${q.date} ${q.time} 前后、${q.band}m ${q.mode} 的一条，但对方把本方的呼号记成了 ${counterpartTypo.record.theirCall}`,
            {
              suggestion: `在对方日志中被写成 ${counterpartTypo.record.theirCall}（第 ${counterpartTypo.record.line} 行），应通知对方更正`,
              counterpart: counterOf(counterpartTypo),
            },
          );
          continue;
        }
        record('NOT_IN_LOG', `对方 ${q.theirCall} 已交日志，但其中没有与 ${q.myCall} 这一条对应的记录（${q.date} ${q.time} 前后、${q.band}m ${q.mode}）`);
        continue;
      }

      check.counterpart = counterOf(best);

      if (best.bandEq && best.modeEq && best.timeDelta > config.timeToleranceMin) {
        record(
          'TIME_MISMATCH',
          `双方都记了这一条，但时间相差 ${formatSignedMinutes(best.record.utcMinutes - q.utcMinutes)}，超过容差 ${config.timeToleranceMin} 分钟`,
        );
        continue;
      }
      if (best.timeDelta <= config.timeToleranceMin && !best.bandEq && best.modeEq) {
        record('BAND_MISMATCH', `对方记在 ${best.record.band ?? `${best.record.freqKhz} kHz`}，本方记在 ${q.band}m`);
        continue;
      }
      if (best.timeDelta <= config.timeToleranceMin && best.bandEq && !best.modeEq) {
        record('MODE_MISMATCH', `对方记为 ${best.record.mode}，本方记为 ${q.mode}`);
        continue;
      }
      if (best.timeDelta <= config.timeToleranceMin && !best.bandEq && !best.modeEq) {
        record(
          'BAND_MISMATCH',
          `对方记为 ${best.record.band ?? `${best.record.freqKhz} kHz`} ${best.record.mode}，本方记为 ${q.band}m ${q.mode}`,
        );
        continue;
      }

      // 8) 交换分区核对（双方记录同一对通联）
      if (q.theirZone !== best.record.myZone) {
        record(
          'ZONE_MISMATCH',
          `本方记录对方分区为 ${q.theirExchangeZone}，对方日志中自己的分区为 ${best.record.myExchangeZone}`,
        );
        continue;
      }
      if (registration && best.record.theirZone !== registration.zone) {
        record(
          'ZONE_MISMATCH',
          `对方日志记录本方的分区为 ${best.record.theirExchangeZone}，与报名登记的 ${registration.zone} 不一致`,
        );
        continue;
      }

      // 9) 计分
      if (myIdentity.countryCode === 'UNK') {
        record('UNKNOWN_PREFIX', `本方呼号 ${log.call} 的前缀不在前缀分配表中，无法判定国家与洲`);
        continue;
      }
      if (theirIdentity.countryCode === 'UNK') {
        record('UNKNOWN_PREFIX', `对方呼号 ${q.theirCall} 的前缀不在前缀分配表中，无法判定国家与洲`);
        continue;
      }
      let points: number;
      if (myIdentity.countryCode === theirIdentity.countryCode) points = config.points.sameCountry;
      else if (myIdentity.continent === theirIdentity.continent) points = config.points.sameContinent;
      else points = config.points.otherContinent;

      check.points = points;
      record(
        'VALID',
        `对方日志第 ${best.record.line} 行有对应记录（时间差 ${best.timeDelta} 分钟）；${myIdentity.countryName} → ${theirIdentity.countryName}${myIdentity.continent === theirIdentity.continent ? '（同洲）' : '（跨洲）'}，${points} 分`,
      );
      station.totalPoints += points;
      station.validCount += 1;
      if (!station.countriesWorked.includes(theirIdentity.countryName)) {
        station.countriesWorked.push(theirIdentity.countryName);
      }
      if (!station.continentsWorked.includes(theirIdentity.continent)) {
        station.continentsWorked.push(theirIdentity.continent);
      }
    }
  }

  // ---- 反向核对：对方日志里有、本方日志没记 ----
  for (const log of activeLogs) {
    const station = stations.get(log.callKey)!;
    const ownKeys = new Set(
      log.qsos.map((q) => `${q.utcMinutes}|${q.band ?? q.freqKhz}|${q.mode}|${q.theirCall}`),
    );
    for (const other of activeLogs) {
      if (other.callKey === log.callKey) continue;
      for (const q of other.qsos) {
        if (q.theirCall !== log.call && q.theirCall !== log.callKey) continue;
        if (q.band === null || q.mode === null) continue;
        const key = `${q.utcMinutes}|${q.band}|${q.mode}|${other.callKey}`;
        const alt = `${q.utcMinutes}|${q.band}|${q.mode}|${other.call}`;
        if (!ownKeys.has(key) && !ownKeys.has(alt)) station.missingInOwnLog += 1;
      }
    }
    station.qsoCount = log.qsos.length;
    station.duplicateCount = station.problemCounts.DUPE ?? 0;
  }

  // ---- 未登记电台 ----
  const unregisteredStations: string[] = [];
  for (const log of activeLogs) {
    if (registrations.has(log.callKey)) continue;
    unregisteredStations.push(log.call);
    stations.get(log.callKey)!.notes.push('该呼号未出现在报名名单中，无法核对其报名分区；其通联仍按日志中的分区计分，排名表中单独标出');
  }

  const stationList = [...stations.values()].map((s) => ({
    ...s,
    countriesWorked: [...s.countriesWorked].sort((a, b) => a.localeCompare(b, 'zh-Hans-CN')),
    continentsWorked: [...s.continentsWorked].sort(),
  }));

  // ---- 排名 ----
  const standings: Record<'SINGLE-OP' | 'MULTI-OP', StandingRow[]> = { 'SINGLE-OP': [], 'MULTI-OP': [] };
  for (const category of ['SINGLE-OP', 'MULTI-OP'] as const) {
    const list = stationList
      .filter((s) => s.category === category)
      .sort((a, b) => b.totalPoints - a.totalPoints || b.validCount - a.validCount || a.call.localeCompare(b.call));
    let rank = 0;
    let previous = Number.NaN;
    list.forEach((s, i) => {
      if (s.totalPoints !== previous) rank = i + 1;
      previous = s.totalPoints;
      standings[category].push({
        rank,
        call: s.call,
        registered: s.registered,
        countryCode: s.countryCode,
        countryName: s.countryName,
        continent: s.continent,
        zone: s.zone,
        category: s.category,
        points: s.totalPoints,
        validQso: s.validCount,
        countriesWorked: s.countriesWorked.length,
        errorCount: PENALTY_VERDICTS.reduce((sum, v) => sum + (s.problemCounts[v] ?? 0), 0),
      });
    });
  }

  // ---- 汇总 ----
  const verdictCounts = emptyVerdictCounts();
  let totalQso = 0;
  let validQso = 0;
  for (const s of stationList) {
    for (const c of s.checks) {
      verdictCounts[c.verdict] += 1;
      totalQso += 1;
      if (c.verdict === 'VALID') validQso += 1;
    }
  }

  return {
    generatedAt: (options.now ?? new Date()).toISOString(),
    config,
    summary: {
      submittedLogs: dataset.logs.length,
      parsedLogs: activeLogs.length,
      totalQso,
      validQso,
      scoredQso: validQso,
      totalPoints: stationList.reduce((sum, s) => sum + s.totalPoints, 0),
      verdictCounts,
      unregisteredStations,
      duplicateSubmissions,
    },
    stations: stationList,
    standings,
    logReports,
    durationMs: Date.now() - startedAt,
  };
}
