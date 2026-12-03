import type { Band, Mode } from './types';

export const BAND_PLAN: Record<Band, { lowKhz: number; highKhz: number; label: string }> = {
  '160': { lowKhz: 1800, highKhz: 2000, label: '160m (1.8–2.0 MHz)' },
  '80': { lowKhz: 3500, highKhz: 4000, label: '80m (3.5–4.0 MHz)' },
  '40': { lowKhz: 7000, highKhz: 7300, label: '40m (7.0–7.3 MHz)' },
  '30': { lowKhz: 10100, highKhz: 10150, label: '30m (10.1–10.15 MHz)' },
  '20': { lowKhz: 14000, highKhz: 14350, label: '20m (14.0–14.35 MHz)' },
  '17': { lowKhz: 18068, highKhz: 18168, label: '17m (18.068–18.168 MHz)' },
  '15': { lowKhz: 21000, highKhz: 21450, label: '15m (21.0–21.45 MHz)' },
  '12': { lowKhz: 24890, highKhz: 24990, label: '12m (24.89–24.99 MHz)' },
  '10': { lowKhz: 28000, highKhz: 29700, label: '10m (28.0–29.7 MHz)' },
  '6': { lowKhz: 50000, highKhz: 54000, label: '6m (50–54 MHz)' },
};

const CANDIDATE_BANDS: Band[] = ['160', '80', '40', '30', '20', '17', '15', '12', '10', '6'];

/** Cabrillo 频率（kHz）到竞赛频段。三个 WARC 频段数值接近相邻 HF 频段，需先于常规频段判断。 */
export function bandFromFreqKhz(freq: number): Band | null {
  if (!Number.isFinite(freq) || freq <= 0) return null;
  const mhz = freq / 1000;
  const warc: Array<[Band, number, number]> = [
    ['17', 18.0, 18.3],
    ['12', 24.8, 25.0],
    ['30', 10.0, 10.2],
  ];
  for (const [band, low, high] of warc) {
    if (mhz >= low && mhz < high) return band;
  }
  if (mhz >= 1.5 && mhz < 2.5) return '160';
  if (mhz >= 3.0 && mhz < 4.5) return '80';
  if (mhz >= 5.5 && mhz < 8.0) return '40';
  if (mhz >= 13.5 && mhz < 15.0) return '20';
  if (mhz >= 20.5 && mhz < 22.0) return '15';
  if (mhz >= 27.5 && mhz < 30.0) return '10';
  if (mhz >= 49.5 && mhz < 55.0) return '6';
  // 兜底：取覆盖该频率的频段
  for (const band of CANDIDATE_BANDS) {
    const plan = BAND_PLAN[band];
    if (freq >= plan.lowKhz - plan.lowKhz * 0.02 && freq <= plan.highKhz + plan.highKhz * 0.02) return band;
  }
  return null;
}

export function bandRank(band: Band | null): number {
  if (!band) return 99;
  return CANDIDATE_BANDS.indexOf(band);
}

export function normalizeMode(raw: string): { mode: Mode | null; canonical: string } {
  const upper = raw.trim().toUpperCase();
  if (!upper) return { mode: null, canonical: '' };
  const mapped = MODE_ALIASES[upper];
  if (mapped) return { mode: mapped, canonical: mapped };
  const lower = upper.toLowerCase();
  for (const [alias, mode] of Object.entries(MODE_ALIASES)) {
    if (alias.toLowerCase() === lower) return { mode, canonical: mode };
  }
  return { mode: null, canonical: upper.slice(0, 12) };
}

const MODE_ALIASES: Record<string, Mode> = {
  CW: 'CW',
  SSB: 'SSB',
  PH: 'SSB',
  USB: 'SSB',
  LSB: 'SSB',
  FM: 'FM',
  AM: 'FM',
  RTTY: 'RTTY',
  RY: 'RTTY',
  DIGI: 'DIGI',
  DG: 'DIGI',
  FT8: 'DIGI',
  FT4: 'DIGI',
  PSK: 'DIGI',
  PSK31: 'DIGI',
  MFSK: 'DIGI',
  DATA: 'DIGI',
};
