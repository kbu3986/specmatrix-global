/**
 * SpecMatrix Global — Shared Deterministic Derived Metrics Core (SSOT)
 *
 * Imported by both `pipeline/derived-metrics.mjs` and `web/src/lib/derived.ts`
 * so Node validation/audit scripts and Astro SSG/frontend share one exact
 * mathematical implementation with zero drift.
 */

export const DEFAULT_FX_RATES = {
  base: "USD",
  source: "fallback-baseline",
  updated_at: "2026-11-22",
  rates: {
    USD: 1.0,
    KRW: 1400.0,
    JPY: 154.0,
    EUR: 0.94,
    GBP: 0.79,
  },
};

export const WATTCHECK_REFERENCE_DEVICES_LIST = [
  {
    id: "mbp16",
    key: "macbook_pro_16",
    name_en: 'MacBook Pro 16"',
    name_ko: "맥북 프로 16인치",
    label: "MacBook Pro 16",
    wh: 100.0,
    max_w: 140,
  },
  {
    id: "iphone16pro",
    key: "iphone_16_pro",
    name_en: "iPhone 16 Pro",
    name_ko: "아이폰 16 프로",
    label: "iPhone 16 Pro",
    wh: 13.8,
    max_w: 30,
  },
  {
    id: "s25ultra",
    key: "galaxy_s25_ultra",
    name_en: "Galaxy S25 Ultra",
    name_ko: "갤럭시 S25 울트라",
    label: "Galaxy S25 Ultra",
    wh: 19.4,
    max_w: 45,
  },
  {
    id: "steamdeck",
    key: "steam_deck_oled",
    name_en: "Steam Deck OLED",
    name_ko: "스팀덱 OLED",
    label: "Steam Deck OLED",
    wh: 50.0,
    max_w: 45,
  },
  {
    id: "ipadpro13",
    key: "ipad_pro_13_m4",
    name_en: 'iPad Pro 13" M4',
    name_ko: '아이패드 프로 13"',
    label: 'iPad Pro 13" M4',
    wh: 39.0,
    max_w: 38,
  },
];

export const WATTCHECK_REFERENCE_DEVICES = Object.fromEntries(
  WATTCHECK_REFERENCE_DEVICES_LIST.map((d) => [d.key, { label: d.label, wh: d.wh, max_w: d.max_w }])
);

export const HOMETECH_ELEC_RATES = {
  usd_per_kwh: 0.17,
  krw_per_kwh: 214, // KEPCO tier 2 baseline 214 KRW/kWh
  eur_de_per_kwh: 0.38, // Germany €0.38/kWh
};

export function roundTo(val, decimals = 2) {
  if (typeof val !== "number" || !Number.isFinite(val)) return null;
  const factor = 10 ** decimals;
  return Math.round((val + Number.EPSILON) * factor) / factor;
}

function getRatesMap(fx) {
  const raw = fx?.rates && typeof fx.rates === "object" ? fx.rates : fx;
  return {
    ...DEFAULT_FX_RATES.rates,
    ...(raw && typeof raw === "object" ? raw : {}),
  };
}

export function convertCurrency(amount, fromCurrency, toCurrency, fx) {
  if (typeof amount !== "number" || !Number.isFinite(amount)) return null;
  if (fromCurrency === toCurrency) return amount;
  const rates = getRatesMap(fx);
  const fromRate = rates[fromCurrency];
  const toRate = rates[toCurrency];
  if (!fromRate || !toRate) {
    throw new Error(`Missing FX rate for currency conversion: ${fromCurrency} -> ${toCurrency}`);
  }
  const usd = fromCurrency === "USD" ? amount : amount / fromRate;
  return toCurrency === "USD" ? usd : usd * toRate;
}

