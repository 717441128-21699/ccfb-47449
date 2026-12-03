/** 两个呼号之间的编辑距离，用于提示“抄错一个字母” */
export function levenshtein(a: string, b: string): number {
  const s = a.toUpperCase();
  const t = b.toUpperCase();
  if (s === t) return 0;
  if (s.length === 0) return t.length;
  if (t.length === 0) return s.length;
  let prev = new Array<number>(t.length + 1);
  let curr = new Array<number>(t.length + 1);
  for (let j = 0; j <= t.length; j++) prev[j] = j;
  for (let i = 1; i <= s.length; i++) {
    curr[0] = i;
    const si = s.charCodeAt(i - 1);
    for (let j = 1; j <= t.length; j++) {
      const tj = t.charCodeAt(j - 1);
      const cost = si === tj ? 0 : 1;
      curr[j] = Math.min(prev[j]! + 1, curr[j - 1]! + 1, prev[j - 1]! + cost);
    }
    const tmp = prev;
    prev = curr;
    curr = tmp;
  }
  return prev[t.length]!;
}

/** 呼号相近到足以认为是抄写错误 */
export function looksLikeTypo(logged: string, actual: string): boolean {
  const a = logged.toUpperCase();
  const b = actual.toUpperCase();
  if (!a || !b) return false;
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  // 首字母不同的呼号几乎不可能是同一个台（常见抄错集中在数字与后缀）
  if (a[0] !== b[0]) return false;
  const distance = levenshtein(a, b);
  const maxAllowed = b.length >= 6 ? 2 : 1;
  return distance <= maxAllowed;
}

export function isoToMinutes(iso: string): number {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) throw new Error(`时间格式无法识别：${iso}`);
  return Math.floor(t / 60000);
}

export function minutesToUtcLabel(minutes: number): string {
  const ms = minutes * 60000;
  const d = new Date(ms);
  return `${d.toISOString().slice(0, 10)} ${d.toISOString().slice(11, 16)}Z`;
}

export function qsoUtcLabel(q: { date: string; time: string }): string {
  return `${q.date} ${q.time.slice(0, 2)}:${q.time.slice(2, 4)}Z`;
}

export function clockLabel(utcMinutes: number): string {
  const d = new Date(utcMinutes * 60000);
  return `${d.getUTCHours().toString().padStart(2, '0')}:${d.getUTCMinutes().toString().padStart(2, '0')}`;
}

export function formatSignedMinutes(delta: number): string {
  const sign = delta > 0 ? '+' : '';
  return `${sign}${delta} 分钟`;
}
