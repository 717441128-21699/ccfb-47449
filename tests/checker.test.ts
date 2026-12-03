import { describe, expect, it } from 'vitest';
import { runCheck } from '../src/lib/checker';
import type { ContestConfig, Dataset, Registration } from '../src/lib/types';

const CONFIG: ContestConfig = {
  id: 'TEST',
  name: '测试赛',
  startUtc: '2026-03-07T00:00:00Z',
  endUtc: '2026-03-07T12:00:00Z',
  allowedBands: ['20', '15'],
  allowedModes: ['CW', 'SSB'],
  timeToleranceMin: 5,
  restWindows: [],
  points: { sameCountry: 1, sameContinent: 2, otherContinent: 3 },
};

const REGS: Registration[] = [
  { call: 'BY1AA', zone: 24, category: 'SINGLE-OP' },
  { call: 'JA1BB', zone: 25, category: 'SINGLE-OP' },
  { call: 'DL1CC', zone: 14, category: 'SINGLE-OP' },
];

function qso(opts: {
  freq: number;
  mode: string;
  time: string;
  my: string;
  myZone: string | number;
  their: string;
  theirZone: string | number;
  date?: string;
  line?: number;
}): string {
  return `QSO: ${opts.freq} ${opts.mode} ${opts.date ?? '20260307'} ${opts.time} ${opts.my.padEnd(13)} 599 ${String(opts.myZone).padStart(2)} ${opts.their.padEnd(13)} 599 ${String(opts.theirZone).padStart(2)}`;
}

function log(call: string, lines: string[], category = 'SINGLE-OP'): { fileName: string; text: string } {
  return {
    fileName: `${call}.cbr`,
    text: [
      'START-OF-LOG: 3.0',
      `CONTEST: ${CONFIG.id}`,
      `CALLSIGN: ${call}`,
      `CATEGORY-OPERATOR: ${category}`,
      ...lines,
      'END-OF-LOG:',
    ].join('\n'),
  };
}

function dataset(logs: Dataset['logs'], registrations: Registration[] = REGS): Dataset {
  return { contest: CONFIG, registrations, logs };
}

function find(result: ReturnType<typeof runCheck>, call: string) {
  return result.stations.find((s) => s.call === call)!;
}

