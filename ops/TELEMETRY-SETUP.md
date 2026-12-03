# SpecMatrix Global — Headless GA4 & GSC Telemetry Setup Guide

이 문서는 브라우저 로그인 없이 Node.js 22+ 표준 라이브러리만으로 Google Analytics 4(GA4)와 Google Search Console(GSC) 실측 데이터를 조회하고 `docs/05-RISK-AND-KPI-AUDIT.md` KPI 게이트(GO / WAIT / FREEZE)를 자동 판정하는 헤드리스 리포터(`ops/telemetry-report.mjs`) 설정 절차를 안내합니다.

- **외부 의존성 0개** – Node.js 22+ 내장 `node:crypto`(RS256 JWT)와 `fetch`만 사용합니다.
- **최소 권한 원칙** – 조회 리포트 및 `--audit` 모드는 읽기 전용 스코프(`analytics.readonly`, `webmasters.readonly`)만 요청하며, 구성 동기화(`--apply`) 실행 시에만 편집 스코프(`analytics.edit`, `webmasters`)를 요청합니다.
- **공개 저장소 안전선** – 서비스 계정 키 파일과 `.env.telemetry.local`은 `.gitignore`로 차단되며 공개 저장소에 절대 커밋하지 않습니다.

---

## 1. GCP 서비스 계정 발급 및 API 활성화 (1회 설정)

1. Google Cloud Console에서 프로젝트를 생성하거나 기존 프로젝트를 선택합니다.
2. **API 및 서비스 → 라이브러리**에서 아래 API를 활성화합니다.
   - **Google Analytics Data API** (리포트 조회)
   - **Google Search Console API** (검색·사이트맵 조회 및 동기화)
   - **Google Analytics Admin API** (`telemetry:audit` / `telemetry:sync-admin` 사용 시 필수)
3. **IAM 및 관리자 → 서비스 계정**에서 새 서비스 계정을 생성합니다(예: `telemetry-reader@your-gcp-project.iam.gserviceaccount.com`). 별도 GCP 프로젝트 IAM 역할은 필요하지 않습니다.
4. 생성한 서비스 계정의 **키(Keys) → 키 추가 → 새 키 만들기(JSON)**로 키 파일을 내려받고 저장소 외부의 안전한 경로에 보관합니다.
   - 권장 경로 예시: `~/secrets/gcp-telemetry-sa.json`
   - macOS/Linux 권한 제한 예시: `chmod 600 ~/secrets/gcp-telemetry-sa.json`

---

## 2. GA4 및 GSC 읽기 전용 권한 부여

| 플랫폼 | 설정 위치 | 부여 권한 및 확인 값 |
| :--- | :--- | :--- |
| **GA4** | 관리(Admin) → 속성 액세스 관리(Property Access Management) | 서비스 계정 이메일에 **뷰어(Viewer)** 역할 부여. **관리 → 속성 세부정보**에서 **숫자 속성 ID**(예: `123456789`) 확인(`G-XXXXXXXX` 측정 ID 아님). |
| **GSC** | 설정(Settings) → 사용자 및 권한(Users and permissions) | 서비스 계정 이메일을 **제한된 사용자(Restricted)** 또는 **전체 사용자(Full)**로 추가. 루트 속성(`https://kbu3986.github.io/`) 사용 시 `SPECMATRIX_GSC_PATH_PREFIX=/specmatrix-global/`로 하위 경로를 분리 조회할 수 있습니다(또는 개별 속성 / `sc-domain:specmatrix.io` 사용). |

---

## 3. 로컬 환경변수 구성 (`.env.telemetry.local`)

저장소 루트에 `.env.telemetry.local`(또는 `ops/.env.telemetry.local`) 파일을 생성합니다. 이 파일은 `.gitignore`에 의해 Git 추적에서 자동 제외됩니다.

