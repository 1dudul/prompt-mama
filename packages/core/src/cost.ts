import type { ModelConfig } from './types.js';

/**
 * Lightweight token estimator that accounts for CJK density (~1.4 chars/token)
 * vs ASCII/code density (~3.8 chars/token).
 */
export function estimateTokens(text: string): number {
  if (!text) return 0;
  let cjkCount = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (
      (code >= 0x4e00 && code <= 0x9fff) ||
      (code >= 0x3400 && code <= 0x4dbf) ||
      (code >= 0x3000 && code <= 0x303f) ||
      (code >= 0xff00 && code <= 0xffef)
    ) {
      cjkCount++;
    }
  }
  const otherCount = text.length - cjkCount;
  return Math.ceil(cjkCount / 1.35 + otherCount / 3.8);
}

export function estimateCostUsd(
  inputTokens: number,
  outputTokens: number,
  model: Pick<ModelConfig, 'inputPricePer1M' | 'outputPricePer1M'>
): number {
  return (
    (inputTokens / 1_000_000) * model.inputPricePer1M +
    (outputTokens / 1_000_000) * model.outputPricePer1M
  );
}

export interface SavingsBreakdown {
  cheapCostUsd: number;
  hypotheticalExpensiveCostUsd: number;
  savedUsd: number;
  savedPercent: number;
}

/**
 * Estimates how much money the user saved by running interactive clarification
 * on the cheap model instead of burning ~3x multi-turn context on the expensive model.
 */
export function calculateSavings(params: {
  cheapInputTokens: number;
  cheapOutputTokens: number;
  cheapModel: Pick<ModelConfig, 'inputPricePer1M' | 'outputPricePer1M'>;
  expensiveModel: Pick<ModelConfig, 'inputPricePer1M' | 'outputPricePer1M'>;
}): SavingsBreakdown {
  const cheapCostUsd = estimateCostUsd(
    params.cheapInputTokens,
    params.cheapOutputTokens,
    params.cheapModel
  );
  // Without clarification, vague prompting typically causes at least 1.8x wasted rework turns on expensive model
  const hypotheticalExpensiveCostUsd = estimateCostUsd(
    Math.round(params.cheapInputTokens * 1.6),
    Math.round(params.cheapOutputTokens * 1.8),
    params.expensiveModel
  );
  const savedUsd = Math.max(0, hypotheticalExpensiveCostUsd - cheapCostUsd);
  const savedPercent =
    hypotheticalExpensiveCostUsd > 0
      ? Math.round((savedUsd / hypotheticalExpensiveCostUsd) * 100)
      : 0;

  return {
    cheapCostUsd,
    hypotheticalExpensiveCostUsd,
    savedUsd,
    savedPercent,
  };
}

export function formatUsd(usd: number): string {
  if (usd === 0) return '$0.0000';
  if (usd < 0.0001) return '<$0.0001';
  if (usd < 0.01) return `$${usd.toFixed(4)}`;
  return `$${usd.toFixed(3)}`;
}
