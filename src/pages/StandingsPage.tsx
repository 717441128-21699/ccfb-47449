import { useMemo, useState } from 'react';
import { useApp } from '../state';
import type { StandingRow } from '../lib/types';
import { CONTINENT_NAMES } from '../lib/prefix';
import { formatNumber } from '../lib/format';
import { VERDICT_LABELS } from '../lib/checker';

type Category = 'SINGLE-OP' | 'MULTI-OP';
type ContinentFilter = 'ALL' | 'AS' | 'EU' | 'NA' | 'SA' | 'AF' | 'OC';

const PAGE_SIZE = 100;

export function StandingsPage() {
  const app = useApp();
  const result = app.result;
  const [category, setCategory] = useState<Category>('SINGLE-OP');
  const [continent, setContinent] = useState<ContinentFilter>('ALL');
  const [onlySubmitted, setOnlySubmitted] = useState(true);
  const [query, setQuery] = useState('');
  const [expanded, setExpanded] = useState<string | null>(null);
  const [limit, setLimit] = useState(PAGE_SIZE);

  const rows = useMemo(() => {
    if (!result) return [];
    let list: StandingRow[] = result.standings[category];
    if (continent !== 'ALL') list = list.filter((r) => r.continent === continent);
    if (onlySubmitted) list = list.filter((r) => r.points > 0 || r.validQso > 0);
    const q = query.trim().toUpperCase();
    if (q) list = list.filter((r) => r.call.includes(q) || r.countryName.includes(q));
    return list;
  }, [result, category, continent, onlySubmitted, query]);

  const stats = useMemo(() => {
    if (!result) return null;
    const list = result.standings[category];
    const total = list.length;
    const submitted = list.filter((r) => r.validQso > 0).length;
    const avg = list.length ? list.reduce((s, r) => s + r.points, 0) / list.length : 0;
    const workable = new Set<string>();
    for (const r of result.standings['SINGLE-OP']) workable.add(r.countryCode);
    for (const r of result.standings['MULTI-OP']) workable.add(r.countryCode);
    return { total, submitted, avg, countries: workable.size };
  }, [result, category]);

  if (!result) {
    return (
      <div className="card empty">
        <h3>还没有成绩</h3>
        <p>先导入日志并完成核对，排名会按比赛规则自动算出。</p>
        <button className="btn primary" style={{ marginTop: 14 }} onClick={() => app.setPage('import')}>去导入日志</button>
      </div>
    );
  }

  const expandedStation = expanded ? result.stations.find((s) => s.call === expanded) ?? null : null;

  return (
    <div>
      <div className="page-head">
        <h1>成绩排名</h1>
        <p>
          按竞赛规则计分：同国 {result.config.points.sameCountry} 分、同洲不同国 {result.config.points.sameContinent} 分、跨洲 {result.config.points.otherContinent} 分。
          只有双方日志中都能对上的通联才计分；休息时段与非法频段/模式的通联不计。
        </p>
      </div>

      {stats && (
        <div className="grid cols-4 section">
          <div className="card stat">
            <span className="label">{category === 'SINGLE-OP' ? '单人单机组' : '多人多机组'}总台数</span>
            <span className="value">{formatNumber(stats.total)}</span>
            <span className="sub">{formatNumber(stats.submitted)} 个电台有有效通联</span>
          </div>
          <div className="card stat">
            <span className="label">平均分</span>
            <span className="value tone-good">{formatNumber(Math.round(stats.avg))}</span>
            <span className="sub">含 0 分的未完成电台</span>
          </div>
          <div className="card stat">
            <span className="label">全部有效通联</span>
            <span className="value">{formatNumber(result.summary.validQso)}</span>
            <span className="sub">来自 {formatNumber(result.summary.parsedLogs)} 份日志</span>
          </div>
          <div className="card stat">
            <span className="label">出现过的国家/地区</span>
            <span className="value">{stats.countries}</span>
            <span className="sub">按呼号前缀查表判定</span>
          </div>
        </div>
      )}

      <div className="section">
        <div className="toolbar card" style={{ borderRadius: 12 }}>
          <div className="tabs-inline">
            <button aria-selected={category === 'SINGLE-OP'} onClick={() => { setCategory('SINGLE-OP'); setExpanded(null); }}>单人单机</button>
            <button aria-selected={category === 'MULTI-OP'} onClick={() => { setCategory('MULTI-OP'); setExpanded(null); }}>多人多机</button>
          </div>
          <select value={continent} onChange={(e) => setContinent(e.target.value as ContinentFilter)} style={{ border: '1px solid var(--border-strong)', borderRadius: 8, padding: '6px 9px', background: 'var(--surface)' }}>
            <option value="ALL">全部洲</option>
            {(['AS', 'EU', 'NA', 'SA', 'AF', 'OC'] as const).map((c) => <option value={c} key={c}>{CONTINENT_NAMES[c]}</option>)}
          </select>
          <label className="chip" data-on={onlySubmitted}>
            <input type="checkbox" checked={onlySubmitted} onChange={(e) => setOnlySubmitted(e.target.checked)} />
            只看有成绩的
          </label>
          <input className="search" placeholder="搜索呼号或国家" value={query} onChange={(e) => { setQuery(e.target.value); setLimit(PAGE_SIZE); }} />
        </div>

        <div className="table-wrap" style={{ marginTop: 12 }}>
          <table>
            <thead>
              <tr>
                <th className="num">名次</th>
                <th>呼号</th>
                <th>国家 / 地区</th>
                <th>洲</th>
                <th className="num">分区</th>
                <th className="num">有效通联</th>
                <th className="num">通联国家数</th>
                <th className="num">有问题</th>
                <th className="num">总分</th>
              </tr>
            </thead>
            <tbody>
              {rows.slice(0, limit).map((row) => (
                <tr key={row.call} className={expanded === row.call ? 'selected' : undefined} style={{ cursor: 'pointer' }} onClick={() => setExpanded(expanded === row.call ? null : row.call)}>
                  <td className={`num rank ${row.rank <= 3 ? 'top' : ''}`}>{row.rank}</td>
                  <td className="mono" style={{ fontWeight: 600 }}>
                    {row.call}
                    {!row.registered && <span className="badge warn" style={{ marginLeft: 6 }}>未报名</span>}
                  </td>
                  <td>{row.countryName}</td>
                  <td className="muted">{CONTINENT_NAMES[row.continent] ?? row.continent}</td>
                  <td className="num muted">{row.zone ?? '—'}</td>
                  <td className="num">{formatNumber(row.validQso)}</td>
                  <td className="num">{row.countriesWorked}</td>
                  <td className="num" style={{ color: row.errorCount > 0 ? 'var(--warn)' : 'var(--fg-faint)' }}>{row.errorCount || '—'}</td>
                  <td className="num points" style={{ fontSize: 15 }}>{formatNumber(row.points)}</td>
                </tr>
              ))}
              {rows.length === 0 && (
                <tr><td colSpan={9} className="muted" style={{ textAlign: 'center', padding: 28 }}>没有符合条件的电台</td></tr>
              )}
            </tbody>
          </table>
        </div>
        {rows.length > limit && (
          <div style={{ display: 'flex', justifyContent: 'center', padding: 12 }}>
            <button className="btn" onClick={() => setLimit(limit + PAGE_SIZE)}>再显示 {Math.min(PAGE_SIZE, rows.length - limit)} 个（余 {rows.length - limit}）</button>
          </div>
        )}

        {expandedStation && (
          <div className="detail" style={{ marginTop: 16 }}>
            <div className="card" style={{ padding: 16 }}>
              <div className="station-head">
                <h2>{expandedStation.call}</h2>
                <span className="badge neutral">{expandedStation.category === 'MULTI-OP' ? '多人多机' : '单人单机'}</span>
                {expandedStation.registered ? <span className="badge good">已报名</span> : <span className="badge warn">未报名</span>}
              </div>
              <div className="kv">
                <b>国家 / 洲</b><span>{expandedStation.countryName} · {CONTINENT_NAMES[expandedStation.continent] ?? expandedStation.continent}</span>
                <b>报名分区</b><span>{expandedStation.zone ?? '未登记'}</span>
                <b>日志文件</b><span className="mono">{expandedStation.fileName}</span>
                <b>日志内通联</b><span>{expandedStation.qsoCount} 条</span>
                <b>其中有效</b><span style={{ color: 'var(--good)', fontWeight: 600 }}>{expandedStation.validCount} 条</span>
                <b>总分</b><span className="points" style={{ fontSize: 17 }}>{formatNumber(expandedStation.totalPoints)}</span>
                <b>通联到的国家</b><span>{expandedStation.countriesWorked.length} 个</span>
                <b>对方记了本方未记</b><span>{expandedStation.missingInOwnLog} 条</span>
              </div>
              {expandedStation.notes.length > 0 && (
                <div className="notice" style={{ marginTop: 12 }}>
                  <span>ℹ</span>
                  <div>{expandedStation.notes.map((n) => <div key={n}>{n}</div>)}</div>
                </div>
              )}
              <div className="pill-row" style={{ marginTop: 14 }}>
                <span className="badge good">有效 × {expandedStation.validCount}</span>
                {Object.entries(expandedStation.problemCounts)
                  .filter(([verdict, n]) => verdict !== 'VALID' && n > 0)
                  .map(([verdict, n]) => <span className="badge bad" key={verdict}>{VERDICT_LABELS[verdict as keyof typeof VERDICT_LABELS] ?? verdict} × {n}</span>)}
              </div>
              <button className="btn small" style={{ marginTop: 14 }} onClick={() => app.focusStation(expandedStation.call)}>在核对结果中查看逐条判定</button>
            </div>
            <div className="card">
              <div className="section-head" style={{ margin: '0 0 0 0', padding: '14px 16px 0' }}>
                <h2 style={{ fontSize: 14 }}>通联到的国家</h2>
              </div>
              <div style={{ padding: '10px 16px 16px', display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {expandedStation.countriesWorked.map((c) => <span className="badge neutral" key={c}>{c}</span>)}
              </div>
            </div>
          </div>
        )}
      </div>

      <div className="footer">
        <span>核对完成于 {new Date(result.generatedAt).toLocaleString('zh-CN')} · 耗时 {(result.durationMs / 1000).toFixed(2)} 秒</span>
        <span>数据保存在本机浏览器 IndexedDB，刷新页面不会丢失</span>
      </div>
    </div>
  );
}
