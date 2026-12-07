export interface FxRatesLike {
  base?: string;
  source?: string;
  updated_at?: string;
  rates: Record<string, number>;
}

export interface WattCheckReferenceDevice {
  readonly id: "mbp16" | "iphone16pro" | "s25ultra" | "steamdeck" | "ipadpro13";
  readonly key:
    | "macbook_pro_16"
    | "iphone_16_pro"
    | "galaxy_s25_ultra"
    | "steam_deck_oled"
    | "ipad_pro_13_m4";
  readonly name_en: string;
  readonly name_ko: string;
  readonly label: string;
  readonly wh: number;
  readonly max_w: number;
}

export declare const DEFAULT_FX_RATES: {
  base: "USD";
  source: string;
  updated_at: string;
  rates: Record<"USD" | "KRW" | "JPY" | "EUR" | "GBP", number>;
};

export declare const WATTCHECK_REFERENCE_DEVICES_LIST: readonly WattCheckReferenceDevice[];

export declare const WATTCHECK_REFERENCE_DEVICES: Record<
  WattCheckReferenceDevice["key"],
  { label: string; wh: number; max_w: number }
>;

export declare const HOMETECH_ELEC_RATES: {
  usd_per_kwh: number;
  krw_per_kwh: number;
  eur_de_per_kwh: number;
};

export interface BenchmarkPrices {
  msrp_usd: number | null;
  msrp_krw: number | null;
  fx_implied_krw: number | null;
  kr_import_premium_pct: number | null;
}

export declare function roundTo(val: number | null | undefined, decimals?: number): number | null;

export declare function convertCurrency(
  amount: number,
  fromCurrency: string,
  toCurrency: string,
  fx?: FxRatesLike
): number | null;

export declare function extractBenchmarkPrices(
  item: unknown,
  fx?: FxRatesLike
): BenchmarkPrices;

export declare function isSamePureGramBenchmarkUnit(itemA: unknown, itemB: unknown): boolean;

export type CycleGearSafetyTierCode =
  | "HOOKLESS_CRITICAL"
  | "TORQUE_SPEC_REQUIRED"
  | "AXLE_FIT_CHECK"
  | "STANDARD_MOUNT";

export interface CycleGearSafetyBadge {
  code: CycleGearSafetyTierCode;
  level: "high" | "moderate" | "standard";
  label_en: string;
  label_ko: string;
}

export declare function classifyCycleGearSafetyTier(item: unknown): CycleGearSafetyBadge;

export interface WattCheckDerivedCore {
  prices: BenchmarkPrices;
  hasBattery: boolean;
  usableWh: number | null;
  whPer100g: number | null;
  usableWhPer100g: number | null;
  wPer100g: number;
  volumeCm3: number | null;
  wPer100cm3: number | null;
  referenceDeviceCharges: Record<WattCheckReferenceDevice["key"], number | null> | null;
  chargesById: {
    mbp16: number | null;
    iphone16pro: number | null;
    s25ultra: number | null;
    steamdeck: number | null;
    ipadpro13: number | null;
  };
  usdPer10wh: number | null;
  krwPer10wh: number | null;
  usdPer10w: number | null;
  krwPer10w: number | null;
  portsCount: number;
  certCount: number;
  maxDualPortW: number;
}

export declare function computeWattCheckDerivedCore(
  item: unknown,
  fx?: FxRatesLike
): WattCheckDerivedCore;

export interface PureGramDerivedCore {
  prices: BenchmarkPrices;
  totalPureActiveG: number;
  benchmarkUnitG: number;
  benchmarkUnitsPerPack: number;
  trueCostUsd: number | null;
  trueCostKrw: number | null;
  costPerServingUsd: number | null;
  costPerServingKrw: number | null;
  costPer30ServingsUsd: number | null;
  costPer30ServingsKrw: number | null;
  purityPct: number;
  fillerTaxPct: number;
  servingsPerHour90g: number | null;
  raceFueling90gHrCostUsd: number | null;
  raceFueling90gHrCostKrw: number | null;
}

export declare function computePureGramDerivedCore(
  item: unknown,
  fx?: FxRatesLike
): PureGramDerivedCore;

export interface CycleGearDerivedCore {
  prices: BenchmarkPrices;
  weightG: number;
  usdPer100g: number | null;
  krwPer100g: number | null;
  compatBreadthScore: number;
  compatBreakdown: {
    drivetrain_pts: number;
    head_unit_pts: number;
    connectivity_pts: number;
    mount_bonus: number;
  };
  safetyTierBadge: CycleGearSafetyBadge;
  hooklessMaxBar: number | null;
  usdPerBatteryHour: number | null;
  usdPer100wResistance: number | null;
}

export declare function computeCycleGearDerivedCore(
  item: unknown,
  fx?: FxRatesLike
): CycleGearDerivedCore;

export interface HomeTechDerivedCore {
  prices: BenchmarkPrices;
  weightedAvgW: number;
  annualKwh: number;
  annualElecUsd: number;
  annualElecKrw: number;
  annualElecEurDe: number;
  consumablesUsd: number;
  consumablesKrw: number;
  annualOperatingUsd: number;
  annualOperatingKrw: number;
  tco3yrUsd: number | null;
  tco3yrKrw: number | null;
  lifespanYears: number | null;
  tcoLifespanUsd: number | null;
  tcoLifespanKrw: number | null;
  volumeCm3: number | null;
  upsPowerFactor: number | null;
}

export declare function computeHomeTechDerivedCore(
  item: unknown,
  fx?: FxRatesLike
): HomeTechDerivedCore;
