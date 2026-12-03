import type { CheckResult, Dataset, StoredState } from './types';

const DB_NAME = 'logcheck';
const STORE = 'state';
const DATASET_KEY = 'dataset';
const RESULT_KEY = 'result';
/** 存储结构版本；判定规则变化时递增，旧结果会作废 */
const STORAGE_VERSION = 3;

interface Versioned<T> {
  version: number;
  value: T;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function read<T>(key: string): Promise<Versioned<T> | null> {
  const db = await openDb();
  return new Promise<Versioned<T> | null>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readonly');
    const request = tx.objectStore(STORE).get(key);
    request.onsuccess = () => resolve((request.result as Versioned<T> | undefined) ?? null);
    request.onerror = () => reject(request.error);
    tx.oncomplete = () => db.close();
  });
}

async function write<T>(key: string, value: T): Promise<void> {
  const db = await openDb();
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put({ version: STORAGE_VERSION, value }, key);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error);
    };
  });
}

export async function loadState(): Promise<StoredState | null> {
  try {
    const [datasetEntry, resultEntry] = await Promise.all([
      read<Dataset>(DATASET_KEY),
      read<CheckResult>(RESULT_KEY),
    ]);
    const dataset = datasetEntry && datasetEntry.version === STORAGE_VERSION ? datasetEntry.value : null;
    const result = resultEntry && resultEntry.version === STORAGE_VERSION ? resultEntry.value : null;
    if (!dataset && !result) return null;
    return { dataset, result, version: STORAGE_VERSION };
  } catch {
    return null;
  }
}

/** 日志与规则改动时写；体积较大，调用方需自行防抖 */
export async function saveDataset(dataset: Dataset): Promise<void> {
  try {
    await write(DATASET_KEY, dataset);
  } catch (error) {
    console.warn('保存日志到浏览器存储失败（可能超出配额）', error);
  }
}

/** 核对结果单独存一份，体积比日志大得多，只在核对完成时写 */
export async function saveResult(result: CheckResult | null): Promise<void> {
  try {
    if (result) await write(RESULT_KEY, result);
    else await deleteKey(RESULT_KEY);
  } catch (error) {
    console.warn('保存核对结果到浏览器存储失败（可能超出配额）', error);
  }
}

async function deleteKey(key: string): Promise<void> {
  const db = await openDb();
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).delete(key);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error);
    };
  });
}

export async function clearState(): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).clear();
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error);
      };
    });
  } catch {
    /* ignore */
  }
}
