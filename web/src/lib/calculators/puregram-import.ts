/**
 * SpecMatrix Global — PureGram KR Domestic vs US Direct Import Break-Even Math
 *
 * Uses `krKrw` as the denominator for import savings percentage so reported
 * savings are mathematically bounded strictly below 100% whenever both prices
 * are positive, and guards invalid/zero inputs cleanly.
 */

export interface DirectImportInput {
  usUsd: number;
  shipUsd: number;
  krKrw: number;
  fxRate: number;
  totalPureActiveG: number;
  benchmarkUnitG: number;
  totalServings: number;
  thresholdKrw?: number;
}

export type DirectImportVerdict =
  | "invalid_input"
  | "import_cheaper"
  | "domestic_cheaper"
  | "break_even";

export interface DirectImportResult {
  verdict: DirectImportVerdict;
  totalUsUsd: number;
  usLandedKrw: number;
  krKrw: number;
  usBenchKrw: number;
  krBenchKrw: number;
  diffKrw: number;
  benchDeltaKrw: number;
  /** Positive savings % when direct import is cheaper (denominator = krKrw, bounded < 100%). */
  importSavingsPct: number;
  /** Positive savings % when KR domestic is cheaper (denominator = usLandedKrw, bounded < 100%). */
  krSavingsPct: number;
}

export function evaluateDirectImportBreakEven(input: DirectImportInput): DirectImportResult {
  const usUsd = Number.isFinite(input.usUsd) && input.usUsd > 0 ? input.usUsd : 0;
  const shipUsd = Number.isFinite(input.shipUsd) && input.shipUsd >= 0 ? input.shipUsd : 0;
  const krKrw = Number.isFinite(input.krKrw) && input.krKrw > 0 ? input.krKrw : 0;
  const fxRate = Number.isFinite(input.fxRate) && input.fxRate > 0 ? input.fxRate : 1400;
  const thresholdKrw =
    Number.isFinite(input.thresholdKrw) && (input.thresholdKrw as number) >= 0
      ? (input.thresholdKrw as number)
      : 500;

  const totalUsUsd = usUsd + shipUsd;
  const usLandedKrw = totalUsUsd * fxRate;

  const totalActive = Number.isFinite(input.totalPureActiveG) ? input.totalPureActiveG : 0;
  const benchUnit = Number.isFinite(input.benchmarkUnitG) ? input.benchmarkUnitG : 1;
  const fallbackServings =
    Number.isFinite(input.totalServings) && input.totalServings > 0 ? input.totalServings : 1;
  const benchUnits = totalActive > 0 && benchUnit > 0 ? totalActive / benchUnit : fallbackServings;

  const usBenchKrw = usLandedKrw / benchUnits;
  const krBenchKrw = krKrw / benchUnits;
  const diffKrw = krKrw - usLandedKrw;
  const benchDeltaKrw = Math.abs(krBenchKrw - usBenchKrw);

  if (usLandedKrw <= 0 || krKrw <= 0) {
    return {
      verdict: "invalid_input",
      totalUsUsd,
      usLandedKrw,
      krKrw,
      usBenchKrw,
      krBenchKrw,
      diffKrw,
      benchDeltaKrw,
      importSavingsPct: 0,
      krSavingsPct: 0,
    };
  }

  const importSavingsPct = krKrw > 0 ? (diffKrw / krKrw) * 100 : 0;
  const krSavingsPct = usLandedKrw > 0 ? (Math.abs(diffKrw) / usLandedKrw) * 100 : 0;

  let verdict: DirectImportVerdict = "break_even";
  if (diffKrw > thresholdKrw) {
    verdict = "import_cheaper";
  } else if (diffKrw < -thresholdKrw) {
    verdict = "domestic_cheaper";
  }

  return {
    verdict,
    totalUsUsd,
    usLandedKrw,
    krKrw,
    usBenchKrw,
    krBenchKrw,
    diffKrw,
    benchDeltaKrw,
    importSavingsPct,
    krSavingsPct,
  };
}
