// 生成一份完整的比赛示例数据：几百份 Cabrillo 日志、报名名单和比赛规则。
// 用固定种子，每次运行结果一致。
//   node scripts/generate-logs.mjs
// 输出：
//   public/sample/dataset.json      —— 网页「载入示例比赛」按钮读取
//   sample-logs/*.cbr               —— 可以手工导入的独立日志文件
//   sample-logs/registrations.csv   —— 报名名单

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const CONTEST = {
  id: 'SPRING-SPRINT-2026',
  name: '2026 春季通联赛（示例）',
  startUtc: '2026-03-07T00:00:00Z',
  endUtc: '2026-03-08T00:00:00Z',
  allowedBands: ['160', '80', '40', '20', '15', '10'],
  allowedModes: ['CW', 'SSB', 'RTTY'],
  timeToleranceMin: 5,
  restWindows: [
    { from: '2026-03-07T10:00', to: '2026-03-07T12:00', label: '指定休息时段（10:00–12:00Z）' },
  ],
  points: { sameCountry: 1, sameContinent: 2, otherContinent: 3 },
};

const CONTEST_START_MS = Date.parse(CONTEST.startUtc);
const CONTEST_END_MS = Date.parse(CONTEST.endUtc);
const DAY_MINUTES = (CONTEST_END_MS - CONTEST_START_MS) / 60000; // 1440

const BAND_FREQ = {
  160: [1820, 1910],
  80: [3520, 3890],
  40: [7015, 7150],
  30: [10115, 10140],
  20: [14020, 14260],
  17: [18075, 18160],
  15: [21020, 21280],
  10: [28020, 28600],
};

const BAND_WEIGHT = { 160: 6, 80: 14, 40: 22, 20: 30, 15: 16, 10: 12 };

// 比赛规定的休息时段（分钟，从比赛开始算起）
const REST_START = 600;
const REST_END = 720;
const REST_MID = 690;

// ---------------------------------------------------------------- 随机数

function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const rng = mulberry32(20260307);
const rand = () => rng();
const randInt = (lo, hi) => lo + Math.floor(rng() * (hi - lo + 1));
const pick = (arr) => arr[Math.floor(rng() * arr.length)];
const chance = (p) => rng() < p;

function pickWeighted(entries) {
  let total = 0;
  for (const [, w] of entries) total += w;
  let r = rng() * total;
  for (const [value, w] of entries) {
    r -= w;
    if (r <= 0) return value;
  }
  return entries[entries.length - 1][0];
}