export function extractBenchmarkPrices(item, fx = DEFAULT_FX_RATES) {
  const usOffer = item?.regional_offers?.us;
  const krOffer = item?.regional_offers?.kr;

  let msrpUsd = null;
  let msrpKrw = null;

  if (usOffer && typeof usOffer.msrp === "number" && Number.isFinite(usOffer.msrp)) {
    msrpUsd = convertCurrency(usOffer.msrp, usOffer.currency || "USD", "USD", fx);
  }
  if (krOffer && typeof krOffer.msrp === "number" && Number.isFinite(krOffer.msrp)) {
    msrpKrw = convertCurrency(krOffer.msrp, krOffer.currency || "KRW", "KRW", fx);
  }

  if (msrpKrw === null && msrpUsd !== null) {
    msrpKrw = convertCurrency(msrpUsd, "USD", "KRW", fx);
  }
  if (msrpUsd === null && msrpKrw !== null) {
    msrpUsd = convertCurrency(msrpKrw, "KRW", "USD", fx);
  }

  const fxImpliedKrw =
    msrpUsd !== null ? Math.round(convertCurrency(msrpUsd, "USD", "KRW", fx)) : null;
  const krImportPremiumPct =
    msrpKrw !== null && fxImpliedKrw && fxImpliedKrw > 0
      ? roundTo(((msrpKrw - fxImpliedKrw) / fxImpliedKrw) * 100, 1)
      : null;

  return {
    msrp_usd: roundTo(msrpUsd, 2),
    msrp_krw: msrpKrw !== null ? Math.round(msrpKrw) : null,
    fx_implied_krw: fxImpliedKrw,
    kr_import_premium_pct: krImportPremiumPct,
  };
}

/**
 * Unified PureGram benchmark comparability check across pipeline & frontend.
 */
export function isSamePureGramBenchmarkUnit(itemA, itemB) {
  return (
    itemA?.derived_math?.benchmark_unit_g === itemB?.derived_math?.benchmark_unit_g &&
    itemA?.derived_math?.benchmark_label_en === itemB?.derived_math?.benchmark_label_en &&
    itemA?.nutrition_label?.active_ingredient_type === itemB?.nutrition_label?.active_ingredient_type
  );
}

/**
 * @returns {{ code: "HOOKLESS_CRITICAL" | "TORQUE_SPEC_REQUIRED" | "AXLE_FIT_CHECK" | "STANDARD_MOUNT", level: "high" | "moderate" | "standard", label_en: string, label_ko: string }}
 */
export function classifyCycleGearSafetyTier(item) {
  if (item?.safety_warning?.requires_hookless_warning === true) {
    return {
      code: "HOOKLESS_CRITICAL",
      level: "high",
      label_en: "Hookless Max Pressure Guard (≤ 5.0 bar / 72.5 psi)",
      label_ko: "후크리스 림 최대 공기압 주의 (5.0 bar / 72.5 psi 이하)",
    };
  }
  if (item?.category === "drivetrain" || item?.category === "power-meter") {
    return {
      code: "TORQUE_SPEC_REQUIRED",
      level: "moderate",
      label_en: "Calibrated Torque & Compatibility Check Required",
      label_ko: "규정 토크 준수 및 구동계 호환성 확인 필수",
    };
  }
  if (item?.category === "smart-trainer") {
    return {
      code: "AXLE_FIT_CHECK",
      level: "moderate",
      label_en: "Thru-Axle Adapter & Frame Dropout Check",
      label_ko: "스루액슬 어댑터 및 프레임 간섭 확인",
    };
  }
  return {
    code: "STANDARD_MOUNT",
    level: "standard",
    label_en: "Standard Mount & Tether Recommended",
    label_ko: "표준 마운트 및 안전 스트랩 권장",
  };
}

