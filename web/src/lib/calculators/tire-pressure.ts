/**
 * SpecMatrix Global — Unified Road Tire Pressure Physics & ISO/ETRTO Hookless Guard
 *
 * Single source of truth imported by both `CycleGearCalc.astro` and
 * `tools/tire-pressure-guard.astro`, ensuring 100% consistent bar/psi math
 * and strict ISO/ETRTO 5.0 bar (72.5 psi) hookless safety enforcement.
 */

export const BAR_TO_PSI = 14.5038;
export const HOOKLESS_MAX_BAR = 5.0;
export const HOOKLESS_MAX_PSI = 72.5;
export const DEFAULT_INTERNAL_RIM_MM = 21;
export const FRONT_LOAD_RATIO = 0.42;
export const REAR_LOAD_RATIO = 0.58;

export type RimType = "hooked" | "hookless";
export type TireSurfaceId = "smooth" | "rough" | "worn" | "wet" | "cobble";

export const TIRE_SURFACE_FACTORS: Record<TireSurfaceId, number> = {
  smooth: 1.0,
  rough: 0.92,
  worn: 0.92, // Alias for rough asphalt used by CycleGearCalc item controls
  wet: 0.87,
  cobble: 0.81,
};

export function resolveSurfaceFactor(surface: string | null | undefined): number {
  const key = String(surface || "smooth").toLowerCase() as TireSurfaceId;
  return TIRE_SURFACE_FACTORS[key] ?? 1.0;
}

/**
 * ISO/ETRTO hookless ceiling check using single bar comparison.
 * Exactly 5.0 bar passes (`false`); strictly above 5.0 bar fails (`true`).
 */
export function isOverHooklessLimit(barVal: number): boolean {
  return Number.isFinite(barVal) && barVal > HOOKLESS_MAX_BAR;
}

export function barToPsi(barVal: number, isHooklessClamped = false): number {
  if (isHooklessClamped) return HOOKLESS_MAX_PSI;
  return Number.isFinite(barVal) ? barVal * BAR_TO_PSI : 0;
}

export interface TirePressureInput {
  systemKg: number;
  tireWidthMm: number;
  internalRimMm?: number;
  rimType: RimType;
  surface: string;
  userTargetBar?: number;
}

export interface TirePressureResult {
  systemKg: number;
  tireWidthMm: number;
  internalRimMm: number;
  measuredWidthMm: number;
  frontLoadKg: number;
  rearLoadKg: number;
  surfaceFactor: number;
  rawFrontBar: number;
  rawRearBar: number;
  safeFrontBar: number;
  safeRearBar: number;
  safeFrontPsi: number;
  safeRearPsi: number;
  isHookless: boolean;
  frontClamped: boolean;
  rearClamped: boolean;
  widthTooNarrowHookless: boolean;
  wideRim28Caution: boolean;
  userOverHookless: boolean;
}

export function computeTirePressure(input: TirePressureInput): TirePressureResult {
  const systemKg = Math.max(45, Math.min(140, Number.isFinite(input.systemKg) ? input.systemKg : 78));
  const tireWidthMm = Math.max(
    23,
    Math.min(45, Number.isFinite(input.tireWidthMm) ? input.tireWidthMm : 28)
  );
  const internalRimMm = Math.max(
    15,
    Math.min(
      30,
      Number.isFinite(input.internalRimMm) ? (input.internalRimMm as number) : DEFAULT_INTERNAL_RIM_MM
    )
  );
  const surfaceFactor = resolveSurfaceFactor(input.surface);

  // Measured casing expansion from internal rim width relative to 19 mm ETRTO reference
  const measuredWidthMm = +(tireWidthMm + (internalRimMm - 19) * 0.4).toFixed(1);
  const frontLoadKg = systemKg * FRONT_LOAD_RATIO;
  const rearLoadKg = systemKg * REAR_LOAD_RATIO;
  const widthScale = Math.pow(28 / Math.max(measuredWidthMm, 22), 1.58);

  const calcWheelBar = (wheelKg: number) =>
    Math.max(2.2, Math.min(8.2, 4.85 * Math.pow(wheelKg / 39, 0.5) * widthScale * surfaceFactor));

  const rawFrontBar = calcWheelBar(frontLoadKg);
  const rawRearBar = calcWheelBar(rearLoadKg);

  const isHookless = input.rimType === "hookless";
  const widthTooNarrowHookless = isHookless && tireWidthMm < 28;
  const wideRim28Caution = isHookless && internalRimMm >= 25 && tireWidthMm <= 28;
  const frontClamped = isHookless && isOverHooklessLimit(rawFrontBar);
  const rearClamped = isHookless && isOverHooklessLimit(rawRearBar);
  const userOverHookless =
    isHookless && input.userTargetBar !== undefined && isOverHooklessLimit(input.userTargetBar);

  const safeFrontBar = frontClamped ? HOOKLESS_MAX_BAR : rawFrontBar;
  const safeRearBar = rearClamped ? HOOKLESS_MAX_BAR : rawRearBar;
  const safeFrontPsi = barToPsi(safeFrontBar, frontClamped);
  const safeRearPsi = barToPsi(safeRearBar, rearClamped);

  return {
    systemKg,
    tireWidthMm,
    internalRimMm,
    measuredWidthMm,
    frontLoadKg,
    rearLoadKg,
    surfaceFactor,
    rawFrontBar,
    rawRearBar,
    safeFrontBar,
    safeRearBar,
    safeFrontPsi,
    safeRearPsi,
    isHookless,
    frontClamped,
    rearClamped,
    widthTooNarrowHookless,
    wideRim28Caution,
    userOverHookless,
  };
}