describe('逐条核对', () => {
  it('双方都有同一条 → 有效并按同洲计分', () => {
    const result = runCheck(
      dataset([
        log('BY1AA', [qso({ freq: 14050, mode: 'CW', time: '0105', my: 'BY1AA', myZone: 24, their: 'JA1BB', theirZone: 25 })]),
        log('JA1BB', [qso({ freq: 14050, mode: 'CW', time: '0105', my: 'JA1BB', myZone: 25, their: 'BY1AA', theirZone: 24 })]),
      ]),
      { now: new Date('2026-03-07T12:00:00Z') },
    );
    const check = find(result, 'BY1AA').checks[0]!;
    expect(check.verdict).toBe('VALID');
    expect(check.points).toBe(2);
    expect(check.counterpart?.line).toBe(5);
  });

  it('跨洲 3 分、同国 1 分', () => {
    const result = runCheck(
      dataset([
        log('BY1AA', [
          qso({ freq: 14050, mode: 'CW', time: '0200', my: 'BY1AA', myZone: 24, their: 'DL1CC', theirZone: 14 }),
          qso({ freq: 21050, mode: 'SSB', time: '0300', my: 'BY1AA', myZone: 24, their: 'BY9AA', theirZone: 24 }),
        ]),
        log('DL1CC', [qso({ freq: 14050, mode: 'CW', time: '0200', my: 'DL1CC', myZone: 14, their: 'BY1AA', theirZone: 24 })]),
        log('BY9AA', [qso({ freq: 21050, mode: 'SSB', time: '0300', my: 'BY9AA', myZone: 24, their: 'BY1AA', theirZone: 24 })]),
      ], [...REGS, { call: 'BY9AA', zone: 24, category: 'SINGLE-OP' }]),
      { now: new Date('2026-03-07T12:00:00Z') },
    );
    const station = find(result, 'BY1AA');
    expect(station.checks[0]!.points).toBe(3);
    expect(station.checks[1]!.points).toBe(1);
    expect(station.totalPoints).toBe(4);
  });

  it('对方呼号抄错一个字母 → CALL_MISMATCH 并给出修正建议', () => {
    const result = runCheck(
      dataset([
        log('BY1AA', [qso({ freq: 14050, mode: 'CW', time: '0105', my: 'BY1AA', myZone: 24, their: 'JA1BC', theirZone: 25 })]),
        log('JA1BB', [qso({ freq: 14050, mode: 'CW', time: '0105', my: 'JA1BB', myZone: 25, their: 'BY1AA', theirZone: 24 })]),
      ]),
      { now: new Date('2026-03-07T12:00:00Z') },
    );
    const check = find(result, 'BY1AA').checks[0]!;
    expect(check.verdict).toBe('CALL_MISMATCH');
    expect(check.suggestion).toContain('JA1BB');
    expect(check.points).toBe(0);
  });

  it('时钟偏差超过容差 → TIME_MISMATCH', () => {
    const result = runCheck(
      dataset([
        log('BY1AA', [qso({ freq: 14050, mode: 'CW', time: '0105', my: 'BY1AA', myZone: 24, their: 'JA1BB', theirZone: 25 })]),
        log('JA1BB', [qso({ freq: 14050, mode: 'CW', time: '0113', my: 'JA1BB', myZone: 25, their: 'BY1AA', theirZone: 24 })]),
      ]),
      { now: new Date('2026-03-07T12:00:00Z') },
    );
    const check = find(result, 'BY1AA').checks[0]!;
    expect(check.verdict).toBe('TIME_MISMATCH');
    expect(check.reason).toContain('8 分钟');
  });

  it('频段记错 → BAND_MISMATCH', () => {
    const result = runCheck(
      dataset([
        log('BY1AA', [qso({ freq: 21050, mode: 'CW', time: '0105', my: 'BY1AA', myZone: 24, their: 'JA1BB', theirZone: 25 })]),
        log('JA1BB', [qso({ freq: 14050, mode: 'CW', time: '0105', my: 'JA1BB', myZone: 25, their: 'BY1AA', theirZone: 24 })]),
      ]),
      { now: new Date('2026-03-07T12:00:00Z') },
    );
    expect(find(result, 'BY1AA').checks[0]!.verdict).toBe('BAND_MISMATCH');
  });

  it('对方交了日志但没有这条 → NOT_IN_LOG；对方没交 → NO_LOG', () => {
    const result = runCheck(
      dataset([
        log('BY1AA', [
          qso({ freq: 14050, mode: 'CW', time: '0105', my: 'BY1AA', myZone: 24, their: 'JA1BB', theirZone: 25 }),
          qso({ freq: 21050, mode: 'CW', time: '0500', my: 'BY1AA', myZone: 24, their: 'K1ABC', theirZone: 5 }),
        ]),
        log('JA1BB', [qso({ freq: 21050, mode: 'CW', time: '0600', my: 'JA1BB', myZone: 25, their: 'BY1AA', theirZone: 24 })]),
      ]),
      { now: new Date('2026-03-07T12:00:00Z') },
    );
    const checks = find(result, 'BY1AA').checks;
    expect(checks[0]!.verdict).toBe('NOT_IN_LOG');
    expect(checks[1]!.verdict).toBe('NO_LOG');
  });

  it('交换分区与报名登记不符 → EXCHANGE_MISMATCH', () => {
    const result = runCheck(
      dataset([
        log('BY1AA', [qso({ freq: 14050, mode: 'CW', time: '0105', my: 'BY1AA', myZone: 23, their: 'JA1BB', theirZone: 25 })]),
        log('JA1BB', [qso({ freq: 14050, mode: 'CW', time: '0105', my: 'JA1BB', myZone: 25, their: 'BY1AA', theirZone: 23 })]),
      ]),
      { now: new Date('2026-03-07T12:00:00Z') },
    );
    expect(find(result, 'BY1AA').checks[0]!.verdict).toBe('EXCHANGE_MISMATCH');
  });

  it('对方日志里记的本方分区错误 → ZONE_MISMATCH', () => {
    const result = runCheck(
      dataset([
        log('BY1AA', [qso({ freq: 14050, mode: 'CW', time: '0105', my: 'BY1AA', myZone: 24, their: 'JA1BB', theirZone: 25 })]),
        log('JA1BB', [qso({ freq: 14050, mode: 'CW', time: '0105', my: 'JA1BB', myZone: 25, their: 'BY1AA', theirZone: 26 })]),
      ]),
      { now: new Date('2026-03-07T12:00:00Z') },
    );
    expect(find(result, 'BY1AA').checks[0]!.verdict).toBe('ZONE_MISMATCH');
  });

  it('未登记电台仍按日志分区计分，但被标记出来', () => {
    const result = runCheck(
      dataset([
        log('BY1AA', [qso({ freq: 14050, mode: 'CW', time: '0105', my: 'BY1AA', myZone: 24, their: 'JA1ZZ', theirZone: 25 })]),
        log('JA1ZZ', [qso({ freq: 14050, mode: 'CW', time: '0105', my: 'JA1ZZ', myZone: 25, their: 'BY1AA', theirZone: 24 })]),
      ]),
      { now: new Date('2026-03-07T12:00:00Z') },
    );
    expect(result.summary.unregisteredStations).toContain('JA1ZZ');
    const station = find(result, 'BY1AA');
    expect(station.checks[0]!.verdict).toBe('VALID');
    expect(station.checks[0]!.points).toBe(2);
    expect(find(result, 'JA1ZZ').registered).toBe(false);
  });

  it('休息时段内的通联不计分', () => {
    const config = { ...CONFIG, restWindows: [{ from: '2026-03-07T02:00', to: '2026-03-07T03:00' }] };
    const result = runCheck(
      { contest: config, registrations: REGS, logs: [
        log('BY1AA', [qso({ freq: 14050, mode: 'CW', time: '0230', my: 'BY1AA', myZone: 24, their: 'JA1BB', theirZone: 25 })]),
        log('JA1BB', [qso({ freq: 14050, mode: 'CW', time: '0230', my: 'JA1BB', myZone: 25, their: 'BY1AA', theirZone: 24 })]),
      ] },
      { now: new Date('2026-03-07T12:00:00Z') },
    );
    expect(find(result, 'BY1AA').checks[0]!.verdict).toBe('REST_PERIOD');
  });

  it('不在允许范围的频段或模式不计分', () => {
    const result = runCheck(
      dataset([
        log('BY1AA', [
          qso({ freq: 10120, mode: 'CW', time: '0105', my: 'BY1AA', myZone: 24, their: 'JA1BB', theirZone: 25 }),
          qso({ freq: 14050, mode: 'RTTY', time: '0205', my: 'BY1AA', myZone: 24, their: 'JA1BB', theirZone: 25 }),
        ]),
        log('JA1BB', [
          qso({ freq: 10120, mode: 'CW', time: '0105', my: 'JA1BB', myZone: 25, their: 'BY1AA', theirZone: 24 }),
          qso({ freq: 14050, mode: 'RTTY', time: '0205', my: 'JA1BB', myZone: 25, their: 'BY1AA', theirZone: 24 }),
        ]),
      ]),
      { now: new Date('2026-03-07T12:00:00Z') },
    );
    const checks = find(result, 'BY1AA').checks;
    expect(checks[0]!.verdict).toBe('BAND_NOT_ALLOWED');
    expect(checks[1]!.verdict).toBe('MODE_NOT_ALLOWED');
  });

  it('单人单机同一分钟出现在两个频段 → TRANSMITTER_CONFLICT', () => {
    const result = runCheck(
      dataset([
        log('BY1AA', [
          qso({ freq: 14050, mode: 'CW', time: '0105', my: 'BY1AA', myZone: 24, their: 'JA1BB', theirZone: 25 }),
          qso({ freq: 21050, mode: 'CW', time: '0105', my: 'BY1AA', myZone: 24, their: 'DL1CC', theirZone: 14 }),
        ]),
        log('JA1BB', [qso({ freq: 14050, mode: 'CW', time: '0105', my: 'JA1BB', myZone: 25, their: 'BY1AA', theirZone: 24 })]),
        log('DL1CC', [qso({ freq: 21050, mode: 'CW', time: '0105', my: 'DL1CC', myZone: 14, their: 'BY1AA', theirZone: 24 })]),
      ]),
      { now: new Date('2026-03-07T12:00:00Z') },
    );
    const checks = find(result, 'BY1AA').checks;
    expect(checks.every((c) => c.verdict === 'TRANSMITTER_CONFLICT')).toBe(true);
  });

  it('多人多机同一频段同一分钟两条 → TRANSMITTER_CONFLICT', () => {
    const result = runCheck(
      dataset([
        log('BY1AA', [
          qso({ freq: 14050, mode: 'CW', time: '0105', my: 'BY1AA', myZone: 24, their: 'JA1BB', theirZone: 25 }),
          qso({ freq: 14060, mode: 'CW', time: '0105', my: 'BY1AA', myZone: 24, their: 'DL1CC', theirZone: 14 }),
        ], 'MULTI-OP'),
        log('JA1BB', [qso({ freq: 14050, mode: 'CW', time: '0105', my: 'JA1BB', myZone: 25, their: 'BY1AA', theirZone: 24 })]),
        log('DL1CC', [qso({ freq: 14060, mode: 'CW', time: '0105', my: 'DL1CC', myZone: 14, their: 'BY1AA', theirZone: 24 })]),
      ], REGS.map((r) => (r.call === 'BY1AA' ? { ...r, category: 'MULTI-OP' as const } : r))),
      { now: new Date('2026-03-07T12:00:00Z') },
    );
    expect(find(result, 'BY1AA').checks.every((c) => c.verdict === 'TRANSMITTER_CONFLICT')).toBe(true);
  });

  it('比赛时间之外 → OUT_OF_WINDOW', () => {
    const result = runCheck(
      dataset([
        log('BY1AA', [qso({ freq: 14050, mode: 'CW', time: '1300', my: 'BY1AA', myZone: 24, their: 'JA1BB', theirZone: 25 })]),
      ]),
      { now: new Date('2026-03-07T12:00:00Z') },
    );
    expect(find(result, 'BY1AA').checks[0]!.verdict).toBe('OUT_OF_WINDOW');
  });

  it('比赛结束那一刻的通联属于结束之外，结束前一分钟仍有效', () => {
    const result = runCheck(
      dataset([
        log('BY1AA', [
          qso({ freq: 14050, mode: 'CW', time: '1159', my: 'BY1AA', myZone: 24, their: 'JA1BB', theirZone: 25 }),
          qso({ freq: 21050, mode: 'CW', time: '1200', my: 'BY1AA', myZone: 24, their: 'JA1BB', theirZone: 25 }),
        ]),
        log('JA1BB', [
          qso({ freq: 14050, mode: 'CW', time: '1159', my: 'JA1BB', myZone: 25, their: 'BY1AA', theirZone: 24 }),
          qso({ freq: 21050, mode: 'CW', time: '1200', my: 'JA1BB', myZone: 25, their: 'BY1AA', theirZone: 24 }),
        ]),
      ]),
      { now: new Date('2026-03-07T12:00:00Z') },
    );
    const checks = find(result, 'BY1AA').checks;
    expect(checks[0]!.verdict).toBe('VALID');
    expect(checks[1]!.verdict).toBe('OUT_OF_WINDOW');
  });

  it('休息时段的最后一分钟已可重新操作', () => {
    const config = { ...CONFIG, restWindows: [{ from: '2026-03-07T02:00', to: '2026-03-07T03:00' }] };
    const result = runCheck(
      { contest: config, registrations: REGS, logs: [
        log('BY1AA', [qso({ freq: 14050, mode: 'CW', time: '0300', my: 'BY1AA', myZone: 24, their: 'JA1BB', theirZone: 25 })]),
        log('JA1BB', [qso({ freq: 14050, mode: 'CW', time: '0300', my: 'JA1BB', myZone: 25, their: 'BY1AA', theirZone: 24 })]),
      ] },
      { now: new Date('2026-03-07T12:00:00Z') },
    );
    expect(find(result, 'BY1AA').checks[0]!.verdict).toBe('VALID');
  });

  it('重复记录 → DUPE，只算一次', () => {
    const line = qso({ freq: 14050, mode: 'CW', time: '0105', my: 'BY1AA', myZone: 24, their: 'JA1BB', theirZone: 25 });
    const result = runCheck(
      dataset([
        log('BY1AA', [line, line]),
        log('JA1BB', [qso({ freq: 14050, mode: 'CW', time: '0105', my: 'JA1BB', myZone: 25, their: 'BY1AA', theirZone: 24 })]),
      ]),
      { now: new Date('2026-03-07T12:00:00Z') },
    );
    const station = find(result, 'BY1AA');
    expect(station.validCount).toBe(1);
    expect(station.problemCounts.DUPE).toBe(1);
  });

  it('带斜杠的移动电台按后缀所在地判定国家和洲', () => {
    const result = runCheck(
      dataset([
        log('BY1AA', [qso({ freq: 14050, mode: 'CW', time: '0105', my: 'BY1AA', myZone: 24, their: 'JA1BB/DL', theirZone: 25 })]),
        log('JA1BB', [qso({ freq: 14050, mode: 'CW', time: '0105', my: 'JA1BB', myZone: 25, their: 'BY1AA', theirZone: 24 })]),
      ]),
      { now: new Date('2026-03-07T12:00:00Z') },
    );
    // JA1BB/DL 被判定为德国，与日本 BY1AA 跨洲，3 分
    const check = find(result, 'BY1AA').checks[0]!;
    expect(check.verdict).toBe('VALID');
    expect(check.points).toBe(3);
  });

  it('同一呼号重复提交只采用 QSO 较多的一份', () => {
    const result = runCheck(
      dataset([
        log('BY1AA', [qso({ freq: 14050, mode: 'CW', time: '0105', my: 'BY1AA', myZone: 24, their: 'JA1BB', theirZone: 25 })]),
        log('JA1BB', [qso({ freq: 14050, mode: 'CW', time: '0105', my: 'JA1BB', myZone: 25, their: 'BY1AA', theirZone: 24 })]),
        { fileName: 'BY1AA-resubmit.cbr', text: log('BY1AA', []).text },
      ]),
      { now: new Date('2026-03-07T12:00:00Z') },
    );
    expect(result.summary.duplicateSubmissions).toHaveLength(1);
    expect(result.summary.parsedLogs).toBe(2);
  });
});