export function computeWattCheckDerivedCore(item, fx = DEFAULT_FX_RATES) {
  const specs = item.specs;
  const prices = extractBenchmarkPrices(item, fx);

  const weightG = specs.weight_g;
  const maxTotalW = specs.max_total_output_w;
  const dims = specs.dimensions_mm;
  const volumeCm3 =
    dims && dims.l > 0 && dims.w > 0 && dims.h > 0
      ? roundTo((dims.l * dims.w * dims.h) / 1000, 1)
      : null;

  const wPer100g = weightG > 0 ? (roundTo((maxTotalW / weightG) * 100, 2) ?? 0) : 0;
  const wPer100cm3 = volumeCm3 ? roundTo((maxTotalW / volumeCm3) * 100, 2) : null;
  const usdPer10w =
    prices.msrp_usd !== null && maxTotalW > 0 ? roundTo(prices.msrp_usd / (maxTotalW / 10), 2) : null;
  const krwPer10w =
    prices.msrp_krw !== null && maxTotalW > 0 ? Math.round(prices.msrp_krw / (maxTotalW / 10)) : null;

  const certCount = [
    specs.ul_etl_certified,
    specs.ce_certified,
    specs.ccc_certified,
    specs.pse_certified,
    specs.kc_certified,
  ].filter(Boolean).length;

  let maxDualPortW = specs.max_single_port_output_w || 0;
  if (Array.isArray(specs.port_allocation_matrix)) {
    for (const row of specs.port_allocation_matrix) {
      if (Array.isArray(row?.active_ports) && row.active_ports.length === 2 && row.output_w) {
        const sum = Object.values(row.output_w).reduce((acc, w) => acc + (Number(w) || 0), 0);
        if (sum > maxDualPortW) maxDualPortW = sum;
      }
    }
  }

  let usableWh = null;
  let whPer100g = null;
  let usableWhPer100g = null;
  let referenceDeviceCharges = null;
  let chargesById = {
    mbp16: null,
    iphone16pro: null,
    s25ultra: null,
    steamdeck: null,
    ipadpro13: null,
  };
  let usdPer10wh = null;
  let krwPer10wh = null;

  if (specs.has_battery && typeof specs.battery_energy_wh === "number" && specs.battery_energy_wh > 0) {
    const wh = specs.battery_energy_wh;
    const effPct =
      typeof specs.conversion_efficiency_pct === "number" && specs.conversion_efficiency_pct > 0
        ? specs.conversion_efficiency_pct
        : 80;

    const rawUsableWh = wh * (effPct / 100);
    usableWh = roundTo(rawUsableWh, 2);
    whPer100g = weightG > 0 ? roundTo((wh / weightG) * 100, 2) : null;
    usableWhPer100g = weightG > 0 ? roundTo((rawUsableWh / weightG) * 100, 2) : null;

    referenceDeviceCharges = {};
    chargesById = {
      mbp16: null,
      iphone16pro: null,
      s25ultra: null,
      steamdeck: null,
      ipadpro13: null,
    };
    for (const dev of WATTCHECK_REFERENCE_DEVICES_LIST) {
      const count = roundTo(rawUsableWh / dev.wh, 2);
      referenceDeviceCharges[dev.key] = count;
      chargesById[dev.id] = count;
    }

    usdPer10wh = prices.msrp_usd !== null ? roundTo(prices.msrp_usd / (wh / 10), 2) : null;
    krwPer10wh = prices.msrp_krw !== null ? Math.round(prices.msrp_krw / (wh / 10)) : null;
  }

  return {
    prices,
    hasBattery: Boolean(specs.has_battery),
    usableWh,
    whPer100g,
    usableWhPer100g,
    wPer100g,
    volumeCm3,
    wPer100cm3,
    referenceDeviceCharges,
    chargesById,
    usdPer10wh,
    krwPer10wh,
    usdPer10w,
    krwPer10w,
    portsCount: Array.isArray(specs.ports) ? specs.ports.length : 0,
    certCount,
    maxDualPortW,
  };
}

