export type Continent = 'AF' | 'AS' | 'EU' | 'NA' | 'SA' | 'OC';

export type Band = '160' | '80' | '40' | '30' | '20' | '17' | '15' | '12' | '10' | '6';

export type Mode = 'CW' | 'SSB' | 'RTTY' | 'FM' | 'DIGI';

export type StationCategory = 'SINGLE-OP' | 'MULTI-OP';

export interface RestWindow {
  from: string;
  to: string;
  label?: string;
}

export interface ContestConfig {
  id: string;
  name: string;
  startUtc: string;
  endUtc: string;
  allowedBands: Band[];
  allowedModes: Mode[];
  /** 两边记录的时间差在多少分钟以内视为同一时刻 */
  timeToleranceMin: number;
  /** 比赛规定的休息时段，其间记录的通联不算 */
  restWindows: RestWindow[];
  points: {
    sameCountry: number;
    sameContinent: number;
    otherContinent: number;
  };
}

export interface Registration {
  call: string;
  zone: number;
  category: StationCategory;
  name?: string;
  club?: string;
}

/** 从 Cabrillo 文件解析出的一条通联（一侧的记录） */
export interface QsoRecord {
  logKey: string;
  index: number;
  line: number;
  date: string;
  time: string;
  /** UTC 自比赛开始前一天起的绝对分钟，仅用于比较 */
  utcMinutes: number;
  freqKhz: number;
  band: Band | null;
  mode: Mode | null;
  rawMode: string;
  myCall: string;
  myRst: string;
  myExchangeZone: string;
  myZone: number | null;
  theirCall: string;
  theirRst: string;
  theirExchangeZone: string;
  theirZone: number | null;
}

export interface LogIssue {
  line?: number;
  severity: 'error' | 'warning';
  message: string;
}

export interface ParsedLog {
  key: string;
  fileName: string;
  headerCall: string | null;
  /** 展示用呼号（原样规范化） */
  call: string;
  /** 日志身份：去掉 /P、/M 和移动后缀后的呼号 */
  callKey: string;
  header: Record<string, string>;
  qsos: QsoRecord[];
  issues: LogIssue[];
  claimedScore: number | null;
}

export type Verdict =
  | 'VALID'
  | 'DUPE'
  | 'CALL_MISMATCH'
  | 'COUNTERPART_TYPO'
  | 'TIME_MISMATCH'
  | 'BAND_MISMATCH'
  | 'MODE_MISMATCH'
  | 'NOT_IN_LOG'
  | 'NO_LOG'
  | 'ZONE_MISMATCH'
  | 'BAND_NOT_ALLOWED'
  | 'MODE_NOT_ALLOWED'
  | 'REST_PERIOD'
  | 'OUT_OF_WINDOW'
  | 'TRANSMITTER_CONFLICT'
  | 'EXCHANGE_INVALID'
  | 'EXCHANGE_MISMATCH'
  | 'UNKNOWN_PREFIX';

export interface Counterpart {
  logCall: string;
  line: number;
  timeUtc: string;
  band: string;
  mode: string;
  theirCall: string;
  theirZone: string;
}

export interface QsoCheck {
  id: string;
  logCall: string;
  qsoIndex: number;
  line: number;
  timeUtc: string;
  band: string;
  mode: string;
  myCall: string;
  theirCall: string;
  myZone: string;
  theirZone: string;
  verdict: Verdict;
  points: number;
  reason: string;
  note?: string;
  suggestion?: string;
  counterpart?: Counterpart;
  pair?: {
    myCountry: string;
    myContinent: string;
    theirCountry: string;
    theirContinent: string;
  };
}

export interface StationResult {
  call: string;
  callKey: string;
  fileName: string;
  category: StationCategory;
  registered: boolean;
  zone: number | null;
  countryCode: string;
  countryName: string;
  continent: string;
  totalPoints: number;
  validCount: number;
  duplicateCount: number;
  qsoCount: number;
  countriesWorked: string[];
  continentsWorked: string[];
  problemCounts: Partial<Record<Verdict, number>>;
  missingInOwnLog: number;
  checks: QsoCheck[];
  notes: string[];
}

export interface StandingRow {
  rank: number;
  call: string;
  registered: boolean;
  countryCode: string;
  countryName: string;
  continent: string;
  zone: number | null;
  category: StationCategory;
  points: number;
  validQso: number;
  countriesWorked: number;
  errorCount: number;
}

export interface LogReport {
  fileName: string;
  call: string;
  category: StationCategory;
  qsoCount: number;
  issues: LogIssue[];
  used: boolean;
}

export interface CheckSummary {
  submittedLogs: number;
  parsedLogs: number;
  totalQso: number;
  validQso: number;
  scoredQso: number;
  totalPoints: number;
  verdictCounts: Record<Verdict, number>;
  unregisteredStations: string[];
  duplicateSubmissions: string[];
}

export interface CheckResult {
  generatedAt: string;
  config: ContestConfig;
  summary: CheckSummary;
  stations: StationResult[];
  standings: Record<StationCategory, StandingRow[]>;
  logReports: LogReport[];
  durationMs: number;
}

export interface Dataset {
  contest: ContestConfig;
  registrations: Registration[];
  logs: { fileName: string; text: string }[];
}

export interface StoredState {
  dataset: Dataset | null;
  result: CheckResult | null;
  version: number;
}
