import { describe, expect, it } from 'vitest';
import { bandFromFreqKhz, normalizeMode } from '../src/lib/bands';
import { callKeyOf, identifyCall } from '../src/lib/prefix';
import { looksLikeTypo } from '../src/lib/util';
import { parseCabrillo } from '../src/lib/cabrillo';

describe('频段判定', () => {
  it('按 kHz 归到正确的竞赛频段', () => {
    expect(bandFromFreqKhz(1825)).toBe('160');
    expect(bandFromFreqKhz(3520)).toBe('80');
    expect(bandFromFreqKhz(7040)).toBe('40');
    expect(bandFromFreqKhz(10120)).toBe('30');
    expect(bandFromFreqKhz(14025)).toBe('20');
    expect(bandFromFreqKhz(18080)).toBe('17');
    expect(bandFromFreqKhz(21025)).toBe('15');
    expect(bandFromFreqKhz(24900)).toBe('12');
    expect(bandFromFreqKhz(28025)).toBe('10');
    expect(bandFromFreqKhz(50313)).toBe('6');
  });

  it('模式别名归一化', () => {
    expect(normalizeMode('ph').mode).toBe('SSB');
    expect(normalizeMode('USB').mode).toBe('SSB');
    expect(normalizeMode('ft8').mode).toBe('DIGI');
    expect(normalizeMode('ry').mode).toBe('RTTY');
    expect(normalizeMode('zzz').mode).toBeNull();
  });
});

describe('呼号前缀', () => {
  it('按前缀判定国家与洲', () => {
    expect(identifyCall('BY1AA').countryCode).toBe('CHN');
    expect(identifyCall('BY1AA').continent).toBe('AS');
    expect(identifyCall('JA1ABC').countryCode).toBe('JPN');
    expect(identifyCall('K1ABC').countryCode).toBe('USA');
    expect(identifyCall('DL1ABC').countryCode).toBe('DEU');
    expect(identifyCall('PY2ABC').countryCode).toBe('BRA');
    expect(identifyCall('VK3ABC').continent).toBe('OC');
  });

  it('带斜杠的移动电台按后缀所在地判定', () => {
    expect(identifyCall('BY1AA/VE3').countryCode).toBe('CAN');
    expect(identifyCall('BY1AA/VE3').fromSuffix).toBe(true);
    expect(identifyCall('BY1AA/VE3').callKey).toBe('BY1AA');
    expect(identifyCall('K1ABC/P').countryCode).toBe('USA');
    expect(identifyCall('PY2ABC/9').countryCode).toBe('BRA');
  });

  it('主呼号提取', () => {
    expect(callKeyOf('BY1AA/P')).toBe('BY1AA');
    expect(callKeyOf('DL/BY1AA')).toBe('BY1AA');
    expect(callKeyOf('BY1AA/QRP')).toBe('BY1AA');
  });

  it('笔误判定', () => {
    expect(looksLikeTypo('BY1AA', 'BY1AB')).toBe(true);
    expect(looksLikeTypo('BY1AA', 'BY2AA')).toBe(true);
    expect(looksLikeTypo('BY1AA', 'JA1AA')).toBe(false);
    expect(looksLikeTypo('BY1AA', 'DL1ABC')).toBe(false);
  });
});

describe('Cabrillo 解析', () => {
  const sample = [
    'START-OF-LOG: 3.0',
    'CONTEST: SPRING-SPRINT-2026',
    'CALLSIGN: BY1AA',
    'CATEGORY-OPERATOR: SINGLE-OP',
    'X-ZONE: 24',
    'CLAIMED-SCORE: 120',
    'QSO:  14025 CW   20260307 0105 BY1AA         599 24 JA1ABC        599 25',
    'QSO:  14025 CW   20260307 0105 BY1AA         599 24 JA1ABC        599 25',
    'END-OF-LOG:',
  ].join('\n');
  const parsed = parseCabrillo(sample, { fileName: 'BY1AA.cbr' });

  it('读取文件头', () => {
    expect(parsed.call).toBe('BY1AA');
    expect(parsed.header['X-ZONE']).toBe('24');
    expect(parsed.claimedScore).toBe(120);
  });

  it('读取 QSO 行', () => {
    expect(parsed.qsos).toHaveLength(2);
    const qso = parsed.qsos[0]!;
    expect(qso.band).toBe('20');
    expect(qso.mode).toBe('CW');
    expect(qso.date).toBe('2026-03-07');
    expect(qso.time).toBe('0105');
    expect(qso.myZone).toBe(24);
    expect(qso.theirCall).toBe('JA1ABC');
  });

  it('标出日志内重复', () => {
    const warnings = parsed.issues.filter((i) => i.severity === 'warning');
    expect(warnings.some((w) => w.message.includes('重复'))).toBe(true);
  });

  it('字段不足的行被记为错误', () => {
    const bad = parseCabrillo('QSO: 14025 CW 20260307 0105 BY1AA 599', { fileName: 'bad.cbr' });
    expect(bad.qsos).toHaveLength(0);
    expect(bad.issues.some((i) => i.message.includes('字段不足'))).toBe(true);
  });
});