export function computePureGramDerivedCore(item, fx = DEFAULT_FX_RATES) {
  const pkg = item.package_spec;
  const nut = item.nutrition_label;
  const dm = item.derived_math;
  const prices = extractBenchmarkPrices(item, fx);

  const totalPureActiveG =
    dm.total_pure_active_g > 0
      ? dm.total_pure_active_g
      : roundTo(nut.active_per_serving_g * pkg.total_servings, 2) ?? 0;

  const benchmarkUnitsPerPack =
    dm.benchmark_unit_g > 0 ? totalPureActiveG / dm.benchmark_unit_g : pkg.total_servings;

  const trueCostUsd =
    prices.msrp_usd !== null && benchmarkUnitsPerPack > 0
      ? roundTo(prices.msrp_usd / benchmarkUnitsPerPack, 2)
      : null;
  const trueCostKrw =
    prices.msrp_krw !== null && benchmarkUnitsPerPack > 0
      ? Math.round(prices.msrp_krw / benchmarkUnitsPerPack)
      : null;

  const costPerServingUsd =
    prices.msrp_usd !== null && pkg.total_servings > 0
      ? roundTo(prices.msrp_usd / pkg.total_servings, 2)
      : null;
  const costPerServingKrw =
    prices.msrp_krw !== null && pkg.total_servings > 0
      ? Math.round(prices.msrp_krw / pkg.total_servings)
      : null;

  const purityPct = roundTo(dm.purity_pct, 2) ?? 0;
  const fillerTaxPct = roundTo(Math.max(0, 100 - dm.purity_pct), 2) ?? 0;

  let servingsPerHour90g = null;
  let raceFueling90gHrCostUsd = null;
  let raceFueling90gHrCostKrw = null;

  if (nut.active_ingredient_type === "carbohydrates" && nut.active_per_serving_g > 0) {
    const rawServings90 = 90 / nut.active_per_serving_g;
    servingsPerHour90g = roundTo(rawServings90, 2);
    if (prices.msrp_usd !== null && pkg.total_servings > 0) {
      raceFueling90gHrCostUsd = roundTo(rawServings90 * (prices.msrp_usd / pkg.total_servings), 2);
    }
    if (prices.msrp_krw !== null && pkg.total_servings > 0) {
      raceFueling90gHrCostKrw = Math.round(rawServings90 * (prices.msrp_krw / pkg.total_servings));
    }
  }

  const costPer30ServingsUsd =
    prices.msrp_usd !== null && pkg.total_servings > 0
      ? roundTo((prices.msrp_usd / pkg.total_servings) * 30, 2)
      : null;
  const costPer30ServingsKrw =
    prices.msrp_krw !== null && pkg.total_servings > 0
      ? Math.round((prices.msrp_krw / pkg.total_servings) * 30)
      : null;

  return {
    prices,
    totalPureActiveG,
    benchmarkUnitG: dm.benchmark_unit_g,
    benchmarkUnitsPerPack: roundTo(benchmarkUnitsPerPack, 2) ?? 0,
    trueCostUsd,
    trueCostKrw,
    costPerServingUsd,
    costPerServingKrw,
    costPer30ServingsUsd,
    costPer30ServingsKrw,
    purityPct,
    fillerTaxPct,
    servingsPerHour90g,
    raceFueling90gHrCostUsd,
    raceFueling90gHrCostKrw,
  };
}

export function computeCycleGearDerivedCore(item, fx = DEFAULT_FX_RATES) {
  const specs = item.specs;
  const compat = item.compatibility_graph;
  const prices = extractBenchmarkPrices(item, fx);

  const weightG = specs.weight_g;
  const usdPer100g =
    prices.msrp_usd !== null && weightG > 0 ? roundTo((prices.msrp_usd / weightG) * 100, 2) : null;
  const krwPer100g =
    prices.msrp_krw !== null && weightG > 0 ? Math.round((prices.msrp_krw / weightG) * 100) : null;

  const drivetrainCount = Array.isArray(compat?.drivetrain_compatible)
    ? compat.drivetrain_compatible.length
    : 0;
  const headUnitCount = Array.isArray(compat?.head_unit_or_app_verified)
    ? compat.head_unit_or_app_verified.length
    : 0;
  const connectivityCount = Array.isArray(specs?.connectivity) ? specs.connectivity.length : 0;
  const mountStr = String(compat?.bb_or_mount_standard || "").toLowerCase();
  const isUniversalMount =
    mountStr.includes("universal") ||
    mountStr.includes("9/16") ||
    mountStr.includes("700c") ||
    mountStr.includes("quarter-turn") ||
    mountStr.includes("standard");

  const drivetrainPts = Math.min(40, drivetrainCount * 10);
  const headUnitPts = Math.min(35, headUnitCount * 7);
  const connectivityPts = Math.min(15, connectivityCount * 5);
  const mountBonus = isUniversalMount
    ? 10
    : (compat?.incompatible_notes_en?.length ?? 2) <= 1
      ? 5
      : 0;
  const compatBreadthScore = Math.min(
    100,
    drivetrainPts + headUnitPts + connectivityPts + mountBonus
  );

  const safetyTierBadge = classifyCycleGearSafetyTier(item);
  const hooklessMaxBar =
    typeof specs.hookless_max_psi === "number" && specs.hookless_max_psi > 0
      ? roundTo(specs.hookless_max_psi / 14.5038, 2)
      : null;

  const usdPerBatteryHour =
    prices.msrp_usd !== null &&
    typeof specs.battery_life_hours === "number" &&
    specs.battery_life_hours > 0
      ? roundTo(prices.msrp_usd / specs.battery_life_hours, 2)
      : null;

  const usdPer100wResistance =
    prices.msrp_usd !== null &&
    typeof specs.max_trainer_watts === "number" &&
    specs.max_trainer_watts > 0
      ? roundTo(prices.msrp_usd / (specs.max_trainer_watts / 100), 2)
      : null;

  return {
    prices,
    weightG,
    usdPer100g,
    krwPer100g,
    compatBreadthScore,
    compatBreakdown: {
      drivetrain_pts: drivetrainPts,
      head_unit_pts: headUnitPts,
      connectivity_pts: connectivityPts,
      mount_bonus: mountBonus,
    },
    safetyTierBadge,
    hooklessMaxBar,
    usdPerBatteryHour,
    usdPer100wResistance,
  };
}