```env
# 서비스 계정 JSON 키 경로 (저장소 외부 권장)
SPECMATRIX_GCP_SA_KEY_PATH=~/secrets/gcp-telemetry-sa.json

# GA4 숫자 속성 ID (G-XXXXXXXX 측정 ID가 아님)
SPECMATRIX_GA4_PROPERTY_ID=123456789

# GSC 인증 속성 URL (루트 속성 + 경로 필터 또는 개별 하위 속성 / sc-domain:<도메인>)
SPECMATRIX_GSC_SITE_URL=https://kbu3986.github.io/
SPECMATRIX_GSC_PATH_PREFIX=/specmatrix-global/

# 선택 항목 (기본값: GA4 7일, 사이트맵 기대 URL 257개, 파일럿 경과일 10일)
SPECMATRIX_TELEMETRY_DAYS=7
SPECMATRIX_SITEMAP_EXPECTED_URLS=257
SPECMATRIX_PILOT_DAYS_ELAPSED=10

# 선택 항목 (--all 포트폴리오 통합 모드용 Pin2Pin Global 설정)
# PIN2PIN_GSC_SITE_URL=https://kbu3986.github.io/pin2pin-global/
# PIN2PIN_GA4_PROPERTY_ID=987654321
```

- 프로세스 환경변수(`SPECMATRIX_GCP_SA_KEY_PATH`, `GOOGLE_APPLICATION_CREDENTIALS`, `SPECMATRIX_GA4_PROPERTY_ID`, `SPECMATRIX_GSC_SITE_URL`, `SPECMATRIX_GSC_PATH_PREFIX`, `PIN2PIN_GSC_SITE_URL`, `PIN2PIN_GA4_PROPERTY_ID`)가 설정되어 있으면 `.env.telemetry.local`보다 우선 적용됩니다.
- `SPECMATRIX_GSC_PATH_PREFIX`를 지정하면 모든 GSC `searchAnalytics/query` 요청에 `page contains <prefix>` 필터가 적용되고 사이트맵 목록도 해당 경로가 포함된 항목만 집계됩니다.

---

## 4. 실행 및 점검 명령어

```bash
# 1. 환경변수·키 JSON 유효성 사전 점검 (비밀키·토큰 출력 없음)
npm run report:telemetry:doctor

# 2. 기본 리포트 출력 (GA4 7일 + GSC 28일 + KPI 게이트 판정)
npm run report:telemetry

# 3. 멀티 프로젝트 포트폴리오 통합 리포트 (SpecMatrix Global + Pin2Pin Global)
npm run report:telemetry -- --all --days 28

# 4. 옵션 지정 실행 (경로 필터 지정, GA4 생략, URL 색인 검사, JSON 저장)
node ops/telemetry-report.mjs --days 28 --path-prefix /specmatrix-global/
node ops/telemetry-report.mjs --property none --days 28
node ops/telemetry-report.mjs --days 14 --inspect https://kbu3986.github.io/specmatrix-global/en/
node ops/telemetry-report.mjs --all --json --out data/audit/telemetry-report-latest.json

# 5. 헤드리스 텔레메트리 단위 테스트 실행
npm run test:telemetry

# 6. GA4 Admin & GSC 사이트맵 구성 드리프트 감사 (읽기 전용) 및 멱등 동기화
npm run telemetry:audit
npm run telemetry:audit -- --strict --json
npm run telemetry:sync-admin -- --dry-run
npm run telemetry:sync-admin
npm run test:telemetry:admin
```

### GA4 Admin & GSC 사이트맵 선언형 감사·동기화 (`ops/telemetry-admin.mjs`)

`ops/telemetry-admin.mjs`는 **SpecMatrix Global**과 **Pin2Pin Global**의 GA4 데이터 보관 기간(`FOURTEEN_MONTHS`), 주요 이벤트(Key Events), 이벤트 범위 맞춤 측정기준(Custom Dimensions), GSC 사이트맵 등록 상태를 기준 상태와 비교하여 드리프트를 점검하고 누락 항목만 멱등하게 보정합니다.

| 명령어 / 옵션 | 설명 | 필요 권한 |
| :--- | :--- | :--- |
| `npm run telemetry:audit` | 기본 읽기 전용 감사(`--audit`). 드리프트 요약 표 출력(드리프트 미발생 시 exit 0) | GA4 뷰어 + GSC 제한/전체 |
| `npm run telemetry:audit -- --strict` | 드리프트 또는 API 오류 발견 시 비정상 종료(exit 1, CI/운영 게이트용) | GA4 뷰어 + GSC 제한/전체 |
| `npm run telemetry:sync-admin` | 누락·불일치 항목만 멱등 반영(`--apply`: retention `PATCH`, keyEvents/customDimensions `POST`, sitemaps `PUT`) | GA4 편집자(Editor) + GSC 전체(Full) |
| `--json` / `--project <all\|specmatrix\|pin2pin>` / `--dry-run` | JSON 출력, 단일 프로젝트 필터링, 쓰기 없는 실행 계획 미리보기 | 모드별 동일 |

