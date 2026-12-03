import { useEffect, useMemo, useState } from 'react';
import { useApp } from '../state';
import type { QsoCheck, Verdict } from '../lib/types';
import { PENALTY_VERDICTS, VERDICT_HINTS, VERDICT_LABELS, emptyVerdictCounts } from '../lib/checker';
import { formatNumber, verdictTone } from '../lib/format';

const FILTERS: Array<{ key: 'all' | 'valid' | 'problem'; label: string }> = [
  { key: 'all', label: '全部' },
  { key: 'valid', label: '有效' },
  { key: 'problem', label: '有问题' },
];

function VerdictBadge({ verdict }: { verdict: Verdict }) {
  return <span className={`badge ${verdictTone(verdict)}`}>{VERDICT_LABELS[verdict]}</span>;
}

function CheckRow({ check }: { check: QsoCheck }) {
  return (
    <tr>
      <td className="num muted">{check.line}</td>
      <td className="mono">{check.timeUtc}</td>
      <td>{check.band}m / {check.mode}</td>
      <td className="mono">{check.theirCall}</td>
      <td className="num">{check.theirZone}</td>
      <td><VerdictBadge verdict={check.verdict} /></td>
      <td className="num points">{check.points > 0 ? check.points : '—'}</td>
      <td className="reason">
        {check.reason}
        {check.suggestion && <span className="suggest">建议：{check.suggestion}</span>}
        {check.counterpart && (
          <span className="faint" style={{ display: 'block', fontSize: 11.5, marginTop: 2 }}>
            对方日志「{check.counterpart.logCall}」第 {check.counterpart.line} 行：{check.counterpart.timeUtc} · {check.counterpart.band}m {check.counterpart.mode} · 分区 {check.counterpart.theirZone}
          </span>
        )}
      </td>
    </tr>
  );
}

