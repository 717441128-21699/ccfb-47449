import { AppProvider, useApp } from './state';
import { ImportPage } from './pages/ImportPage';
import { ReviewPage } from './pages/ReviewPage';
import { StandingsPage } from './pages/StandingsPage';

function Shell() {
  const app = useApp();
  const problemCount = app.result ? app.result.summary.totalQso - app.result.summary.validQso : 0;

  return (
    <>
      <div className="topbar">
        <div className="topbar-inner">
          <div className="brand">
            <span className="brand-mark">LC</span>
            <span>
              通联赛成绩审核
              <small>Cabrillo 交叉核对 · 浏览器本地运行</small>
            </span>
          </div>
          <nav className="tabs" role="tablist" aria-label="页面">
            <button role="tab" className="tab" aria-selected={app.page === 'import'} onClick={() => app.setPage('import')}>
              导入日志{app.logFiles.length > 0 && <span className="count">{app.logFiles.length}</span>}
            </button>
            <button role="tab" className="tab" aria-selected={app.page === 'review'} onClick={() => app.setPage('review')}>
              核对结果{app.result && <span className="count">{problemCount}</span>}
            </button>
            <button role="tab" className="tab" aria-selected={app.page === 'standings'} onClick={() => app.setPage('standings')}>
              成绩排名{app.result && <span className="count">{app.result.standings['SINGLE-OP'].length}</span>}
            </button>
          </nav>
        </div>
      </div>

      <div className="shell">
        {!app.hydrated && <div className="empty">正在读取本地数据…</div>}
        {app.hydrated && app.page === 'import' && <ImportPage />}
        {app.hydrated && app.page === 'review' && <ReviewPage />}
        {app.hydrated && app.page === 'standings' && <StandingsPage />}
      </div>

      {app.toast && <div className="toast">{app.toast}</div>}
    </>
  );
}

export default function App() {
  return (
    <AppProvider>
      <Shell />
    </AppProvider>
  );
}
