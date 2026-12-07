/**
 * SpecMatrix Global — Stage 4 Deterministic Derived Metrics & VS Diff Table Engine
 *
 * Pure deterministic arithmetic so neither LLMs nor UI templates hallucinate numbers:
 *  - computeWattCheckDerived(item, fx)
 *  - computePureGramDerived(item, fx)
 *  - computeCycleGearDerived(item, fx)
 *  - computeHomeTechDerived(item, fx)
 *  - computeItemDerived(item, fx)
 *  - computeVsDiffTable(itemA, itemB, fx)
 */

import {
  DEFAULT_FX_RATES,
  HOMETECH_ELEC_RATES,
  WATTCHECK_REFERENCE_DEVICES,
  WATTCHECK_REFERENCE_DEVICES_LIST,
  computeCycleGearDerivedCore,
  computeHomeTechDerivedCore,
  computePureGramDerivedCore,
  computeWattCheckDerivedCore,
  convertCurrency,
  isSamePureGramBenchmarkUnit,
  roundTo as round,
} from "../shared/derived-core.mjs";

export {
  DEFAULT_FX_RATES,
  HOMETECH_ELEC_RATES,
  WATTCHECK_REFERENCE_DEVICES,
  WATTCHECK_REFERENCE_DEVICES_LIST,
  convertCurrency,
  isSamePureGramBenchmarkUnit,
};

/**
 * Deterministic derived metrics for WattCheck (Power Banks, GaN Chargers, Power Stations).
 */
export function computeWattCheckDerived(item, fx = DEFAULT_FX_RATES) {
  const core = computeWattCheckDerivedCore(item, fx);
  const isBattery = core.hasBattery && core.usableWh !== null;
  const coreDerivedMetrics = isBattery
    ? [
        core.usableWh,
        core.whPer100g,
        core.wPer100g,
        core.referenceDeviceCharges?.iphone_16_pro,
        core.usdPer10wh,
        core.krwPer10wh,
      ]
    : [core.wPer100g, core.wPer100cm3, core.usdPer10w, core.krwPer10w, core.volumeCm3];

  return {
    vertical: "wattcheck",
    has_battery: core.hasBattery,
    ...core.prices,
    usable_wh: core.usableWh,
    wh_per_100g: core.whPer100g,
    usable_wh_per_100g: core.usableWhPer100g,
    w_per_100g: core.wPer100g,
    volume_cm3: core.volumeCm3,
    w_per_100cm3: core.wPer100cm3,
    reference_device_charges: core.referenceDeviceCharges,
    usd_per_10wh: core.usdPer10wh,
    krw_per_10wh: core.krwPer10wh,
    usd_per_10w: core.usdPer10w,
    krw_per_10w: core.krwPer10w,
    primary_cost_basis: isBattery ? "per_10wh" : "per_10w",
    primary_cost_usd: isBattery ? core.usdPer10wh : core.usdPer10w,
    primary_cost_krw: isBattery ? core.krwPer10wh : core.krwPer10w,
    ports_count: core.portsCount,
    certifications_count: core.certCount,
    derived_metric_count: coreDerivedMetrics.filter((v) => v !== null && v !== undefined).length,
  };
}

/**
 * Deterministic derived metrics for PureGram (Energy Gels, Electrolytes, Creatine, Carb Mixes).
 */
export function computePureGramDerived(item, fx = DEFAULT_FX_RATES) {
  const core = computePureGramDerivedCore(item, fx);
  const coreDerivedMetrics = [
    core.trueCostUsd,
    core.trueCostKrw,
    core.fillerTaxPct,
    core.costPerServingUsd,
    core.raceFueling90gHrCostUsd ?? core.costPer30ServingsUsd,
  ];

  return {
    vertical: "puregram",
    active_ingredient_type: item.nutrition_label.active_ingredient_type,
    benchmark_unit_g: core.benchmarkUnitG,
    benchmark_units_per_pack: core.benchmarkUnitsPerPack,
    ...core.prices,
    true_cost_per_benchmark_unit_usd: core.trueCostUsd,
    true_cost_per_benchmark_unit_krw: core.trueCostKrw,
    cost_per_serving_usd: core.costPerServingUsd,
    cost_per_serving_krw: core.costPerServingKrw,
    cost_per_30_servings_usd: core.costPer30ServingsUsd,
    cost_per_30_servings_krw: core.costPer30ServingsKrw,
    purity_pct: core.purityPct,
    filler_tax_pct: core.fillerTaxPct,
    servings_per_hour_90g: core.servingsPerHour90g,
    race_fueling_90g_hr_cost_usd: core.raceFueling90gHrCostUsd,
    race_fueling_90g_hr_cost_krw: core.raceFueling90gHrCostKrw,
    derived_metric_count: coreDerivedMetrics.filter((v) => v !== null && v !== undefined).length,
  };
}