export function ReviewPage() {
  const app = useApp();
  const result = app.result;
  const [stationCall, setStationCall] = useState<string | null>(app.focusedCall);
  const [filter, setFilter] = useState<'all' | 'valid' | 'problem'>('problem');
  const [verdictFilter, setVerdictFilter] = useState<Verdict | null>(null);
  const [query, setQuery] = useState('');

  const stations = result?.stations ?? [];

  // 排名页点「查看逐条判定」时带过来的呼号
  useEffect(() => {
    if (app.focusedCall) {
      setStationCall(app.focusedCall);
      setVerdictFilter(null);
      setFilter('problem');
      app.clearFocus();
    }
  }, [app.focusedCall]);

  // 某一类判定集中在哪些电台，便于逐台通知更正
  const stationsWithVerdict = useMemo(() => {
    if (!result || !verdictFilter) return [];
    return result.stations
      .map((s) => ({ station: s, count: s.problemCounts[verdictFilter] ?? 0 }))
      .filter((x) => x.count > 0)
      .sort((a, b) => b.count - a.count);
  }, [result, verdictFilter]);

  const activeStation = useMemo(() => {
    if (!result) return null;
    const byCall = stations.find((s) => s.call === stationCall);
    if (byCall) return byCall;
    if (verdictFilter) {
      const first = result.stations
        .map((s) => ({ s, n: s.problemCounts[verdictFilter] ?? 0 }))
        .filter((x) => x.n > 0)
        .sort((a, b) => b.n - a.n)[0];
      if (first) return first.s;
    }
    return [...stations].sort((a, b) => b.qsoCount - a.qsoCount)[0] ?? null;
  }, [result, stationCall, stations, verdictFilter]);

  const counts = useMemo(() => {
    const base = emptyVerdictCounts();
    if (result) {
      for (const [verdict, n] of Object.entries(result.summary.verdictCounts)) {
        base[verdict as Verdict] = n;
      }
    }
    return base;
  }, [result]);

  const filteredChecks = useMemo(() => {
    if (!activeStation) return [];
    let checks = activeStation.checks;
    if (filter === 'valid') checks = checks.filter((c) => c.verdict === 'VALID');
    if (filter === 'problem') checks = checks.filter((c) => c.verdict !== 'VALID');
    if (verdictFilter) checks = checks.filter((c) => c.verdict === verdictFilter);
    const q = query.trim().toUpperCase();
    if (q) checks = checks.filter((c) => c.theirCall.includes(q) || c.reason.toUpperCase().includes(q) || c.timeUtc.includes(q));
    return checks;
  }, [activeStation, filter, verdictFilter, query]);

  const pickVerdict = (verdict: Verdict | null) => {
    setVerdictFilter(verdict);
    setStationCall(null);
    setFilter(verdict ? 'all' : 'problem');
  };

  if (!result) {
    return (
      <div className="card empty">
        <h3>还没有核对结果</h3>
        <p>先到「导入日志」页导入日志并点击「开始核对」。</p>
        <button className="btn primary" style={{ marginTop: 14 }} onClick={() => app.setPage('import')}>去导入日志</button>
      </div>
    );
  }

  const allProblems = PENALTY_VERDICTS.filter((v) => counts[v] > 0);
  const maxCount = Math.max(1, ...allProblems.map((v) => counts[v]), counts.VALID);
  const stationProblems = activeStation ? PENALTY_VERDICTS.filter((v) => (activeStation.problemCounts[v] ?? 0) > 0) : [];

  return (
    <div>
      <div className="page-head">
        <h1>核对结果</h1>
        <p>
          逐条列出每份日志中每条通联的判定结果。每条都会去对方日志里找对应记录；点进某个电台可以看到它自己的每一条。
        </p>
      </div>

      <div className="grid cols-4 section">
        <div className="card stat">
          <span className="label">有效通联</span>
          <span className="value tone-good">{formatNumber(result.summary.validQso)}</span>
          <span className="sub">共 {formatNumber(result.summary.totalQso)} 条，占 {(result.summary.validQso / Math.max(1, result.summary.totalQso) * 100).toFixed(1)}%</span>
        </div>
        <div className="card stat">
          <span className="label">有问题</span>
          <span className="value tone-bad">{formatNumber(result.summary.totalQso - result.summary.validQso)}</span>
          <span className="sub">呼号抄错、时间差、频段不一致等</span>
        </div>
        <div className="card stat">
          <span className="label">已核对日志</span>
          <span className="value">{formatNumber(result.summary.parsedLogs)}</span>
          <span className="sub">提交 {formatNumber(result.summary.submittedLogs)} 份，{result.summary.duplicateSubmissions.length > 0 ? `${result.summary.duplicateSubmissions.length} 个重复提交` : '无重复提交'}</span>
        </div>
        <div className="card stat">
          <span className="label">核对用时</span>
          <span className="value" style={{ fontSize: 20 }}>{(result.durationMs / 1000).toFixed(2)} 秒</span>
          <span className="sub">从解析到出结果的总耗时</span>
        </div>
      </div>

      {result.summary.unregisteredStations.length > 0 && (
        <div className="notice section">
          <span>⚠</span>
          <div>
            <b>{result.summary.unregisteredStations.length} 个呼号提交了日志但不在报名名单中</b>
            （{result.summary.unregisteredStations.slice(0, 8).join('、')}{result.summary.unregisteredStations.length > 8 ? ' 等' : ''}）。
            这些电台的分区无法与报名记录核对，其通联仍按日志中填写的分区参与计分，排名表中会单独标出。
          </div>
        </div>
      )}

      <div className="section">
        <div className="section-head">
          <h2>全部判定分布</h2>
          <p>点击某一类，可以看到这一类问题集中在哪些电台</p>
          {verdictFilter && <button className="btn ghost small" onClick={() => pickVerdict(null)}>清除筛选</button>}
        </div>
        <div className="card">
          <div className="verdict-row" style={{ cursor: 'default' }}>
            <div className="label"><b>有效</b><span>{VERDICT_HINTS.VALID}</span></div>
            <span className="mono">{formatNumber(counts.VALID)}</span>
            <div className="bar good"><i style={{ width: `${(counts.VALID / maxCount) * 100}%` }} /></div>
          </div>
          {allProblems.map((verdict) => (
            <button
              className="verdict-row"
              key={verdict}
              data-active={verdictFilter === verdict}
              onClick={() => pickVerdict(verdictFilter === verdict ? null : verdict)}
            >
              <div className="label">
                <b>{VERDICT_LABELS[verdict]}</b>
                <span>{VERDICT_HINTS[verdict]}</span>
              </div>
              <span className="mono">{formatNumber(counts[verdict])}</span>
              <div className="bar bad"><i style={{ width: `${(counts[verdict] / maxCount) * 100}%` }} /></div>
            </button>
          ))}
        </div>

        {verdictFilter && (
          <div className="card" style={{ marginTop: 10 }}>
            <div className="filelist-head">
              <span>「{VERDICT_LABELS[verdictFilter]}」出现在 {stationsWithVerdict.length} 个电台的日志里</span>
            </div>
            <div className="filelist-body">
              {stationsWithVerdict.slice(0, 40).map(({ station, count }) => (
                <button
                  key={station.call}
                  className="verdict-row"
                  data-active={activeStation?.call === station.call}
                  onClick={() => setStationCall(station.call)}
                >
                  <div className="label">
                    <b className="mono">{station.call}</b>
                    <span>{station.countryName} · {station.category === 'MULTI-OP' ? '多机' : '单机'} · 共 {station.qsoCount} 条</span>
                  </div>
                  <span className="badge bad">{count} 条</span>
                  <span />
                </button>
              ))}
              {stationsWithVerdict.length > 40 && (
                <div style={{ padding: '8px 16px', fontSize: 12.5, color: 'var(--fg-faint)' }}>
                  只列出前 40 个，共 {stationsWithVerdict.length} 个
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      <div className="section">
        <div className="section-head">
          <h2>按电台查看</h2>
          <p>选择电台：看该台自己每一格被判成什么</p>
        </div>
        <div className="detail">
          <div className="table-wrap scroll-y">
            <table>
              <thead>
                <tr><th>呼号</th><th className="num">有效</th><th className="num">问题</th></tr>
              </thead>
              <tbody>
                {[...stations]
                  .filter((s) => s.qsoCount > 0)
                  .sort((a, b) => (b.call === activeStation?.call ? 1 : 0) - (a.call === activeStation?.call ? 1 : 0) || b.qsoCount - a.qsoCount)
                  .map((s) => (
                    <tr
                      key={s.call}
                      className={s.call === activeStation?.call ? 'selected' : undefined}
                      style={{ cursor: 'pointer' }}
                      onClick={() => setStationCall(s.call)}
                    >
                      <td className="mono">{s.call}</td>
                      <td className="num" style={{ color: 'var(--good)' }}>{s.validCount}</td>
                      <td className="num" style={{ color: (s.qsoCount - s.validCount) > 0 ? 'var(--bad)' : 'var(--fg-faint)' }}>{s.qsoCount - s.validCount}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>

          <div>
            {activeStation ? (
              <div className="card">
                <div className="toolbar">
                  <div className="station-head" style={{ margin: 0 }}>
                    <h2>{activeStation.call}</h2>
                    <span className="badge neutral">{activeStation.category === 'MULTI-OP' ? '多人多机' : '单人单机'}</span>
                    <span className="badge neutral">{activeStation.countryName} · {activeStation.continent}</span>
                    {activeStation.zone !== null && <span className="badge neutral">报名分区 {activeStation.zone}</span>}
                    {!activeStation.registered && <span className="badge warn">未报名</span>}
                  </div>
                  <div className="tabs-inline" style={{ marginLeft: 'auto' }}>
                    {FILTERS.map((f) => (
                      <button key={f.key} aria-selected={filter === f.key} onClick={() => setFilter(f.key)}>
                        {f.label}
                        <span style={{ color: 'var(--fg-faint)', marginLeft: 5, fontSize: 11 }}>
                          {f.key === 'all' ? activeStation.checks.length : f.key === 'valid' ? activeStation.validCount : activeStation.checks.length - activeStation.validCount}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
                <div className="toolbar" style={{ borderTop: '1px solid var(--border)' }}>
                  <input className="search" placeholder="按对方呼号 / 时间 / 判定原因搜索" value={query} onChange={(e) => setQuery(e.target.value)} />
                  <span className="muted" style={{ fontSize: 12.5 }}>共 {filteredChecks.length} 条</span>
                </div>

                {verdictFilter && (
                  <div className="toolbar" style={{ borderTop: '1px solid var(--border)', fontSize: 12.5, gap: 8 }}>
                    只显示：<VerdictBadge verdict={verdictFilter} />
                    <button className="btn ghost small" onClick={() => pickVerdict(null)}>清除</button>
                  </div>
                )}

                {stationProblems.length > 0 && (
                  <div className="toolbar" style={{ borderTop: '1px solid var(--border)', flexWrap: 'wrap' }}>
                    {stationProblems.map((v) => (
                      <span className="badge bad" key={v}>{VERDICT_LABELS[v]} × {activeStation.problemCounts[v]}</span>
                    ))}
                    {activeStation.missingInOwnLog > 0 && (
                      <span className="badge warn">{activeStation.missingInOwnLog} 条对方记了、本方没记</span>
                    )}
                    {activeStation.notes.map((n) => <span className="badge neutral" key={n}>{n}</span>)}
                  </div>
                )}

                <div className="table-wrap" style={{ border: 0, boxShadow: 'none', borderRadius: 0 }}>
                  <table>
                    <thead>
                      <tr>
                        <th className="num">行</th><th>UTC</th><th>频段/模式</th><th>对方</th><th className="num">对方分区</th><th>判定</th><th className="num">得分</th><th>说明</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredChecks.length === 0 && (
                        <tr><td colSpan={8} className="muted" style={{ textAlign: 'center', padding: 24 }}>没有符合条件的记录</td></tr>
                      )}
                      {filteredChecks.slice(0, 400).map((check) => <CheckRow key={check.id} check={check} />)}
                    </tbody>
                  </table>
                </div>
                {filteredChecks.length > 400 && (
                  <div style={{ padding: '10px 14px', fontSize: 12.5, color: 'var(--fg-faint)' }}>
                    只显示前 400 条（共 {filteredChecks.length} 条）。可用搜索框缩小范围。
                  </div>
                )}
              </div>
            ) : (
              <div className="card empty">没有可显示的电台</div>
            )}
          </div>
        </div>
      </div>

      <div className="section">
        <div className="section-head">
          <h2>日志文件与解析问题</h2>
          <p>导入时读不懂的行、字段不足的行、重复提交的文件</p>
        </div>
        <div className="card">
          {result.summary.duplicateSubmissions.length > 0 && (
            <div className="lr-item">
              <div className="meta"><span className="badge warn">重复提交</span></div>
              <ul>{result.summary.duplicateSubmissions.map((d) => <li key={d}>{d}（只采用 QSO 行较多的一份）</li>)}</ul>
            </div>
          )}
          {result.logReports.map((report) => (
            <div className="lr-item" key={report.fileName}>
              <div className="meta">
                <span className="badge neutral mono">{report.call}</span>
                <span className="mono" style={{ fontSize: 12 }}>{report.fileName}</span>
                <span className="badge neutral">{report.category === 'MULTI-OP' ? '多机' : '单机'}</span>
                <span className="badge neutral">{report.qsoCount} 条</span>
                {!report.used && <span className="badge warn">未采用</span>}
                {report.issues.length === 0 && <span className="badge good">解析无异常</span>}
                {report.issues.length > 0 && <span className="badge bad">{report.issues.length} 个解析提示</span>}
              </div>
              {report.issues.length > 0 && (
                <details>
                  <summary>展开解析提示</summary>
                  <ul>
                    {report.issues.slice(0, 20).map((issue, i) => (
                      <li key={i}>{issue.line ? `第 ${issue.line} 行：` : ''}{issue.message}</li>
                    ))}
                    {report.issues.length > 20 && <li>… 另有 {report.issues.length - 20} 条</li>}
                  </ul>
                </details>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
