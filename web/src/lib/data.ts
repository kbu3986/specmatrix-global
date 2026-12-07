import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type {
  ActiveLocale,
  AirlineRecord,
  AnyItem,
  AuditEvidenceQuote,
  CycleGearItem,
  FxRates,
  HomeTechItem,
  IgItemAuditRecord,
  ItemAuditLog,
  LinkHealthKindSummary,
  MatrixPage,
  MonetizationConfig,
  PilotVertical,
  PublicAuditTelemetry,
  PureGramItem,
  VerticalAuditTelemetry,
  VsInsight,
  WattCheckItem,
} from "./types";
import { PILOT_VERTICALS } from "./i18n";

function resolveRepoRoot(): string {
  const candidates: string[] = [];
  try {
    const here = path.dirname(fileURLToPath(import.meta.url));
    candidates.push(
      path.resolve(here, "../../.."),
      path.resolve(here, "../../../.."),
      path.resolve(here, "../..")
    );
  } catch {
    // ignore
  }
  const cwd = process.cwd();
  candidates.push(cwd, path.resolve(cwd, ".."), path.resolve(cwd, "../.."));

  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, "config", "monetization-config.v2.json"))) {
      return dir;
    }
  }
  return path.resolve(cwd, "..");
}

const REPO_ROOT = resolveRepoRoot();

interface PilotManifest {
  pilot_version?: string;
  active_locales?: ActiveLocale[];
  items: Record<PilotVertical, string[]>;
  vs_pairs?: Partial<Record<PilotVertical, Array<[string, string]>>>;
  matrix_compat?: Partial<Record<PilotVertical, Array<{ archetype: string; slug: string }>>>;
}

function readJsonRequired<T>(relPath: string): T {
  const fullPath = path.join(REPO_ROOT, relPath);
  if (!fs.existsSync(fullPath)) {
    throw new Error(`[SpecMatrix SSOT] Required file missing: ${relPath}`);
  }
  try {
    const raw = fs.readFileSync(fullPath, "utf-8");
    return JSON.parse(raw) as T;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(`[SpecMatrix SSOT] Invalid JSON in required file ${relPath}: ${msg}`);
  }
}

function readJsonOptional<T>(relPath: string): T | null {
  const fullPath = path.join(REPO_ROOT, relPath);
  if (!fs.existsSync(fullPath)) {
    return null;
  }
  try {
    const raw = fs.readFileSync(fullPath, "utf-8");
    return JSON.parse(raw) as T;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(`[SpecMatrix SSOT] Invalid JSON in ${relPath}: ${msg}`);
  }
}

let cachedManifest: PilotManifest | null = null;
export function getPilotManifest(): PilotManifest {
  if (cachedManifest) return cachedManifest;
  const parsed = readJsonRequired<PilotManifest>("data/pilot-manifest.json");
  if (!parsed || typeof parsed !== "object" || !parsed.items || typeof parsed.items !== "object") {
    throw new Error("[SpecMatrix SSOT] data/pilot-manifest.json missing valid items map");
  }
  cachedManifest = parsed;
  return cachedManifest;
}

let cachedConfig: MonetizationConfig | null = null;
export function getMonetizationConfig(): MonetizationConfig {
  if (cachedConfig) return cachedConfig;
  cachedConfig = readJsonRequired<MonetizationConfig>("config/monetization-config.v2.json");
  return cachedConfig;
}

let cachedCoupangDeeplinks: Record<string, string> | null = null;
export function getCoupangDeeplinks(): Record<string, string> {
  if (cachedCoupangDeeplinks) return cachedCoupangDeeplinks;
  const parsed = readJsonRequired<{ links?: Record<string, string> }>(
    "config/coupang-deeplinks.json"
  );
  if (!parsed || typeof parsed !== "object" || !parsed.links || typeof parsed.links !== "object") {
    throw new Error("[SpecMatrix SSOT] config/coupang-deeplinks.json missing valid links object");
  }
  cachedCoupangDeeplinks = parsed.links;
  return cachedCoupangDeeplinks;
}

let cachedFx: FxRates | null = null;
export function getFxRates(): FxRates {
  if (cachedFx) return cachedFx;
  cachedFx = readJsonRequired<FxRates>("data/snapshots/fx-rates.json");
  return cachedFx;
}

const itemsCache = new Map<PilotVertical, AnyItem[]>();