- **기준 선언 상태** – SpecMatrix Global(보관 `FOURTEEN_MONTHS` · 주요 이벤트 3종 · 맞춤 측정기준 5종 · GSC 루트 `https://kbu3986.github.io/` 하위 사이트맵 10종) 및 Pin2Pin Global(보관 `FOURTEEN_MONTHS` · 주요 이벤트 5종 · 맞춤 측정기준 5종 · GSC `https://kbu3986.github.io/pin2pin-global/sitemap.xml` 1종). 기존 기본 이벤트(`purchase`)나 타 프로젝트 사이트맵은 삭제하지 않습니다.

| CLI 옵션 | 설명 |
| :--- | :--- |
| `--all` | `SpecMatrix Global` + `Pin2Pin Global` 통합 포트폴리오 비교표 및 프로젝트별 상세 리포트 출력 (`PIN2PIN_GA4_PROPERTY_ID` 미설정 시 오류 없이 GA4 생략) |
| `--doctor` | 환경변수·키 파일 존재 여부 및 JSON 구조 점검(비밀 정보 미출력) |
| `--days <n>` | 조회 기간(일) 지정 (기본값: GA4 7일, GSC 28일) |
| `--pilot-days <n>` | 21일 파일럿 게이트 판정용 경과 일수 지정 (기본값: 10일) |
| `--property <id>` | GA4 숫자 속성 ID 임시 덮어쓰기 (`""` 또는 `none` 전달 시 GA4 수집 생략) |
| `--site <url>` | GSC 속성 URL 임시 덮어쓰기 |
| `--path-prefix <prefix>` | GSC 하위 경로 필터 임시 덮어쓰기(예: `/specmatrix-global/`; `""` 또는 `none` 전달 시 필터 해제) |
| `--inspect <url>` | GSC URL Inspection API로 특정 페이지 색인 상태 추가 조회 |
| `--json` | 마크다운 대신 구조화 JSON 출력 |
| `--out <path>` | 리포트를 지정 경로 파일로 저장 (`data/audit/telemetry-report*.json`은 `.gitignore` 차단) |

---

## 5. KPI 게이트 판정 기준 (`docs/05-RISK-AND-KPI-AUDIT.md`)

- **GO** – GSC 사이트맵 색인율 **80% 이상** 달성(Scale 1 확장 승인).
- **WAIT** – 파일럿 **21일 미만** 관찰 구간 또는 21일차 색인율 **50–79%** 주의 구간(보강 루프 후 재평가).
- **FREEZE** – 파일럿 **21일 이상 경과** 및 색인율 **50% 미만**(`RELEASE_WAVE_MAX` 동결 및 미색인 URL 감사·정비).
- **6개월차 최종 기준 참고** – Go(월 PV 10만+ · 색인율 70%+ · 월 매출 $1,500+) / Kill(월 PV 2만 미만 · 색인율 45% 미만 · 월 매출 $250 미만).

---

## 6. 보안 및 오류 대응

- **HTTP 403 (Permission Denied)** – GCP에서 `Google Analytics Data API` / `Google Search Console API` 활성화 여부와 GA4 뷰어·GSC 사용자 등록 상태를 확인합니다.
- **HTTP 404 (Not Found)** – GA4는 `G-...`가 아닌 **숫자 속성 ID**인지, GSC는 속성 URL 끝 슬래시(`/`) 또는 `sc-domain:` 형식이 일치하는지 확인합니다.
- **커밋 방지 규칙** – `.gitignore`가 `.env.telemetry.local`, `ops/.env.telemetry.local`, `*-sa-key*.json`, `gcp-telemetry-sa*.json`, `data/audit/telemetry-report*.json`을 자동 차단합니다. 키 파일이 노출된 경우 GCP 콘솔에서 즉시 폐기(Revoke)하고 재발급합니다.
