/**
 * SpecMatrix Global — Unified HomeTech TCO, Break-Even Payback & UPS Engineering Math
 *
 * Single source of truth imported by `HomeTechCalc.astro`, `tools/hometech-tco-studio.astro`,
 * and unit tests so TCO, break-even payback, UPS Peukert runtime, and VA sizing
 * never drift between pages.
 */

export type TcoCurrency = "USD" | "KRW" | "EUR" | "JPY";

export const STANDARD_UPS_VA_CLASSES = [600, 750, 900, 1000, 1200, 1500, 2000, 3000] as const;
export const UPS_PEUKERT_EXPONENT = 1.15;
export const UPS_PEAK_HEADROOM_FACTOR = 1.4;

export interface DeviceTcoInput {
  idleW: number;
  typicalW: number;
  dailyHoursActive: number;
  years: number;
  ratePerKwh: number;
  hardwarePrice: number;
  annualConsumables: number;
  currency: TcoCurrency;
}

export interface DeviceTcoResult {
  avgW: number;
  annualKwh: number;
  annualElec: number;
  annualCons: number;
  annualOp: number;
  hw: number;
  totalElec: number;
  totalCons: number;
  totalTco: number;
  hwPct: number;
  elecPct: number;
  consPct: number;
}

export function computeDeviceTco(input: DeviceTcoInput): DeviceTcoResult {
  const idleW = Number.isFinite(input.idleW) && input.idleW >= 0 ? input.idleW : 0;
  const typicalW = Number.isFinite(input.typicalW) && input.typicalW >= 0 ? input.typicalW : 0;
  const hours = Math.max(0, Math.min(24, Number.isFinite(input.dailyHoursActive) ? input.dailyHoursActive : 8));
  const years = Math.max(1, Math.min(10, Math.round(Number.isFinite(input.years) ? input.years : 3)));
  const rate = Number.isFinite(input.ratePerKwh) && input.ratePerKwh >= 0 ? input.ratePerKwh : 0;
  const rawHw = Number.isFinite(input.hardwarePrice) && input.hardwarePrice >= 0 ? input.hardwarePrice : 0;
  const rawCons =
    Number.isFinite(input.annualConsumables) && input.annualConsumables >= 0
      ? input.annualConsumables
      : 0;

  const isZeroDec = input.currency === "KRW" || input.currency === "JPY";
  const avgW = (typicalW * hours + idleW * (24 - hours)) / 24;
  const annualKwh = avgW * 8.76;

  const annualElec = isZeroDec ? Math.round(annualKwh * rate) : +(annualKwh * rate).toFixed(2);
  const annualCons = isZeroDec ? Math.round(rawCons) : +rawCons.toFixed(2);
  const hw = isZeroDec ? Math.round(rawHw) : +rawHw.toFixed(2);
  const totalElec = isZeroDec ? annualElec * years : +(annualElec * years).toFixed(2);
  const totalCons = isZeroDec ? Math.round(annualCons * years) : +(annualCons * years).toFixed(2);
  const totalTco = isZeroDec
    ? Math.round(hw + totalElec + totalCons)
    : +(hw + totalElec + totalCons).toFixed(2);
  const annualOp = isZeroDec ? annualElec + annualCons : +(annualElec + annualCons).toFixed(2);

  const hwPct = totalTco > 0 ? (hw / totalTco) * 100 : 100;
  const elecPct = totalTco > 0 ? (totalElec / totalTco) * 100 : 0;
  const consPct = totalTco > 0 ? Math.max(0, 100 - hwPct - elecPct) : 0;

  return {
    avgW,
    annualKwh,
    annualElec,
    annualCons,
    annualOp,
    hw,
    totalElec,
    totalCons,
    totalTco,
    hwPct,
    elecPct,
    consPct,
  };
}

export interface BreakEvenInput {
  hwA: number;
  annualOpA: number;
  hwB: number;
  annualOpB: number;
  years?: number;
  currency?: TcoCurrency;
}

export type BreakEvenKind = "identical" | "month_0" | "never" | "finite";