/**
 * Deterministic derived metrics for CycleGear (Power Meters, GPS Computers, Smart Trainers, Tires, Drivetrains).
 */
export function computeCycleGearDerived(item, fx = DEFAULT_FX_RATES) {
  const core = computeCycleGearDerivedCore(item, fx);
  const coreDerivedMetrics = [
    core.usdPer100g,
    core.krwPer100g,
    core.compatBreadthScore,
    core.safetyTierBadge.code,
    core.usdPerBatteryHour,
    core.usdPer100wResistance,
  ];

  return {
    vertical: "cyclegear",
    category: item.category,
    ...core.prices,
    weight_g: core.weightG,
    usd_per_100g: core.usdPer100g,
    krw_per_100g: core.krwPer100g,
    compatibility_breadth_score: core.compatBreadthScore,
    compatibility_breakdown: core.compatBreakdown,
    safety_tier_badge: core.safetyTierBadge,
    usd_per_battery_hour: core.usdPerBatteryHour,
    usd_per_100w_resistance: core.usdPer100wResistance,
    derived_metric_count: coreDerivedMetrics.filter((v) => v !== null && v !== undefined).length,
  };
}

/**
 * Deterministic derived TCO & energy metrics for HomeTech (MiniPC, NAS, UPS, Robot Vacuum).
 */
export function computeHomeTechDerived(item, fx = DEFAULT_FX_RATES) {
  const core = computeHomeTechDerivedCore(item, fx);
  const coreDerivedMetrics = [
    core.weightedAvgW,
    core.annualKwh,
    core.annualElecUsd,
    core.annualElecKrw,
    core.annualElecEurDe,
    core.tco3yrUsd,
    core.tco3yrKrw,
  ];

  return {
    vertical: "hometech",
    category: item.category,
    ...core.prices,
    weighted_avg_w: core.weightedAvgW,
    annual_kwh: core.annualKwh,
    annual_elec_usd: core.annualElecUsd,
    annual_elec_krw: core.annualElecKrw,
    annual_elec_eur_de: core.annualElecEurDe,
    annual_consumables_usd: core.consumablesUsd,
    annual_consumables_krw: core.consumablesKrw,
    annual_operating_usd: core.annualOperatingUsd,
    annual_operating_krw: core.annualOperatingKrw,
    tco_3yr_usd: core.tco3yrUsd,
    tco_3yr_krw: core.tco3yrKrw,
    tco_lifespan_usd: core.tcoLifespanUsd,
    tco_lifespan_krw: core.tcoLifespanKrw,
    expected_lifespan_years: core.lifespanYears,
    volume_cm3: core.volumeCm3,
    ups_power_factor: core.upsPowerFactor,
    derived_metric_count: coreDerivedMetrics.filter((v) => v !== null && v !== undefined).length,
  };
}

/**
 * Dispatch derived metric computation by vertical.
 */
export function computeItemDerived(item, fx = DEFAULT_FX_RATES) {
  switch (item?.vertical) {
    case "wattcheck":
      return computeWattCheckDerived(item, fx);
    case "puregram":
      return computePureGramDerived(item, fx);
    case "cyclegear":
      return computeCycleGearDerived(item, fx);
    case "hometech":
      return computeHomeTechDerived(item, fx);
    default:
      throw new Error(`Unsupported vertical for derived metrics: "${item?.vertical}"`);
  }
}

function buildDiffRow({
  key,
  label_en,
  label_ko,
  unit,
  value_a,
  value_b,
  higher_is_better,
  decimals = 2,
}) {
  const numA = typeof value_a === "number" && Number.isFinite(value_a) ? value_a : null;
  const numB = typeof value_b === "number" && Number.isFinite(value_b) ? value_b : null;

  let deltaAMinusB = null;
  let deltaPct = null;
  let winner = "n/a";

  if (numA !== null && numB !== null) {
    deltaAMinusB = round(numA - numB, decimals);
    if (numB !== 0) {
      deltaPct = round(((numA - numB) / Math.abs(numB)) * 100, 1);
    }
    if (higher_is_better === null || higher_is_better === undefined) {
      winner = "n/a";
    } else if (Math.abs(numA - numB) < 1e-9) {
      winner = "tie";
    } else if (higher_is_better) {
      winner = numA > numB ? "a" : "b";
    } else {
      winner = numA < numB ? "a" : "b";
    }
  }

  return {
    key,
    label_en,
    label_ko,
    unit,
    value_a: numA !== null ? round(numA, decimals) : value_a ?? null,
    value_b: numB !== null ? round(numB, decimals) : value_b ?? null,
    delta_a_minus_b: deltaAMinusB,
    delta_pct: deltaPct,
    higher_is_better,
    winner,
  };
}

