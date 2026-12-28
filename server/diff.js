/**
 * Lightweight pure-JS unified diff generator (zero dependencies, Windows/Unix safe).
 * Bounds matrix size for huge files so edits stay instant and memory-safe.
 */
export function buildUnifiedDiff(relPath, beforeText, afterText, contextLines = 3) {
  const before = String(beforeText ?? '').replace(/\r\n/g, '\n').split('\n');
  const after = String(afterText ?? '').replace(/\r\n/g, '\n').split('\n');

  if (before.length === after.length && before.every((l, i) => l === after[i])) {
    return { diff: '', added: 0, removed: 0 };
  }

  // Common prefix & suffix trimming for speed
  let prefix = 0;
  while (prefix < before.length && prefix < after.length && before[prefix] === after[prefix]) {
    prefix++;
  }
  let suffix = 0;
  while (
    suffix < before.length - prefix &&
    suffix < after.length - prefix &&
    before[before.length - 1 - suffix] === after[after.length - 1 - suffix]
  ) {
    suffix++;
  }

  const midB = before.slice(prefix, before.length - suffix);
  const midA = after.slice(prefix, after.length - suffix);

  const ops = [];
  // Keep LCS matrix bounded; fall back to block replace for very large diffs
  if (midB.length * midA.length <= 250000) {
    const m = midB.length;
    const n = midA.length;
    const dp = Array.from({ length: m + 1 }, () => new Uint16Array(n + 1));
    for (let i = m - 1; i >= 0; i--) {
      for (let j = n - 1; j >= 0; j--) {
        if (midB[i] === midA[j]) dp[i][j] = dp[i + 1][j + 1] + 1;
        else dp[i][j] = dp[i + 1][j] >= dp[i][j + 1] ? dp[i + 1][j] : dp[i][j + 1];
      }
    }
    let i = 0;
    let j = 0;
    while (i < m && j < n) {
      if (midB[i] === midA[j]) {
        ops.push({ type: ' ', text: midB[i], bLine: prefix + i + 1, aLine: prefix + j + 1 });
        i++;
        j++;
      } else if (dp[i + 1][j] >= dp[i][j + 1]) {
        ops.push({ type: '-', text: midB[i], bLine: prefix + i + 1 });
        i++;
      } else {
        ops.push({ type: '+', text: midA[j], aLine: prefix + j + 1 });
        j++;
      }
    }
    while (i < m) {
      ops.push({ type: '-', text: midB[i], bLine: prefix + i + 1 });
      i++;
    }
    while (j < n) {
      ops.push({ type: '+', text: midA[j], aLine: prefix + j + 1 });
      j++;
    }
  } else {
    for (let i = 0; i < midB.length; i++) {
      ops.push({ type: '-', text: midB[i], bLine: prefix + i + 1 });
    }
    for (let j = 0; j < midA.length; j++) {
      ops.push({ type: '+', text: midA[j], aLine: prefix + j + 1 });
    }
  }

  let added = 0;
  let removed = 0;
  for (const op of ops) {
    if (op.type === '+') added++;
    else if (op.type === '-') removed++;
  }

  const headCtxStart = Math.max(0, prefix - contextLines);
  const headCtx = [];
  for (let k = headCtxStart; k < prefix; k++) {
    headCtx.push(` ${before[k]}`);
  }
  const tailCtxEnd = Math.min(before.length, before.length - suffix + contextLines);
  const tailCtx = [];
  for (let k = before.length - suffix; k < tailCtxEnd; k++) {
    tailCtx.push(` ${before[k]}`);
  }

  const bStart = headCtxStart + 1;
  const aStart = headCtxStart + 1;
  const bLen = headCtx.length + removed + ops.filter((o) => o.type === ' ').length + tailCtx.length;
  const aLen = headCtx.length + added + ops.filter((o) => o.type === ' ').length + tailCtx.length;

  const lines = [
    `--- a/${relPath}`,
    `+++ b/${relPath}`,
    `@@ -${bStart},${bLen} +${aStart},${aLen} @@`,
    ...headCtx,
    ...ops.map((o) => `${o.type}${o.text}`),
    ...tailCtx,
  ];

  // Cap diff string so huge newly created files stay readable
  const MAX_LINES = 140;
  const truncated = lines.length > MAX_LINES;
  const finalDiff = truncated
    ? [...lines.slice(0, MAX_LINES), `... (${lines.length - MAX_LINES} more diff lines)`].join('\n')
    : lines.join('\n');

  return { diff: finalDiff, added, removed };
}