export interface BreakEvenResult {
  kind: BreakEvenKind;
  months: number | null;
  crossYear: number | null;
  crossCost: number | null;
  withinHorizon: boolean;
  linesIdentical: boolean;
  moreExpensiveSide: "A" | "B" | "tie";
  cheaperUpfrontSide: "A" | "B" | "tie";
  hwDiffAbs: number;
  annualOpSavings: number;
}

export function evaluateBreakEvenPayback(input: BreakEvenInput): BreakEvenResult {
  const curr = input.currency ?? "USD";
  const years = Math.max(1, Math.min(10, Math.round(Number.isFinite(input.years) ? (input.years as number) : 3)));
  const hwA = Number.isFinite(input.hwA) ? Math.max(0, input.hwA) : 0;
  const hwB = Number.isFinite(input.hwB) ? Math.max(0, input.hwB) : 0;
  const annualOpA = Number.isFinite(input.annualOpA) ? Math.max(0, input.annualOpA) : 0;
  const annualOpB = Number.isFinite(input.annualOpB) ? Math.max(0, input.annualOpB) : 0;

  const epsMoney = curr === "KRW" || curr === "JPY" ? 100 : 0.5;
  const epsOp = curr === "KRW" || curr === "JPY" ? 10 : 0.05;
  const hwDiff = hwA - hwB; // > 0 means A costs more upfront
  const opDiff = annualOpA - annualOpB;
  const hwDiffAbs = Math.abs(hwDiff);
  const linesIdentical = hwDiffAbs < epsMoney && Math.abs(opDiff) < epsOp;

  if (linesIdentical) {
    return {
      kind: "identical",
      months: 0,
      crossYear: null,
      crossCost: null,
      withinHorizon: true,
      linesIdentical: true,
      moreExpensiveSide: "tie",
      cheaperUpfrontSide: "tie",
      hwDiffAbs,
      annualOpSavings: 0,
    };
  }

  if (hwDiffAbs < epsMoney) {
    return {
      kind: "month_0",
      months: 0,
      crossYear: 0,
      crossCost: hwA,
      withinHorizon: true,
      linesIdentical: false,
      moreExpensiveSide: "tie",
      cheaperUpfrontSide: "tie",
      hwDiffAbs,
      annualOpSavings: Math.abs(opDiff),
    };
  }

  const moreExpensiveSide: "A" | "B" = hwDiff > 0 ? "A" : "B";
  const cheaperUpfrontSide: "A" | "B" = hwDiff > 0 ? "B" : "A";
  const annualOpSavings = hwDiff > 0 ? annualOpB - annualOpA : annualOpA - annualOpB;

  if (annualOpSavings <= 1e-6) {
    return {
      kind: "never",
      months: null,
      crossYear: null,
      crossCost: null,
      withinHorizon: false,
      linesIdentical: false,
      moreExpensiveSide,
      cheaperUpfrontSide,
      hwDiffAbs,
      annualOpSavings,
    };
  }

  const crossYear = hwDiffAbs / annualOpSavings;
  const months = crossYear * 12;
  const crossCost = hwA + annualOpA * crossYear;
  const withinHorizon = crossYear <= years + 1e-6;

  return {
    kind: "finite",
    months,
    crossYear,
    crossCost,
    withinHorizon,
    linesIdentical: false,
    moreExpensiveSide,
    cheaperUpfrontSide,
    hwDiffAbs,
    annualOpSavings,
  };
}

export interface UpsRuntimeInput {
  upsWattRating: number;
  halfLoadRuntimeMin: number;
  loadW: number;
}

/**
 * Peukert-adjusted UPS backup runtime estimate (clamped to 1–240 minutes).
 */
