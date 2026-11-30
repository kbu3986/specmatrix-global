import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

import {
  DEFAULT_FX_RATES,
  WATTCHECK_REFERENCE_DEVICES,
  HOMETECH_ELEC_RATES,
  computeWattCheckDerived as pipeComputeWattCheck,
  computePureGramDerived as pipeComputePureGram,
  computeCycleGearDerived as pipeComputeCycleGear,
  computeHomeTechDerived as pipeComputeHomeTech,
} from "../derived-metrics.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..", "..");
const VERTICALS = ["wattcheck", "puregram", "cyclegear", "hometech"];
const EXPECTED_COUNTS = {
  wattcheck: 25,
  puregram: 20,
  cyclegear: 15,
  hometech: 12,
};

const PII_AND_PATH_PATTERNS = [
  { name: "windows_user_path_backslash", re: /[A-Za-z]:\\Users\\/i },
  { name: "windows_user_path_slash", re: /[A-Za-z]:\/Users\//i },
  { name: "unix_users_home_path", re: /(?:^|[\s"'(\[])\/Users\/[A-Za-z0-9._-]+\// },
  { name: "unix_home_dir_path", re: /(?:^|[\s"'(\[])\/home\/[A-Za-z0-9._-]+\// },
  { name: "antigravity_local_path", re: /\.gemini[\\/]antigravity/i },
  { name: "launchpad_internal_path", re: /ops[\\/]launchpad/i },
  { name: "localhost_url", re: /https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?/i },
  { name: "secret_token", re: /\b(?:ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|AIza[0-9A-Za-z_-]{35})\b/ },
];

const FORBIDDEN_DISPLAY_RE = /\bNaN\b|\bundefined\b|\bInfinity\b|\[object Object\]/;

function loadJson(relPath) {
  return JSON.parse(fs.readFileSync(path.join(REPO_ROOT, relPath), "utf8"));
}

function loadVerticalItems(vertical) {
  const dir = path.join(REPO_ROOT, "data", vertical, "items");
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .sort()
    .map((f) => JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")));
}

function walkFiles(dirPath) {
  const results = [];
  for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
    const full = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(full));
    } else {
      results.push(full);
    }
  }
  return results;
}

/**
 * Transpiles web/src/lib/i18n.ts and web/src/lib/derived.ts into an isolated
 * temp ESM directory so tests execute the real frontend TypeScript implementation
 * identically across Node 22 (GitHub Actions CI) and Node 24+.
 */
async function loadFrontendDerivedModule() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "specmatrix-web-derived-"));
  const i18nSrc = fs.readFileSync(path.join(REPO_ROOT, "web", "src", "lib", "i18n.ts"), "utf8");
  const derivedSrc = fs.readFileSync(path.join(REPO_ROOT, "web", "src", "lib", "derived.ts"), "utf8");

  let transpile;
  const webTsPath = path.join(REPO_ROOT, "web", "node_modules", "typescript", "lib", "typescript.js");
  if (fs.existsSync(webTsPath)) {
    const req = createRequire(import.meta.url);
    const ts = req(webTsPath);
    transpile = (source, fileName) =>
      ts.transpileModule(source, {
        fileName,
        compilerOptions: {
          module: ts.ModuleKind.ESNext,
          target: ts.ScriptTarget.ES2022,
          importsNotUsedAsValues: ts.ImportsNotUsedAsValues?.Remove,
        },
      }).outputText;
  } else {
    const mod = await import("node:module");
    if (typeof mod.stripTypeScriptTypes === "function") {
      transpile = (source) => mod.stripTypeScriptTypes(source);
    } else {
      throw new Error(
        "Unable to transpile web/src/lib/derived.ts: install web dependencies (npm --prefix web ci) or use Node 22.6+."
      );
    }
  }

  const i18nJs = transpile(i18nSrc, "i18n.ts");
  const derivedJs = transpile(derivedSrc, "derived.ts").replace(
    /from\s+["']\.\/i18n["']/g,
    'from "./i18n.mjs"'
  );

  fs.writeFileSync(path.join(tmpDir, "i18n.mjs"), i18nJs, "utf8");
  fs.writeFileSync(path.join(tmpDir, "derived.mjs"), derivedJs, "utf8");

  const webDerived = await import(pathToFileURL(path.join(tmpDir, "derived.mjs")).href);
  return { webDerived, tmpDir };
}

/**
 * Deterministic HomeTech break-even payback evaluator mirroring
 * web/src/pages/[locale]/tools/hometech-tco-studio.astro.
 */
function evaluateBreakEvenPayback({
  hwA,
  annualOpA,
  hwB,
  annualOpB,
  horizonYears = 3,
  tieTolerance = 0.5,
}) {
  const hwDiff = hwA - hwB;
  const opSavingsForMoreExpensive = hwDiff > 0 ? annualOpB - annualOpA : annualOpA - annualOpB;

  if (Math.abs(hwDiff) < tieTolerance) {
    return {
      status: "immediate",
      months: 0,
      withinHorizon: true,
      cheaperUpfrontSide: "tie",
    };
  }

  const cheaperUpfrontSide = hwDiff > 0 ? "B" : "A";
  if (opSavingsForMoreExpensive <= 0) {
    return {
      status: "never",
      months: null,
      withinHorizon: false,
      cheaperUpfrontSide,
    };
  }

  const months = (Math.abs(hwDiff) / opSavingsForMoreExpensive) * 12;
  const roundedMonths = Math.round((months + Number.EPSILON) * 10) / 10;
  return {
    status: "crossover",
    months: roundedMonths,
    withinHorizon: months <= horizonYears * 12,
    cheaperUpfrontSide,
  };
}

let webDerived;
let tempTranspileDir;
let fxSnapshot;
let itemsByVertical;

before(async () => {
  const loaded = await loadFrontendDerivedModule();
  webDerived = loaded.webDerived;
  tempTranspileDir = loaded.tmpDir;
  fxSnapshot = loadJson("data/snapshots/fx-rates.json");
  itemsByVertical = Object.fromEntries(VERTICALS.map((v) => [v, loadVerticalItems(v)]));
});

after(() => {
  if (tempTranspileDir && fs.existsSync(tempTranspileDir)) {
    fs.rmSync(tempTranspileDir, { recursive: true, force: true });
  }
});

// =============================================================================
// 1. Cross-Layer Mathematical Parity Across All 72 Golden SKUs
// =============================================================================
describe("Cross-layer parity: pipeline/derived-metrics.mjs vs web/src/lib/derived.ts", () => {
  it("loads exact 72 Golden SKUs across all 4 verticals (25 + 20 + 15 + 12)", () => {
    let total = 0;
    for (const v of VERTICALS) {
      assert.equal(itemsByVertical[v].length, EXPECTED_COUNTS[v], `Unexpected SKU count for ${v}`);
      total += itemsByVertical[v].length;
    }
    assert.equal(total, 72);
  });

  it("WattCheck: matches usableWh, W/100g, Wh/100g, costs, certs & reference charges on all 25 SKUs", () => {
    // Verify shared reference device Wh constants match between pipeline and web
    const byId = Object.fromEntries(webDerived.REFERENCE_DEVICES.map((d) => [d.id, d.wh]));
    assert.equal(byId.iphone16pro, WATTCHECK_REFERENCE_DEVICES.iphone_16_pro.wh);
    assert.equal(byId.mbp16, WATTCHECK_REFERENCE_DEVICES.macbook_pro_16.wh);
    assert.equal(byId.steamdeck, WATTCHECK_REFERENCE_DEVICES.steam_deck_oled.wh);

    for (const item of itemsByVertical.wattcheck) {
      const pipe = pipeComputeWattCheck(item, fxSnapshot);
      const web = webDerived.computeWattCheckDerived(item, fxSnapshot);

      assert.equal(web.usableWh, pipe.usable_wh, `${item.slug}: usableWh mismatch`);
      assert.equal(web.whPer100g, pipe.wh_per_100g, `${item.slug}: whPer100g mismatch`);
      assert.equal(web.wPer100g, pipe.w_per_100g, `${item.slug}: wPer100g mismatch`);
      assert.equal(web.usdPer10Wh, pipe.usd_per_10wh, `${item.slug}: usdPer10Wh mismatch`);
      assert.equal(web.krwPer10Wh, pipe.krw_per_10wh, `${item.slug}: krwPer10Wh mismatch`);
      assert.equal(web.usdPer10W, pipe.usd_per_10w, `${item.slug}: usdPer10W mismatch`);
      assert.equal(web.krwPer10W, pipe.krw_per_10w, `${item.slug}: krwPer10W mismatch`);
      assert.equal(web.certCount, pipe.certifications_count, `${item.slug}: certCount mismatch`);

      if (item.specs.has_battery) {
        assert.equal(
          web.charges.iphone16pro,
          pipe.reference_device_charges.iphone_16_pro,
          `${item.slug}: iPhone 16 Pro charges mismatch`
        );
        assert.equal(
          web.charges.mbp16,
          pipe.reference_device_charges.macbook_pro_16,
          `${item.slug}: MacBook Pro 16 charges mismatch`
        );
        assert.equal(
          web.charges.steamdeck,
          pipe.reference_device_charges.steam_deck_oled,
          `${item.slug}: Steam Deck charges mismatch`
        );
      } else {
        assert.equal(web.usableWh, null, `${item.slug}: non-battery usableWh must be null`);
        assert.equal(web.charges.iphone16pro, null);
      }
    }
  });

  it("PureGram: matches purity/fillerTax, benchmark unit cost & 90g/hr race cost on all 20 SKUs", () => {
    for (const item of itemsByVertical.puregram) {
      const pipe = pipeComputePureGram(item, fxSnapshot);
      const web = webDerived.computePureGramDerived(item, fxSnapshot);

      assert.equal(
        web.benchmarkUnitsPerPack,
        pipe.benchmark_units_per_pack,
        `${item.slug}: benchmarkUnitsPerPack mismatch`
      );
      assert.equal(
        web.usdPerBenchmarkUnit,
        pipe.true_cost_per_benchmark_unit_usd,
        `${item.slug}: usdPerBenchmarkUnit mismatch`
      );
      assert.equal(
        web.krwPerBenchmarkUnit,
        pipe.true_cost_per_benchmark_unit_krw,
        `${item.slug}: krwPerBenchmarkUnit mismatch`
      );
      assert.equal(web.usdPerServing, pipe.cost_per_serving_usd, `${item.slug}: usdPerServing mismatch`);
      assert.equal(web.krwPerServing, pipe.cost_per_serving_krw, `${item.slug}: krwPerServing mismatch`);
      assert.equal(web.fillerTaxPct, pipe.filler_tax_pct, `${item.slug}: fillerTaxPct mismatch`);
      assert.equal(
        web.servingsFor90gPerHour,
        pipe.servings_per_hour_90g,
        `${item.slug}: servingsFor90gPerHour mismatch`
      );
      assert.equal(
        web.raceCost90gPerHourUsd,
        pipe.race_fueling_90g_hr_cost_usd,
        `${item.slug}: raceCost90gPerHourUsd mismatch`
      );
      assert.equal(
        web.raceCost90gPerHourKrw,
        pipe.race_fueling_90g_hr_cost_krw,
        `${item.slug}: raceCost90gPerHourKrw mismatch`
      );
    }
  });

  it("CycleGear: matches cost/100g, compatBreadth, safetyTier & ETRTO hookless 5.0 bar cap on all 15 SKUs", () => {
    let hooklessTiresChecked = 0;

    for (const item of itemsByVertical.cyclegear) {
      const pipe = pipeComputeCycleGear(item, fxSnapshot);
      const web = webDerived.computeCycleGearDerived(item, fxSnapshot);

      assert.equal(web.usdPer100g, pipe.usd_per_100g, `${item.slug}: usdPer100g mismatch`);
      assert.equal(web.krwPer100g, pipe.krw_per_100g, `${item.slug}: krwPer100g mismatch`);
      assert.equal(
        web.compatBreadthScore,
        pipe.compatibility_breadth_score,
        `${item.slug}: compatBreadthScore mismatch`
      );
      assert.ok(
        web.compatBreadthScore >= 0 && web.compatBreadthScore <= 100,
        `${item.slug}: compatBreadthScore out of 0..100`
      );
      assert.equal(web.safetyTier, pipe.safety_tier_badge.code, `${item.slug}: safetyTier mismatch`);

      if (item.category === "road-tire" && item.specs.hookless_compatible) {
        hooklessTiresChecked++;
        assert.equal(web.safetyTier, "HOOKLESS_CRITICAL", `${item.slug}: hookless tire must require guard`);
        assert.ok(
          item.specs.hookless_max_psi !== null && item.specs.hookless_max_psi <= 72.5,
          `${item.slug}: hookless_max_psi exceeds ETRTO 72.5 psi`
        );
        assert.ok(
          web.hooklessMaxBar !== null && web.hooklessMaxBar <= 5.0,
          `${item.slug}: hooklessMaxBar exceeds ETRTO 5.0 bar (got ${web.hooklessMaxBar})`
        );
      }
    }

    assert.ok(hooklessTiresChecked >= 1, "Expected at least one hookless-compatible road tire SKU");
  });

  it("HomeTech: matches weightedAvgW, annualKwh, multi-region electricity & 3yr TCO on all 12 SKUs", () => {
    assert.equal(HOMETECH_ELEC_RATES.usd_per_kwh, 0.17);
    assert.equal(HOMETECH_ELEC_RATES.krw_per_kwh, 214);
    assert.equal(HOMETECH_ELEC_RATES.eur_de_per_kwh, 0.38);

    for (const item of itemsByVertical.hometech) {
      const pipe = pipeComputeHomeTech(item, fxSnapshot);
      const web = webDerived.computeHomeTechDerived(item, fxSnapshot);

      assert.equal(web.weightedAvgW, pipe.weighted_avg_w, `${item.slug}: weightedAvgW mismatch`);
      assert.equal(web.annualKwh, pipe.annual_kwh, `${item.slug}: annualKwh mismatch`);
      assert.equal(web.annualElecUsd, pipe.annual_elec_usd, `${item.slug}: annualElecUsd mismatch`);
      assert.equal(web.annualElecKrw, pipe.annual_elec_krw, `${item.slug}: annualElecKrw mismatch`);
      assert.equal(web.annualElecEurDe, pipe.annual_elec_eur_de, `${item.slug}: annualElecEurDe mismatch`);
      assert.equal(web.tco3yrUsd, pipe.tco_3yr_usd, `${item.slug}: tco3yrUsd mismatch`);
      assert.equal(web.tco3yrKrw, pipe.tco_3yr_krw, `${item.slug}: tco3yrKrw mismatch`);
      assert.equal(web.upsPowerFactor, pipe.ups_power_factor, `${item.slug}: upsPowerFactor mismatch`);
    }
  });

  it("getItemDerivedKpis & computeVsDiff produce zero NaN/undefined across all 72 SKUs (EN + KO)", () => {
    for (const v of VERTICALS) {
      const items = itemsByVertical[v];
      for (const locale of ["en", "ko"]) {
        for (const item of items) {
          const cards = webDerived.getItemDerivedKpis(item, fxSnapshot, locale);
          assert.equal(cards.length, 4, `${item.slug} (${locale}): expected 4 KPI cards`);
          for (const card of cards) {
            for (const field of [card.label, card.value, card.sublabel]) {
              assert.ok(typeof field === "string" && field.length > 0);
              assert.ok(
                !FORBIDDEN_DISPLAY_RE.test(field),
                `${item.slug} (${locale}): invalid display token in "${field}"`
              );
            }
          }
        }

        const sameCategoryPair =
          items.reduce((found, a) => {
            if (found) return found;
            const b = items.find((other) => other.slug !== a.slug && other.category === a.category);
            return b ? [a, b] : null;
          }, null) || [items[0], items[1]];

        const vs = webDerived.computeVsDiff(sameCategoryPair[0], sameCategoryPair[1], fxSnapshot, locale);
        assert.equal(vs.dimensions.length, 4, `${v} (${locale}): expected 4 VS dimensions`);
        assert.ok(vs.rows.length >= 4, `${v} (${locale}): expected >=4 VS rows`);
        for (const dim of ["value", "portability", "performance", "practicality"]) {
          const sA = vs.scoresA[dim];
          const sB = vs.scoresB[dim];
          assert.ok(Number.isFinite(sA) && sA >= 15 && sA <= 100, `${v} (${locale}): invalid scoreA.${dim}`);
          assert.ok(Number.isFinite(sB) && sB >= 15 && sB <= 100, `${v} (${locale}): invalid scoreB.${dim}`);
        }
        for (const row of vs.rows) {
          for (const field of [row.label, row.displayA, row.displayB, row.deltaText]) {
            assert.ok(
              !FORBIDDEN_DISPLAY_RE.test(field),
              `${v} (${locale}) row ${row.key}: invalid display token in "${field}"`
            );
          }
        }
      }
    }
  });
});

// =============================================================================
// 2. Synthetic Formula & Boundary Edge-Case Tests (4 Verticals + Payback Math)
// =============================================================================
describe("Deterministic math & boundary edge cases", () => {
  it("WattCheck: default 80% efficiency fallback vs explicit efficiency and W/100g precision", () => {
    const baseBattery = structuredClone(itemsByVertical.wattcheck.find((i) => i.specs.has_battery));
    baseBattery.specs.battery_energy_wh = 100;
    baseBattery.specs.weight_g = 500;
    baseBattery.specs.max_total_output_w = 250;
    baseBattery.specs.conversion_efficiency_pct = null;

    const fallbackWeb = webDerived.computeWattCheckDerived(baseBattery, DEFAULT_FX_RATES);
    const fallbackPipe = pipeComputeWattCheck(baseBattery, DEFAULT_FX_RATES);
    assert.equal(fallbackWeb.usableWh, 80);
    assert.equal(fallbackPipe.usable_wh, 80);
    assert.equal(fallbackWeb.wPer100g, 50);
    assert.equal(fallbackPipe.w_per_100g, 50);

    baseBattery.specs.conversion_efficiency_pct = 88.5;
    const explicitWeb = webDerived.computeWattCheckDerived(baseBattery, DEFAULT_FX_RATES);
    const explicitPipe = pipeComputeWattCheck(baseBattery, DEFAULT_FX_RATES);
    assert.equal(explicitWeb.usableWh, 88.5);
    assert.equal(explicitPipe.usable_wh, 88.5);
  });

  it("PureGram: 90g/hr race fueling math for carbs vs null for non-carb creatine", () => {
    const gel = structuredClone(
      itemsByVertical.puregram.find((i) => i.nutrition_label.active_ingredient_type === "carbohydrates")
    );
    gel.package_spec.total_servings = 12;
    gel.nutrition_label.active_per_serving_g = 30;
    gel.derived_math.total_pure_active_g = 360;
    gel.derived_math.benchmark_unit_g = 100;
    gel.derived_math.purity_pct = 62.5;
    gel.regional_offers.us.msrp = 36.0;
    gel.regional_offers.kr.msrp = 48000;

    const gelWeb = webDerived.computePureGramDerived(gel, DEFAULT_FX_RATES);
    const gelPipe = pipeComputePureGram(gel, DEFAULT_FX_RATES);
    assert.equal(gelWeb.servingsFor90gPerHour, 3);
    assert.equal(gelWeb.raceCost90gPerHourUsd, 9);
    assert.equal(gelWeb.raceCost90gPerHourKrw, 12000);
    assert.equal(gelWeb.fillerTaxPct, 37.5);
    assert.equal(gelWeb.raceCost90gPerHourUsd, gelPipe.race_fueling_90g_hr_cost_usd);

    const creatine = structuredClone(
      itemsByVertical.puregram.find((i) => i.category === "creatine")
    );
    assert.ok(creatine, "Expected at least one PureGram creatine SKU");
    creatine.derived_math.purity_pct = 100;
    const creatWeb = webDerived.computePureGramDerived(creatine, DEFAULT_FX_RATES);
    assert.equal(creatWeb.fillerTaxPct, 0);
    assert.equal(creatWeb.servingsFor90gPerHour, null);
    assert.equal(creatWeb.raceCost90gPerHourUsd, null);
  });

  it("CycleGear: ETRTO hookless 72.5 psi converts accurately to 5.0 bar and breadth caps at 100", () => {
    const tire = structuredClone(itemsByVertical.cyclegear.find((i) => i.category === "road-tire"));
    tire.specs.hookless_compatible = true;
    tire.specs.hookless_max_psi = 72.5;
    tire.safety_warning.requires_hookless_warning = true;
    tire.compatibility_graph.drivetrain_compatible = ["A", "B", "C", "D", "E", "F"];
    tire.compatibility_graph.head_unit_or_app_verified = ["H1", "H2", "H3", "H4", "H5", "H6"];
    tire.specs.connectivity = ["ANT+", "BLE", "Wi-Fi", "NFC"];
    tire.compatibility_graph.bb_or_mount_standard = "Universal 700c Standard";

    const web = webDerived.computeCycleGearDerived(tire, DEFAULT_FX_RATES);
    const pipe = pipeComputeCycleGear(tire, DEFAULT_FX_RATES);
    assert.equal(web.hooklessMaxBar, 5);
    assert.equal(web.compatBreadthScore, 100);
    assert.equal(pipe.compatibility_breadth_score, 100);
    assert.equal(web.safetyTier, "HOOKLESS_CRITICAL");
    assert.equal(pipe.safety_tier_badge.code, "HOOKLESS_CRITICAL");
  });

  it("HomeTech: 0h idle, 24h full load, clamping, and 3-yr TCO break-even payback edge cases", () => {
    const mini = structuredClone(itemsByVertical.hometech.find((i) => i.category === "minipc"));
    mini.specs.idle_power_w = 5;
    mini.specs.typical_load_w = 25;
    mini.specs.annual_consumables_usd = 0;
    mini.specs.annual_consumables_krw = 0;
    mini.regional_offers.us.msrp = 500;
    mini.regional_offers.kr.msrp = 700000;

    // 0 hours active (24/7 idle)
    mini.specs.default_daily_hours_active = 0;
    const idleWeb = webDerived.computeHomeTechDerived(mini, DEFAULT_FX_RATES);
    const idlePipe = pipeComputeHomeTech(mini, DEFAULT_FX_RATES);
    assert.equal(idleWeb.weightedAvgW, 5);
    assert.equal(idleWeb.annualKwh, 43.8);
    assert.equal(idleWeb.tco3yrUsd, idlePipe.tco_3yr_usd);

    // 24 hours active (100% load)
    mini.specs.default_daily_hours_active = 24;
    const loadWeb = webDerived.computeHomeTechDerived(mini, DEFAULT_FX_RATES);
    const loadPipe = pipeComputeHomeTech(mini, DEFAULT_FX_RATES);
    assert.equal(loadWeb.weightedAvgW, 25);
    assert.equal(loadWeb.annualKwh, 219);
    assert.equal(loadWeb.tco3yrUsd, loadPipe.tco_3yr_usd);

    // Out-of-bounds daily hours clamped to [0, 24] in web derived math
    mini.specs.default_daily_hours_active = 30;
    assert.equal(webDerived.computeHomeTechDerived(mini, DEFAULT_FX_RATES).weightedAvgW, 25);
    mini.specs.default_daily_hours_active = -5;
    assert.equal(webDerived.computeHomeTechDerived(mini, DEFAULT_FX_RATES).weightedAvgW, 5);

    // Break-even payback edge case 1: identical upfront MSRP -> Month 0
    const sameHw = evaluateBreakEvenPayback({ hwA: 599, annualOpA: 12, hwB: 599, annualOpB: 30 });
    assert.equal(sameHw.status, "immediate");
    assert.equal(sameHw.months, 0);

    // Break-even payback edge case 2: cheaper upfront is also cheaper to run -> Never
    const day1Win = evaluateBreakEvenPayback({ hwA: 699, annualOpA: 45, hwB: 499, annualOpB: 20 });
    assert.equal(day1Win.status, "never");
    assert.equal(day1Win.months, null);
    assert.equal(day1Win.cheaperUpfrontSide, "B");

    // Break-even payback edge case 3: identical annual operating cost (zero-division guard) -> Never
    const zeroSavings = evaluateBreakEvenPayback({ hwA: 699, annualOpA: 25, hwB: 499, annualOpB: 25 });
    assert.equal(zeroSavings.status, "never");
    assert.equal(zeroSavings.months, null);

    // Break-even payback edge case 4a: crossover inside 3-yr horizon ($150 / $60/yr = 30.0 mo)
    const fastPayback = evaluateBreakEvenPayback({
      hwA: 650,
      annualOpA: 20,
      hwB: 500,
      annualOpB: 80,
      horizonYears: 3,
    });
    assert.equal(fastPayback.status, "crossover");
    assert.equal(fastPayback.months, 30);
    assert.equal(fastPayback.withinHorizon, true);

    // Break-even payback edge case 4b: crossover beyond 3-yr horizon ($300 / $40/yr = 90.0 mo)
    const slowPayback = evaluateBreakEvenPayback({
      hwA: 800,
      annualOpA: 15,
      hwB: 500,
      annualOpB: 55,
      horizonYears: 3,
    });
    assert.equal(slowPayback.status, "crossover");
    assert.equal(slowPayback.months, 90);
    assert.equal(slowPayback.withinHorizon, false);
  });
});

// =============================================================================
// 3. All 72 SKU Audit Logs Integrity & Zero-PII Gate
// =============================================================================
describe("SKU audit logs integrity (72 data/audit/*/*.audit.json files)", () => {
  it("validates 100% PASS, trust_score >= 95, 0 contradictions, evidence & zero PII/local paths", () => {
    let totalAudits = 0;

    for (const v of VERTICALS) {
      const auditDir = path.join(REPO_ROOT, "data", "audit", v);
      const files = fs
        .readdirSync(auditDir)
        .filter((f) => f.endsWith(".audit.json"))
        .sort();

      assert.equal(files.length, EXPECTED_COUNTS[v], `${v}: audit file count mismatch`);
      const expectedSlugs = new Set(itemsByVertical[v].map((i) => i.slug));

      for (const file of files) {
        totalAudits++;
        const fullPath = path.join(auditDir, file);
        const raw = fs.readFileSync(fullPath, "utf8");

        for (const rule of PII_AND_PATH_PATTERNS) {
          assert.ok(
            !rule.re.test(raw),
            `PII/local-path leak (${rule.name}) detected in data/audit/${v}/${file}`
          );
        }

        const audit = JSON.parse(raw);
        assert.ok(expectedSlugs.has(audit.sku_slug), `Orphan audit slug: ${audit.sku_slug}`);
        assert.equal(audit.vertical, v, `${file}: vertical mismatch`);
        assert.equal(audit.verdict, "PASS", `${file}: verdict must be PASS`);
        assert.ok(
          typeof audit.trust_score === "number" && audit.trust_score >= 95 && audit.trust_score <= 100,
          `${file}: trust_score ${audit.trust_score} below 95 gate`
        );
        assert.ok(
          Array.isArray(audit.contradictions) && audit.contradictions.length === 0,
          `${file}: contradictions must be empty`
        );
        assert.ok(
          Array.isArray(audit.evidence_quotes) && audit.evidence_quotes.length >= 1,
          `${file}: requires >= 1 evidence quote`
        );
        for (const q of audit.evidence_quotes) {
          assert.ok(typeof q.field === "string" && q.field.length > 0, `${file}: empty quote field`);
          assert.ok(typeof q.quote === "string" && q.quote.length >= 10, `${file}: quote too short`);
          assert.ok(
            typeof q.source_url === "string" && q.source_url.startsWith("https://"),
            `${file}: source_url must be https://`
          );
          assert.ok([1, 2, 3].includes(q.source_tier), `${file}: source_tier must be 1, 2, or 3`);
        }
        assert.ok(
          Array.isArray(audit.adversarial_checks) && audit.adversarial_checks.length >= 1,
          `${file}: requires >= 1 adversarial check`
        );
        for (const chk of audit.adversarial_checks) {
          assert.ok(typeof chk === "string" && chk.trim().length >= 10, `${file}: empty adversarial check`);
        }
      }
    }

    assert.equal(totalAudits, 72);
  });
});

// =============================================================================
// 4. Public Repository Hygiene & Compliance Guardrails
// =============================================================================
describe("Public repo hygiene & monetization compliance", () => {
  it("contains zero iHerb domains and zero local paths/secrets in data/ and config/", () => {
    const files = [
      ...walkFiles(path.join(REPO_ROOT, "data")),
      ...walkFiles(path.join(REPO_ROOT, "config")),
    ];
    assert.ok(files.length > 100, "Expected data/ and config/ files to be scanned");

    for (const fullPath of files) {
      const rel = path.relative(REPO_ROOT, fullPath);
      const text = fs.readFileSync(fullPath, "utf8");

      assert.ok(!/iherb/i.test(text), `Forbidden iHerb reference found in ${rel}`);
      for (const rule of PII_AND_PATH_PATTERNS) {
        assert.ok(!rule.re.test(text), `Forbidden pattern (${rule.name}) found in ${rel}`);
      }
    }
  });

  it("enforces msrp_benchmark_mode and required release gates in monetization-config.v2.json", () => {
    const cfg = loadJson("config/monetization-config.v2.json");
    assert.equal(cfg.pricingMode, "msrp_benchmark_mode");
    assert.ok(cfg.releaseGate.minTrustScore >= 95);
    assert.equal(cfg.releaseGate.quarantineCircuitBreakerPct, 15);
    assert.ok(
      typeof cfg.compliance?.disclosures?.en === "string" &&
        cfg.compliance.disclosures.en.includes("MSRP")
    );
    assert.ok(
      typeof cfg.compliance?.disclosures?.ko === "string" &&
        cfg.compliance.disclosures.ko.includes("MSRP")
    );
  });

  it("maintains valid FX snapshot schema across all 5 currencies", () => {
    assert.equal(fxSnapshot.base, "USD");
    assert.match(fxSnapshot.updated_at, /^\d{4}-\d{2}-\d{2}$/);
    assert.equal(fxSnapshot.rates.USD, 1);
    for (const cur of ["USD", "KRW", "JPY", "EUR", "GBP"]) {
      const val = fxSnapshot.rates[cur];
      assert.ok(typeof val === "number" && Number.isFinite(val) && val > 0, `Invalid FX rate for ${cur}`);
    }
  });

  it("ships GitHub Actions CI/CD workflow definitions with quality gates and zero PII/local paths", () => {
    const activeCi = path.join(REPO_ROOT, ".github", "workflows", "ci-quality-gate.yml");
    const opsCi = path.join(REPO_ROOT, "ops", "github-workflows", "ci-quality-gate.yml");
    const activeFx = path.join(REPO_ROOT, ".github", "workflows", "daily-fx-and-health.yml");
    const opsFx = path.join(REPO_ROOT, "ops", "github-workflows", "daily-fx-and-health.yml");
    const ciPath = fs.existsSync(activeCi) ? activeCi : opsCi;
    const fxPath = fs.existsSync(activeFx) ? activeFx : opsFx;
    assert.ok(fs.existsSync(ciPath), "Missing ci-quality-gate.yml in .github/workflows or ops/github-workflows");
    assert.ok(fs.existsSync(fxPath), "Missing daily-fx-and-health.yml in .github/workflows or ops/github-workflows");

    const ciText = fs.readFileSync(ciPath, "utf8");
    const fxText = fs.readFileSync(fxPath, "utf8");

    for (const cmd of [
      "npm run validate",
      "npm run audit:ig",
      "npm run test:pipeline",
      "npm run test:web",
      "npm --prefix web run check",
      "npm run web:build",
      "npm run qa:stage6",
    ]) {
      assert.ok(ciText.includes(cmd), `ci-quality-gate.yml missing required step: ${cmd}`);
    }

    assert.ok(fxText.includes("npm run fx:update"), "daily-fx-and-health.yml missing fx:update");
    assert.ok(fxText.includes("npm run health:links"), "daily-fx-and-health.yml missing health:links");

    for (const [label, text] of [
      ["ci-quality-gate.yml", ciText],
      ["daily-fx-and-health.yml", fxText],
    ]) {
      for (const rule of PII_AND_PATH_PATTERNS) {
        assert.ok(!rule.re.test(text), `Forbidden pattern (${rule.name}) found in ${label}`);
      }
    }
  });
});