function seedFrom(...nums) {
  let h = 0x811c9dc5;
  for (const n of nums) {
    h ^= n >>> 0;
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

// ---------------------------------------------------------------- 报名电台

const POOLS = [
  { cc: 'CHN', country: '中国', continent: 'AS', prefixes: ['BY', 'BD', 'BG', 'BH', 'BI', 'BL', 'BN', 'BO', 'BP', 'BQ', 'BS', 'BT'], zones: [23, 24], count: 45 },
  { cc: 'JPN', country: '日本', continent: 'AS', prefixes: ['JA', 'JE', 'JG', 'JH', 'JI', 'JJ', 'JK', 'JL', 'JM', 'JN', 'JO', 'JP', 'JR', 'JS'], zones: [25], count: 32 },
  { cc: 'USA', country: '美国', continent: 'NA', prefixes: ['K', 'W', 'N'], zones: [3, 4, 5], count: 30 },
  { cc: 'RUS', country: '俄罗斯', continent: 'EU', prefixes: ['UA1', 'UA3', 'UA4', 'UA9', 'RA0'], zones: [15, 16, 17, 19], count: 24 },
  { cc: 'DEU', country: '德国', continent: 'EU', prefixes: ['DL', 'DB', 'DC', 'DD', 'DF', 'DG', 'DH', 'DJ', 'DK', 'DM', 'DO'], zones: [14], count: 16 },
  { cc: 'BRA', country: '巴西', continent: 'SA', prefixes: ['PY', 'PP', 'PQ', 'PR', 'PS', 'PT', 'PV', 'PW'], zones: [11, 12, 13], count: 12 },
  { cc: 'AUS', country: '澳大利亚', continent: 'OC', prefixes: ['VK'], zones: [29, 30], count: 12 },
  { cc: 'GBR', country: '英格兰', continent: 'EU', prefixes: ['G', 'M'], zones: [14], count: 10 },
  { cc: 'FRA', country: '法国', continent: 'EU', prefixes: ['F', 'TM', 'F8'], zones: [14], count: 10 },
  { cc: 'ITA', country: '意大利', continent: 'EU', prefixes: ['I', 'IK', 'IZ', 'IN'], zones: [15], count: 8 },
  { cc: 'ESP', country: '西班牙', continent: 'EU', prefixes: ['EA', 'EB', 'EC'], zones: [14], count: 7 },
  { cc: 'POL', country: '波兰', continent: 'EU', prefixes: ['SP', 'SQ', 'SO'], zones: [15], count: 7 },
  { cc: 'CZE', country: '捷克', continent: 'EU', prefixes: ['OK', 'OL'], zones: [15], count: 6 },
  { cc: 'SWE', country: '瑞典', continent: 'EU', prefixes: ['SM', 'SA', 'SK'], zones: [14], count: 5 },
  { cc: 'FIN', country: '芬兰', continent: 'EU', prefixes: ['OH', 'OF'], zones: [15], count: 5 },
  { cc: 'NOR', country: '挪威', continent: 'EU', prefixes: ['LA', 'LB'], zones: [14], count: 4 },
  { cc: 'KOR', country: '韩国', continent: 'AS', prefixes: ['HL', 'DS', 'DT'], zones: [25], count: 8 },
  { cc: 'IND', country: '印度', continent: 'AS', prefixes: ['VU', 'AT'], zones: [22, 26], count: 6 },
  { cc: 'ZAF', country: '南非', continent: 'AF', prefixes: ['ZS', 'ZR'], zones: [38], count: 5 },
  { cc: 'ARG', country: '阿根廷', continent: 'SA', prefixes: ['LU', 'LW'], zones: [13], count: 5 },
  { cc: 'MEX', country: '墨西哥', continent: 'NA', prefixes: ['XE', 'XF', 'XG'], zones: [6, 7], count: 4 },
  { cc: 'CAN', country: '加拿大', continent: 'NA', prefixes: ['VE', 'VA'], zones: [3, 4, 5], count: 8 },
  { cc: 'NLD', country: '荷兰', continent: 'EU', prefixes: ['PA', 'PB', 'PD', 'PE'], zones: [14], count: 5 },
  { cc: 'BEL', country: '比利时', continent: 'EU', prefixes: ['ON', 'OO'], zones: [14], count: 4 },
  { cc: 'AUT', country: '奥地利', continent: 'EU', prefixes: ['OE', 'OA'], zones: [15], count: 4 },
  { cc: 'UKR', country: '乌克兰', continent: 'EU', prefixes: ['UR', 'UT', 'US', 'UZ'], zones: [16], count: 5 },
  { cc: 'THA', country: '泰国', continent: 'AS', prefixes: ['HS', 'E2'], zones: [26], count: 3 },
  { cc: 'VNM', country: '越南', continent: 'AS', prefixes: ['XV', '3W'], zones: [26], count: 3 },
  { cc: 'IDN', country: '印度尼西亚', continent: 'AS', prefixes: ['YB', 'YC', 'YD'], zones: [28], count: 3 },
  { cc: 'PHL', country: '菲律宾', continent: 'AS', prefixes: ['DU', 'DV', 'DX'], zones: [27], count: 3 },
  { cc: 'NZL', country: '新西兰', continent: 'OC', prefixes: ['ZL', 'ZM'], zones: [32], count: 3 },
  { cc: 'PRT', country: '葡萄牙', continent: 'EU', prefixes: ['CT', 'CS'], zones: [14], count: 3 },
  { cc: 'IRL', country: '爱尔兰', continent: 'EU', prefixes: ['EI', 'EJ'], zones: [14], count: 3 },
  { cc: 'DNK', country: '丹麦', continent: 'EU', prefixes: ['OZ', 'OU'], zones: [14], count: 2 },
  { cc: 'CHE', country: '瑞士', continent: 'EU', prefixes: ['HB', 'HB9'], zones: [14], count: 2 },
  { cc: 'TUR', country: '土耳其', continent: 'AS', prefixes: ['TA', 'TB', 'TC'], zones: [20], count: 3 },
  { cc: 'ISR', country: '以色列', continent: 'AS', prefixes: ['4X', '4Z'], zones: [20], count: 2 },
  { cc: 'CHL', country: '智利', continent: 'SA', prefixes: ['CE', 'CD'], zones: [12], count: 2 },
  { cc: 'PER', country: '秘鲁', continent: 'SA', prefixes: ['OA', 'OB'], zones: [10], count: 2 },
  { cc: 'COL', country: '哥伦比亚', continent: 'SA', prefixes: ['HK', 'HJ'], zones: [9], count: 2 },
  { cc: 'CUB', country: '古巴', continent: 'NA', prefixes: ['CM', 'CO'], zones: [8], count: 1 },
];

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const usedCalls = new Set();

function makeCall(prefixes) {
  for (let attempt = 0; attempt < 5000; attempt++) {
    const prefix = pick(prefixes);
    const digit = randInt(0, 9);
    const letters = pick(LETTERS) + pick(LETTERS);
    const call = `${prefix}${digit}${letters}`;
    if (!usedCalls.has(call)) {
      usedCalls.add(call);
      return call;
    }
  }
  throw new Error('呼号池耗尽');
}

// 俄罗斯电台的数字要和洲对应，UA9/RA0 属于亚洲部分
const ASIA_RU_PREFIXES = new Set(['UA9', 'RA0']);

const stations = [];
for (const pool of POOLS) {
  for (let i = 0; i < pool.count; i++) {
    const call = makeCall(pool.prefixes);
    const zone = pick(pool.zones);
    const category = chance(0.16) ? 'MULTI-OP' : 'SINGLE-OP';
    const prefixPart = call.match(/^[A-Z]+[0-9]?/)?.[0] ?? call;
    const poolContinent = (pool.cc === 'RUS' && [...ASIA_RU_PREFIXES].some((p) => call.startsWith(p)) ? 'AS' : pool.continent);
    stations.push({
      id: stations.length,
      call,
      cc: pool.cc,
      country: pool.country,
      continent: poolContinent,
      zone,
      category,
      registered: true,
      submits: true,
      prefixPart,
    });
  }
}

// 12 个报名了但没交日志的电台
const noShow = [];
for (let i = 0; i < 12; i++) {
  const s = stations[randInt(0, stations.length - 1)];
  if (!s.submits) continue;
  s.submits = false;
  s.noShow = true;
  noShow.push(s.call);
}

// 8 个没报名却交了日志的电台
const unregistered = [];
for (const pool of [POOLS[0], POOLS[1], POOLS[2], POOLS[3], POOLS[6]]) {
  for (let i = 0; i < 2; i++) {
    const call = makeCall(pool.prefixes);
    const zone = pick(pool.zones);
    const s = {
      id: stations.length,
      call,
      cc: pool.cc,
      country: pool.country,
      continent: pool.continent,
      zone,
      category: 'SINGLE-OP',
      registered: false,
      submits: true,
      prefixPart: call.match(/^[A-Z]+[0-9]?/)?.[0] ?? call,
    };
    stations.push(s);
    unregistered.push(call);
  }
}

const submitters = stations.filter((s) => s.submits);

// ---------------------------------------------------------------- 作息安排

const bandEntries = Object.entries(BAND_WEIGHT);
const nightBands = ['160', '80'];
const dayBands = ['20', '15', '10', '40'];

function bandForMinute(minute) {
  const hour = Math.floor(minute / 60);
  const isNight = hour < 6 || hour >= 19;
  if (isNight) {
    return pickWeighted([
      ['160', 14],
      ['80', 26],
      ['40', 30],
      ['20', 16],
      ['15', 6],
      ['10', 8],
    ]);
  }
  if (hour >= 10 && hour < 14) {
    return pickWeighted([
      ['20', 34],
      ['15', 26],
      ['10', 22],
      ['40', 12],
      ['80', 6],
    ]);
  }
  return pickWeighted(bandEntries);
}

function makeSessions(station) {
  const sessions = [];
  const count = station.category === 'MULTI-OP' ? randInt(3, 6) : randInt(2, 5);
  const concurrent = station.category === 'MULTI-OP' && chance(0.45);
  for (let i = 0; i < count; i++) {
    for (let attempt = 0; attempt < 60; attempt++) {
      const length = randInt(70, 300);
      const start = randInt(0, DAY_MINUTES - length - 1);
      const band = bandForMinute(start + Math.floor(length / 2));
      const clash = sessions.some((s) => {
        if (s.band !== band) return false;
        return start < s.end && s.start < start + length;
      });
      if (clash) continue;
      if (station.category === 'SINGLE-OP') {
        const timeClash = sessions.some((s) => start < s.end && s.start < start + length);
        if (timeClash) continue;
      } else {
        const overlap = sessions.filter((s) => start < s.end && s.start < start + length);
        if (overlap.length >= (concurrent ? 2 : 1)) continue;
      }
      sessions.push({ band, start, end: start + length });
      break;
    }
  }
  // 休息时段内的违规通联由下方 specials 统一生成，正常运行时段不跨越休息时段

  return sessions.sort((a, b) => a.start - b.start);
}

for (const s of submitters) s.sessions = makeSessions(s);

// 每分钟每频段谁在台上
const activity = new Map(); // `${band}|${minute}` -> station[]
const keyOf = (band, minute) => `${band}|${minute}`;
for (const s of submitters) {
  for (const session of s.sessions) {
    for (let m = session.start; m < session.end; m += 1) {
      const k = keyOf(session.band, m);
      const list = activity.get(k);
      if (list) list.push(s);
      else activity.set(k, [s]);
    }
  }
}

// ---------------------------------------------------------------- 生成通联

function modeFor(band, minute) {
  const hour = Math.floor(minute / 60);
  const night = hour < 7 || hour >= 20;
  if (chance(0.06)) return 'RTTY';
  if (band === '160' || band === '80') return chance(0.85) ? 'CW' : 'SSB';
  if (night) return chance(0.62) ? 'CW' : 'SSB';
  return chance(0.55) ? 'SSB' : 'CW';
}

function freqFor(band, rngLocal) {
  const [lo, hi] = BAND_FREQ[band];
  const khz = lo + Math.floor(rngLocal() * (hi - lo));
  return khz;
}

const contacts = [];
const stationContacts = new Map(submitters.map((s) => [s.id, []]));
const minuteBandUse = new Map(); // `${stationId}|${minute}|${band}` 防止自然重复
const workedPair = new Map(); // `${a.id}|${b.id}` -> 同频段同模式同一天已通联过

function pairKey(a, b, band, mode) {
  return `${Math.min(a.id, b.id)}|${Math.max(a.id, b.id)}|${band}|${mode}`;
}

function addContact(a, b, minute, band, mode) {
  if (minuteBandUse.has(`${a.id}|${minute}|${band}`)) return false;
  if (minuteBandUse.has(`${b.id}|${minute}|${band}`)) return false;
  const pk = pairKey(a, b, band, mode);
  if (workedPair.has(pk)) return false;
  workedPair.set(pk, true);
  minuteBandUse.set(`${a.id}|${minute}|${band}`, true);
  minuteBandUse.set(`${b.id}|${minute}|${band}`, true);
  const contact = {
    id: contacts.length,
    a: a.id,
    b: b.id,
    minute,
    band,
    mode,
    date: '2026-03-07',
  };
  contacts.push(contact);
  stationContacts.get(a.id).push(contact);
  stationContacts.get(b.id).push(contact);
  return true;
}

for (const a of submitters) {
  const target = a.category === 'MULTI-OP' ? randInt(120, 190) : randInt(60, 130);
  let made = 0;
  let attempts = 0;
  while (made < target && attempts < target * 40) {
    attempts += 1;
    const session = pick(a.sessions);
    let minute = randInt(session.start, session.end - 1);
    // 正常电台在休息时段停止操作；只有 session.rest 的台还在呼叫
    if (!session.rest && minute >= REST_START && minute < REST_END) {
      minute = minute < REST_MID ? REST_START - 1 : REST_END;
      if (minute < session.start || minute >= session.end) continue;
    }
    const k = keyOf(session.band, minute);
    const others = activity.get(k);
    if (!others || others.length < 2) continue;
    let b;
    for (let tries = 0; tries < 12; tries++) {
      b = pick(others);
      if (b.id !== a.id) break;
    }
    if (!b || b.id === a.id) continue;
    if (minuteBandUse.has(`${b.id}|${minute}|${session.band}`)) continue;
    // 同洲优先，约四成为跨洲
    if (!chance(0.42) && a.continent !== b.continent) {
      for (let tries = 0; tries < 6; tries++) {
        const alt = pick(others);
        if (alt.id !== a.id && alt.continent === a.continent) {
          b = alt;
          break;
        }
      }
    }
    const mode = modeFor(session.band, minute);
    if (addContact(a, b, minute, session.band, mode)) made += 1;
  }
}

// ---------------------------------------------------------------- 违规与异常条目

const specials = [];
let specialSeq = 0;

function addSpecial(a, b, minute, band, mode, opts = {}) {
  const contact = {
    id: 100000 + specialSeq++,
    a: a.id,
    b: b.id ?? a.id,
    minute,
    band,
    mode,
    date: opts.date ?? '2026-03-07',
    special: opts.kind ?? 'special',
    sides: opts.sides ?? 'both',
    skipA: opts.skipA ?? false,
    skipB: opts.skipB ?? false,
  };
  specials.push(contact);
  return contact;
}

const withLog = submitters;
const multiOps = withLog.filter((s) => s.category === 'MULTI-OP');
const singles = withLog.filter((s) => s.category === 'SINGLE-OP');

// 单机在同一分钟出现在两个频段：冲突
for (let i = 0; i < 4; i++) {
  const a = singles[randInt(0, singles.length - 1)];
  const b = singles[randInt(0, singles.length - 1)];
  if (a.id === b.id) continue;
  const minute = randInt(60, 1300);
  addSpecial(a, b, minute, '20', 'CW', { kind: 'conflict-single' });
  const c = singles[randInt(0, singles.length - 1)];
  addSpecial(a, c, minute, '40', 'SSB', { kind: 'conflict-single' });
}

// 多机在同一频段同一分钟两条：冲突
for (let i = 0; i < 3 && multiOps.length > 1; i++) {
  const a = multiOps[randInt(0, multiOps.length - 1)];
  const b = singles[randInt(0, singles.length - 1)];
  const c = singles[randInt(0, singles.length - 1)];
  const minute = randInt(60, 1300);
  addSpecial(a, b, minute, '15', 'CW', { kind: 'conflict-multi' });
  addSpecial(a, c, minute, '15', 'SSB', { kind: 'conflict-multi' });
}

// 休息时段内的通联
for (let i = 0; i < 72; i++) {
  const a = withLog[randInt(0, withLog.length - 1)];
  const b = withLog[randInt(0, withLog.length - 1)];
  if (a.id === b.id) continue;
  const minute = randInt(601, 718);
  addSpecial(a, b, minute, pick(['20', '40', '15']), pick(['CW', 'SSB']), { kind: 'rest' });
}

// 比赛时间之外的记录
for (let i = 0; i < 6; i++) {
  const a = withLog[randInt(0, withLog.length - 1)];
  const b = withLog[randInt(0, withLog.length - 1)];
  if (a.id === b.id) continue;
  addSpecial(a, b, 0, pick(['20', '40']), 'CW', { kind: 'out-of-window', date: '2026-03-06' });
  addSpecial(a, b, 1442 + i, pick(['20', '40']), 'CW', { kind: 'out-of-window', date: '2026-03-08' });
}

// 不允许的频段（30m / 17m）
for (let i = 0; i < 18; i++) {
  const a = withLog[randInt(0, withLog.length - 1)];
  const b = withLog[randInt(0, withLog.length - 1)];
  if (a.id === b.id) continue;
  addSpecial(a, b, randInt(20, 1400), pick(['30', '17']), pick(['CW', 'SSB']), { kind: 'band-not-allowed' });
}

// 不允许的模式（FT8 等数字模式）
for (let i = 0; i < 14; i++) {
  const a = withLog[randInt(0, withLog.length - 1)];
  const b = withLog[randInt(0, withLog.length - 1)];
  if (a.id === b.id) continue;
  addSpecial(a, b, randInt(20, 1400), pick(['20', '40', '15']), 'FT8', { kind: 'mode-not-allowed' });
}

// 前缀表里查不到的呼号
for (let i = 0; i < 5; i++) {
  const a = withLog[randInt(0, withLog.length - 1)];
  const b = withLog[randInt(0, withLog.length - 1)];
  if (a.id === b.id) continue;
  addSpecial(a, b, randInt(20, 1400), pick(['20', '40']), 'CW', { kind: 'unknown-prefix' });
}

// ---------------------------------------------------------------- 每条通联写成两行

const ISSUE_DISTORTIONS = [
  ['callTypo', 0.026],
  ['bandSwap', 0.014],
  ['modeSwap', 0.009],
  ['zoneOff', 0.010],
  ['drop', 0.012],
  ['zoneInvalid', 0.004],
];

const ADJACENT_BAND = {
  160: '80',
  80: '40',
  40: '20',
  20: '15',
  15: '10',
  10: '15',
  30: '40',
  17: '15',
};

function distortionFor(contactId, side) {
  const local = mulberry32(seedFrom(contactId, side, 77));
  let r = local();
  if (contactId >= 100000 || r > 0.09) return null;
  let acc = 0;
  for (const [kind, p] of ISSUE_DISTORTIONS) {
    acc += p;
    if (r < acc) {
      return {
        kind,
        value: kind === 'callTypo' ? Math.floor(local() * 2) : kind === 'zoneOff' ? (local() < 0.5 ? -1 : 1) : 0,
      };
    }
  }
  return null;
}

const OTHER_MODES = { CW: 'SSB', SSB: 'CW', RTTY: 'CW', FT8: 'CW' };

function typoCall(call, variant) {
  if (call.length < 3) return call;
  const idx = variant % 2 === 0 ? call.length - 1 : Math.max(1, call.length - 2);
  const ch = call[idx];
  const replacement = ch === 'A' ? 'B' : 'A';
  return call.slice(0, idx) + replacement + call.slice(idx + 1);
}

// 每个电台的电脑时钟偏差：整份日志统一平移，模拟“电脑时间差了几分钟”
const clockSkew = new Map();
for (const station of submitters) {
  const local = mulberry32(seedFrom(station.id, 4242));
  clockSkew.set(station.id, local() < 0.032 ? 6 + Math.floor(local() * 9) : 0);
}

function lineFor(contact, side) {
  const me = side === 'a' ? stations[contact.a] : stations[contact.b];
  const other = side === 'a' ? stations[contact.b] : stations[contact.a];
  const local = mulberry32(seedFrom(contact.id, side === 'a' ? 1 : 2, 991));

  let date = contact.date;
  let minute = contact.minute;
  let band = contact.band;
  let mode = contact.mode;
  let myZone = String(me.zone);
  let theirZone = String(other.zone);
  let theirCall = other.call;
  let myCall = me.call;
  const distortion = distortionFor(contact.id, side === 'a' ? 1 : 2);
  if (distortion) {
    switch (distortion.kind) {
      case 'callTypo':
        theirCall = typoCall(other.call, distortion.value);
        break;
      case 'bandSwap':
        band = ADJACENT_BAND[band] ?? '20';
        break;
      case 'modeSwap':
        mode = OTHER_MODES[mode] ?? 'CW';
        break;
      case 'zoneOff':
        theirZone = String(Math.min(40, Math.max(1, Number(theirZone) + distortion.value)));
        break;
      case 'zoneInvalid':
        myZone = '599';
        break;
      case 'drop':
        return null;
      default:
        break;
    }
  }

  const skew = clockSkew.get(me.id) ?? 0;
  if (skew) {
    minute += skew;
    if (minute >= 1440) {
      minute -= 1440;
      date = '2026-03-08';
    }
  }

  if (contact.special === 'conflict-single' || contact.special === 'conflict-multi') {
    // 冲突条目不需要真的出现在对方日志里
  }

  const freq = freqFor(band, local);
  const dayOffset = date === '2026-03-08' ? 1440 : date === '2026-03-06' ? -1440 : 0;
  const totalMinute = minute + dayOffset;
  const localDate = new Date(CONTEST_START_MS + totalMinute * 60000);
  const dateStr = localDate.toISOString().slice(0, 10).replace(/-/g, '');
  const hhmm = `${String(localDate.getUTCHours()).padStart(2, '0')}${String(localDate.getUTCMinutes()).padStart(2, '0')}`;
  const rst = mode === 'CW' ? '599' : '59';

  return {
    freq,
    mode,
    date: dateStr,
    time: hhmm,
    myCall,
    myRst: rst,
    myZone,
    theirCall,
    theirRst: rst,
    theirZone,
    sortKey: totalMinute,
  };
}

const linesByStation = new Map(submitters.map((s) => [s.id, []]));

for (const contact of contacts) {
  const la = lineFor(contact, 'a');
  if (la) linesByStation.get(contact.a).push(la);
  const lb = lineFor(contact, 'b');
  if (lb) linesByStation.get(contact.b).push(lb);
}

for (const special of specials) {
  if (special.kind === 'unknown-prefix') {
    const a = stations[special.a];
    const b = stations[special.b];
    const fake = 'XX9ZZZ';
    const minute = special.minute;
    const local = mulberry32(seedFrom(special.id, 5));
    linesByStation.get(a.id).push({
      freq: freqFor(special.band, local),
      mode: special.mode,
      date: '20260307',
      time: `${String(Math.floor(minute / 60)).padStart(2, '0')}${String(minute % 60).padStart(2, '0')}`,
      myCall: a.call,
      myRst: '59',
      myZone: String(a.zone),
      theirCall: fake,
      theirRst: '59',
      theirZone: '24',
      sortKey: minute,
    });
    if (b) {
      linesByStation.get(b.id).push({
        freq: freqFor(special.band, local),
        mode: special.mode,
        date: '20260307',
        time: `${String(Math.floor(minute / 60)).padStart(2, '0')}${String(minute % 60).padStart(2, '0')}`,
        myCall: fake,
        myRst: '59',
        myZone: '24',
        theirCall: b.call,
        theirRst: '59',
        theirZone: String(b.zone),
        sortKey: minute,
      });
    }
    continue;
  }
  if (special.kind === 'mode-not-allowed') {
    // 两边都记成 FT8
    for (const side of ['a', 'b']) {
      const la = lineFor(special, side);
      if (!la) continue;
      la.mode = 'FT8';
      la.freq = freqFor(special.band, mulberry32(seedFrom(special.id, 4)));
      la.myRst = '59';
      linesByStation.get(side === 'a' ? special.a : special.b).push(la);
    }
    continue;
  }
  if (special.kind === 'band-not-allowed') {
    for (const side of ['a', 'b']) {
      const la = lineFor(special, side);
      if (!la) continue;
      la.freq = freqFor(special.band, mulberry32(seedFrom(special.id, 4)));
      linesByStation.get(side === 'a' ? special.a : special.b).push(la);
    }
    continue;
  }
  const la = lineFor(special, 'a');
  if (la && special.sides !== 'b') linesByStation.get(special.a).push(la);
  if (special.b !== special.a) {
    const lb = lineFor(special, 'b');
    if (lb && special.sides !== 'a') linesByStation.get(special.b).push(lb);
  }
}

// 完全重复的一行（同呼号、同频段、同模式、同一天）
for (let i = 0; i < 8; i++) {
  const s = withLog[randInt(0, withLog.length - 1)];
  const list = linesByStation.get(s.id);
  if (!list.length) continue;
  const line = list[randInt(0, list.length - 1)];
  list.push({ ...line });
}

// 5 条只在一边记录的“单边”通联：对方日志有、本方没记
for (let i = 0; i < 5; i++) {
  const contact = contacts[randInt(0, contacts.length - 1)];
  const keepSide = i % 2 === 0 ? 'a' : 'b';
  const linesA = linesByStation.get(contact.a);
  const linesB = linesByStation.get(contact.b);
  const lineA = linesA.find((l) => l.sortKey === contact.minute && l.theirCall === stations[contact.b].call);
  const lineB = linesB.find((l) => l.sortKey === contact.minute && l.theirCall === stations[contact.a].call);
  if (keepSide === 'a' && lineB) {
    const idx = linesB.indexOf(lineB);
    linesB.splice(idx, 1);
  }
  if (keepSide === 'b' && lineA) {
    const idx = linesA.indexOf(lineA);
    linesA.splice(idx, 1);
  }
}

// ---------------------------------------------------------------- 写 Cabrillo

function padScore(n) {
  return String(n);
}

function cabrilloFor(station, lines) {
  const sorted = [...lines].sort((x, y) => x.sortKey - y.sortKey || x.time.localeCompare(y.time));
  const claimed = Math.round(sorted.length * 1.6);
  const out = [];
  out.push('START-OF-LOG: 3.0');
  out.push(`CONTEST: ${CONTEST.id}`);
  out.push(`CALLSIGN: ${station.call}`);
  out.push(`CATEGORY-OPERATOR: ${station.category === 'MULTI-OP' ? 'MULTI-OP' : 'SINGLE-OP'}`);
  out.push(`CATEGORY-TRANSMITTER: ${station.category === 'MULTI-OP' ? 'TWO' : 'ONE'}`);
  out.push('CATEGORY-BAND: ALL');
  out.push('CATEGORY-MODE: MIXED');
  out.push('CATEGORY-POWER: HIGH');
  out.push('CATEGORY-ASSISTED: NON-ASSISTED');
  if (station.registered) out.push(`X-ZONE: ${station.zone}`);
  out.push(`CLAIMED-SCORE: ${padScore(claimed)}`);
  out.push(`CLUB: ${station.registered ? '示例协会成员台' : '个人参赛'}`);
  out.push(`CREATED-BY: generate-logs.mjs`);
  out.push('SOAPBOX: 示例数据，用于核对工具演示');
  for (const l of sorted) {
    out.push(
      `QSO: ${String(l.freq).padStart(5, ' ')} ${l.mode.padEnd(4, ' ')} ${l.date} ${l.time} ${l.myCall.padEnd(13, ' ')} ${l.myRst.padEnd(3, ' ')} ${String(l.myZone).padStart(2, ' ')} ${l.theirCall.padEnd(13, ' ')} ${l.theirRst.padEnd(3, ' ')} ${String(l.theirZone).padStart(2, ' ')}`,
    );
  }
  out.push('END-OF-LOG:');
  return out.join('\n') + '\n';
}

// ---------------------------------------------------------------- 输出

const logsDir = path.join(root, 'sample-logs');
const sampleDir = path.join(root, 'public', 'sample');
fs.rmSync(logsDir, { recursive: true, force: true });
fs.mkdirSync(logsDir, { recursive: true });
fs.mkdirSync(sampleDir, { recursive: true });

const logs = [];
for (const station of submitters) {
  const lines = linesByStation.get(station.id) ?? [];
  const fileName = `${station.call}.cbr`;
  const text = cabrilloFor(station, lines);
  fs.writeFileSync(path.join(logsDir, fileName), text, 'utf8');
  logs.push({ fileName, text });
  station.qsoCount = lines.length;
}

// 两份重复提交（同一呼号交了两次，第二份较少）
for (const idx of [3, 77]) {
  const station = logs[idx] ? submitters[idx] : submitters[0];
  const text = logs[idx].text;
  const trimmed = text.split('\n').slice(0, Math.max(12, Math.floor(text.split('\n').length * 0.6))).join('\n') + '\nEND-OF-LOG:\n';
  const fileName = `${station.call}-resubmit.cbr`;
  fs.writeFileSync(path.join(logsDir, fileName), trimmed, 'utf8');
  logs.push({ fileName, text: trimmed });
}

// 8 个电台报名时把分区填错了（与日志里实际使用的分区不同），用来触发“本方分区与报名不符”
const zoneMisregistered = new Set();
for (let i = 0; i < 8; i++) {
  const s = stations[randInt(0, stations.length - 1)];
  if (s.registered && s.submits) zoneMisregistered.add(s.id);
}

const registrations = stations
  .filter((s) => s.registered)
  .map((s) => ({
    call: s.call,
    zone: zoneMisregistered.has(s.id) ? (s.zone === 40 ? 39 : s.zone + 1) : s.zone,
    category: s.category,
    name: `示例操作员 ${s.call}`,
    club: '示例协会',
  }));

const csvLines = ['call,zone,category,name,club'];
for (const r of registrations) csvLines.push(`${r.call},${r.zone},${r.category},${r.name},${r.club}`);
fs.writeFileSync(path.join(logsDir, 'registrations.csv'), csvLines.join('\n') + '\n', 'utf8');

const dataset = { contest: CONTEST, registrations, logs };
fs.writeFileSync(path.join(sampleDir, 'dataset.json'), JSON.stringify(dataset), 'utf8');

const totalQso = logs.reduce((sum, l) => sum + l.text.split('\n').filter((line) => line.startsWith('QSO:')).length, 0);
console.log(`示例数据已生成:`);
console.log(`  报名电台 ${registrations.length} 个（含 ${noShow.length} 个未交日志）`);
console.log(`  未报名但提交日志 ${unregistered.length} 个`);
console.log(`  日志文件 ${logs.length} 份（含 2 份重复提交）`);
console.log(`  QSO 行合计 ${totalQso}`);
console.log(`  大小约 ${(JSON.stringify(dataset).length / 1024 / 1024).toFixed(2)} MB`);