export function computeHomeTechDerivedCore(item, fx = DEFAULT_FX_RATES) {
  const specs = item.specs;
  const tco = item.tco_profile || {};
  const prices = extractBenchmarkPrices(item, fx);

  const rawHours = Number(specs.default_daily_hours_active);
  const h = Math.max(0, Math.min(24, Number.isFinite(rawHours) ? rawHours : 0));
  const rawWeightedAvgW = (specs.typical_load_w * h + specs.idle_power_w * (24 - h)) / 24;
  const rawAnnualKwh = rawWeightedAvgW * 8.76;

  const weightedAvgW = roundTo(rawWeightedAvgW, 2) ?? 0;
  const annualKwh = roundTo(rawAnnualKwh, 2) ?? 0;
  const annualElecUsd = roundTo(rawAnnualKwh * HOMETECH_ELEC_RATES.usd_per_kwh, 2) ?? 0;
  const annualElecKrw = Math.round(rawAnnualKwh * HOMETECH_ELEC_RATES.krw_per_kwh);
  const annualElecEurDe = roundTo(rawAnnualKwh * HOMETECH_ELEC_RATES.eur_de_per_kwh, 2) ?? 0;

  const consumablesUsd =
    typeof specs.annual_consumables_usd === "number" ? specs.annual_consumables_usd : 0;
  const consumablesKrw =
    typeof specs.annual_consumables_krw === "number" ? specs.annual_consumables_krw : 0;

  const annualOperatingUsd = roundTo(annualElecUsd + consumablesUsd, 2) ?? 0;
  const annualOperatingKrw = Math.round(annualElecKrw + consumablesKrw);

  const tco3yrUsd =
    prices.msrp_usd !== null
      ? roundTo(prices.msrp_usd + 3 * (annualElecUsd + consumablesUsd), 2)
      : null;
  const tco3yrKrw =
    prices.msrp_krw !== null
      ? Math.round(prices.msrp_krw + 3 * (annualElecKrw + consumablesKrw))
      : null;

  const lifespanYears =
    typeof tco.expected_lifespan_years === "number" && tco.expected_lifespan_years > 0
      ? tco.expected_lifespan_years
      : null;
  const tcoLifespanUsd =
    prices.msrp_usd !== null && lifespanYears !== null
      ? roundTo(prices.msrp_usd + lifespanYears * (annualElecUsd + consumablesUsd), 2)
      : null;
  const tcoLifespanKrw =
    prices.msrp_krw !== null && lifespanYears !== null
      ? Math.round(prices.msrp_krw + lifespanYears * (annualElecKrw + consumablesKrw))
      : null;

  const dims = specs.dimensions_mm;
  const volumeCm3 =
    dims && dims.l > 0 && dims.w > 0 && dims.h > 0
      ? roundTo((dims.l * dims.w * dims.h) / 1000, 1)
      : null;

  const upsPowerFactor =
    typeof specs.ups_va_rating === "number" &&
    specs.ups_va_rating > 0 &&
    typeof specs.ups_watt_rating === "number" &&
    specs.ups_watt_rating > 0
      ? roundTo(specs.ups_watt_rating / specs.ups_va_rating, 2)
      : null;

  return {
    prices,
    weightedAvgW,
    annualKwh,
    annualElecUsd,
    annualElecKrw,
    annualElecEurDe,
    consumablesUsd: roundTo(consumablesUsd, 2) ?? 0,
    consumablesKrw: Math.round(consumablesKrw),
    annualOperatingUsd,
    annualOperatingKrw,
    tco3yrUsd,
    tco3yrKrw,
    lifespanYears,
    tcoLifespanUsd,
    tcoLifespanKrw,
    volumeCm3,
    upsPowerFactor,
  };
}
