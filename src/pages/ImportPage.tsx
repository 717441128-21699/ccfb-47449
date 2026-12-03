import { useMemo, useState } from 'react';
import { useApp } from '../state';
import type { Band, ContestConfig, Mode } from '../lib/types';
import { formatNumber } from '../lib/format';
import { VERDICT_HINTS, VERDICT_LABELS } from '../lib/checker';

const ALL_BANDS: Band[] = ['160', '80', '40', '30', '20', '17', '15', '12', '10', '6'];
const ALL_MODES: Mode[] = ['CW', 'SSB', 'RTTY', 'FM', 'DIGI'];

function toLocalInput(iso: string): string {
  return iso.replace(/Z$/, '');
}

function fromLocalInput(value: string): string {
  return value.length === 16 ? `${value}:00Z` : value.endsWith('Z') ? value : `${value}Z`;
}

export function ImportPage() {
  const app = useApp();
  const [dragOver, setDragOver] = useState(false);
  const [csvProblems, setCsvProblems] = useState<string[]>([]);
  const [rulesOpen, setRulesOpen] = useState(false);

  const totalChars = useMemo(() => app.logFiles.reduce((sum, f) => sum + f.text.length, 0), [app.logFiles]);

  const handleFiles = async (files: FileList | File[]) => {
    const list = [...files];
    const logs: { fileName: string; text: string }[] = [];
    for (const file of list) {
      if (file.size > 12 * 1024 * 1024) continue;
      const text = await file.text();
      if (/QSO\s*:/i.test(text) || /START-OF-LOG/i.test(text) || file.name.endsWith('.cbr') || file.name.endsWith('.log')) {
        logs.push({ fileName: file.name, text });
      }
    }
    if (logs.length === 0) {
      app.showToast('没有识别到 Cabrillo 日志（文件内应包含 QSO: 行）');
      return;
    }
    app.addLogs(logs);
    app.showToast(`已加入 ${logs.length} 份日志`);
  };

  const handleCsv = async (file: File) => {
    const text = await file.text();
    const info = app.importRegistrationsCsv(text);
    setCsvProblems(info.problems);
    app.showToast(`已导入 ${info.added} 条报名记录`);
  };

  const updateContest = (patch: Partial<ContestConfig>) => app.setContest({ ...app.contest, ...patch });

  const toggleBand = (band: Band) => {
    const allowed = app.contest.allowedBands.includes(band)
      ? app.contest.allowedBands.filter((b) => b !== band)
      : [...app.contest.allowedBands, band];
    updateContest({ allowedBands: allowed.length === 0 ? app.contest.allowedBands : allowed });
  };

  const toggleMode = (mode: Mode) => {
    const allowed = app.contest.allowedModes.includes(mode)
      ? app.contest.allowedModes.filter((m) => m !== mode)
      : [...app.contest.allowedModes, mode];
    updateContest({ allowedModes: allowed.length === 0 ? app.contest.allowedModes : allowed });
  };

  const restIndexProblem = (() => {
    for (let i = 0; i < app.contest.restWindows.length; i++) {
      const w = app.contest.restWindows[i]!;
      if (!w.from || !w.to) return i;
      if (w.from >= w.to) return i;
    }
    return -1;
  })();

  return (
    <div>
      <div className="page-head">
        <h1>导入日志</h1>
        <p>
          导入本次比赛的全部 Cabrillo 日志与报名名单。所有数据只保存在这台电脑的浏览器里，不会上传到任何服务器。
        </p>
      </div>

      {app.error && (
        <div className="notice" style={{ marginTop: 14 }}>
          <span>⚠</span>
          <span>{app.error}</span>
        </div>
      )}

      <div className="grid cols-3 section">
        <div className="card stat">
          <span className="label">已导入日志</span>
          <span className="value">{formatNumber(app.logFiles.length)}</span>
          <span className="sub">份 Cabrillo 文件，约 {(totalChars / 1024).toFixed(0)} KB 文本</span>
        </div>
        <div className="card stat">
          <span className="label">报名电台</span>
          <span className="value">{formatNumber(app.registrations.length)}</span>
          <span className="sub">含 {app.registrations.filter((r) => r.category === 'MULTI-OP').length} 个多机组</span>
        </div>
        <div className="card stat">
          <span className="label">允许频段 / 模式</span>
          <span className="value" style={{ fontSize: 17 }}>
            {app.contest.allowedBands.length} 段 · {app.contest.allowedModes.length} 种
          </span>
          <span className="sub">{app.contest.allowedBands.map((b) => `${b}m`).join(' ')}</span>
        </div>
      </div>

      <div className="section">
        <div className="dropzone" data-over={dragOver} onDragOver={(e) => { e.preventDefault(); setDragOver(true); }} onDragLeave={() => setDragOver(false)} onDrop={(e) => { e.preventDefault(); setDragOver(false); void handleFiles(e.dataTransfer.files); }}>
          <h3>把 Cabrillo 日志拖进来</h3>
          <p>可一次拖入几百份 .cbr / .log 文本文件，文件名即是呼号</p>
          <div className="pill-row" style={{ justifyContent: 'center' }}>
            <label className="btn primary" style={{ position: 'relative', overflow: 'hidden' }}>
              选择日志文件
              <input type="file" multiple accept=".cbr,.log,.txt,text/plain" style={{ position: 'absolute', inset: 0, opacity: 0, cursor: 'pointer' }} onChange={(e) => { if (e.target.files) void handleFiles(e.target.files); e.target.value = ''; }} />
            </label>
            <button className="btn" onClick={() => void app.loadSample()} disabled={app.loadingSample}>
              {app.loadingSample ? <span className="spinner" /> : null}
              载入示例比赛（324 份日志）
            </button>
          </div>
        </div>
      </div>

      {app.logFiles.length > 0 && (
        <div className="filelist">
          <div className="filelist-head">
            <span>{formatNumber(app.logFiles.length)} 份日志</span>
            <button className="btn ghost small" onClick={() => app.clearAll()}>全部清空</button>
          </div>
          <div className="filelist-body">
            {app.logFiles.map((f) => (
              <div className="file-row" key={f.fileName}>
                <span className="badge neutral mono">{f.fileName.replace(/\.(cbr|log|txt)$/i, '')}</span>
                <span className="name mono">{f.fileName}</span>
                <span className="size">{(f.text.length / 1024).toFixed(1)} KB</span>
                <button className="btn ghost small" onClick={() => app.removeLog(f.fileName)} aria-label={`移除 ${f.fileName}`}>移除</button>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="section">
        <div className="section-head">
          <h2>报名名单</h2>
          <p>CSV 至少包含 call 与 zone 两列，用于核对交换分区与组别</p>
        </div>
        <div className="card" style={{ padding: 16, display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
          <label className="btn">
            导入报名 CSV
            <input type="file" accept=".csv,text/csv" style={{ display: 'none' }} onChange={(e) => { const file = e.target.files?.[0]; if (file) void handleCsv(file); e.target.value = ''; }} />
          </label>
          <span className="muted" style={{ fontSize: 13 }}>
            当前 {app.registrations.length} 个报名电台；未登记的电台无法核对报名分区，排名中单独标出。
          </span>
          {app.registrations.length > 0 && (
            <details style={{ flexBasis: '100%' }}>
              <summary className="muted" style={{ cursor: 'pointer', fontSize: 13 }}>查看报名名单</summary>
              <div className="table-wrap" style={{ marginTop: 10, maxHeight: 300, overflowY: 'auto' }}>
                <table>
                  <thead>
                    <tr><th>呼号</th><th>分区</th><th>组别</th><th>姓名</th></tr>
                  </thead>
                  <tbody>
                    {app.registrations.slice(0, 400).map((r) => (
                      <tr key={r.call}>
                        <td className="mono">{r.call}</td>
                        <td className="num">{r.zone}</td>
                        <td>{r.category === 'MULTI-OP' ? '多人多机' : '单人单机'}</td>
                        <td className="muted">{r.name ?? ''}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          )}
          {csvProblems.length > 0 && (
            <div className="notice" style={{ flexBasis: '100%' }}>
              <span>⚠</span>
              <div>
                <div>报名 CSV 有以下问题：</div>
                <ul>{csvProblems.map((p) => <li key={p}>{p}</li>)}</ul>
              </div>
            </div>
          )}
        </div>
      </div>

      <div className="section">
        <div className="section-head">
          <h2>比赛规则</h2>
          <button className="btn ghost small" onClick={() => setRulesOpen((v) => !v)}>{rulesOpen ? '收起' : '展开调整'}</button>
        </div>
        {rulesOpen && (
          <div className="card" style={{ padding: 16, display: 'grid', gap: 16 }}>
            <div className="grid cols-2">
              <div className="field">
                <label htmlFor="contest-name">比赛名称</label>
                <input id="contest-name" value={app.contest.name} onChange={(e) => updateContest({ name: e.target.value })} />
              </div>
              <div className="field">
                <label htmlFor="contest-id">Cabrillo CONTEST 标识</label>
                <input id="contest-id" value={app.contest.id} onChange={(e) => updateContest({ id: e.target.value })} />
              </div>
              <div className="field">
                <label htmlFor="contest-start">开始（UTC）</label>
                <input id="contest-start" type="datetime-local" value={toLocalInput(app.contest.startUtc)} onChange={(e) => updateContest({ startUtc: fromLocalInput(e.target.value) })} />
              </div>
              <div className="field">
                <label htmlFor="contest-end">结束（UTC）</label>
                <input id="contest-end" type="datetime-local" value={toLocalInput(app.contest.endUtc)} onChange={(e) => updateContest({ endUtc: fromLocalInput(e.target.value) })} />
              </div>
            </div>

            <div>
              <div className="field" style={{ marginBottom: 6 }}><label>允许的频段</label></div>
              <div className="chip-row">
                {ALL_BANDS.map((band) => (
                  <label className="chip" data-on={app.contest.allowedBands.includes(band)} key={band}>
                    <input type="checkbox" checked={app.contest.allowedBands.includes(band)} onChange={() => toggleBand(band)} />
                    {band}m
                  </label>
                ))}
              </div>
            </div>

            <div>
              <div className="field" style={{ marginBottom: 6 }}><label>允许的模式</label></div>
              <div className="chip-row">
                {ALL_MODES.map((mode) => (
                  <label className="chip" data-on={app.contest.allowedModes.includes(mode)} key={mode}>
                    <input type="checkbox" checked={app.contest.allowedModes.includes(mode)} onChange={() => toggleMode(mode)} />
                    {mode === 'DIGI' ? 'DIGI（FT8 等）' : mode}
                  </label>
                ))}
              </div>
            </div>

            <div className="grid cols-2">
              <div className="field">
                <label htmlFor="tolerance">时间容差（分钟）</label>
                <input id="tolerance" type="number" min={0} max={60} value={app.contest.timeToleranceMin} onChange={(e) => updateContest({ timeToleranceMin: Number(e.target.value) || 0 })} />
                <span className="hint">双方 UTC 时间差超过此值判为「时间差太多」</span>
              </div>
              <div className="grid cols-3" style={{ gap: 8 }}>
                <div className="field">
                  <label htmlFor="p-same">同国</label>
                  <input id="p-same" type="number" min={0} value={app.contest.points.sameCountry} onChange={(e) => updateContest({ points: { ...app.contest.points, sameCountry: Number(e.target.value) || 0 } })} />
                </div>
                <div className="field">
                  <label htmlFor="p-cont">同洲</label>
                  <input id="p-cont" type="number" min={0} value={app.contest.points.sameContinent} onChange={(e) => updateContest({ points: { ...app.contest.points, sameContinent: Number(e.target.value) || 0 } })} />
                </div>
                <div className="field">
                  <label htmlFor="p-other">跨洲</label>
                  <input id="p-other" type="number" min={0} value={app.contest.points.otherContinent} onChange={(e) => updateContest({ points: { ...app.contest.points, otherContinent: Number(e.target.value) || 0 } })} />
                </div>
              </div>
            </div>

            <div>
              <div className="station-head" style={{ marginBottom: 6 }}>
                <div className="field"><label>休息时段（UTC，其间通联不计分）</label></div>
                <button className="btn small" onClick={() => updateContest({ restWindows: [...app.contest.restWindows, { from: '2026-03-07T10:00', to: '2026-03-07T12:00', label: '休息' }] })}>＋ 添加</button>
              </div>
              {app.contest.restWindows.length === 0 && <span className="hint">本次比赛不设休息时段</span>}
              {app.contest.restWindows.map((w, index) => (
                <div key={index} style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: 6 }}>
                  <input className="mono" value={w.from} onChange={(e) => {
                    const next = [...app.contest.restWindows];
                    next[index] = { ...w, from: e.target.value };
                    updateContest({ restWindows: next });
                  }} style={{ border: '1px solid var(--border-strong)', borderRadius: 8, padding: '6px 9px', width: 150 }} />
                  <span className="muted">至</span>
                  <input className="mono" value={w.to} onChange={(e) => {
                    const next = [...app.contest.restWindows];
                    next[index] = { ...w, to: e.target.value };
                    updateContest({ restWindows: next });
                  }} style={{ border: '1px solid var(--border-strong)', borderRadius: 8, padding: '6px 9px', width: 150 }} />
                  <button className="btn ghost small" onClick={() => updateContest({ restWindows: app.contest.restWindows.filter((_, i) => i !== index) })}>删除</button>
                </div>
              ))}
              {restIndexProblem >= 0 && <span className="hint" style={{ color: 'var(--bad)' }}>第 {restIndexProblem + 1} 个时段不合法（开始需早于结束）</span>}
            </div>
          </div>
        )}
        {!rulesOpen && (
          <div className="card" style={{ padding: '12px 16px' }}>
            <div className="pill-row">
              <span className="badge neutral">{app.contest.name}</span>
              <span className="badge neutral mono">{app.contest.startUtc} → {app.contest.endUtc}</span>
              <span className="badge neutral">容差 {app.contest.timeToleranceMin} 分钟</span>
              <span className="badge neutral">同国 {app.contest.points.sameCountry} / 同洲 {app.contest.points.sameContinent} / 跨洲 {app.contest.points.otherContinent} 分</span>
              {app.contest.restWindows.length === 0
                ? <span className="badge neutral">无休息时段</span>
                : <span className="badge neutral">{app.contest.restWindows.length} 个休息时段</span>}
            </div>
          </div>
        )}
      </div>

      <div className="section" style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
        <button className="btn primary" onClick={app.runAnalysis} disabled={app.running || app.logFiles.length === 0}>
          {app.running ? <span className="spinner" /> : null}
          {app.running ? '核对中…' : '开始核对'}
        </button>
        {app.progress && <span className="muted" style={{ fontSize: 13 }}>{app.progress.label}（{app.progress.done}/{app.progress.total}）</span>}
        {app.result && <span className="muted" style={{ fontSize: 13 }}>上次核对：{formatNumber(app.result.summary.totalQso)} 条通联</span>}
      </div>

      <div className="section">
        <div className="section-head"><h2>判定规则一览</h2></div>
        <div className="card">
          {Object.entries(VERDICT_LABELS).map(([verdict, label]) => (
            <div className="verdict-row" key={verdict} style={{ cursor: 'default' }}>
              <div className="label">
                <b>{label}</b>
                <span style={{ whiteSpace: 'normal' }}>{VERDICT_HINTS[verdict as keyof typeof VERDICT_HINTS]}</span>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
