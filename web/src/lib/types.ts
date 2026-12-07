import type { VsInsight as BaseVsInsight } from "../../../schemas/ssot-types";

export type {
  Locale,
  ActiveLocale,
  Vertical,
  AvailabilityStatus,
  Citation,
  RegionalOffer,
  LocaleCopy,
  AuditMeta,
  BaseItem,
  PortDef,
  PortAllocation,
  WattCheckItem,
  AirlineRecord,
  PureGramItem,
  CycleGearItem,
  HomeTechItem,
  AnyItem,
  MatrixPage,
  FxRates,
} from "../../../schemas/ssot-types";

export interface VsInsight extends BaseVsInsight {
  serp_gaps_captured_ko?: string[];
}

export type PilotVertical = "wattcheck" | "puregram" | "cyclegear" | "hometech";
export type LegalSlug = "about" | "methodology" | "disclaimer" | "privacy" | "contact";
export type LegalDocSlug = Exclude<LegalSlug, "methodology">;

export interface MonetizationConfig {
  schemaVersion: string;
  siteUrl: string;
  siteName: string;
  pricingMode: "msrp_benchmark_mode";
  adsenseId: string;
  adsTxtLine: string;
  adsenseSlots?: Record<string, string>;
  coupang: {
    partnersId: string;
    defaultSubId: string;
    redirectUrl?: string;
    iframeUrl?: string;
    verticalSubIds: Record<string, string>;
  };
  amazonOneLink: Record<string, string>;
  globalAffiliates: Record<string, string>;
  analytics?: {
    ga4MeasurementId?: string;
    clarityProjectId?: string;
    cfBeaconToken?: string;
  };
  verification: {
    gsc: string;
    naver: string;
    indexNowKey?: string;
  };
  releaseGate: {
    activeLocales: ("en" | "ko")[];
    releaseWaveMax: number;
    maxPublishedPages: number;
    quarantineCircuitBreakerPct: number;
    minTrustScore: number;
    minInfoGainScore: number;
    minCitations: number;
  };
  compliance: {
    euCmpReady: boolean;
    disclosures: {
      en: string;
      ko: string;
    };
  };
  updatedAt: string;
}

export interface DerivedKpiCard {
  label: string;
  value: string;
  sublabel: string;
  tone?: "default" | "pass" | "caution" | "info" | "fail";
}

export interface VsMetricRow {
  key: string;
  label: string;
  unit: string;
  rawA: number | null;
  rawB: number | null;
  displayA: string;
  displayB: string;
  deltaText: string;
  winner: "a" | "b" | "tie" | "neutral";
  barPctA: number;
  barPctB: number;
  higherIsBetter: boolean | null;
}

export interface VsDimensionScores {
  value: number;
  portability: number;
  performance: number;
  practicality: number;
}

export interface VsDimensionDef {
  id: keyof VsDimensionScores;
  label: string;
  hint: string;
  defaultWeight: number;
}

export interface VsDiffResult {
  rows: VsMetricRow[];
  scoresA: VsDimensionScores;
  scoresB: VsDimensionScores;
  dimensions: VsDimensionDef[];
}

export interface OutboundCtaButton {
  label: string;
  storeName: string;
  url: string;
  rel: "sponsored nofollow noopener";
  target: "_blank";
  isPrimary: boolean;
  linkMode: "direct_asin" | "official_coupang" | "search_deeplink";
}

export interface MonetizationViewModel {
  locale: "en" | "ko";
  status: "IN_STOCK" | "OUT_OF_STOCK_TEMP" | "DISCONTINUED_OR_404" | "PRICE_STALE";
  statusLabel: string;
  statusTone: "pass" | "caution" | "fail";
  benchmarkPriceFormatted: string;
  benchmarkDate: string;
  benchmarkCaption: string;
  disclosureText: string;
  buttons: OutboundCtaButton[];
  isDiscontinued: boolean;
  isPriceStale: boolean;
}

