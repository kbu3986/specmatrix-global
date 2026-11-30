# SpecMatrix Global

**Evidence-Anchored Multi-Locale Spec Verification Engine & High-Intent Comparison Matrix Factory**

[![Live Demo](https://img.shields.io/badge/Live_Demo-GitHub_Pages-dafa9c?style=flat-square&logo=githubpages&logoColor=0f0f0f&labelColor=161616)](https://kbu3986.github.io/specmatrix-global/)
[![Automated Tests](https://img.shields.io/badge/Tests-70%2F70_Passing-34d399?style=flat-square&labelColor=161616)](#local-development--verification)
[![Astro 5 SSG](https://img.shields.io/badge/Astro_5-Pure_HTML_SSG-ff5d01?style=flat-square&logo=astro&logoColor=white&labelColor=161616)](https://astro.build/)
[![Zod v3](https://img.shields.io/badge/Zod_v3-Strict_SSOT_Schemas-3068b7?style=flat-square&logo=zod&logoColor=white&labelColor=161616)](https://zod.dev/)
[![Zero Dead Citations](https://img.shields.io/badge/Dead_Citations-0_%2F_240_URLs-34d399?style=flat-square&labelColor=161616)](#architecture--live-telemetry-snapshot)
[![Bilingual EN/KO](https://img.shields.io/badge/Locales-EN_%C2%B7_KO-38bdf8?style=flat-square&labelColor=161616)](https://kbu3986.github.io/specmatrix-global/ko/)

SpecMatrix Global is an end-to-end deterministic data pipeline and static web engineering platform that replaces subjective, LLM-padded product reviews with **primary-source datasheet verification, adversarial physics cross-checks, and zero-latency interactive decision studios** across four hardware and nutrition verticals (**WattCheck**, **PureGram**, **CycleGear**, and **HomeTech**).

Every published SKU passes strict Zod v3 schema validation, deterministic physics/math verification, an adversarial fact-check gate (`trust_score >= 95`), SERP Information Gain auditing (`IG >= 75`), and built-HTML Stage 6 QA before shipping as a zero-hydration Astro 5 static site.

---

## Architecture & Live Telemetry Snapshot

All figures below are machine-verified by `npm run validate`, `npm run audit:ig`, `npm run health:links`, and `npm run qa:stage6`:

| Telemetry Metric | Verified Production Value | Automated Gate / SLA |
| :--- | :--- | :--- |
| **Verticals & Audited Catalog** | **4 Verticals · 72 Verified SKUs** (`25` WattCheck · `20` PureGram · `15` CycleGear · `12` HomeTech) | `72/72 PASS` · `0%` quarantine (`Circuit Breaker: GREEN`, threshold `>15%`) |
| **Adversarial Audit Quality** | **Mean Trust Score `98.26 / 100`** (min `96`, max `99`) · `0` unresolved contradictions | `trust_score >= 95` · `183` evidence quotes (`82.0%` Tier-1 OEM/regulatory) · `236` deterministic proofs |
| **Aviation & Comparison Graph** | **30 Global Airlines** · **31 Editorial 1:1 VS** · **13 Matrices & Compatibility Tables** | Avg SERP IG `93.36` (items) / `94.94` (VS) · Gate `IG >= 75` |
| **Interactive Decision Layer** | **6 Interactive Browser Studios** + **72-SKU Live Audit Telemetry Hub** (`/methodology/#inspector`) | `0ms` deterministic client math · Zero external chart libraries |
| **Pure-HTML Static Footprint** | **258 Pure-HTML Pages** (`357` total static files in `web/dist`, `<400` files) | Strict `<20,000` static asset ceiling (GitHub Pages & Cloudflare Pages ready) |
| **Static HTML & SEO Verification** | **11,962 Internal Links** · `660` JSON-LD blocks · `9` split sitemaps · `153` search entries | Stage 6 built-HTML QA: `0` broken links, `0` leak tokens, `100%` affiliate compliance |
| **External Citation Integrity** | **0 Dead Citations** across **240 Audited Unique URLs** (`dead_rate_pct: 0%`) | Weekly GitHub Actions Tier-3 link health audit (`<=5%` SLA) + Daily FX refresh |

---

## Korean Quick Overview (한국어 핵심 요약)

> **SpecMatrix Global**은 공식 제조사 스펙시트·영양성분표·항공사 규정 PDF·국가별 전기요금 등 1차 출처만 교차 검증하여 **4대 버티컬(WattCheck · PureGram · CycleGear · HomeTech)**의 실데이터 비교 매트릭스와 무지연 브라우저 계산기 스튜디오를 자동 빌드하는 **Astro 5 순수 HTML SSG + Node.js ESM 검증 파이프라인**입니다.

| 영역 | 핵심 구현 및 검증 지표 |
| :--- | :--- |
| **데이터 무결성 파이프라인** | Zod v3 엄격 스키마 + 물리/영양/전기요금 결정론적 검산 + 적대적 팩트체크(평균 신뢰도 `98.26/100`, 모순 `0건`) + 격리율 `15%` 서킷브레이커(`GREEN`) |
| **콘텐츠·SEO 규모** | **4대 버티컬 · 72종 검증 SKU · 30개 글로벌 항공사 DB · 31쌍 에디토리얼 VS · 13종 매트릭스 · 258개 순수 HTML 페이지**(총 `357`파일) |
| **인터랙티브 스튜디오 (6종+)** | ① 1:1 자유 비교 워크벤치(4축 레이더 SVG) ② 여행 전력 키트 최적화기 ③ 마라톤 보급 믹스 플래너 ④ HomeTech 3년 TCO 손익분기 곡선 & UPS 스튜디오 ⑤ 로드 타이어 공기압 & 후크리스 `5.0 bar` 안전 게이지 ⑥ 30개 항공사 Wh 판독기 + **72종 실시간 감사 대시보드(`/methodology/#inspector`)** |
| **프런트엔드·CI 품질 게이트** | `pipeline/derived-metrics.mjs` ↔ `web/src/lib/derived.ts` 72종 전수 수식 정합성 테스트(`npm run test:web`), 전역 `⌘K` 커맨드 팔레트, 필터링 테이블 CSV 내보내기, GitHub Actions 루트+서브패스 이중 빌드 및 Stage 6 HTML QA 자동화 |
| **안전선·컴플라이언스** | `msrp_benchmark_mode` 분리 표기, 제휴 링크 `rel="sponsored nofollow noopener"` 강제, **iHerb 링크 영구 금지**, 공개 빌드 내 운영 도구(`ops/launchpad`)·PII `0바이트` 격리 |

---

## Visual Showcase

| Landing & Multi-Vertical Entry | 1:1 Live Compare Studio & 4-Axis Radar | Live Verification & 72-SKU Audit Telemetry |
| :---: | :---: | :---: |
| ![SpecMatrix Global Landing Showcase](docs/assets/preview-landing.png) | ![SpecMatrix Any-vs-Any Compare Studio & 4-Axis Priority Radar](docs/assets/preview-compare-studio.png) | ![SpecMatrix Live Pipeline Telemetry & 72-SKU Audit Inspector](docs/assets/preview-telemetry.png) |
| Zero-Tailwind static entry (`LandingLayout`) with unified `⌘K` search & bilingual EN/KO routing | Real-time 4-dimension priority weighting, dynamic SVG radar polygon & Markdown table export | Public pipeline KPIs, vertical quality SVG distribution & interactive 72-SKU primary-source audit inspector |

---

## Interactive Engineering Studios & Data Visualizations

Every studio runs 100% deterministically in the browser with **zero backend API latency** and **zero third-party charting dependencies** (pure inline responsive SVG):

1. **HomeTech 3-Year TCO Payback & Multi-Device UPS Runtime Studio** (`/[locale]/tools/hometech-tco-studio/`)
   - **Live Cumulative TCO & Break-Even Crossover SVG Line Chart** plotting Year 0 upfront hardware MSRP through 1–5 year horizons for Model A (`#38bdf8`) vs Model B (`#34d399`) with an automatic `#dafa9c` break-even intersection marker (`X.X mo`) whenever payback occurs inside the selected horizon.
   - Multi-region tariff engine (US `$0.17/kWh`, KEPCO Progressive Tiers 1–3, Germany `€0.38/kWh`, Japan `¥31/kWh`, plus custom slider) and multi-device NAS/MiniPC UPS sizing with 120V/220V grid-lock and Active-PFC waveform safety guards.
2. **Any-vs-Any 1:1 Live Compare Workbench & Editorial VS Simulator** (`/[locale]/compare/` & `/[locale]/[vertical]/vs/[slug]/`)
   - **Live 4-Axis Priority Radar SVG Chart** comparing Model A vs Model B across *Value*, *Portability*, *Performance*, and *Practicality*, dynamically emphasizing axis rings as users drag priority sliders.
   - Hash-state URL sharing (`#vertical:slugA:slugB:w=...`), automatic detection of curated editorial VS guides, and 1-click Markdown comparison table export.
3. **Road Tire Pressure & Hookless 5.0 Bar Safety Guard** (`/[locale]/tools/tire-pressure-guard/`)
   - **Live ISO/ETRTO Pressure Safety Gauge SVG** (`3.0 bar` to `7.5 bar` scale) visualizing Safe, Caution, and Red Danger zones above the mandatory **`5.0 bar (72.5 psi)`** hookless ceiling with live Front, Rear, and User Pump Gauge markers.
4. **Travel Power Kit & 30-Airline Optimizer** (`/[locale]/tools/travel-power-kit/`) & **30-Airline Lithium Wh Rule Checker** (`/[locale]/wattcheck/matrix/airlines-30/`)
   - Multi-device simultaneous wattage demand simulation against verified official USB-PD multi-port allocation matrices and 30 carrier carry-on policies (MOLIT 2025–2026 pouch/bin rules, IATA 100/160 Wh tiers, China CAAC CCC mandate).
5. **Endurance Race Fueling Mix Planner** (`/[locale]/tools/fueling-planner/`)
   - Calculates exact g/hr carbohydrate delivery, 1:0.8 glucose-to-fructose dual-source gut tolerance, sodium/hr, caffeine safety thresholds (`>300/400 mg`), pocket weight, and KRW/USD race cost directly from verified Nutrition Facts panels.
6. **Live Verification & Pipeline Telemetry Hub** (`/[locale]/methodology/#inspector`)
   - Exposes every SKU's `AuditEvidenceCard` (Tier-1 datasheet quotes + deterministic physics/math proofs), an inline SVG **Vertical Quality Distribution Chart**, an interactive **72-SKU Live Audit Log Inspector**, and a 1-click sanitized `telemetry-summary.json` download.
7. **Cross-Site Power-User UX**
   - **Unified `⌘K` / `/` Command Palette** with self-contained CSS running seamlessly across both `LandingLayout` (zero Tailwind) and `BaseLayout` (Tailwind v4), indexing all 72 SKUs, 31 VS pairs, 30 airlines, matrices, studios, and the Telemetry Hub.
   - **Filtered Matrix CSV Export** (`MatrixTable.astro`) producing RFC-4180 escaped UTF-8 CSV with BOM (`\uFEFF`) for clean Excel Korean rendering of currently filtered and sorted rows.

---

## Key Engineering Decisions & Trade-offs

| Architectural Decision | Alternative Considered | Why SpecMatrix Chose This Trade-off |
| :--- | :--- | :--- |
| **Astro 5 Pure-HTML SSG (`357` files)** | Next.js App Router / RSC or SPA hydration | Static edge hosts enforce strict file limits (e.g., Cloudflare Pages `20,000`-file cap). Emitting 1 self-contained HTML file per route with zero framework hydration runtime delivers sub-100ms TTFB, 0 JS bundle overhead for crawlers, and predictable scaling from 258 pages to thousands of routes. |
| **Adversarial Fact-Check (`trust_score >= 95`) + `15%` Circuit Breaker** | Direct LLM copy generation or manual spreadsheets | LLMs hallucinate battery Wh, salt-vs-sodium units, and hookless limits. Every SKU requires primary-source quotes, deterministic physics invariants (`mAh × V / 1000`, Atwater `4/4/9 kcal`, multi-port wattage sum), and a global pipeline circuit breaker that halts builds if quarantine exceeds `15%`. |
| **Deterministic Zero-Hydration Client Math + Cross-Layer Unit Tests** | Server-side calculation endpoints or heavy chart libraries (Chart.js / Recharts) | All physics, TCO, and SVG rendering execute locally in `0ms` with zero external chart dependencies. `pipeline/tests/web-derived.test.mjs` transpiles and runs `web/src/lib/derived.ts` directly against `pipeline/derived-metrics.mjs` across all 72 SKUs to guarantee zero formula drift. |
| **MSRP Benchmark Mode (`msrp_benchmark_mode`) & Hard Compliance Gates** | Scraping live checkout prices or copying unverified ASINs | Displaying stale scraped prices violates affiliate API terms. Separating verified manufacturer MSRP benchmarks from live merchant checkout links—paired with Stage 6 QA enforcement of `rel="sponsored nofollow noopener"`, disclosures, and permanent zero-iHerb checks—keeps monetization policy-safe. |
| **Hash-State Studio Shareability (`#vertical:slugA:slugB:w=...`)** | Dynamic query-string SSR pages (`?a=...&b=...`) | Combinatorial comparison pairs (`661+` matchups) explode crawl budgets if indexed as separate URLs. Encoding studio selections, tariffs, and slider weights in URL fragments delivers instant shareability with **zero crawl bloat** and clean canonical SEO. |

---

## 4-Vertical Domain Matrix

| Vertical | Verified SKUs | Core Engineering & Derived Math Axes | Regional Transcreation (EN / KO) |
| :--- | :---: | :--- | :--- |
| **WattCheck** | `25` (+ `30` Airlines) | Efficiency-adjusted usable Wh, `W/100g` & `Wh/100g` density, multi-port PD drop matrices, IATA/MOLIT/CAAC CCC flight rules | UL/CE/KC/PSE/CCC certs, 100–240V plug travel fit, KRW/USD per `10 Wh` & `10 W` |
| **PureGram** | `20` | Nutrition-label pure active mass, filler tax %, `90 g/hr` race fueling cost, 1:0.8 dual-carb ratio, sodium & caffeine telemetry | Factual YMYL-safe nutrition math only, Informed Sport / Creapure badges, **zero iHerb links** |
| **CycleGear** | `15` | Ecosystem compatibility breadth (`0–100`), `cost/100g`, drivetrain/BB/head-unit compatibility graph, **ETRTO hookless `5.0 bar / 72.5 psi` guard** | Metric (`bar`/`mm`/`g`) & Imperial (`psi`) parity, non-paywalled OEM specs only |
| **HomeTech** | `12` | Duty-cycle weighted avg draw (`W`), annual `kWh`, multi-tariff 3-year TCO & break-even payback, multi-device UPS runtime & power factor | KEPCO T1–T3 (`214 KRW/kWh`), US (`$0.17`), DE (`€0.38`), JP (`¥31`), 120V/220V grid-lock checks |

---

## System Pipeline Architecture

```mermaid
flowchart TD
    S0["Stage 0: Primary-Source Datasheet & Regulatory Collection"] --> S1["Stage 1-2: Zod v3 Schema + Deterministic Physics + Adversarial Audit (Trust >= 95)"]
    S1 --> CB{"Quarantine <= 15% Circuit Breaker"}
    CB -- "RED (>15%)" --> HALT["Fail Build & Quarantine Slugs"]
    CB -- "GREEN (0%)" --> S3["Stage 3: SERP Information Gain Audit (IG >= 75)"]
    S3 --> S4["Stage 4-5: Cross-Layer Derived Metrics + EN/KO Transcreation (Golden JSON DB)"]
    S4 --> S5["Astro 5 Pure-HTML SSG Build + Inline SVG Studios + Search Index + Split Sitemaps"]
    S5 --> S6["Stage 6 Built-HTML QA Gate (Links, JSON-LD, Affiliate Compliance, Zero PII/Launchpad)"]
    S6 --> CI["GitHub Actions Dual Build (Root + /specmatrix-global Subpath) & GitHub Pages Deploy"]
    CI --> OPS["Automated Daily FX Refresh (±15% Guardrail) & Weekly Tier-3 Link Health Audit"]
    OPS -. "Catalog & Spec Updates" .-> S0
```

---

## Repository Layout

```text
specmatrix-global/
├── config/                          # Monetization v2 policy (msrp_benchmark_mode) & verified affiliate link registries
├── schemas/                         # Zod v3 SSOT schemas & legacy slug blocklist
├── data/
│   ├── wattcheck/                   # 25 SKUs, 30 global airline policies, 10 VS, 4 matrices
│   ├── puregram/                    # 20 SKUs, 8 VS, 3 matrices
│   ├── cyclegear/                   # 15 SKUs, 7 VS, 3 matrices
│   ├── hometech/                    # 12 SKUs, 6 VS, 3 matrices
│   ├── audit/                       # 72 per-SKU adversarial audit logs + machine-generated pipeline reports
│   └── snapshots/fx-rates.json      # Daily FX rates snapshot (USD/KRW/JPY/EUR/GBP)
├── pipeline/
│   ├── validate-all.mjs             # Stage 2 schema, physics, cross-audit & circuit-breaker runner
│   ├── derived-metrics.mjs          # Deterministic Stage 4 derived-metric & VS diff engine
│   ├── serp-ig-audit.mjs            # Stage 3 SERP Information Gain auditor
│   ├── stage6-html-qa.mjs           # Stage 6 built-HTML link, SEO, JSON-LD, OG & compliance verifier
│   ├── update-fx.mjs                # Daily FX fetcher with ±15% anomaly guardrail
│   ├── check-links-health.mjs       # Tier-3 outbound citation & policy URL health monitor
│   └── tests/
│       ├── pipeline.test.mjs        # Pipeline unit & Stage 6 QA test suite (55 tests)
│       └── web-derived.test.mjs     # Cross-layer TS/ESM math parity, 72-SKU audit & zero-PII hygiene suite (15 tests)
├── web/                             # Astro 5 Pure-HTML SSG + Tailwind CSS v4 + 6 Interactive Studios + Telemetry Hub
├── ops/
│   ├── github-workflows/            # Ready-to-enable GitHub Actions CI quality gate & daily FX/link health templates
│   ├── deploy-gh-pages.ps1          # Automated subpath build + Stage 6 QA + gh-pages deploy & live HTTP 200/404 verifier
│   └── launchpad/                   # Strictly local-only operational tooling (never bundled into web/dist)
└── docs/                            # Master architecture, pipeline spec, vertical blueprints, audits (01–05) & preview assets
```

---

## Local Development & Verification

**Requirements:** Node.js `22+` (ESM) and `npm`.

```bash
# 1. Install root pipeline & Astro web dependencies
npm ci
npm --prefix web ci

# 2. Run the full end-to-end quality gate (Validate + Pipeline Tests + Web Math/Hygiene Tests + Build + Stage 6 QA)
npm run build:all

# 3. Start local Astro dev server
npm run web:dev
```

### Individual Pipeline & QA Commands

```bash
npm run validate         # Stage 2 Golden JSON Zod schema + physics invariants + 15% circuit breaker
npm run test:pipeline    # Pipeline & Stage 6 QA unit tests (node:test)
npm run test:web         # Cross-layer derived.ts parity, 72-SKU audit log & zero-PII hygiene tests
npm run audit:ig         # Stage 3 SERP Information Gain audit (IG >= 75 gate)
npm --prefix web run check # Astro & TypeScript static typecheck
npm run web:build        # OG generation -> Astro 5 SSG build -> search-index.json -> 9 split sitemaps
npm run qa:stage6        # Stage 6 static HTML link, JSON-LD, social meta & compliance gate
npm run fx:update        # Refresh daily FX snapshot with ±15% anomaly guardrail
npm run health:links     # Audit 240+ external citation & airline policy URLs (0-404 check)
npm run deploy:gh-pages  # Build subpath production bundle & deploy to GitHub Pages
```

### Subpath Production Build Verification (GitHub Pages Mirror)

```bash
# Linux / macOS
PUBLIC_SITE_URL="https://kbu3986.github.io/specmatrix-global" \
PUBLIC_BASE_PATH="/specmatrix-global" \
npm run web:build && npm run qa:stage6

# Windows PowerShell
$env:PUBLIC_SITE_URL="https://kbu3986.github.io/specmatrix-global"
$env:PUBLIC_BASE_PATH="/specmatrix-global"
npm run web:build; npm run qa:stage6
```

---

## Architecture & Compliance Docs

- [AGENTS.md](./AGENTS.md) — Single Source of Truth (SSOT) engineering & safety standards
- [docs/01-MASTER-PLAN.md](./docs/01-MASTER-PLAN.md) — Master architecture & scaling strategy
- [docs/02-TOKEN-BURN-PIPELINE.md](./docs/02-TOKEN-BURN-PIPELINE.md) — SSOT schemas, physics guards & adversarial verification pipeline
- [docs/03-VERTICAL-ROADMAP.md](./docs/03-VERTICAL-ROADMAP.md) — Domain specifications & expansion roadmap across all 4 verticals
- [docs/04-MONETIZATION-AND-OPS.md](./docs/04-MONETIZATION-AND-OPS.md) — Regional monetization, MSRP benchmark policy & ops automation
- [docs/05-RISK-AND-KPI-AUDIT.md](./docs/05-RISK-AND-KPI-AUDIT.md) — Risk mitigation, YMYL safety boundaries & KPI gates
