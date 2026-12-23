export interface DiffLine {
  type: 'equal' | 'add' | 'remove';
  text: string;
  oldLineNo?: number;
  newLineNo?: number;
}

export interface DiffSummary {
  lines: DiffLine[];
  added: number;
  removed: number;
  unchanged: number;
}

/**
 * Clean, zero-dependency Myers/LCS line-level diff for comparing prompt versions
 * or comparing raw input against the synthesized prompt.
 */
export function computeLineDiff(beforeText: string, afterText: string): DiffSummary {
  const a = beforeText ? beforeText.replace(/\r\n/g, '\n').split('\n') : [];
  const b = afterText ? afterText.replace(/\r\n/g, '\n').split('\n') : [];
  const m = a.length;
  const n = b.length;

  // Guard against huge inputs (keep O(m*n) bounded and instantaneous)
  if (m * n > 250_000) {
    const lines: DiffLine[] = [
      ...a.map((text, idx) => ({ type: 'remove' as const, text, oldLineNo: idx + 1 })),
      ...b.map((text, idx) => ({ type: 'add' as const, text, newLineNo: idx + 1 })),
    ];
    return { lines, added: n, removed: m, unchanged: 0 };
  }

  // Build DP table for LCS length
  const dp: number[][] = Array.from({ length: m + 1 }, () =>
    new Array<number>(n + 1).fill(0)
  );
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      if (a[i] === b[j]) {
        dp[i][j] = dp[i + 1][j + 1] + 1;
      } else {
        dp[i][j] = Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }
  }

  const lines: DiffLine[] = [];
  let i = 0;
  let j = 0;
  let added = 0;
  let removed = 0;
  let unchanged = 0;

  while (i < m && j < n) {
    if (a[i] === b[j]) {
      lines.push({
        type: 'equal',
        text: a[i],
        oldLineNo: i + 1,
        newLineNo: j + 1,
      });
      unchanged++;
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      lines.push({ type: 'remove', text: a[i], oldLineNo: i + 1 });
      removed++;
      i++;
    } else {
      lines.push({ type: 'add', text: b[j], newLineNo: j + 1 });
      added++;
      j++;
    }
  }

  while (i < m) {
    lines.push({ type: 'remove', text: a[i], oldLineNo: i + 1 });
    removed++;
    i++;
  }
  while (j < n) {
    lines.push({ type: 'add', text: b[j], newLineNo: j + 1 });
    added++;
    j++;
  }

  return { lines, added, removed, unchanged };
}