function loadItemsDir<T extends AnyItem>(vertical: PilotVertical): T[] {
  const existing = itemsCache.get(vertical);
  if (existing) return existing as T[];

  const config = getMonetizationConfig();
  const gate = config.releaseGate;
  const manifest = getPilotManifest();
  const approvedSlugs = manifest.items?.[vertical];
  if (!Array.isArray(approvedSlugs)) {
    throw new Error(`[SpecMatrix SSOT] pilot-manifest.json missing items.${vertical} array`);
  }

  const list: T[] = [];
  for (const slug of [...approvedSlugs].sort()) {
    const relItemPath = `data/${vertical}/items/${slug}.json`;
    const parsed = readJsonRequired<T>(relItemPath);
    if (!parsed || parsed.vertical !== vertical) {
      throw new Error(
        `[SpecMatrix SSOT] Item vertical mismatch in ${relItemPath}: expected "${vertical}", got "${String(parsed?.vertical)}"`
      );
    }
    if (parsed.slug !== slug) {
      throw new Error(
        `[SpecMatrix SSOT] Item slug mismatch in ${relItemPath}: expected "${slug}", got "${String(parsed.slug)}"`
      );
    }
    if (parsed.release_wave > gate.releaseWaveMax) continue;
    if (!parsed.audit?.adversarial_pass) continue;
    if (parsed.audit.trust_score < gate.minTrustScore) continue;
    if (parsed.audit.info_gain_score < gate.minInfoGainScore) continue;
    if (!Array.isArray(parsed.citations) || parsed.citations.length < gate.minCitations) continue;
    list.push(parsed);
  }

  itemsCache.set(vertical, list);
  return list;
}

export function getWattCheckItems(): WattCheckItem[] {
  return loadItemsDir<WattCheckItem>("wattcheck");
}

export function getPureGramItems(): PureGramItem[] {
  return loadItemsDir<PureGramItem>("puregram");
}

export function getCycleGearItems(): CycleGearItem[] {
  return loadItemsDir<CycleGearItem>("cyclegear");
}

export function getHomeTechItems(): HomeTechItem[] {
  return loadItemsDir<HomeTechItem>("hometech");
}

export function getVerticalItems(vertical: PilotVertical): AnyItem[] {
  return loadItemsDir<AnyItem>(vertical);
}

export function getAllItems(): AnyItem[] {
  return PILOT_VERTICALS.flatMap((v) => getVerticalItems(v));
}

export function getItemBySlug(vertical: PilotVertical, slug: string): AnyItem | null {
  const list = getVerticalItems(vertical);
  return list.find((item) => item.slug === slug) ?? null;
}

let cachedAirlines: AirlineRecord[] | null = null;
export function getAirlines(): AirlineRecord[] {
  if (cachedAirlines) return cachedAirlines;
  const raw = readJsonRequired<AirlineRecord[] | { airlines?: AirlineRecord[] }>(
    "data/wattcheck/airlines.json"
  );
  if (Array.isArray(raw)) {
    cachedAirlines = raw;
  } else if (raw && Array.isArray(raw.airlines)) {
    cachedAirlines = raw.airlines;
  } else {
    throw new Error("[SpecMatrix SSOT] data/wattcheck/airlines.json must contain an array");
  }
  return cachedAirlines;
}

const vsCache = new Map<PilotVertical, VsInsight[]>();

export function getVerticalVsInsights(vertical: PilotVertical): VsInsight[] {
  const existing = vsCache.get(vertical);
  if (existing) return existing;

  const config = getMonetizationConfig();
  const gate = config.releaseGate;
  const manifest = getPilotManifest();
  const approvedPairs = Array.isArray(manifest.vs_pairs?.[vertical])
    ? new Set(manifest.vs_pairs![vertical]!.map(([a, b]) => `${a}-vs-${b}`))
    : null;
  const raw = readJsonRequired<
    VsInsight[] | { pairs?: VsInsight[]; vs?: VsInsight[]; insights?: VsInsight[]; vs_insights?: VsInsight[] }
  >(`data/${vertical}/vs-insights.json`);
  const arr = Array.isArray(raw)
    ? raw
    : Array.isArray(raw?.pairs)
      ? raw.pairs
      : Array.isArray(raw?.vs)
        ? raw.vs
        : Array.isArray(raw?.insights)
          ? raw.insights
          : Array.isArray(raw?.vs_insights)
            ? raw.vs_insights
            : [];

  const slugSet = new Set(getVerticalItems(vertical).map((i) => i.slug));
  const valid = arr.filter(
    (entry) =>
      entry &&
      entry.vertical === vertical &&
      (!approvedPairs || approvedPairs.has(entry.pair_slug)) &&
      entry.release_wave <= gate.releaseWaveMax &&
      entry.info_gain_score >= gate.minInfoGainScore &&
      slugSet.has(entry.slug_a) &&
      slugSet.has(entry.slug_b)
  );
  vsCache.set(vertical, valid);
  return valid;
}

