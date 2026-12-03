import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { CheckResult, ContestConfig, Dataset, Registration, StoredState } from './lib/types';
import { DEFAULT_CONTEST, parseRegistrationsCsv } from './lib/format';
import { clearState, loadState, saveDataset, saveResult } from './lib/storage';
import { startCheck } from './lib/runCheckClient';

export type PageKey = 'import' | 'review' | 'standings';

interface AppState {
  page: PageKey;
  setPage: (page: PageKey) => void;
  contest: ContestConfig;
  setContest: (contest: ContestConfig) => void;
  registrations: Registration[];
  setRegistrations: (registrations: Registration[]) => void;
  logFiles: Dataset['logs'];
  addLogs: (files: Dataset['logs']) => void;
  removeLog: (fileName: string) => void;
  clearAll: () => void;
  importRegistrationsCsv: (text: string) => { added: number; problems: string[] };
  loadSample: () => Promise<void>;
  loadingSample: boolean;
  running: boolean;
  progress: { done: number; total: number; label: string } | null;
  result: CheckResult | null;
  error: string | null;
  runAnalysis: () => void;
  hydrated: boolean;
  toast: string | null;
  showToast: (message: string) => void;
  /** 从排名页跳转时指定要查看的电台 */
  focusedCall: string | null;
  focusStation: (call: string) => void;
  clearFocus: () => void;
}

const AppContext = createContext<AppState | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [page, setPage] = useState<PageKey>('import');
  const [contest, setContest] = useState<ContestConfig>(DEFAULT_CONTEST);
  const [registrations, setRegistrations] = useState<Registration[]>([]);
  const [logFiles, setLogFiles] = useState<Dataset['logs']>([]);
  const [result, setResult] = useState<CheckResult | null>(null);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<AppState['progress']>(null);
  const [error, setError] = useState<string | null>(null);
  const [hydrated, setHydrated] = useState(false);
  const [loadingSample, setLoadingSample] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [focusedCall, setFocusedCall] = useState<string | null>(null);
  const focusStation = useCallback((call: string) => {
    setFocusedCall(call);
    setPage('review');
  }, []);
  const clearFocus = useCallback(() => setFocusedCall(null), []);
  const toastTimer = useRef<number | null>(null);
  const cancelRef = useRef<null | (() => void)>(null);

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimer.current !== null) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 2600);
  }, []);

  useEffect(() => {
    let cancelled = false;
    loadState().then((state: StoredState | null) => {
      if (cancelled) return;
      if (state) {
        if (state.dataset) {
          setContest(state.dataset.contest);
          setRegistrations(state.dataset.registrations);
          setLogFiles(state.dataset.logs);
        }
        if (state.result) {
          setResult(state.result);
              setPage('review');
        }
      }
      setHydrated(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    const dataset: Dataset = { contest, registrations, logs: logFiles };
    const timer = window.setTimeout(() => {
      void saveDataset(dataset);
    }, 400);
    return () => window.clearTimeout(timer);
  }, [hydrated, contest, registrations, logFiles]);

  // 核对结果单独持久化，避免每次调整日志都把几十 MB 的结果重写一遍
  const lastPersistedResult = useRef<CheckResult | null>(null);
  useEffect(() => {
    if (!hydrated) return;
    if (lastPersistedResult.current === result) return;
    lastPersistedResult.current = result;
    void saveResult(result);
  }, [hydrated, result]);

  const addLogs = useCallback((files: Dataset['logs']) => {
    setLogFiles((prev) => {
      const names = new Set(prev.map((f) => f.fileName));
      const incoming = files.filter((f) => !names.has(f.fileName));
      return [...prev, ...incoming];
    });
    setResult(null);
  }, []);

  const removeLog = useCallback((fileName: string) => {
    setLogFiles((prev) => prev.filter((f) => f.fileName !== fileName));
    setResult(null);
  }, []);

  const clearAll = useCallback(() => {
    setLogFiles([]);
    setResult(null);
    setError(null);
    clearState();
  }, []);

  const importRegistrationsCsv = useCallback((text: string) => {
    const parsed = parseRegistrationsCsv(text);
    if (parsed.registrations.length > 0) {
      setRegistrations(parsed.registrations);
      setResult(null);
    }
    return { added: parsed.registrations.length, problems: parsed.problems };
  }, []);

  const loadSample = useCallback(async () => {
    setLoadingSample(true);
    setError(null);
    try {
      const response = await fetch(`${import.meta.env.BASE_URL}sample/dataset.json`);
      if (!response.ok) throw new Error(`无法读取示例数据（HTTP ${response.status}）`);
      const dataset = (await response.json()) as Dataset;
      setContest(dataset.contest);
      setRegistrations(dataset.registrations);
      setLogFiles(dataset.logs);
      setResult(null);
      showToast(`已载入示例比赛：${dataset.logs.length} 份日志、${dataset.registrations.length} 个报名电台`);
    } catch (e) {
      setError(e instanceof Error ? e.message : '载入示例比赛失败');
    } finally {
      setLoadingSample(false);
    }
  }, [showToast]);

  const runAnalysis = useCallback(() => {
    if (logFiles.length === 0) {
      setError('还没有导入任何日志');
      return;
    }
    cancelRef.current?.();
    setRunning(true);
    setError(null);
    setProgress(null);
    const dataset: Dataset = { contest, registrations, logs: logFiles };
    const controller = startCheck(dataset, (done, total, label) => {
      setProgress({ done, total, label });
    });
    cancelRef.current = controller.cancel;
    controller.promise
      .then((checked) => {
        setResult(checked);
        setRunning(false);
        setProgress(null);
        setPage('review');
        showToast(`核对完成：${checked.summary.totalQso.toLocaleString('zh-CN')} 条通联，用时 ${(checked.durationMs / 1000).toFixed(1)} 秒`);
      })
      .catch((e: unknown) => {
        setRunning(false);
        setProgress(null);
        const message = e instanceof Error ? e.message : String(e);
        if (message !== '已取消') setError(message);
      });
  }, [contest, logFiles, registrations, showToast]);

  const value = useMemo<AppState>(
    () => ({
      page,
      setPage,
      contest,
      setContest,
      registrations,
      setRegistrations,
      logFiles,
      addLogs,
      removeLog,
      clearAll,
      importRegistrationsCsv,
      loadSample,
      loadingSample,
      running,
      progress,
      result,
      error,
      runAnalysis,
      hydrated,
      toast,
      showToast,
      focusedCall,
      focusStation,
      clearFocus,
    }),
    [
      page,
      contest,
      registrations,
      logFiles,
      addLogs,
      removeLog,
      clearAll,
      importRegistrationsCsv,
      loadSample,
      loadingSample,
      running,
      progress,
      result,
      error,
      runAnalysis,
      hydrated,
      toast,
      showToast,
      focusedCall,
      focusStation,
      clearFocus,
    ],
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppState {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp 需要在 AppProvider 内使用');
  return ctx;
}
