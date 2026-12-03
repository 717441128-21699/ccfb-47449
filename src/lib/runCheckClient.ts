import type { CheckResult, Dataset } from './types';
import { runCheck } from './checker';
import type { WorkerRequest, WorkerResponse } from '../worker/check.worker';

export interface CheckController {
  promise: Promise<CheckResult>;
  cancel: () => void;
  worker: Worker | null;
}

/**
 * 在 Web Worker 里跑核对。若浏览器不支持 Worker（或创建失败），
 * 回退到主线程执行，页面不会因此打不开。
 */
export function startCheck(dataset: Dataset, onProgress?: (done: number, total: number, label: string) => void): CheckController {
  let cancelled = false;
  let worker: Worker | null = null;
  let resolve!: (result: CheckResult) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<CheckResult>((res, rej) => {
    resolve = res;
    reject = rej;
  });

  try {
    worker = new Worker(new URL('../worker/check.worker.ts', import.meta.url), { type: 'module' });
  } catch {
    worker = null;
  }

  if (!worker) {
    onProgress?.(0, dataset.logs.length, '主线程核对（当前环境不支持 Web Worker）');
    setTimeout(() => {
      try {
        resolve(runCheck(dataset, { now: new Date() }));
      } catch (error) {
        reject(error instanceof Error ? error : new Error(String(error)));
      }
    }, 0);
    return { promise, cancel: () => { cancelled = true; }, worker };
  }

  worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
    const data = event.data;
    if (cancelled) return;
    if (data.type === 'progress') {
      onProgress?.(data.done, data.total, data.label);
      return;
    }
    if (data.type === 'done') {
      resolve(data.result);
      worker?.terminate();
      return;
    }
    if (data.type === 'error') {
      reject(new Error(data.message));
      worker?.terminate();
    }
  };
  worker.onerror = (event) => {
    reject(new Error(event.message || '核对工作线程出错'));
    worker?.terminate();
  };

  const request: WorkerRequest = { type: 'check', dataset };
  worker.postMessage(request);

  return {
    promise,
    cancel: () => {
      cancelled = true;
      worker?.terminate();
      reject(new Error('已取消'));
    },
    worker,
  };
}