export function getAllVsInsights(): VsInsight[] {
  return PILOT_VERTICALS.flatMap((v) => getVerticalVsInsights(v));
}

export function getRelatedVsForItem(vertical: PilotVertical, slug: string): VsInsight[] {
  return getVerticalVsInsights(vertical).filter(
    (v) => v.slug_a === slug || v.slug_b === slug
  );
}

const matrixCache = new Map<PilotVertical, MatrixPage[]>();

export function getVerticalMatrices(vertical: PilotVertical): MatrixPage[] {
  const existing = matrixCache.get(vertical);
  if (existing) return existing;

  const config = getMonetizationConfig();
  const gate = config.releaseGate;
  const manifest = getPilotManifest();
  const approvedMatrices = Array.isArray(manifest.matrix_compat?.[vertical])
    ? new Set(manifest.matrix_compat![vertical]!.map((m) => `${m.archetype}:${m.slug}`))
    : null;
  const raw = readJsonRequired<
    MatrixPage[] | { matrices?: MatrixPage[]; pages?: MatrixPage[]; matrix_pages?: MatrixPage[] }
  >(`data/${vertical}/matrices.json`);
  const arr = Array.isArray(raw)
    ? raw
    : Array.isArray(raw?.matrices)
      ? raw.matrices
      : Array.isArray(raw?.pages)
        ? raw.pages
        : Array.isArray(raw?.matrix_pages)
          ? raw.matrix_pages
          : [];

  const valid = arr.filter(
    (m) =>
      m &&
      m.vertical === vertical &&
      (!approvedMatrices || approvedMatrices.has(`${m.archetype}:${m.slug}`)) &&
      m.release_wave <= gate.releaseWaveMax
  );
  matrixCache.set(vertical, valid);
  return valid;
}

export function getAllMatrices(): MatrixPage[] {
  return PILOT_VERTICALS.flatMap((v) => getVerticalMatrices(v));
}

export function getPrimaryVerticalHref(locale: ActiveLocale, vertical: PilotVertical): string {
  const matrices = getVerticalMatrices(vertical);
  const firstMatrix = matrices.find((m) => m.archetype === "matrix") ?? matrices[0];
  if (firstMatrix) {
    return `/${locale}/${vertical}/${firstMatrix.archetype}/${firstMatrix.slug}/`;
  }
  const items = getVerticalItems(vertical);
  if (items.length > 0) {
    return `/${locale}/${vertical}/item/${items[0].slug}/`;
  }
  return `/${locale}/`;
}

export function getFallbackItems(item: AnyItem, limit = 3): AnyItem[] {
  const vertical = item.vertical as PilotVertical;
  const peers = getVerticalItems(vertical).filter((p) => p.slug !== item.slug);
  const picked: AnyItem[] = [];
  const seen = new Set<string>();

  const preferredSlugs: string[] = [];
  if (item.successor_slug) preferredSlugs.push(item.successor_slug);
  if (Array.isArray(item.auto_fallback_slugs)) {
    preferredSlugs.push(...item.auto_fallback_slugs);
  }

  for (const slug of preferredSlugs) {
    const found = peers.find((p) => p.slug === slug);
    if (found && !seen.has(found.slug)) {
      picked.push(found);
      seen.add(found.slug);
    }
  }

  for (const p of peers) {
    if (picked.length >= limit) break;
    if (p.category === item.category && !seen.has(p.slug)) {
      picked.push(p);
      seen.add(p.slug);
    }
  }

  for (const p of peers) {
    if (picked.length >= limit) break;
    if (!seen.has(p.slug)) {
      picked.push(p);
      seen.add(p.slug);
    }
  }

  return picked.slice(0, limit);
}