export function estimateUpsRuntimeMinutes(input: UpsRuntimeInput): number {
  const upsW = Number.isFinite(input.upsWattRating) && input.upsWattRating > 0 ? input.upsWattRating : 400;
  const halfMin =
    Number.isFinite(input.halfLoadRuntimeMin) && input.halfLoadRuntimeMin > 0
      ? input.halfLoadRuntimeMin
      : 8;
  const loadW = Number.isFinite(input.loadW) ? input.loadW : 0;
  if (loadW <= 0) return 240;

  const rawMin = halfMin * Math.pow((0.5 * upsW) / Math.max(loadW, 1), UPS_PEUKERT_EXPONENT);
  return Math.max(1, Math.min(240, rawMin));
}

export interface UpsSizingInput {
  peakLoadW: number;
  typicalLoadW: number;
}

export interface UpsSizingResult {
  minUpsWatt: number;
  rawNeededVa: number;
  recommendedVaClass: number;
}

export function recommendUpsSizing(input: UpsSizingInput): UpsSizingResult {
  const peak = Number.isFinite(input.peakLoadW) && input.peakLoadW > 0 ? input.peakLoadW : 0;
  const typ = Number.isFinite(input.typicalLoadW) && input.typicalLoadW > 0 ? input.typicalLoadW : 0;
  const minUpsWatt = Math.ceil(peak * UPS_PEAK_HEADROOM_FACTOR);
  const rawNeededVa = Math.max(minUpsWatt / 0.6, typ * 2.4);
  const recommendedVaClass = STANDARD_UPS_VA_CLASSES.find((v) => v >= rawNeededVa) ?? 3000;
  return { minUpsWatt, rawNeededVa, recommendedVaClass };
}

export interface UpsCompatibilityInput {
  upsWattRating: number;
  halfLoadRuntimeMin: number;
  upsWaveform: "pure-sine" | "simulated-sine" | null;
  dualVoltage: boolean;
  inputVoltageRange: string;
  activeGrid: "230" | "120";
  requireActivePfc: boolean;
  combinedTypW: number;
  combinedPeakW: number;
}

export interface UpsCompatibilityResult {
  is120Only: boolean;
  is230Only: boolean;
  gridMismatch: boolean;
  pfcViolation: boolean;
  loadPct: number;
  overload: boolean;
  runtimeMin: number;
  safeShutdownOk: boolean;
  verdict: "grid_mismatch" | "overload" | "pfc_caution" | "pass";
}

export function evaluateUpsCompatibility(input: UpsCompatibilityInput): UpsCompatibilityResult {
  const upsW = Number.isFinite(input.upsWattRating) && input.upsWattRating > 0 ? input.upsWattRating : 400;
  const halfMin =
    Number.isFinite(input.halfLoadRuntimeMin) && input.halfLoadRuntimeMin > 0
      ? input.halfLoadRuntimeMin
      : 8;
  const voltageStr = String(input.inputVoltageRange || "").toLowerCase();
  const is120Only = !input.dualVoltage && voltageStr.includes("120v") && !voltageStr.includes("230v");
  const is230Only = !input.dualVoltage && voltageStr.includes("230v") && !voltageStr.includes("120v");
  const gridMismatch =
    (input.activeGrid === "230" && is120Only) || (input.activeGrid === "120" && is230Only);
  const pfcViolation = input.requireActivePfc && input.upsWaveform !== "pure-sine";
  const loadPct = input.combinedTypW > 0 ? Math.round((input.combinedTypW / upsW) * 100) : 0;
  const overload = input.combinedTypW > upsW * 0.9 || input.combinedPeakW > upsW;
  const runtimeMin = estimateUpsRuntimeMinutes({
    upsWattRating: upsW,
    halfLoadRuntimeMin: halfMin,
    loadW: input.combinedTypW,
  });
  const safeShutdownOk = runtimeMin >= 5 && !overload && !gridMismatch;

  const verdict: UpsCompatibilityResult["verdict"] = gridMismatch
    ? "grid_mismatch"
    : overload
      ? "overload"
      : pfcViolation
        ? "pfc_caution"
        : "pass";

  return {
    is120Only,
    is230Only,
    gridMismatch,
    pfcViolation,
    loadPct,
    overload,
    runtimeMin,
    safeShutdownOk,
    verdict,
  };
}