export interface AuditEvidenceQuote {
  field: string;
  quote: string;
  source_url: string;
  source_tier: 1 | 2 | 3;
}

export interface ItemAuditLog {
  sku_slug: string;
  vertical: PilotVertical;
  audited_at: string;
  trust_score: number;
  evidence_quotes: AuditEvidenceQuote[];
  adversarial_checks: string[];
  contradictions: string[];
  verdict: "PASS" | "FAIL" | "QUARANTINE";
}

export interface IgScoreBreakdown {
  quantitative_specs: number;
  derived_metrics: number;
  real_world_caveats: number;
  citation_authority: number;
  localized_verification_signals: number;
}

export interface IgItemAuditRecord {
  slug: string;
  vertical: PilotVertical;
  passed: boolean;
  structured_fields_count: number;
  derived_metrics_count: number;
  min_local_gotchas: number;
  citations_count: number;
  tier1_citations_count: number;
  human_spot_checked: boolean;
  has_verified_asin: boolean;
  declared_ig_score: number;
  computed_ig_score: number;
  score_breakdown: IgScoreBreakdown;
}

export interface VerticalAuditTelemetry {
  vertical: PilotVertical;
  sku_count: number;
  passed_count: number;
  failed_count: number;
  vs_pairs_count: number;
  matrices_count: number;
  mean_trust_score: number;
  min_trust_score: number;
  max_trust_score: number;
  mean_ig_score: number;
  mean_computed_ig_score: number;
  total_citations: number;
  tier1_citations: number;
  tier1_citation_ratio_pct: number;
  evidence_quotes_count: number;
  tier1_evidence_quotes_count: number;
  adversarial_checks_count: number;
  contradictions_count: number;
  human_spot_checked_count: number;
}

export interface LinkHealthKindSummary {
  total: number;
  ok: number;
  redirect: number;
  bot_challenge: number;
  dead: number;
}

export interface PublicAuditTelemetry {
  schema_version: string;
  generated_at: string;
  overall_passed: boolean;
  totals: {
    skus_total: number;
    skus_passed: number;
    skus_failed: number;
    audit_logs_total: number;
    airlines_total: number;
    vs_pairs_total: number;
    matrices_total: number;
    mean_trust_score: number;
    min_trust_score: number;
    max_trust_score: number;
    mean_ig_score: number;
    mean_computed_ig_score: number;
    mean_vs_ig_score: number;
    total_citations: number;
    tier1_citations: number;
    tier1_citation_ratio_pct: number;
    total_evidence_quotes: number;
    tier1_evidence_quotes: number;
    total_adversarial_checks: number;
    total_contradictions: number;
    human_spot_checked_total: number;
  };
  circuit_breaker: {
    status: string;
    threshold_pct: number;
    quarantined_count: number;
    total_items: number;
    quarantine_ratio_pct: number;
    triggered: boolean;
  };
  link_health: {
    audited_at: string;
    total_unique_urls: number;
    total_references: number;
    ok: number;
    redirect: number;
    bot_challenge: number;
    dead: number;
    healthy_count: number;
    dead_rate_pct: number;
    by_source_kind: {
      citation: LinkHealthKindSummary;
      airline_policy: LinkHealthKindSummary;
      coupang_deeplink: LinkHealthKindSummary;
    };
  };
  stage6_qa: {
    audited_at: string;
    overall_passed: boolean;
    total_files: number;
    max_total_files: number;
    html_files: number;
    localized_html_files: number;
    internal_links_checked: number;
    affiliate_links_checked: number;
    jsonld_blocks_checked: number;
    sitemap_files_validated: number;
    sitemap_urls_checked: number;
    social_meta_pages_checked: number;
    og_images_validated: number;
    search_index_entries: number;
    failures_count: number;
  };
  by_vertical: Record<PilotVertical, VerticalAuditTelemetry>;
}