export function getItemsForMatrix(matrix: MatrixPage): AnyItem[] {
  const vertical = matrix.vertical as PilotVertical;
  const all = getVerticalItems(vertical);
  if (all.length === 0) return [];

  if (matrix.filter_category) {
    const rawFilter = matrix.filter_category.toLowerCase();
    const tokens = rawFilter
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const byExact = all.filter((item) => tokens.includes(item.category));
    if (byExact.length > 0) return byExact;

    const byKeyword = all.filter((item) => {
      const cat = item.category.toLowerCase();
      if (rawFilter.includes(cat)) return true;
      const parts = cat.split("-");
      return parts.some((p) => p.length >= 3 && rawFilter.includes(p));
    });
    if (byKeyword.length > 0) return byKeyword;
  }

  if (matrix.featured_item_slugs && matrix.featured_item_slugs.length > 0) {
    const featured = matrix.featured_item_slugs
      .map((slug) => all.find((i) => i.slug === slug))
      .filter((i): i is AnyItem => i !== null && i !== undefined);
    if (featured.length > 0) {
      return featured;
    }
  }

  return all;
}

const SAFE_SLUG_RE = /^[a-z0-9][a-z0-9-]*$/i;
const FORBIDDEN_HOST_RE = /(^|\.)iherb\.(com|co)\b/i;
const LOCAL_USER_PATH_RE = /[A-Za-z]:(?:\\|\/)+Users(?:\\|\/)+\S+/gi;

function safeFinite(val: unknown, fallback = 0): number {
  return typeof val === "number" && Number.isFinite(val) ? val : fallback;
}

function roundTo(val: number, decimals: number): number {
  if (!Number.isFinite(val)) return 0;
  const factor = 10 ** decimals;
  return Math.round(val * factor) / factor;
}

function sanitizePublicText(val: unknown): string {
  if (typeof val !== "string") return "";
  return val.replace(LOCAL_USER_PATH_RE, "[redacted]").trim();
}