/**
 * Deterministic 1:1 VS quantitative diff table with numeric deltas and metric-by-metric winners.
 */
export function computeVsDiffTable(itemA, itemB, fx = DEFAULT_FX_RATES) {
  if (!itemA || !itemB) {
    throw new Error("computeVsDiffTable requires both itemA and itemB");
  }
  if (itemA.vertical !== itemB.vertical) {
    throw new Error(
      `Cannot build VS diff table across different verticals: "${itemA.vertical}" vs "${itemB.vertical}"`
    );
  }

  const derivedA = computeItemDerived(itemA, fx);
  const derivedB = computeItemDerived(itemB, fx);
  const rows = [];

  if (itemA.vertical === "wattcheck") {
    rows.push(
      buildDiffRow({
        key: "msrp_usd",
        label_en: "US MSRP Benchmark",
        label_ko: "미국 공식 출고가 (USD)",
        unit: "USD",
        value_a: derivedA.msrp_usd,
        value_b: derivedB.msrp_usd,
        higher_is_better: false,
      }),
      buildDiffRow({
        key: "msrp_krw",
        label_en: "KR MSRP Benchmark",
        label_ko: "한국 공식 출고가 (KRW)",
        unit: "KRW",
        value_a: derivedA.msrp_krw,
        value_b: derivedB.msrp_krw,
        higher_is_better: false,
        decimals: 0,
      }),
      buildDiffRow({
        key: "weight_g",
        label_en: "Weight",
        label_ko: "무게",
        unit: "g",
        value_a: itemA.specs.weight_g,
        value_b: itemB.specs.weight_g,
        higher_is_better: false,
        decimals: 1,
      }),
      buildDiffRow({
        key: "max_total_output_w",
        label_en: "Max Total Output",
        label_ko: "최대 합산 출력",
        unit: "W",
        value_a: itemA.specs.max_total_output_w,
        value_b: itemB.specs.max_total_output_w,
        higher_is_better: true,
        decimals: 1,
      }),
      buildDiffRow({
        key: "max_single_port_output_w",
        label_en: "Max Single-Port Output",
        label_ko: "단일 포트 최대 출력",
        unit: "W",
        value_a: itemA.specs.max_single_port_output_w,
        value_b: itemB.specs.max_single_port_output_w,
        higher_is_better: true,
        decimals: 1,
      }),
      buildDiffRow({
        key: "w_per_100g",
        label_en: "Power Density (W / 100g)",
        label_ko: "무게당 출력 밀도 (W/100g)",
        unit: "W/100g",
        value_a: derivedA.w_per_100g,
        value_b: derivedB.w_per_100g,
        higher_is_better: true,
      })
    );

    if (itemA.specs.has_battery && itemB.specs.has_battery) {
      rows.push(
        buildDiffRow({
          key: "battery_energy_wh",
          label_en: "Rated Energy Capacity",
          label_ko: "배터리 정격 에너지",
          unit: "Wh",
          value_a: itemA.specs.battery_energy_wh,
          value_b: itemB.specs.battery_energy_wh,
          higher_is_better: true,
        }),
        buildDiffRow({
          key: "usable_wh",
          label_en: "Usable Energy (Efficiency Adjusted)",
          label_ko: "실가용 에너지 (효율 반영)",
          unit: "Wh",
          value_a: derivedA.usable_wh,
          value_b: derivedB.usable_wh,
          higher_is_better: true,
        }),
        buildDiffRow({
          key: "wh_per_100g",
          label_en: "Energy Density (Wh / 100g)",
          label_ko: "무게당 에너지 밀도 (Wh/100g)",
          unit: "Wh/100g",
          value_a: derivedA.wh_per_100g,
          value_b: derivedB.wh_per_100g,
          higher_is_better: true,
        }),
        buildDiffRow({
          key: "usd_per_10wh",
          label_en: "Cost per 10 Wh (USD)",
          label_ko: "10 Wh당 단가 (USD)",
          unit: "USD/10Wh",
          value_a: derivedA.usd_per_10wh,
          value_b: derivedB.usd_per_10wh,
          higher_is_better: false,
        }),
        buildDiffRow({
          key: "krw_per_10wh",
          label_en: "Cost per 10 Wh (KRW)",
          label_ko: "10 Wh당 단가 (KRW)",
          unit: "KRW/10Wh",
          value_a: derivedA.krw_per_10wh,
          value_b: derivedB.krw_per_10wh,
          higher_is_better: false,
          decimals: 0,
        }),
        buildDiffRow({
          key: "iphone_16_pro_charges",
          label_en: "iPhone 16 Pro Full Charges",
          label_ko: "아이폰 16 프로 완충 횟수",
          unit: "charges",
          value_a: derivedA.reference_device_charges?.iphone_16_pro ?? null,
          value_b: derivedB.reference_device_charges?.iphone_16_pro ?? null,
          higher_is_better: true,
        })
      );
    } else {
      rows.push(
        buildDiffRow({
          key: "usd_per_10w",
          label_en: "Cost per 10 W (USD)",
          label_ko: "10 W당 단가 (USD)",
          unit: "USD/10W",
          value_a: derivedA.usd_per_10w,
          value_b: derivedB.usd_per_10w,
          higher_is_better: false,
        }),
        buildDiffRow({
          key: "krw_per_10w",
          label_en: "Cost per 10 W (KRW)",
          label_ko: "10 W당 단가 (KRW)",
          unit: "KRW/10W",
          value_a: derivedA.krw_per_10w,
          value_b: derivedB.krw_per_10w,
          higher_is_better: false,
          decimals: 0,
        })
      );
    }

    rows.push(
      buildDiffRow({
        key: "ports_count",
        label_en: "Output Ports",
        label_ko: "출력 포트 수",
        unit: "ports",
        value_a: derivedA.ports_count,
        value_b: derivedB.ports_count,
        higher_is_better: true,
        decimals: 0,
      }),
      buildDiffRow({
        key: "certifications_count",
        label_en: "Safety Certifications (UL/CE/CCC/PSE/KC)",
        label_ko: "글로벌 안전인증 보유 수",
        unit: "certs",
        value_a: derivedA.certifications_count,
        value_b: derivedB.certifications_count,
        higher_is_better: true,
        decimals: 0,
      })
    );
  } else if (itemA.vertical === "puregram") {
    const sameBenchmarkUnit = isSamePureGramBenchmarkUnit(itemA, itemB);

    rows.push(
      buildDiffRow({
        key: "msrp_usd",
        label_en: "US MSRP Benchmark",
        label_ko: "미국 공식 출고가 (USD)",
        unit: "USD",
        value_a: derivedA.msrp_usd,
        value_b: derivedB.msrp_usd,
        higher_is_better: false,
      }),
      buildDiffRow({
        key: "msrp_krw",
        label_en: "KR MSRP Benchmark",
        label_ko: "한국 공식 출고가 (KRW)",
        unit: "KRW",
        value_a: derivedA.msrp_krw,
        value_b: derivedB.msrp_krw,
        higher_is_better: false,
        decimals: 0,
      }),
      buildDiffRow({
        key: "true_cost_per_benchmark_unit_usd",
        label_en: "True Cost per Benchmark Unit (USD)",
        label_ko: "기준 유효성분당 실단가 (USD)",
        unit: "USD",
        value_a: derivedA.true_cost_per_benchmark_unit_usd,
        value_b: derivedB.true_cost_per_benchmark_unit_usd,
        higher_is_better: sameBenchmarkUnit ? false : null,
      }),
      buildDiffRow({
        key: "true_cost_per_benchmark_unit_krw",
        label_en: "True Cost per Benchmark Unit (KRW)",
        label_ko: "기준 유효성분당 실단가 (KRW)",
        unit: "KRW",
        value_a: derivedA.true_cost_per_benchmark_unit_krw,
        value_b: derivedB.true_cost_per_benchmark_unit_krw,
        higher_is_better: sameBenchmarkUnit ? false : null,
        decimals: 0,
      }),
      buildDiffRow({
        key: "purity_pct",
        label_en: "Active Purity",
        label_ko: "유효성분 순도",
        unit: "%",
        value_a: derivedA.purity_pct,
        value_b: derivedB.purity_pct,
        higher_is_better: true,
      }),
      buildDiffRow({
        key: "filler_tax_pct",
        label_en: "Filler Tax",
        label_ko: "필러세 비율",
        unit: "%",
        value_a: derivedA.filler_tax_pct,
        value_b: derivedB.filler_tax_pct,
        higher_is_better: false,
      }),
      buildDiffRow({
        key: "active_per_serving_g",
        label_en: "Active per Serving",
        label_ko: "1회분 유효성분",
        unit: "g",
        value_a: itemA.nutrition_label.active_per_serving_g,
        value_b: itemB.nutrition_label.active_per_serving_g,
        higher_is_better: sameBenchmarkUnit ? true : null,
      }),
      buildDiffRow({
        key: "sodium_mg",
        label_en: "Sodium per Serving",
        label_ko: "1회분 나트륨",
        unit: "mg",
        value_a: itemA.nutrition_label.sodium_mg,
        value_b: itemB.nutrition_label.sodium_mg,
        higher_is_better:
          itemA.category === "electrolyte" && itemB.category === "electrolyte" ? true : null,
        decimals: 0,
      }),
      buildDiffRow({
        key: "caffeine_mg",
        label_en: "Caffeine per Serving",
        label_ko: "1회분 카페인",
        unit: "mg",
        value_a: itemA.nutrition_label.caffeine_mg,
        value_b: itemB.nutrition_label.caffeine_mg,
        higher_is_better: null,
        decimals: 0,
      })
    );

    if (
      derivedA.race_fueling_90g_hr_cost_usd !== null &&
      derivedB.race_fueling_90g_hr_cost_usd !== null
    ) {
      rows.push(
        buildDiffRow({
          key: "race_fueling_90g_hr_cost_usd",
          label_en: "90 g/hr Race Fueling Cost (USD)",
          label_ko: "시간당 90g 보급 비용 (USD)",
          unit: "USD/hr",
          value_a: derivedA.race_fueling_90g_hr_cost_usd,
          value_b: derivedB.race_fueling_90g_hr_cost_usd,
          higher_is_better: false,
        }),
        buildDiffRow({
          key: "race_fueling_90g_hr_cost_krw",
          label_en: "90 g/hr Race Fueling Cost (KRW)",
          label_ko: "시간당 90g 보급 비용 (KRW)",
          unit: "KRW/hr",
          value_a: derivedA.race_fueling_90g_hr_cost_krw,
          value_b: derivedB.race_fueling_90g_hr_cost_krw,
          higher_is_better: false,
          decimals: 0,
        }),
        buildDiffRow({
          key: "servings_per_hour_90g",
          label_en: "Servings Required for 90 g/hr",
          label_ko: "시간당 90g 달성 필요 개수",
          unit: "servings/hr",
          value_a: derivedA.servings_per_hour_90g,
          value_b: derivedB.servings_per_hour_90g,
          higher_is_better: false,
        })
      );
    }
  } else if (itemA.vertical === "cyclegear") {
    rows.push(
      buildDiffRow({
        key: "msrp_usd",
        label_en: "US MSRP Benchmark",
        label_ko: "미국 공식 출고가 (USD)",
        unit: "USD",
        value_a: derivedA.msrp_usd,
        value_b: derivedB.msrp_usd,
        higher_is_better: false,
      }),
      buildDiffRow({
        key: "msrp_krw",
        label_en: "KR MSRP Benchmark",
        label_ko: "한국 공식 출고가 (KRW)",
        unit: "KRW",
        value_a: derivedA.msrp_krw,
        value_b: derivedB.msrp_krw,
        higher_is_better: false,
        decimals: 0,
      }),
      buildDiffRow({
        key: "weight_g",
        label_en: "Weight",
        label_ko: "무게",
        unit: "g",
        value_a: itemA.specs.weight_g,
        value_b: itemB.specs.weight_g,
        higher_is_better: false,
        decimals: 1,
      }),
      buildDiffRow({
        key: "usd_per_100g",
        label_en: "Cost per 100 g (USD)",
        label_ko: "100g당 비용 (USD)",
        unit: "USD/100g",
        value_a: derivedA.usd_per_100g,
        value_b: derivedB.usd_per_100g,
        higher_is_better: false,
      }),
      buildDiffRow({
        key: "krw_per_100g",
        label_en: "Cost per 100 g (KRW)",
        label_ko: "100g당 비용 (KRW)",
        unit: "KRW/100g",
        value_a: derivedA.krw_per_100g,
        value_b: derivedB.krw_per_100g,
        higher_is_better: false,
        decimals: 0,
      }),
      buildDiffRow({
        key: "compatibility_breadth_score",
        label_en: "Compatibility Breadth Score",
        label_ko: "호환성 확장 점수",
        unit: "pts",
        value_a: derivedA.compatibility_breadth_score,
        value_b: derivedB.compatibility_breadth_score,
        higher_is_better: true,
        decimals: 0,
      })
    );

    if (
      itemA.specs.claimed_accuracy_pct !== null &&
      itemB.specs.claimed_accuracy_pct !== null
    ) {
      rows.push(
        buildDiffRow({
          key: "claimed_accuracy_pct",
          label_en: "Claimed Accuracy Error (±%)",
          label_ko: "공식 정확도 오차 (±%)",
          unit: "%",
          value_a: itemA.specs.claimed_accuracy_pct,
          value_b: itemB.specs.claimed_accuracy_pct,
          higher_is_better: false,
        })
      );
    }

    if (
      itemA.specs.battery_life_hours !== null &&
      itemB.specs.battery_life_hours !== null
    ) {
      rows.push(
        buildDiffRow({
          key: "battery_life_hours",
          label_en: "Battery Life",
          label_ko: "배터리 사용 시간",
          unit: "hr",
          value_a: itemA.specs.battery_life_hours,
          value_b: itemB.specs.battery_life_hours,
          higher_is_better: true,
          decimals: 1,
        })
      );
    }

    if (
      itemA.specs.max_trainer_watts !== null &&
      itemB.specs.max_trainer_watts !== null
    ) {
      rows.push(
        buildDiffRow({
          key: "max_trainer_watts",
          label_en: "Max Resistance Power",
          label_ko: "최대 부하 출력",
          unit: "W",
          value_a: itemA.specs.max_trainer_watts,
          value_b: itemB.specs.max_trainer_watts,
          higher_is_better: true,
          decimals: 0,
        })
      );
    }

    if (
      itemA.specs.trainer_noise_dba !== null &&
      itemB.specs.trainer_noise_dba !== null
    ) {
      rows.push(
        buildDiffRow({
          key: "trainer_noise_dba",
          label_en: "Operating Noise",
          label_ko: "구동 소음",
          unit: "dBA",
          value_a: itemA.specs.trainer_noise_dba,
          value_b: itemB.specs.trainer_noise_dba,
          higher_is_better: false,
          decimals: 1,
        })
      );
    }

    if (
      itemA.specs.hookless_max_psi !== null &&
      itemB.specs.hookless_max_psi !== null
    ) {
      rows.push(
        buildDiffRow({
          key: "hookless_max_psi",
          label_en: "Hookless Max Pressure",
          label_ko: "후크리스 최대 공기압",
          unit: "psi",
          value_a: itemA.specs.hookless_max_psi,
          value_b: itemB.specs.hookless_max_psi,
          higher_is_better: null,
          decimals: 1,
        })
      );
    }
  } else if (itemA.vertical === "hometech") {
    rows.push(
      buildDiffRow({
        key: "msrp_usd",
        label_en: "US MSRP Benchmark",
        label_ko: "미국 공식 출고가 (USD)",
        unit: "USD",
        value_a: derivedA.msrp_usd,
        value_b: derivedB.msrp_usd,
        higher_is_better: false,
      }),
      buildDiffRow({
        key: "msrp_krw",
        label_en: "KR MSRP Benchmark",
        label_ko: "한국 공식 출고가 (KRW)",
        unit: "KRW",
        value_a: derivedA.msrp_krw,
        value_b: derivedB.msrp_krw,
        higher_is_better: false,
        decimals: 0,
      }),
      buildDiffRow({
        key: "tco_3yr_usd",
        label_en: "3-Year Total Cost of Ownership (USD)",
        label_ko: "3년 총소유비용 TCO (USD)",
        unit: "USD",
        value_a: derivedA.tco_3yr_usd,
        value_b: derivedB.tco_3yr_usd,
        higher_is_better: false,
      }),
      buildDiffRow({
        key: "tco_3yr_krw",
        label_en: "3-Year Total Cost of Ownership (KRW)",
        label_ko: "3년 총소유비용 TCO (KRW)",
        unit: "KRW",
        value_a: derivedA.tco_3yr_krw,
        value_b: derivedB.tco_3yr_krw,
        higher_is_better: false,
        decimals: 0,
      }),
      buildDiffRow({
        key: "idle_power_w",
        label_en: "Idle Power Draw",
        label_ko: "유휴 소비전력",
        unit: "W",
        value_a: itemA.specs.idle_power_w,
        value_b: itemB.specs.idle_power_w,
        higher_is_better: false,
        decimals: 1,
      }),
      buildDiffRow({
        key: "typical_load_w",
        label_en: "Typical Load Power",
        label_ko: "실사용 소비전력",
        unit: "W",
        value_a: itemA.specs.typical_load_w,
        value_b: itemB.specs.typical_load_w,
        higher_is_better: false,
        decimals: 1,
      }),
      buildDiffRow({
        key: "weighted_avg_w",
        label_en: "Daily Weighted Average Power",
        label_ko: "일평균 가중 소비전력",
        unit: "W",
        value_a: derivedA.weighted_avg_w,
        value_b: derivedB.weighted_avg_w,
        higher_is_better: false,
      }),
      buildDiffRow({
        key: "annual_kwh",
        label_en: "Estimated Annual Energy",
        label_ko: "연간 예상 전력량",
        unit: "kWh/yr",
        value_a: derivedA.annual_kwh,
        value_b: derivedB.annual_kwh,
        higher_is_better: false,
        decimals: 1,
      }),
      buildDiffRow({
        key: "annual_elec_usd",
        label_en: "Annual Electricity Cost (US $0.17/kWh)",
        label_ko: "연간 전기요금 (미국 기준)",
        unit: "USD/yr",
        value_a: derivedA.annual_elec_usd,
        value_b: derivedB.annual_elec_usd,
        higher_is_better: false,
      }),
      buildDiffRow({
        key: "annual_elec_krw",
        label_en: "Annual Electricity Cost (KR ₩214/kWh)",
        label_ko: "연간 전기요금 (한전 누진 2단계)",
        unit: "KRW/yr",
        value_a: derivedA.annual_elec_krw,
        value_b: derivedB.annual_elec_krw,
        higher_is_better: false,
        decimals: 0,
      }),
      buildDiffRow({
        key: "weight_g",
        label_en: "Weight",
        label_ko: "무게",
        unit: "g",
        value_a: itemA.specs.weight_g,
        value_b: itemB.specs.weight_g,
        higher_is_better: false,
        decimals: 0,
      })
    );

    if (
      (itemA.specs.annual_consumables_usd > 0 || itemB.specs.annual_consumables_usd > 0) &&
      typeof itemA.specs.annual_consumables_usd === "number" &&
      typeof itemB.specs.annual_consumables_usd === "number"
    ) {
      rows.push(
        buildDiffRow({
          key: "annual_consumables_usd",
          label_en: "Annual Consumables (USD)",
          label_ko: "연간 소모품 비용 (USD)",
          unit: "USD/yr",
          value_a: itemA.specs.annual_consumables_usd,
          value_b: itemB.specs.annual_consumables_usd,
          higher_is_better: false,
        }),
        buildDiffRow({
          key: "annual_consumables_krw",
          label_en: "Annual Consumables (KRW)",
          label_ko: "연간 소모품 비용 (KRW)",
          unit: "KRW/yr",
          value_a: itemA.specs.annual_consumables_krw,
          value_b: itemB.specs.annual_consumables_krw,
          higher_is_better: false,
          decimals: 0,
        })
      );
    }

    if (
      typeof itemA.specs.noise_idle_dba === "number" &&
      typeof itemB.specs.noise_idle_dba === "number"
    ) {
      rows.push(
        buildDiffRow({
          key: "noise_idle_dba",
          label_en: "Idle Acoustic Noise",
          label_ko: "유휴 소음",
          unit: "dBA",
          value_a: itemA.specs.noise_idle_dba,
          value_b: itemB.specs.noise_idle_dba,
          higher_is_better: false,
          decimals: 1,
        })
      );
    }

    if (
      typeof itemA.specs.noise_load_dba === "number" &&
      typeof itemB.specs.noise_load_dba === "number"
    ) {
      rows.push(
        buildDiffRow({
          key: "noise_load_dba",
          label_en: "Load Acoustic Noise",
          label_ko: "부하 소음",
          unit: "dBA",
          value_a: itemA.specs.noise_load_dba,
          value_b: itemB.specs.noise_load_dba,
          higher_is_better: false,
          decimals: 1,
        })
      );
    }

    if (
      typeof itemA.specs.lan_speed_gbps === "number" &&
      typeof itemB.specs.lan_speed_gbps === "number"
    ) {
      rows.push(
        buildDiffRow({
          key: "lan_speed_gbps",
          label_en: "LAN Ethernet Speed",
          label_ko: "유선 랜 속도",
          unit: "Gbps",
          value_a: itemA.specs.lan_speed_gbps,
          value_b: itemB.specs.lan_speed_gbps,
          higher_is_better: true,
          decimals: 1,
        })
      );
    }

    if (
      typeof itemA.specs.drive_bays === "number" &&
      typeof itemB.specs.drive_bays === "number"
    ) {
      rows.push(
        buildDiffRow({
          key: "drive_bays",
          label_en: "Drive Bays",
          label_ko: "드라이브 베이 수",
          unit: "bays",
          value_a: itemA.specs.drive_bays,
          value_b: itemB.specs.drive_bays,
          higher_is_better: true,
          decimals: 0,
        })
      );
    }

    if (
      typeof itemA.specs.ups_watt_rating === "number" &&
      typeof itemB.specs.ups_watt_rating === "number"
    ) {
      rows.push(
        buildDiffRow({
          key: "ups_watt_rating",
          label_en: "UPS Active Power Rating",
          label_ko: "UPS 실출력 용량",
          unit: "W",
          value_a: itemA.specs.ups_watt_rating,
          value_b: itemB.specs.ups_watt_rating,
          higher_is_better: true,
          decimals: 0,
        })
      );
    }

    if (
      typeof itemA.specs.ups_runtime_half_load_min === "number" &&
      typeof itemB.specs.ups_runtime_half_load_min === "number"
    ) {
      rows.push(
        buildDiffRow({
          key: "ups_runtime_half_load_min",
          label_en: "UPS Half-Load Runtime",
          label_ko: "UPS 50% 부하 백업 시간",
          unit: "min",
          value_a: itemA.specs.ups_runtime_half_load_min,
          value_b: itemB.specs.ups_runtime_half_load_min,
          higher_is_better: true,
          decimals: 1,
        })
      );
    }

    if (
      typeof derivedA.ups_power_factor === "number" &&
      typeof derivedB.ups_power_factor === "number"
    ) {
      rows.push(
        buildDiffRow({
          key: "ups_power_factor",
          label_en: "UPS Power Factor (W / VA)",
          label_ko: "UPS 역률 (W / VA)",
          unit: "PF",
          value_a: derivedA.ups_power_factor,
          value_b: derivedB.ups_power_factor,
          higher_is_better: true,
          decimals: 2,
        })
      );
    }

    if (
      typeof itemA.specs.suction_pa === "number" &&
      typeof itemB.specs.suction_pa === "number"
    ) {
      rows.push(
        buildDiffRow({
          key: "suction_pa",
          label_en: "Max Suction Power",
          label_ko: "최대 흡입력",
          unit: "Pa",
          value_a: itemA.specs.suction_pa,
          value_b: itemB.specs.suction_pa,
          higher_is_better: true,
          decimals: 0,
        })
      );
    }

    if (
      typeof itemA.specs.dustbag_capacity_l === "number" &&
      typeof itemB.specs.dustbag_capacity_l === "number"
    ) {
      rows.push(
        buildDiffRow({
          key: "dustbag_capacity_l",
          label_en: "Dock Dustbag Capacity",
          label_ko: "스테이션 더스트백 용량",
          unit: "L",
          value_a: itemA.specs.dustbag_capacity_l,
          value_b: itemB.specs.dustbag_capacity_l,
          higher_is_better: true,
          decimals: 2,
        })
      );
    }
  }

  const aWinKeys = [];
  const bWinKeys = [];
  let ties = 0;

  for (const row of rows) {
    if (row.winner === "a") aWinKeys.push(row.key);
    else if (row.winner === "b") bWinKeys.push(row.key);
    else if (row.winner === "tie") ties += 1;
  }

  const overallLeader =
    aWinKeys.length > bWinKeys.length ? "a" : bWinKeys.length > aWinKeys.length ? "b" : "tie";

  return {
    pair_slug: `${itemA.slug}-vs-${itemB.slug}`,
    vertical: itemA.vertical,
    slug_a: itemA.slug,
    slug_b: itemB.slug,
    canonical_order_valid: itemA.slug < itemB.slug,
    derived_a: derivedA,
    derived_b: derivedB,
    rows,
    summary: {
      a_wins: aWinKeys.length,
      b_wins: bWinKeys.length,
      ties,
      total_scored_metrics: aWinKeys.length + bWinKeys.length + ties,
      overall_numeric_leader: overallLeader,
      a_win_keys: aWinKeys,
      b_win_keys: bWinKeys,
    },
  };
}
