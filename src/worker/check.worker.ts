/// <reference lib="webworker" />
import { runCheck } from '../lib/checker';
import type { CheckResult, Dataset } from '../lib/types';

export type WorkerRequest =
  | { type: 'check'; dataset: Dataset }
  | { type: 'cancel' };

export type WorkerResponse =
  | { type: 'progress'; done: number; total: number; label: string }
  | { type: 'done'; result: CheckResult }
  | { type: 'error'; message: string };

const post = (message: WorkerResponse, transfer?: Transferable[]): void => {
  if (transfer) (self as DedicatedWorkerGlobalScope).postMessage(message, transfer);
  else (self as DedicatedWorkerGlobalScope).postMessage(message);
};

self.onmessage = (event: MessageEvent<WorkerRequest>) => {
  const data = event.data;
  if (data.type !== 'check') return;
  try {
    post({ type: 'progress', done: 0, total: data.dataset.logs.length, label: '正在解析 Cabrillo 日志' });
    const result = runCheck(data.dataset, { now: new Date() });
    post({ type: 'done', result });
  } catch (error) {
    post({ type: 'error', message: error instanceof Error ? error.message : String(error) });
  }
};