function sanitizePublicHttpsUrl(val: unknown): string | null {
  if (typeof val !== "string") return null;
  const trimmed = val.trim();
  if (!/^https:\/\//i.test(trimmed)) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:") return null;
    if (FORBIDDEN_HOST_RE.test(parsed.hostname)) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

function normalizeAuditLog(
  raw: unknown,
  expectedVertical: PilotVertical,
  expectedSlug: string
): ItemAuditLog | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  const skuSlug = sanitizePublicText(obj.sku_slug || expectedSlug);
  const vertical = (obj.vertical === expectedVertical ? obj.vertical : expectedVertical) as PilotVertical;
  const auditedAt = sanitizePublicText(obj.audited_at);
  const trustScore = safeFinite(obj.trust_score, -1);
  if (!skuSlug || !auditedAt || trustScore < 0) return null;

  const rawQuotes = Array.isArray(obj.evidence_quotes) ? obj.evidence_quotes : [];
  const evidenceQuotes: AuditEvidenceQuote[] = [];
  for (const entry of rawQuotes) {
    if (!entry || typeof entry !== "object") continue;
    const q = entry as Record<string, unknown>;
    const field = sanitizePublicText(q.field);
    const quote = sanitizePublicText(q.quote);
    const sourceUrl = sanitizePublicHttpsUrl(q.source_url);
    const tierRaw = safeFinite(q.source_tier, 2);
    const sourceTier: 1 | 2 | 3 = tierRaw === 1 ? 1 : tierRaw === 3 ? 3 : 2;
    if (!field || !quote || !sourceUrl) continue;
    evidenceQuotes.push({
      field,
      quote,
      source_url: sourceUrl,
      source_tier: sourceTier,
    });
  }

  const adversarialChecks = (Array.isArray(obj.adversarial_checks) ? obj.adversarial_checks : [])
    .map((c) => sanitizePublicText(c))
    .filter(Boolean);

  const contradictions = (Array.isArray(obj.contradictions) ? obj.contradictions : [])
    .map((c) => sanitizePublicText(c))
    .filter(Boolean);

  const verdictRaw = sanitizePublicText(obj.verdict).toUpperCase();
  const verdict: "PASS" | "FAIL" | "QUARANTINE" =
    verdictRaw === "FAIL" || verdictRaw === "QUARANTINE" ? verdictRaw : "PASS";

  return {
    sku_slug: skuSlug,
    vertical,
    audited_at: auditedAt,
    trust_score: trustScore,
    evidence_quotes: evidenceQuotes,
    adversarial_checks: adversarialChecks,
    contradictions,
    verdict,
  };
}

const itemAuditCache = new Map<string, ItemAuditLog | null>();

export function getItemAuditLog(vertical: PilotVertical, slug: string): ItemAuditLog | null {
  if (!PILOT_VERTICALS.includes(vertical) || !SAFE_SLUG_RE.test(slug)) {
    return null;
  }
  const cacheKey = `${vertical}:${slug}`;
  if (itemAuditCache.has(cacheKey)) {
    return itemAuditCache.get(cacheKey) ?? null;
  }

  const raw = readJsonOptional<unknown>(`data/audit/${vertical}/${slug}.audit.json`);
  const normalized = normalizeAuditLog(raw, vertical, slug);
  itemAuditCache.set(cacheKey, normalized);
  return normalized;
}

let cachedAllAuditLogs: ItemAuditLog[] | null = null;

export function getAllAuditLogs(): ItemAuditLog[] {
  if (cachedAllAuditLogs) return cachedAllAuditLogs;

  const manifest = getPilotManifest();
  const logs: ItemAuditLog[] = [];
  for (const vertical of PILOT_VERTICALS) {
    const approvedSlugs = Array.isArray(manifest.items?.[vertical]) ? manifest.items[vertical] : [];
    for (const slug of [...approvedSlugs].sort()) {
      const log = getItemAuditLog(vertical, slug);
      if (log) logs.push(log);
    }
  }

  cachedAllAuditLogs = logs;
  return logs;
}

interface RawIgReport {
  generated_at?: string;
  overall_passed?: boolean;
  summary?: {
    items_total?: number;
    items_passed?: number;
    items_failed?: number;
    avg_item_ig_score?: number;
    avg_item_computed_ig_score?: number;
    vs_total?: number;
    vs_passed?: number;
    vs_failed?: number;
    avg_vs_ig_score?: number;
    avg_vs_computed_ig_score?: number;
  };
  items?: Array<{
    slug?: string;
    vertical?: string;
    passed?: boolean;
    structured_fields_count?: number;
    derived_metrics_count?: number;
    min_local_gotchas?: number;
    citations_count?: number;
    tier1_citations_count?: number;
    human_spot_checked?: boolean;
    has_verified_asin?: boolean;
    declared_ig_score?: number;
    computed_ig_score?: number;
    score_breakdown?: {
      quantitative_specs?: number;
      derived_metrics?: number;
      real_world_caveats?: number;
      citation_authority?: number;
      localized_verification_signals?: number;
    };
  }>;
}

interface RawValidationReport {
  generated_at?: string;
  overall_passed?: boolean;
  circuit_breaker?: {
    threshold_pct?: number;
    quarantined_count?: number;
    total_items?: number;
    quarantine_ratio_pct?: number;
    triggered?: boolean;
    status?: string;
  };
  counts?: {
    items?: { expected?: number; found?: number; passed?: number; failed?: number };
    audit_logs?: { expected?: number; found?: number; passed?: number; failed?: number };
    airlines?: { expected?: number; found?: number; passed?: number; failed?: number };
    vs_pairs?: { expected?: number; found?: number; passed?: number; failed?: number };
    matrices?: { expected?: number; found?: number; passed?: number; failed?: number };
  };
  by_vertical?: Record<
    string,
    {
      items?: { expected?: number; found?: number; passed?: number; failed?: number };
      vs_pairs?: { expected?: number; found?: number; passed?: number; failed?: number };
      matrices?: { expected?: number; found?: number; passed?: number; failed?: number };
    }
  >;
}

interface RawLinkHealthReport {
  generated_at?: string;
  collection?: {
    total_references?: number;
    unique_urls?: number;
  };
  summary?: {
    total_unique_urls?: number;
    ok?: number;
    redirect?: number;
    bot_challenge?: number;
    dead?: number;
    healthy_count?: number;
    dead_rate_pct?: number;
    by_source_kind?: Record<string, Partial<LinkHealthKindSummary>>;
  };
}

interface RawStage6QaReport {
  generated_at?: string;
  overall_passed?: boolean;
  stats?: {
    total_files?: number;
    max_total_files?: number;
    html_files?: number;
    localized_html_files?: number;
    internal_links_checked?: number;
    affiliate_links_checked?: number;
    jsonld_blocks_checked?: number;
    sitemap_files_validated?: number;
    sitemap_urls_checked?: number;
    social_meta_pages_checked?: number;
    og_images_validated?: number;
    search_index_entries?: number;
  };
  failures?: unknown[];
}

let cachedIgAuditMap: Record<string, IgItemAuditRecord> | null = null;

export function getIgAuditMap(): Record<string, IgItemAuditRecord> {
  if (cachedIgAuditMap) return cachedIgAuditMap;

  const raw = readJsonOptional<RawIgReport>("data/audit/ig-audit-report.json") ?? {};
  const map: Record<string, IgItemAuditRecord> = {};
  for (const entry of Array.isArray(raw.items) ? raw.items : []) {
    const slug = sanitizePublicText(entry?.slug);
    const vertical = sanitizePublicText(entry?.vertical) as PilotVertical;
    if (!slug || !PILOT_VERTICALS.includes(vertical)) continue;
    const sb = entry?.score_breakdown || {};
    map[`${vertical}:${slug}`] = {
      slug,
      vertical,
      passed: Boolean(entry?.passed),
      structured_fields_count: safeFinite(entry?.structured_fields_count),
      derived_metrics_count: safeFinite(entry?.derived_metrics_count),
      min_local_gotchas: safeFinite(entry?.min_local_gotchas),
      citations_count: safeFinite(entry?.citations_count),
      tier1_citations_count: safeFinite(entry?.tier1_citations_count),
      human_spot_checked: Boolean(entry?.human_spot_checked),
      has_verified_asin: Boolean(entry?.has_verified_asin),
      declared_ig_score: safeFinite(entry?.declared_ig_score),
      computed_ig_score: safeFinite(entry?.computed_ig_score),
      score_breakdown: {
        quantitative_specs: safeFinite(sb.quantitative_specs),
        derived_metrics: safeFinite(sb.derived_metrics),
        real_world_caveats: safeFinite(sb.real_world_caveats),
        citation_authority: safeFinite(sb.citation_authority),
        localized_verification_signals: safeFinite(sb.localized_verification_signals),
      },
    };
  }

  cachedIgAuditMap = map;
  return map;
}

function normalizeLinkKind(raw?: Partial<LinkHealthKindSummary>): LinkHealthKindSummary {
  return {
    total: safeFinite(raw?.total),
    ok: safeFinite(raw?.ok),
    redirect: safeFinite(raw?.redirect),
    bot_challenge: safeFinite(raw?.bot_challenge),
    dead: safeFinite(raw?.dead),
  };
}

let cachedPublicTelemetry: PublicAuditTelemetry | null = null;

export function getPublicAuditTelemetry(): PublicAuditTelemetry {
  if (cachedPublicTelemetry) return cachedPublicTelemetry;

  const allItems = getAllItems();
  const allLogs = getAllAuditLogs();
  const igMap = getIgAuditMap();
  const allAirlines = getAirlines();
  const allVs = getAllVsInsights();
  const allMatrices = getAllMatrices();

  const valReport = readJsonOptional<RawValidationReport>("data/audit/validation-report.json");
  const igReport = readJsonOptional<RawIgReport>("data/audit/ig-audit-report.json");
  const linkReport = readJsonOptional<RawLinkHealthReport>("data/audit/link-health-report.json");
  const stage6Report = readJsonOptional<RawStage6QaReport>("data/audit/stage6-qa-report.json");

  const logByKey = new Map<string, ItemAuditLog>();
  for (const log of allLogs) {
    logByKey.set(`${log.vertical}:${log.sku_slug}`, log);
  }

  const byVertical = {} as Record<PilotVertical, VerticalAuditTelemetry>;

  let totalTrustSum = 0;
  let totalTrustCount = 0;
  let globalMinTrust = Infinity;
  let globalMaxTrust = 0;
  let totalIgSum = 0;
  let totalComputedIgSum = 0;
  let totalComputedIgCount = 0;
  let totalCitations = 0;
  let totalTier1Citations = 0;
  let totalQuotes = 0;
  let totalTier1Quotes = 0;
  let totalChecks = 0;
  let totalContradictions = 0;
  let totalSpotChecked = 0;

  for (const v of PILOT_VERTICALS) {
    const vItems = allItems.filter((it) => it.vertical === v);
    const vLogs = allLogs.filter((l) => l.vertical === v);
    const vVal = valReport?.by_vertical?.[v];

    let vTrustSum = 0;
    let vMinTrust = Infinity;
    let vMaxTrust = 0;
    let vIgSum = 0;
    let vComputedIgSum = 0;
    let vComputedIgCount = 0;
    let vCitations = 0;
    let vTier1Citations = 0;
    let vQuotes = 0;
    let vTier1Quotes = 0;
    let vChecks = 0;
    let vContradictions = 0;
    let vSpotChecked = 0;

    for (const item of vItems) {
      const log = logByKey.get(`${v}:${item.slug}`);
      const igRec = igMap[`${v}:${item.slug}`];
      const trust = log ? log.trust_score : safeFinite(item.audit?.trust_score);
      const ig = safeFinite(item.audit?.info_gain_score);

      vTrustSum += trust;
      if (trust < vMinTrust) vMinTrust = trust;
      if (trust > vMaxTrust) vMaxTrust = trust;
      if (trust < globalMinTrust) globalMinTrust = trust;
      if (trust > globalMaxTrust) globalMaxTrust = trust;
      totalTrustSum += trust;
      totalTrustCount += 1;

      vIgSum += ig;
      totalIgSum += ig;

      if (igRec && igRec.computed_ig_score > 0) {
        vComputedIgSum += igRec.computed_ig_score;
        vComputedIgCount += 1;
        totalComputedIgSum += igRec.computed_ig_score;
        totalComputedIgCount += 1;
      }

      if (item.audit?.human_spot_checked) {
        vSpotChecked += 1;
        totalSpotChecked += 1;
      }

      const cits = Array.isArray(item.citations) ? item.citations : [];
      vCitations += cits.length;
      const t1 = cits.filter((c) => c.source_tier === 1).length;
      vTier1Citations += t1;
      totalCitations += cits.length;
      totalTier1Citations += t1;
    }

    for (const log of vLogs) {
      vQuotes += log.evidence_quotes.length;
      const t1q = log.evidence_quotes.filter((q) => q.source_tier === 1).length;
      vTier1Quotes += t1q;
      vChecks += log.adversarial_checks.length;
      vContradictions += log.contradictions.length;

      totalQuotes += log.evidence_quotes.length;
      totalTier1Quotes += t1q;
      totalChecks += log.adversarial_checks.length;
      totalContradictions += log.contradictions.length;
    }

    const skuCount = vItems.length;
    const passedCount = safeFinite(vVal?.items?.passed, vLogs.filter((l) => l.verdict === "PASS").length || skuCount);
    const failedCount = safeFinite(vVal?.items?.failed, Math.max(0, skuCount - passedCount));
    const vsCount = safeFinite(vVal?.vs_pairs?.passed, getVerticalVsInsights(v).length);
    const matCount = safeFinite(vVal?.matrices?.passed, getVerticalMatrices(v).length);

    byVertical[v] = {
      vertical: v,
      sku_count: skuCount,
      passed_count: passedCount,
      failed_count: failedCount,
      vs_pairs_count: vsCount,
      matrices_count: matCount,
      mean_trust_score: skuCount > 0 ? roundTo(vTrustSum / skuCount, 2) : 0,
      min_trust_score: Number.isFinite(vMinTrust) ? vMinTrust : 0,
      max_trust_score: vMaxTrust,
      mean_ig_score: skuCount > 0 ? roundTo(vIgSum / skuCount, 2) : 0,
      mean_computed_ig_score: vComputedIgCount > 0 ? roundTo(vComputedIgSum / vComputedIgCount, 2) : 0,
      total_citations: vCitations,
      tier1_citations: vTier1Citations,
      tier1_citation_ratio_pct: vCitations > 0 ? roundTo((vTier1Citations / vCitations) * 100, 1) : 0,
      evidence_quotes_count: vQuotes,
      tier1_evidence_quotes_count: vTier1Quotes,
      adversarial_checks_count: vChecks,
      contradictions_count: vContradictions,
      human_spot_checked_count: vSpotChecked,
    };
  }

  const skusTotal = safeFinite(valReport?.counts?.items?.found, allItems.length);
  const skusPassed = safeFinite(valReport?.counts?.items?.passed, allItems.length);
  const skusFailed = safeFinite(valReport?.counts?.items?.failed, 0);

  const cb = valReport?.circuit_breaker || {};
  const lh = linkReport?.summary || {};
  const lhKinds = lh.by_source_kind || {};
  const s6 = stage6Report?.stats || {};
  const s6FailuresCount = Array.isArray(stage6Report?.failures) ? stage6Report.failures.length : 0;

  const valPassed = valReport?.overall_passed === true;
  const igPassed = igReport?.overall_passed === true;
  const stage6Passed = stage6Report?.overall_passed === true && s6FailuresCount === 0;
  const linkHealthAudited =
    Boolean(linkReport?.generated_at) && typeof linkReport?.summary?.dead === "number";
  const linkHealthPassed = linkHealthAudited && safeFinite(lh.dead, 1) === 0;

  const generatedAt = sanitizePublicText(
    valReport?.generated_at ||
      stage6Report?.generated_at ||
      igReport?.generated_at ||
      getMonetizationConfig().updatedAt
  );

  cachedPublicTelemetry = {
    schema_version: "1.0.0",
    generated_at: generatedAt,
    overall_passed: valPassed && igPassed && stage6Passed && linkHealthPassed,
    totals: {
      skus_total: skusTotal,
      skus_passed: skusPassed,
      skus_failed: skusFailed,
      audit_logs_total: allLogs.length,
      airlines_total: safeFinite(valReport?.counts?.airlines?.passed, allAirlines.length),
      vs_pairs_total: safeFinite(valReport?.counts?.vs_pairs?.passed, allVs.length),
      matrices_total: safeFinite(valReport?.counts?.matrices?.passed, allMatrices.length),
      mean_trust_score: totalTrustCount > 0 ? roundTo(totalTrustSum / totalTrustCount, 2) : 0,
      min_trust_score: Number.isFinite(globalMinTrust) ? globalMinTrust : 0,
      max_trust_score: globalMaxTrust,
      mean_ig_score:
        safeFinite(igReport?.summary?.avg_item_ig_score) ||
        (allItems.length > 0 ? roundTo(totalIgSum / allItems.length, 2) : 0),
      mean_computed_ig_score:
        safeFinite(igReport?.summary?.avg_item_computed_ig_score) ||
        (totalComputedIgCount > 0 ? roundTo(totalComputedIgSum / totalComputedIgCount, 2) : 0),
      mean_vs_ig_score: safeFinite(igReport?.summary?.avg_vs_ig_score, 0),
      total_citations: totalCitations,
      tier1_citations: totalTier1Citations,
      tier1_citation_ratio_pct:
        totalCitations > 0 ? roundTo((totalTier1Citations / totalCitations) * 100, 1) : 0,
      total_evidence_quotes: totalQuotes,
      tier1_evidence_quotes: totalTier1Quotes,
      total_adversarial_checks: totalChecks,
      total_contradictions: totalContradictions,
      human_spot_checked_total: totalSpotChecked,
    },
    circuit_breaker: {
      status: sanitizePublicText(cb.status) || (valReport ? "GREEN" : "PENDING"),
      threshold_pct: safeFinite(cb.threshold_pct, 15),
      quarantined_count: safeFinite(cb.quarantined_count, 0),
      total_items: safeFinite(cb.total_items, skusTotal),
      quarantine_ratio_pct: safeFinite(cb.quarantine_ratio_pct, 0),
      triggered: Boolean(cb.triggered),
    },
    link_health: {
      audited_at: sanitizePublicText(linkReport?.generated_at),
      total_unique_urls: safeFinite(lh.total_unique_urls, safeFinite(linkReport?.collection?.unique_urls, 0)),
      total_references: safeFinite(linkReport?.collection?.total_references, 0),
      ok: safeFinite(lh.ok, 0),
      redirect: safeFinite(lh.redirect, 0),
      bot_challenge: safeFinite(lh.bot_challenge, 0),
      dead: safeFinite(lh.dead, 0),
      healthy_count: safeFinite(lh.healthy_count, safeFinite(lh.ok, 0) + safeFinite(lh.redirect, 0)),
      dead_rate_pct: safeFinite(lh.dead_rate_pct, 0),
      by_source_kind: {
        citation: normalizeLinkKind(lhKinds.citation),
        airline_policy: normalizeLinkKind(lhKinds.airline_policy),
        coupang_deeplink: normalizeLinkKind(lhKinds.coupang_deeplink),
      },
    },
    stage6_qa: {
      audited_at: sanitizePublicText(stage6Report?.generated_at),
      overall_passed: stage6Passed,
      total_files: safeFinite(s6.total_files, 0),
      max_total_files: safeFinite(s6.max_total_files, 20000),
      html_files: safeFinite(s6.html_files, 0),
      localized_html_files: safeFinite(s6.localized_html_files, 0),
      internal_links_checked: safeFinite(s6.internal_links_checked, 0),
      affiliate_links_checked: safeFinite(s6.affiliate_links_checked, 0),
      jsonld_blocks_checked: safeFinite(s6.jsonld_blocks_checked, 0),
      sitemap_files_validated: safeFinite(s6.sitemap_files_validated, 0),
      sitemap_urls_checked: safeFinite(s6.sitemap_urls_checked, 0),
      social_meta_pages_checked: safeFinite(s6.social_meta_pages_checked, 0),
      og_images_validated: safeFinite(s6.og_images_validated, 0),
      search_index_entries: safeFinite(s6.search_index_entries, 0),
      failures_count: s6FailuresCount,
    },
    by_vertical: byVertical,
  };

  return cachedPublicTelemetry;
}
