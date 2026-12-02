import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const DEFAULT_GSC_SITE_URL = "https://kbu3986.github.io/specmatrix-global/";
export const DEFAULT_GSC_PATH_PREFIX = "";
export const DEFAULT_PIN2PIN_GSC_SITE_URL = "https://kbu3986.github.io/pin2pin-global/";
export const DEFAULT_TELEMETRY_DAYS = 7;
export const DEFAULT_GSC_DAYS = 28;
export const DEFAULT_SITEMAP_EXPECTED_URLS = 257;
export const DEFAULT_PILOT_DAYS_ELAPSED = 10;

export const OAUTH_TOKEN_URL = "https://oauth2.googleapis.com/token";
export const GA4_READONLY_SCOPE = "https://www.googleapis.com/auth/analytics.readonly";
export const GSC_READONLY_SCOPE = "https://www.googleapis.com/auth/webmasters.readonly";

const PRIVATE_KEY_BLOCK_RE =
  /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g;
const JWT_TOKEN_RE = /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g;
const GOOGLE_ACCESS_TOKEN_RE = /\bya29\.[A-Za-z0-9._-]{10,}\b/g;
const BEARER_TOKEN_RE = /\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi;

function round1(value) {
  return Math.round((value + Number.EPSILON) * 10) / 10;
}

function toFiniteNumber(value, fallback = 0) {
  const num = Number(value);
  return Number.isFinite(num) ? num : fallback;
}

function toPositiveInt(value, fallback) {
  if (value === undefined || value === null || String(value).trim() === "") return fallback;
  const parsed = Number.parseInt(String(value).trim(), 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function toNonNegativeInt(value, fallback) {
  if (value === undefined || value === null || String(value).trim() === "") return fallback;
  const parsed = Number.parseInt(String(value).trim(), 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}

function expandHomePath(filePath) {
  if (!filePath || typeof filePath !== "string") return "";
  const trimmed = filePath.trim();
  if (trimmed === "~") return os.homedir();
  if (trimmed.startsWith("~/") || trimmed.startsWith("~\\")) {
    return path.join(os.homedir(), trimmed.slice(2));
  }
  return trimmed;
}

function sanitizeSecretText(rawText, secrets = []) {
  let out = String(rawText ?? "");
  out = out.replace(PRIVATE_KEY_BLOCK_RE, "[REDACTED_PRIVATE_KEY]");
  out = out.replace(JWT_TOKEN_RE, "[REDACTED_JWT]");
  out = out.replace(GOOGLE_ACCESS_TOKEN_RE, "[REDACTED_TOKEN]");
  out = out.replace(BEARER_TOKEN_RE, "Bearer [REDACTED_TOKEN]");

  for (const secret of secrets) {
    if (typeof secret !== "string" || secret.length < 8) continue;
    if (out.includes(secret)) {
      out = out.split(secret).join("[REDACTED]");
    }
    const normalized = secret.replace(/\\n/g, "\n");
    if (normalized !== secret && out.includes(normalized)) {
      out = out.split(normalized).join("[REDACTED]");
    }
    // Also scrub individual PEM body lines so partial key snippets never leak.
    for (const line of normalized.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (trimmed.length >= 16 && out.includes(trimmed)) {
        out = out.split(trimmed).join("[REDACTED]");
      }
    }
  }

  return out.replace(/\s+/g, " ").trim();
}

async function readResponsePayload(res) {
  if (typeof res.text === "function") {
    const raw = await res.text();
    if (!raw) return { data: null, raw: "" };
    try {
      return { data: JSON.parse(raw), raw };
    } catch {
      return { data: null, raw };
    }
  }
  if (typeof res.json === "function") {
    try {
      const data = await res.json();
      return { data, raw: JSON.stringify(data) };
    } catch {
      return { data: null, raw: "" };
    }
  }
  return { data: null, raw: "" };
}

function extractApiErrorDetail(payload, secrets = []) {
  const data = payload?.data;
  const candidate =
    data?.error_description ||
    data?.error?.message ||
    (typeof data?.error === "string" ? data.error : "") ||
    payload?.raw ||
    "Unknown API error";
  return sanitizeSecretText(String(candidate).slice(0, 300), secrets) || "Unknown API error";
}

function formatUtcDate(date) {
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const day = String(date.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function buildUtcDateRange(days, now = new Date()) {
  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const start = new Date(end.getTime() - days * 24 * 60 * 60 * 1000);
  return {
    startDate: formatUtcDate(start),
    endDate: formatUtcDate(end),
  };
}

function parseQuotedValue(raw, quoteChar) {
  let result = "";
  let i = 1;
  while (i < raw.length) {
    const ch = raw[i];
    if (quoteChar === '"' && ch === "\\" && i + 1 < raw.length) {
      const next = raw[i + 1];
      if (next === "n") result += "\n";
      else if (next === "r") result += "\r";
      else if (next === "t") result += "\t";
      else if (next === '"') result += '"';
      else if (next === "\\") result += "\\";
      else result += next;
      i += 2;
      continue;
    }
    if (ch === quoteChar) {
      return result;
    }
    result += ch;
    i += 1;
  }
  return result;
}

/**
 * 1. Parses KEY=VALUE dotenv text, stripping comments, quotes, and CR/LF.
 */
export function parseDotEnv(text) {
  const result = {};
  if (typeof text !== "string" || text.length === 0) return result;

  const cleaned = text.replace(/^\uFEFF/, "");
  const lines = cleaned.split(/\r\n|\n|\r/);

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;

    const strippedExport = line.startsWith("export ") ? line.slice("export ".length).trim() : line;
    const eqIndex = strippedExport.indexOf("=");
    if (eqIndex <= 0) continue;

    const key = strippedExport.slice(0, eqIndex).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;

    const rawValue = strippedExport.slice(eqIndex + 1).trim();
    if (!rawValue) {
      result[key] = "";
      continue;
    }

    if (rawValue[0] === '"' || rawValue[0] === "'") {
      result[key] = parseQuotedValue(rawValue, rawValue[0]);
      continue;
    }

    // Strip inline `# comment` only when preceded by whitespace so URL fragments stay intact.
    const commentMatch = rawValue.match(/\s+#/);
    const unquoted = commentMatch ? rawValue.slice(0, commentMatch.index).trim() : rawValue.trim();
    result[key] = unquoted;
  }

  return result;
}

function getTelemetryEnvFileCandidates(cwd) {
  return [
    path.join(cwd, "ops", ".env.telemetry.local"),
    path.join(cwd, ".env.telemetry.local"),
  ];
}

function readTelemetryEnvFiles(cwd) {
  const fileEnv = {};
  for (const candidate of getTelemetryEnvFileCandidates(cwd)) {
    if (fs.existsSync(candidate)) {
      const content = fs.readFileSync(candidate, "utf8");
      Object.assign(fileEnv, parseDotEnv(content));
    }
  }
  return fileEnv;
}

function pickEnvValue(env, fileEnv, keys) {
  for (const k of keys) {
    const val = env?.[k];
    if (val !== undefined && val !== null && String(val).trim() !== "") {
      return String(val).trim();
    }
  }
  for (const k of keys) {
    const val = fileEnv[k];
    if (val !== undefined && val !== null && String(val).trim() !== "") {
      return String(val).trim();
    }
  }
  return "";
}

/**
 * 2. Loads optional gitignored .env.telemetry.local / ops/.env.telemetry.local
 *    with process/caller env vars taking strict precedence.
 */
export function loadTelemetryConfig({ cwd = process.cwd(), env = process.env } = {}) {
  const fileEnv = readTelemetryEnvFiles(cwd);
  const pick = (keys) => pickEnvValue(env, fileEnv, keys);

  const keyPath = pick(["SPECMATRIX_GCP_SA_KEY_PATH", "GOOGLE_APPLICATION_CREDENTIALS"]);
  const rawPropertyId = pick(["SPECMATRIX_GA4_PROPERTY_ID"]);
  const ga4PropertyId = rawPropertyId.replace(/^properties\//i, "");
  const gscSiteUrl = pick(["SPECMATRIX_GSC_SITE_URL"]) || DEFAULT_GSC_SITE_URL;
  const gscPathPrefix = pick(["SPECMATRIX_GSC_PATH_PREFIX"]) || DEFAULT_GSC_PATH_PREFIX;
  const days = toPositiveInt(
    pick(["SPECMATRIX_TELEMETRY_DAYS", "SPECMATRIX_GA4_DAYS"]),
    DEFAULT_TELEMETRY_DAYS
  );
  const sitemapExpectedUrls = toPositiveInt(
    pick(["SPECMATRIX_SITEMAP_EXPECTED_URLS"]),
    DEFAULT_SITEMAP_EXPECTED_URLS
  );

  return {
    keyPath,
    ga4PropertyId,
    gscSiteUrl,
    gscPathPrefix,
    days,
    sitemapExpectedUrls,
  };
}

/**
 * 3. Validates service account fields and builds an RS256-signed OAuth2 JWT assertion.
 */
export function createServiceAccountJwt(sa, scopes, nowSec = Math.floor(Date.now() / 1000)) {
  if (!sa || typeof sa !== "object") {
    throw new Error("Invalid service account payload: expected an object.");
  }

  const clientEmail = typeof sa.client_email === "string" ? sa.client_email.trim() : "";
  if (!clientEmail || !clientEmail.includes("@")) {
    throw new Error("Invalid service account payload: missing valid client_email.");
  }

  const rawPrivateKey = typeof sa.private_key === "string" ? sa.private_key : "";
  const privateKeyPem = rawPrivateKey.replace(/\\n/g, "\n").trim();
  if (!privateKeyPem || !privateKeyPem.includes("PRIVATE KEY")) {
    throw new Error("Invalid service account payload: missing valid PEM private_key.");
  }

  const scopeStr = Array.isArray(scopes)
    ? scopes
        .map((s) => String(s || "").trim())
        .filter(Boolean)
        .join(" ")
    : String(scopes || "")
        .trim()
        .replace(/\s+/g, " ");

  if (!scopeStr) {
    throw new Error("OAuth2 scopes must be a non-empty string or array of scope strings.");
  }

  if (!Number.isFinite(nowSec)) {
    throw new Error("Invalid nowSec timestamp for JWT generation.");
  }

  const iat = Math.floor(nowSec);
  const exp = iat + 3600;

  const header = { alg: "RS256", typ: "JWT" };
  const payload = {
    iss: clientEmail,
    scope: scopeStr,
    aud: OAUTH_TOKEN_URL,
    iat,
    exp,
  };

  const encodedHeader = Buffer.from(JSON.stringify(header), "utf8").toString("base64url");
  const encodedPayload = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const signingInput = `${encodedHeader}.${encodedPayload}`;

  try {
    const signer = crypto.createSign("RSA-SHA256");
    signer.update(signingInput);
    signer.end();
    const signature = signer.sign(privateKeyPem).toString("base64url");
    return `${signingInput}.${signature}`;
  } catch {
    throw new Error(
      "Failed to sign service account JWT with RSA-SHA256: verify private_key is a valid RSA PEM key."
    );
  }
}

/**
 * 4. Exchanges an RS256 Service Account JWT for a Google OAuth2 Bearer access token.
 *    Never prints or leaks private key or token material in thrown errors.
 */
export async function exchangeJwtForAccessToken(sa, scopes, fetchImpl = fetch) {
  if (typeof fetchImpl !== "function") {
    throw new Error("fetchImpl must be a function.");
  }

  const assertion = createServiceAccountJwt(sa, scopes);
  const secrets = [sa?.private_key, assertion];

  const formBody = new URLSearchParams({
    grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
    assertion,
  });

  let res;
  try {
    res = await fetchImpl(OAUTH_TOKEN_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: formBody.toString(),
    });
  } catch (err) {
    const safeMsg = sanitizeSecretText(err?.message || "Network error", secrets);
    throw new Error(`Google OAuth2 token request failed: ${safeMsg}`);
  }

  const payload = await readResponsePayload(res);
  if (!res.ok) {
    const safeDetail = extractApiErrorDetail(payload, secrets);
    const err = new Error(`Google OAuth2 token exchange failed (HTTP ${res.status}): ${safeDetail}`);
    err.status = res.status;
    throw err;
  }

  const accessToken = payload.data?.access_token;
  if (typeof accessToken !== "string" || accessToken.trim().length === 0) {
    throw new Error("Google OAuth2 token exchange succeeded but response omitted access_token.");
  }

  return accessToken.trim();
}

function buildGa4Error(status, propertyId, detail) {
  let hint = "";
  if (status === 403) {
    hint =
      " Action required: grant the service account email 'Viewer' access in GA4 Admin > Property Access Management and ensure 'Google Analytics Data API' is enabled in Google Cloud Console.";
  } else if (status === 404) {
    hint =
      " Action required: verify SPECMATRIX_GA4_PROPERTY_ID is the numeric GA4 Property ID (GA4 Admin > Property Details), not the G-XXXXXXXX measurement ID.";
  }
  const err = new Error(
    `GA4 Data API HTTP ${status} for property ${propertyId}: ${detail}.${hint}`
  );
  err.status = status;
  return err;
}

function mapGa4RowMetrics(row, metricHeaders, fallbackNames) {
  const values = Array.isArray(row?.metricValues) ? row.metricValues : [];
  const names =
    Array.isArray(metricHeaders) && metricHeaders.length > 0
      ? metricHeaders.map((h, idx) => h?.name || fallbackNames[idx])
      : fallbackNames;

  const metrics = {};
  for (let i = 0; i < fallbackNames.length; i += 1) {
    metrics[fallbackNames[i]] = 0;
  }
  for (let i = 0; i < values.length; i += 1) {
    const name = names[i];
    if (name) {
      metrics[name] = toFiniteNumber(values[i]?.value, 0);
    }
  }
  return metrics;
}

/**
 * 5. Fetches GA4 Data API v1beta summary (totals, channels, top 5 countries,
 *    top 10 pagePath, and affiliate_click event count).
 */
export async function fetchGa4Summary({ accessToken, propertyId, days = 7, fetchImpl = fetch } = {}) {
  if (typeof accessToken !== "string" || !accessToken.trim()) {
    throw new Error("fetchGa4Summary requires a non-empty accessToken.");
  }
  const cleanPropertyId = String(propertyId || "")
    .trim()
    .replace(/^properties\//i, "");
  if (!cleanPropertyId) {
    throw new Error("fetchGa4Summary requires a non-empty numeric GA4 propertyId.");
  }

  const safeDays = toPositiveInt(days, DEFAULT_TELEMETRY_DAYS);
  const dateRanges = [{ startDate: `${safeDays}daysAgo`, endDate: "today" }];
  const endpoint = `https://analyticsdata.googleapis.com/v1beta/properties/${encodeURIComponent(cleanPropertyId)}:runReport`;
  const secrets = [accessToken];

  const runReport = async (body) => {
    let res;
    try {
      res = await fetchImpl(endpoint, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
      });
    } catch (err) {
      throw new Error(
        `GA4 Data API network failure: ${sanitizeSecretText(err?.message || "Network error", secrets)}`
      );
    }

    const payload = await readResponsePayload(res);
    if (!res.ok) {
      throw buildGa4Error(res.status, cleanPropertyId, extractApiErrorDetail(payload, secrets));
    }
    return payload.data || {};
  };

  // Run totals first so 403/404 fails cleanly in a single request.
  const totalsData = await runReport({
    dateRanges,
    metrics: [
      { name: "activeUsers" },
      { name: "screenPageViews" },
      { name: "sessions" },
      { name: "eventCount" },
      { name: "keyEvents" },
    ],
  });

  const [channelsData, countriesData, pagesData, affiliateData] = await Promise.all([
    runReport({
      dateRanges,
      dimensions: [{ name: "sessionDefaultChannelGroup" }],
      metrics: [{ name: "sessions" }, { name: "activeUsers" }, { name: "screenPageViews" }],
      orderBys: [{ metric: { metricName: "sessions" }, desc: true }],
      limit: 10,
    }),
    runReport({
      dateRanges,
      dimensions: [{ name: "country" }],
      metrics: [{ name: "activeUsers" }, { name: "sessions" }, { name: "screenPageViews" }],
      orderBys: [{ metric: { metricName: "activeUsers" }, desc: true }],
      limit: 5,
    }),
    runReport({
      dateRanges,
      dimensions: [{ name: "pagePath" }],
      metrics: [{ name: "screenPageViews" }, { name: "activeUsers" }, { name: "sessions" }],
      orderBys: [{ metric: { metricName: "screenPageViews" }, desc: true }],
      limit: 10,
    }),
    runReport({
      dateRanges,
      dimensions: [{ name: "eventName" }],
      metrics: [{ name: "eventCount" }],
      dimensionFilter: {
        filter: {
          fieldName: "eventName",
          stringFilter: {
            matchType: "EXACT",
            value: "affiliate_click",
          },
        },
      },
    }),
  ]);

  const totalRow = totalsData.rows?.[0] || totalsData.totals?.[0] || null;
  const totals = mapGa4RowMetrics(totalRow, totalsData.metricHeaders, [
    "activeUsers",
    "screenPageViews",
    "sessions",
    "eventCount",
    "keyEvents",
  ]);

  const channels = (Array.isArray(channelsData.rows) ? channelsData.rows : []).map((row) => {
    const m = mapGa4RowMetrics(row, channelsData.metricHeaders, [
      "sessions",
      "activeUsers",
      "screenPageViews",
    ]);
    return {
      channel: row?.dimensionValues?.[0]?.value || "(not set)",
      sessions: m.sessions,
      activeUsers: m.activeUsers,
      screenPageViews: m.screenPageViews,
    };
  });

  const topCountries = (Array.isArray(countriesData.rows) ? countriesData.rows : [])
    .slice(0, 5)
    .map((row) => {
      const m = mapGa4RowMetrics(row, countriesData.metricHeaders, [
        "activeUsers",
        "sessions",
        "screenPageViews",
      ]);
      return {
        country: row?.dimensionValues?.[0]?.value || "(not set)",
        activeUsers: m.activeUsers,
        sessions: m.sessions,
        screenPageViews: m.screenPageViews,
      };
    });

  const topPages = (Array.isArray(pagesData.rows) ? pagesData.rows : [])
    .slice(0, 10)
    .map((row) => {
      const m = mapGa4RowMetrics(row, pagesData.metricHeaders, [
        "screenPageViews",
        "activeUsers",
        "sessions",
      ]);
      return {
        pagePath: row?.dimensionValues?.[0]?.value || "/",
        screenPageViews: m.screenPageViews,
        activeUsers: m.activeUsers,
        sessions: m.sessions,
      };
    });

  const affiliateClicks = (Array.isArray(affiliateData.rows) ? affiliateData.rows : []).reduce(
    (acc, row) => {
      const m = mapGa4RowMetrics(row, affiliateData.metricHeaders, ["eventCount"]);
      return acc + m.eventCount;
    },
    0
  );

  return {
    propertyId: cleanPropertyId,
    days: safeDays,
    dateRange: dateRanges[0],
    totals,
    channels,
    topCountries,
    topPages,
    affiliateClicks,
  };
}

function buildGscError(status, siteUrl, detail) {
  let hint = "";
  if (status === 403) {
    hint =
      " Action required: add the service account email in Google Search Console > Settings > Users and permissions (Restricted or Full) and ensure 'Google Search Console API' is enabled in Google Cloud Console.";
  } else if (status === 404) {
    hint =
      " Action required: verify SPECMATRIX_GSC_SITE_URL matches the exact verified property (URL-prefix with trailing slash or sc-domain:<domain>).";
  }
  const err = new Error(
    `Google Search Console API HTTP ${status} for site ${siteUrl}: ${detail}.${hint}`
  );
  err.status = status;
  return err;
}

function normalizeSitemaps(rawList) {
  const sitemaps = (Array.isArray(rawList) ? rawList : []).map((sm) => {
    const contents = Array.isArray(sm?.contents) ? sm.contents : [];
    const webContents = contents.filter((c) => !c?.type || c.type === "web");
    const targetContents = webContents.length > 0 ? webContents : contents;

    let submitted = 0;
    let indexedSum = 0;
    let hasIndexed = false;

    for (const entry of targetContents) {
      submitted += toFiniteNumber(entry?.submitted, 0);
      if (entry?.indexed !== undefined && entry?.indexed !== null && entry?.indexed !== "") {
        indexedSum += toFiniteNumber(entry.indexed, 0);
        hasIndexed = true;
      }
    }

    return {
      path: sm?.path || "",
      isSitemapsIndex: Boolean(sm?.isSitemapsIndex),
      isPending: Boolean(sm?.isPending),
      lastSubmitted: sm?.lastSubmitted || null,
      lastDownloaded: sm?.lastDownloaded || null,
      warnings: toFiniteNumber(sm?.warnings, 0),
      errors: toFiniteNumber(sm?.errors, 0),
      submitted,
      indexed: hasIndexed ? indexedSum : null,
    };
  });

  const indexMaps = sitemaps.filter((s) => s.isSitemapsIndex);
  const childMaps = sitemaps.filter((s) => !s.isSitemapsIndex);

  // Avoid double-counting when both sitemap-index.xml and individual child sitemaps are listed.
  let aggregatePool = sitemaps;
  if (indexMaps.length > 0 && childMaps.length > 0) {
    const indexSubmitted = indexMaps.reduce((a, s) => a + s.submitted, 0);
    const childSubmitted = childMaps.reduce((a, s) => a + s.submitted, 0);
    aggregatePool = childSubmitted >= indexSubmitted ? childMaps : indexMaps;
  }

  const submitted = aggregatePool.reduce((a, s) => a + s.submitted, 0);
  const hasIndexedCount = aggregatePool.some((s) => s.indexed !== null);
  const indexed = hasIndexedCount
    ? aggregatePool.reduce((a, s) => a + (s.indexed ?? 0), 0)
    : null;
  const pendingCount = sitemaps.filter((s) => s.isPending === true).length;
  const warnings = sitemaps.reduce((a, s) => a + s.warnings, 0);
  const errors = sitemaps.reduce((a, s) => a + s.errors, 0);

  return {
    sitemaps,
    sitemapTotals: {
      count: sitemaps.length,
      submitted,
      indexed,
      hasIndexedCount,
      pendingCount,
      warnings,
      errors,
    },
  };
}

/**
 * 6. Fetches Google Search Console sitemaps, searchAnalytics totals + top 10 queries +
 *    top 10 pages, and optional URL Inspection API result.
 *    When pathPrefix is provided (e.g. "/specmatrix-global/"), scopes searchAnalytics
 *    via page-contains dimensionFilterGroups and filters sitemaps by path inclusion.
 */
export async function fetchGscSummary({
  accessToken,
  siteUrl,
  days = DEFAULT_GSC_DAYS,
  inspectUrl = null,
  pathPrefix = "",
  fetchImpl = fetch,
} = {}) {
  if (typeof accessToken !== "string" || !accessToken.trim()) {
    throw new Error("fetchGscSummary requires a non-empty accessToken.");
  }
  const cleanSiteUrl = String(siteUrl || "").trim();
  if (!cleanSiteUrl) {
    throw new Error("fetchGscSummary requires a non-empty siteUrl.");
  }
  const cleanPathPrefix = typeof pathPrefix === "string" ? pathPrefix.trim() : "";

  const safeDays = toPositiveInt(days, DEFAULT_GSC_DAYS);
  const dateRange = buildUtcDateRange(safeDays);
  const encodedSite = encodeURIComponent(cleanSiteUrl);
  const secrets = [accessToken];

  const requestJson = async (url, { method = "GET", body } = {}) => {
    let res;
    try {
      const headers = { Authorization: `Bearer ${accessToken}` };
      if (body !== undefined) {
        headers["Content-Type"] = "application/json";
      }
      res = await fetchImpl(url, {
        method,
        headers,
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      });
    } catch (err) {
      throw new Error(
        `Google Search Console API network failure: ${sanitizeSecretText(
          err?.message || "Network error",
          secrets
        )}`
      );
    }

    const payload = await readResponsePayload(res);
    if (!res.ok) {
      throw buildGscError(res.status, cleanSiteUrl, extractApiErrorDetail(payload, secrets));
    }
    return payload.data || {};
  };

  const sitemapsUrl = `https://www.googleapis.com/webmasters/v3/sites/${encodedSite}/sitemaps`;
  const analyticsUrl = `https://www.googleapis.com/webmasters/v3/sites/${encodedSite}/searchAnalytics/query`;
  const inspectEndpoint = "https://searchconsole.googleapis.com/v1/urlInspection/index:inspect";

  // Fetch sitemaps first so 403/404 fails fast with a clean single error.
  const sitemapsRaw = await requestJson(sitemapsUrl, { method: "GET" });

  const pathFilterPayload = cleanPathPrefix
    ? {
        dimensionFilterGroups: [
          {
            filters: [
              {
                dimension: "page",
                operator: "contains",
                expression: cleanPathPrefix,
              },
            ],
          },
        ],
      }
    : {};

  const pendingCalls = [
    requestJson(analyticsUrl, {
      method: "POST",
      body: {
        startDate: dateRange.startDate,
        endDate: dateRange.endDate,
        rowLimit: 1,
        ...pathFilterPayload,
      },
    }),
    requestJson(analyticsUrl, {
      method: "POST",
      body: {
        startDate: dateRange.startDate,
        endDate: dateRange.endDate,
        dimensions: ["query"],
        rowLimit: 10,
        ...pathFilterPayload,
      },
    }),
    requestJson(analyticsUrl, {
      method: "POST",
      body: {
        startDate: dateRange.startDate,
        endDate: dateRange.endDate,
        dimensions: ["page"],
        rowLimit: 10,
        ...pathFilterPayload,
      },
    }),
  ];

  const shouldInspect = typeof inspectUrl === "string" && inspectUrl.trim().length > 0;
  if (shouldInspect) {
    pendingCalls.push(
      requestJson(inspectEndpoint, {
        method: "POST",
        body: {
          inspectionUrl: inspectUrl.trim(),
          siteUrl: cleanSiteUrl,
        },
      })
    );
  }

  const [totalsRaw, queriesRaw, pagesRaw, inspectRaw] = await Promise.all(pendingCalls);
  const rawSitemapList = Array.isArray(sitemapsRaw.sitemap) ? sitemapsRaw.sitemap : [];
  const filteredRawSitemaps = cleanPathPrefix
    ? rawSitemapList.filter((sm) => typeof sm?.path === "string" && sm.path.includes(cleanPathPrefix))
    : rawSitemapList;
  const { sitemaps, sitemapTotals } = normalizeSitemaps(filteredRawSitemaps);

  const totalRow = totalsRaw?.rows?.[0] || {};
  const totals = {
    clicks: toFiniteNumber(totalRow.clicks, 0),
    impressions: toFiniteNumber(totalRow.impressions, 0),
    ctr: toFiniteNumber(totalRow.ctr, 0),
    position: toFiniteNumber(totalRow.position, 0),
  };

  const topQueries = (Array.isArray(queriesRaw?.rows) ? queriesRaw.rows : [])
    .slice(0, 10)
    .map((r) => ({
      query: r?.keys?.[0] || "",
      clicks: toFiniteNumber(r?.clicks, 0),
      impressions: toFiniteNumber(r?.impressions, 0),
      ctr: toFiniteNumber(r?.ctr, 0),
      position: toFiniteNumber(r?.position, 0),
    }));

  const topPages = (Array.isArray(pagesRaw?.rows) ? pagesRaw.rows : [])
    .slice(0, 10)
    .map((r) => ({
      page: r?.keys?.[0] || "",
      clicks: toFiniteNumber(r?.clicks, 0),
      impressions: toFiniteNumber(r?.impressions, 0),
      ctr: toFiniteNumber(r?.ctr, 0),
      position: toFiniteNumber(r?.position, 0),
    }));

  let urlInspection = null;
  if (shouldInspect && inspectRaw) {
    const result = inspectRaw.inspectionResult || inspectRaw;
    const idx = result.indexStatusResult || {};
    urlInspection = {
      inspectionUrl: inspectUrl.trim(),
      verdict: idx.verdict || "UNKNOWN",
      coverageState: idx.coverageState || "UNKNOWN",
      robotsTxtState: idx.robotsTxtState || null,
      indexingState: idx.indexingState || null,
      pageFetchState: idx.pageFetchState || null,
      lastCrawlTime: idx.lastCrawlTime || null,
      googleCanonical: idx.googleCanonical || null,
      userCanonical: idx.userCanonical || null,
      crawledAs: idx.crawledAs || null,
      inspectionResultLink: result.inspectionResultLink || null,
    };
  }

  return {
    siteUrl: cleanSiteUrl,
    pathPrefix: cleanPathPrefix || null,
    days: safeDays,
    dateRange,
    sitemaps,
    sitemapTotals,
    submittedUrls: sitemapTotals.submitted,
    indexedUrls: sitemapTotals.indexed,
    totals,
    topQueries,
    topPages,
    urlInspection,
  };
}

/**
 * 7. Evaluates Pilot 21-day & 6-month KPI gates aligned with docs/05-RISK-AND-KPI-AUDIT.md.
 */
export function evaluateKpiGate({
  ga4 = null,
  gsc = null,
  submittedUrls = DEFAULT_SITEMAP_EXPECTED_URLS,
  pilotDaysElapsed = DEFAULT_PILOT_DAYS_ELAPSED,
} = {}) {
  const safePilotDays = toNonNegativeInt(pilotDaysElapsed, DEFAULT_PILOT_DAYS_ELAPSED);

  const gscSubmitted =
    typeof gsc?.sitemapTotals?.submitted === "number" && gsc.sitemapTotals.submitted > 0
      ? gsc.sitemapTotals.submitted
      : typeof gsc?.submittedUrls === "number" && gsc.submittedUrls > 0
        ? gsc.submittedUrls
        : null;

  const effectiveSubmitted =
    submittedUrls === null
      ? (gscSubmitted ?? 0)
      : gscSubmitted !== null && submittedUrls === DEFAULT_SITEMAP_EXPECTED_URLS
        ? gscSubmitted
        : toPositiveInt(submittedUrls, gscSubmitted || DEFAULT_SITEMAP_EXPECTED_URLS);

  const pendingSitemaps = toNonNegativeInt(gsc?.sitemapTotals?.pendingCount, 0);

  let indexedUrls = null;
  if (typeof gsc?.sitemapTotals?.indexed === "number" && Number.isFinite(gsc.sitemapTotals.indexed)) {
    indexedUrls = gsc.sitemapTotals.indexed;
  } else if (typeof gsc?.indexedUrls === "number" && Number.isFinite(gsc.indexedUrls)) {
    indexedUrls = gsc.indexedUrls;
  }

  const indexRatePct =
    indexedUrls !== null && effectiveSubmitted > 0
      ? round1((indexedUrls / effectiveSubmitted) * 100)
      : null;

  let monthlyProjectedPv = null;
  let organicSharePct = null;

  if (ga4 && typeof ga4 === "object") {
    const ga4Days = toPositiveInt(ga4.days, DEFAULT_TELEMETRY_DAYS);
    const pv = toFiniteNumber(ga4.totals?.screenPageViews, 0);
    monthlyProjectedPv = Math.round((pv / ga4Days) * 30);

    const channels = Array.isArray(ga4.channels) ? ga4.channels : [];
    const channelTotalSessions = channels.reduce(
      (acc, ch) => acc + toFiniteNumber(ch?.sessions, 0),
      0
    );
    const totalSessions =
      toFiniteNumber(ga4.totals?.sessions, 0) > 0
        ? toFiniteNumber(ga4.totals.sessions, 0)
        : channelTotalSessions;

    const organicSessions = channels.reduce((acc, ch) => {
      const name = String(ch?.channel || "")
        .trim()
        .toLowerCase();
      if (name === "organic search" || name === "organic") {
        return acc + toFiniteNumber(ch?.sessions, 0);
      }
      return acc;
    }, 0);

    organicSharePct = totalSessions > 0 ? round1((organicSessions / totalSessions) * 100) : 0;
  }

  const reasons = [];
  let verdict = "WAIT";

  if (indexRatePct === null) {
    verdict = "WAIT";
    const pendingNote = pendingSitemaps > 0 ? `, 대기 중 사이트맵 ${pendingSitemaps}건` : "";
    reasons.push(
      `GSC 사이트맵 색인 수치가 아직 보고되지 않았습니다(제출 기준 ${effectiveSubmitted}개${pendingNote}, 파일럿 ${safePilotDays}일차). --inspect <url>로 핵심 페이지 색인 상태를 병행 점검하세요.`
    );
  } else if (indexRatePct >= 80) {
    verdict = "GO";
    reasons.push(
      `파일럿 색인율 ${indexRatePct}% (${indexedUrls}/${effectiveSubmitted})로 21일차 GO 기준(80% 이상)을 달성했습니다. Scale 1(일본어/추가 SKU 확장) 진행이 가능합니다.`
    );
  } else if (safePilotDays >= 21 && indexRatePct < 50) {
    verdict = "FREEZE";
    reasons.push(
      `파일럿 ${safePilotDays}일차 색인율 ${indexRatePct}% (${indexedUrls}/${effectiveSubmitted})로 21일차 위험 임계치(50% 미만)에 해당합니다. RELEASE_WAVE_MAX를 동결하고 미색인 URL 30건 감사 및 중복 vs 페이지 noindex 보강 루프를 실행하세요.`
    );
  } else if (safePilotDays < 21) {
    verdict = "WAIT";
    reasons.push(
      `파일럿 관찰 기간 진행 중(${safePilotDays}/21일차, 현재 색인율 ${indexRatePct}% · ${indexedUrls}/${effectiveSubmitted}). 21일차 판정(80% 이상 GO / 50% 미만 FREEZE)까지 신규 대량 확장을 보류하고 추이를 관찰합니다.`
    );
  } else {
    verdict = "WAIT";
    reasons.push(
      `파일럿 ${safePilotDays}일차 색인율 ${indexRatePct}% (${indexedUrls}/${effectiveSubmitted})로 주의 구간(50–79%)입니다. 신규 증축을 보류(Hold)하고 미색인 URL 인터랙티브 모듈·내부링크 보강 후 재평가하세요.`
    );
  }

  if (monthlyProjectedPv !== null) {
    const pvStatus =
      monthlyProjectedPv >= 100000
        ? "6개월차 Go 기준(월 100,000 PV) 충족 수준"
        : monthlyProjectedPv >= 8000
          ? "1개월차 기본 시나리오(월 8,000 PV) 충족"
          : "초기 램프업 구간(1개월차 기본 목표 월 8,000 PV 대비 성장 필요)";
    reasons.push(
      `월간 추정 PV ${monthlyProjectedPv.toLocaleString("en-US")} (${pvStatus}; 6개월차 최종 게이트: Go >=100,000 PV & 색인율 >=70% & 월 매출 >=$1,500 / Kill <20,000 PV & 색인율 <45% & 월 매출 <$250).`
    );
  } else {
    reasons.push(
      "GA4 데이터가 없어 월간 추정 PV 및 오가닉 비중을 산출하지 못했습니다(6개월차 최종 게이트 참고: Go >=100,000 PV & 색인율 >=70% & 월 매출 >=$1,500)."
    );
  }

  if (organicSharePct !== null) {
    reasons.push(`GA4 오가닉 검색(Organic Search) 세션 비중: ${organicSharePct}%.`);
  }

  if (ga4 && toFiniteNumber(ga4.totals?.screenPageViews, 0) > 0) {
    const clicks = toFiniteNumber(ga4.affiliateClicks, 0);
    const pv = toFiniteNumber(ga4.totals.screenPageViews, 0);
    const affCtr = round1((clicks / pv) * 100);
    reasons.push(
      `제휴 클릭(affiliate_click): ${clicks.toLocaleString("en-US")}건 (페이지뷰 대비 ${affCtr}%, KPI 정상 기준 CTR >=8% / 주의 4–7.9% / 위험 <3%).`
    );
  }

  return {
    verdict,
    indexRatePct,
    monthlyProjectedPv,
    organicSharePct,
    reasons,
  };
}

function fmtInt(value) {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return "N/A";
  return Math.round(Number(value)).toLocaleString("en-US");
}

function fmtPct(value) {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return "N/A";
  return `${round1(Number(value))}%`;
}

function fmtRatioPct(value) {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return "N/A";
  return `${(Number(value) * 100).toFixed(2)}%`;
}

function fmtDecimal(value, digits = 1) {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return "N/A";
  return Number(value).toFixed(digits);
}

function escapeCell(text) {
  return String(text ?? "")
    .replace(/\|/g, "\\|")
    .replace(/\r?\n/g, " ")
    .trim();
}

function appendProjectBodyMarkdown(
  lines,
  {
    ga4 = null,
    gsc = null,
    gate = null,
    propertyId = "",
    errors = [],
    ga4EnvVar = "SPECMATRIX_GA4_PROPERTY_ID",
    gscEnvVar = "SPECMATRIX_GSC_SITE_URL",
    kpiDocRef = "docs/05-RISK-AND-KPI-AUDIT.md",
  }
) {
  const effectiveGate = gate || evaluateKpiGate({ ga4, gsc });
  const pendingCount = toNonNegativeInt(gsc?.sitemapTotals?.pendingCount, 0);
  const pendingDetail = pendingCount > 0 ? ` / 대기 중(Pending) ${fmtInt(pendingCount)}` : "";

  const kpiHeading = kpiDocRef ? `### KPI 게이트 판정 (\`${kpiDocRef}\`)` : "### KPI 게이트 판정";
  lines.push(kpiHeading);
  lines.push("");
  lines.push("| 지표 | 현재 수치 | 기준선 |");
  lines.push("| :--- | :---: | :--- |");
  lines.push(
    `| **파일럿 게이트 판정** | **${escapeCell(effectiveGate.verdict)}** | 21일차 색인율 >=80% GO · 50–79% WAIT · <50% FREEZE |`
  );
  lines.push(
    `| **GSC 색인율** | ${fmtPct(effectiveGate.indexRatePct)} | 제출 ${fmtInt(gsc?.sitemapTotals?.submitted ?? gsc?.submittedUrls)} / 색인 ${fmtInt(gsc?.sitemapTotals?.indexed ?? gsc?.indexedUrls)}${pendingDetail} |`
  );
  lines.push(
    `| **월간 추정 PV (30일 환산)** | ${fmtInt(effectiveGate.monthlyProjectedPv)} | 1개월차 기본 8,000 · 6개월차 Go >=100,000 |`
  );
  lines.push(
    `| **오가닉 검색 비중** | ${fmtPct(effectiveGate.organicSharePct)} | GA4 Organic Search 세션 비율 |`
  );
  lines.push("");

  for (const reason of effectiveGate.reasons || []) {
    lines.push(`- ${reason}`);
  }
  lines.push("");

  if (Array.isArray(errors) && errors.length > 0) {
    lines.push("### 수집 경고 및 오류");
    lines.push("");
    for (const errMsg of errors) {
      lines.push(`- ${escapeCell(errMsg)}`);
    }
    lines.push("");
  }

  lines.push("### GA4 트래픽 요약");
  lines.push("");
  if (!ga4) {
    const hasGa4Error = Array.isArray(errors) && errors.some((msg) => /^GA4:/i.test(String(msg)));
    if (!propertyId && !hasGa4Error) {
      lines.push(
        `GA4 데이터가 수집되지 않았습니다(\`${ga4EnvVar}\` 미설정으로 건너뜀). 필요 시 환경변수 또는 \`--property <id>\`를 지정하세요.`
      );
    } else {
      lines.push(
        `GA4 데이터가 수집되지 않았습니다. \`${ga4EnvVar}\`와 뷰어 권한을 확인하세요.`
      );
    }
    lines.push("");
  } else {
    lines.push("| 활성 사용자 | 페이지뷰 (PV) | 세션 | 전체 이벤트 | 주요 이벤트 | 제휴 클릭 (`affiliate_click`) |");
    lines.push("| :---: | :---: | :---: | :---: | :---: | :---: |");
    lines.push(
      `| ${fmtInt(ga4.totals?.activeUsers)} | ${fmtInt(ga4.totals?.screenPageViews)} | ${fmtInt(ga4.totals?.sessions)} | ${fmtInt(ga4.totals?.eventCount)} | ${fmtInt(ga4.totals?.keyEvents)} | ${fmtInt(ga4.affiliateClicks)} |`
    );
    lines.push("");

    if (Array.isArray(ga4.channels) && ga4.channels.length > 0) {
      lines.push("#### 유입 채널별 현황");
      lines.push("");
      lines.push("| 채널 그룹 | 세션 | 활성 사용자 | 페이지뷰 |");
      lines.push("| :--- | :---: | :---: | :---: |");
      for (const ch of ga4.channels) {
        lines.push(
          `| ${escapeCell(ch.channel)} | ${fmtInt(ch.sessions)} | ${fmtInt(ch.activeUsers)} | ${fmtInt(ch.screenPageViews)} |`
        );
      }
      lines.push("");
    }

    if (Array.isArray(ga4.topCountries) && ga4.topCountries.length > 0) {
      lines.push("#### 상위 5개 국가");
      lines.push("");
      lines.push("| 국가 | 활성 사용자 | 세션 | 페이지뷰 |");
      lines.push("| :--- | :---: | :---: | :---: |");
      for (const c of ga4.topCountries) {
        lines.push(
          `| ${escapeCell(c.country)} | ${fmtInt(c.activeUsers)} | ${fmtInt(c.sessions)} | ${fmtInt(c.screenPageViews)} |`
        );
      }
      lines.push("");
    }

    if (Array.isArray(ga4.topPages) && ga4.topPages.length > 0) {
      lines.push("#### 상위 10개 페이지");
      lines.push("");
      lines.push("| 페이지 경로 | 페이지뷰 | 활성 사용자 | 세션 |");
      lines.push("| :--- | :---: | :---: | :---: |");
      for (const p of ga4.topPages) {
        lines.push(
          `| \`${escapeCell(p.pagePath)}\` | ${fmtInt(p.screenPageViews)} | ${fmtInt(p.activeUsers)} | ${fmtInt(p.sessions)} |`
        );
      }
      lines.push("");
    }
  }

  lines.push("### Google Search Console (GSC) 요약");
  lines.push("");
  if (!gsc) {
    lines.push(`GSC 데이터가 수집되지 않았습니다. \`${gscEnvVar}\`와 사용자 권한을 확인하세요.`);
    lines.push("");
  } else {
    lines.push(
      "| 클릭수 | 노출수 | 평균 CTR | 평균 게재순위 | 사이트맵 수 | 대기 중(Pending) | 제출 URL | 색인 URL |"
    );
    lines.push("| :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |");
    lines.push(
      `| ${fmtInt(gsc.totals?.clicks)} | ${fmtInt(gsc.totals?.impressions)} | ${fmtRatioPct(gsc.totals?.ctr)} | ${fmtDecimal(gsc.totals?.position, 1)} | ${fmtInt(gsc.sitemapTotals?.count)} | ${fmtInt(pendingCount)} | ${fmtInt(gsc.sitemapTotals?.submitted)} | ${fmtInt(gsc.sitemapTotals?.indexed)} |`
    );
    lines.push("");

    if (Array.isArray(gsc.sitemaps) && gsc.sitemaps.length > 0) {
      lines.push("#### 사이트맵 현황");
      lines.push("");
      lines.push("| 사이트맵 | 상태 | 제출 | 색인 | 경고 | 오류 | 최종 다운로드 |");
      lines.push("| :--- | :---: | :---: | :---: | :---: | :---: | :--- |");
      for (const sm of gsc.sitemaps) {
        const statusLabel = sm.isPending ? "Pending" : "처리 완료";
        lines.push(
          `| \`${escapeCell(sm.path)}\` | ${statusLabel} | ${fmtInt(sm.submitted)} | ${fmtInt(sm.indexed)} | ${fmtInt(sm.warnings)} | ${fmtInt(sm.errors)} | ${escapeCell(sm.lastDownloaded || "N/A")} |`
        );
      }
      lines.push("");
    }

    if (Array.isArray(gsc.topQueries) && gsc.topQueries.length > 0) {
      lines.push("#### 상위 10개 검색어");
      lines.push("");
      lines.push("| 검색어 | 클릭 | 노출 | CTR | 평균 순위 |");
      lines.push("| :--- | :---: | :---: | :---: | :---: |");
      for (const q of gsc.topQueries) {
        lines.push(
          `| ${escapeCell(q.query)} | ${fmtInt(q.clicks)} | ${fmtInt(q.impressions)} | ${fmtRatioPct(q.ctr)} | ${fmtDecimal(q.position, 1)} |`
        );
      }
      lines.push("");
    }

    if (Array.isArray(gsc.topPages) && gsc.topPages.length > 0) {
      lines.push("#### 상위 10개 노출 페이지");
      lines.push("");
      lines.push("| URL | 클릭 | 노출 | CTR | 평균 순위 |");
      lines.push("| :--- | :---: | :---: | :---: | :---: |");
      for (const p of gsc.topPages) {
        lines.push(
          `| \`${escapeCell(p.page)}\` | ${fmtInt(p.clicks)} | ${fmtInt(p.impressions)} | ${fmtRatioPct(p.ctr)} | ${fmtDecimal(p.position, 1)} |`
        );
      }
      lines.push("");
    }

    if (gsc.urlInspection) {
      const ui = gsc.urlInspection;
      lines.push("#### URL 색인 검사 결과");
      lines.push("");
      lines.push("| 항목 | 상태 |");
      lines.push("| :--- | :--- |");
      lines.push(`| **검사 URL** | \`${escapeCell(ui.inspectionUrl)}\` |`);
      lines.push(`| **판정 (verdict)** | ${escapeCell(ui.verdict)} |`);
      lines.push(`| **색인 상태 (coverageState)** | ${escapeCell(ui.coverageState)} |`);
      lines.push(
        `| **robots.txt / 색인 허용** | ${escapeCell(ui.robotsTxtState || "N/A")} / ${escapeCell(ui.indexingState || "N/A")} |`
      );
      lines.push(`| **최근 크롤링 시각** | ${escapeCell(ui.lastCrawlTime || "N/A")} |`);
      lines.push(`| **Google 선택 표준 URL** | \`${escapeCell(ui.googleCanonical || "N/A")}\` |`);
      lines.push("");
    }
  }
}

/**
 * 8. Formats a crisp Korean Markdown telemetry report with KPI verdict and tables.
 */
export function formatMarkdownReport({
  ga4 = null,
  gsc = null,
  gate = null,
  siteUrl = DEFAULT_GSC_SITE_URL,
  pathPrefix = "",
  propertyId = "",
  days = DEFAULT_TELEMETRY_DAYS,
  errors = [],
} = {}) {
  const effectiveGate = gate || evaluateKpiGate({ ga4, gsc });
  const effectivePathPrefix = String(pathPrefix || gsc?.pathPrefix || "").trim();
  const nowIso = new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
  const lines = [];

  lines.push("# SpecMatrix Global — 헤드리스 텔레메트리 리포트");
  lines.push("");
  lines.push("| 항목 | 값 |");
  lines.push("| :--- | :--- |");
  lines.push(`| **대상 사이트 (GSC)** | \`${escapeCell(siteUrl || DEFAULT_GSC_SITE_URL)}\` |`);
  if (effectivePathPrefix) {
    lines.push(`| **GSC 경로 필터** | \`${escapeCell(effectivePathPrefix)}\` |`);
  }
  lines.push(`| **GA4 속성 ID** | \`${escapeCell(propertyId || "미설정")}\` |`);
  lines.push(
    `| **조회 기간** | GA4 최근 ${fmtInt(ga4?.days ?? days)}일 · GSC 최근 ${fmtInt(gsc?.days ?? DEFAULT_GSC_DAYS)}일 |`
  );
  lines.push(`| **생성 시각 (UTC)** | \`${nowIso}\` |`);
  lines.push("");

  appendProjectBodyMarkdown(lines, {
    ga4,
    gsc,
    gate: effectiveGate,
    propertyId,
    errors,
  });

  lines.push("### 결론");
  lines.push("");
  if (effectiveGate.verdict === "GO") {
    lines.push(
      "파일럿 색인 목표(80% 이상)를 달성해 **GO** 판정입니다. 다음 단계(Scale 1) 확장을 진행할 수 있습니다."
    );
  } else if (effectiveGate.verdict === "FREEZE") {
    lines.push(
      "21일차 색인율 50% 미만으로 **FREEZE** 판정입니다. 신규 대량 발행을 즉시 중단하고 미색인 URL 원인 보강을 우선 진행하세요."
    );
  } else {
    lines.push(
      "현재 **WAIT** 판정입니다. 21일차 파일럿 관찰 또는 미색인 보강 루프를 완료한 뒤 재점검하세요."
    );
  }

  return `${lines.join("\n")}\n`;
}

/**
 * 9. Resolves multi-project portfolio targets for --all mode
 *    (SpecMatrix Global + Pin2Pin Global).
 */
export function resolvePortfolioProjects({ cwd = process.cwd(), env = process.env, cli = {} } = {}) {
  const fileEnv = readTelemetryEnvFiles(cwd);
  const config = loadTelemetryConfig({ cwd, env });
  const pick = (keys) => pickEnvValue(env, fileEnv, keys);

  const specPropertyId = cli.property !== undefined && cli.property !== null ? cli.property : config.ga4PropertyId;
  const specSiteUrl = cli.site || config.gscSiteUrl;
  const specPathPrefix =
    cli.pathPrefix !== undefined && cli.pathPrefix !== null ? cli.pathPrefix : config.gscPathPrefix;
  const specPilotDays =
    cli.pilotDays ?? toNonNegativeInt(pick(["SPECMATRIX_PILOT_DAYS_ELAPSED"]), DEFAULT_PILOT_DAYS_ELAPSED);

  const pin2pinSiteUrl = pick(["PIN2PIN_GSC_SITE_URL"]) || DEFAULT_PIN2PIN_GSC_SITE_URL;
  const pin2pinPathPrefix = pick(["PIN2PIN_GSC_PATH_PREFIX"]) || "";
  const rawPin2PinPropertyId = pick(["PIN2PIN_GA4_PROPERTY_ID"]).replace(/^properties\//i, "");
  const pin2pinPropertyId = cli.property === "" ? "" : rawPin2PinPropertyId;
  const pin2pinExpectedRaw = pick(["PIN2PIN_SITEMAP_EXPECTED_URLS"]);
  const pin2pinSitemapExpectedUrls = pin2pinExpectedRaw ? toPositiveInt(pin2pinExpectedRaw, null) : null;
  const pin2pinPilotDays =
    cli.pilotDays ?? toNonNegativeInt(pick(["PIN2PIN_PILOT_DAYS_ELAPSED"]), specPilotDays);

  return [
    {
      id: "specmatrix",
      name: "SpecMatrix Global",
      siteUrl: specSiteUrl,
      pathPrefix: specPathPrefix,
      propertyId: specPropertyId,
      sitemapExpectedUrls: config.sitemapExpectedUrls,
      pilotDaysElapsed: specPilotDays,
      ga4EnvVar: "SPECMATRIX_GA4_PROPERTY_ID",
      gscEnvVar: "SPECMATRIX_GSC_SITE_URL",
      kpiDocRef: "docs/05-RISK-AND-KPI-AUDIT.md",
    },
    {
      id: "pin2pin",
      name: "Pin2Pin Global",
      siteUrl: pin2pinSiteUrl,
      pathPrefix: pin2pinPathPrefix,
      propertyId: pin2pinPropertyId,
      sitemapExpectedUrls: pin2pinSitemapExpectedUrls,
      pilotDaysElapsed: pin2pinPilotDays,
      ga4EnvVar: "PIN2PIN_GA4_PROPERTY_ID",
      gscEnvVar: "PIN2PIN_GSC_SITE_URL",
      kpiDocRef: null,
    },
  ];
}

/**
 * 10. Fetches GA4 + GSC telemetry across multiple portfolio projects in parallel.
 *     Projects with an empty propertyId cleanly skip GA4 with zero errors.
 */
export async function fetchPortfolioTelemetry({
  accessToken,
  projects = [],
  ga4Days = DEFAULT_TELEMETRY_DAYS,
  gscDays = DEFAULT_GSC_DAYS,
  inspectUrl = null,
  fetchImpl = fetch,
  secrets = [],
} = {}) {
  const safeSecrets = [...secrets, accessToken].filter(Boolean);
  const cleanInspect = typeof inspectUrl === "string" ? inspectUrl.trim() : "";

  const matchedInspectId = cleanInspect
    ? projects.find(
        (p) =>
          p.siteUrl &&
          cleanInspect.startsWith(p.siteUrl) &&
          (!p.pathPrefix || cleanInspect.includes(p.pathPrefix))
      )?.id || projects[0]?.id || null
    : null;

  return Promise.all(
    projects.map(async (project) => {
      const projectErrors = [];
      let ga4 = null;
      let gsc = null;

      const tasks = [];
      if (project.propertyId) {
        tasks.push(
          fetchGa4Summary({
            accessToken,
            propertyId: project.propertyId,
            days: ga4Days,
            fetchImpl,
          })
            .then((res) => {
              ga4 = res;
            })
            .catch((err) => {
              projectErrors.push(`GA4: ${sanitizeSecretText(err.message, safeSecrets)}`);
            })
        );
      }

      if (project.siteUrl) {
        const projectInspect = matchedInspectId === project.id ? cleanInspect : null;
        tasks.push(
          fetchGscSummary({
            accessToken,
            siteUrl: project.siteUrl,
            days: gscDays,
            inspectUrl: projectInspect,
            pathPrefix: project.pathPrefix || "",
            fetchImpl,
          })
            .then((res) => {
              gsc = res;
            })
            .catch((err) => {
              projectErrors.push(`GSC: ${sanitizeSecretText(err.message, safeSecrets)}`);
            })
        );
      }

      await Promise.all(tasks);

      const gate = evaluateKpiGate({
        ga4,
        gsc,
        submittedUrls: project.sitemapExpectedUrls,
        pilotDaysElapsed: project.pilotDaysElapsed,
      });

      return {
        ...project,
        ga4,
        gsc,
        gate,
        errors: projectErrors,
      };
    })
  );
}

/**
 * 11. Formats a combined multi-project portfolio comparison table + per-project sections.
 */
export function formatPortfolioMarkdownReport({
  projects = [],
  ga4Days = DEFAULT_TELEMETRY_DAYS,
  gscDays = DEFAULT_GSC_DAYS,
} = {}) {
  const nowIso = new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
  const lines = [];
  const names = projects.map((p) => p.name || p.id).join(", ");

  lines.push("# 포트폴리오 통합 — 헤드리스 텔레메트리 리포트");
  lines.push("");
  lines.push("| 항목 | 값 |");
  lines.push("| :--- | :--- |");
  lines.push(`| **대상 프로젝트** | ${escapeCell(names || "없음")} |`);
  lines.push(`| **조회 기간** | GA4 최근 ${fmtInt(ga4Days)}일 · GSC 최근 ${fmtInt(gscDays)}일 |`);
  lines.push(`| **생성 시각 (UTC)** | \`${nowIso}\` |`);
  lines.push("");

  lines.push("### 포트폴리오 비교 요약");
  lines.push("");
  lines.push(
    "| 프로젝트 | 게이트 판정 | GA4 PV | 활성 사용자 | 오가닉 비중 | GSC 클릭 | GSC 노출 | 평균 CTR | 평균 순위 | 사이트맵 (제출/색인/Pending) | 상태 |"
  );
  lines.push("| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |");

  let totalGa4Pv = 0;
  let ga4ConnectedCount = 0;
  let totalGscClicks = 0;
  let totalGscImpressions = 0;
  let totalSitemaps = 0;
  let totalPendingSitemaps = 0;
  let totalErrors = 0;

  for (const p of projects) {
    const gate = p.gate || evaluateKpiGate({ ga4: p.ga4, gsc: p.gsc, submittedUrls: p.sitemapExpectedUrls });
    const hasGa4 = Boolean(p.ga4);
    if (hasGa4) {
      ga4ConnectedCount += 1;
      totalGa4Pv += toFiniteNumber(p.ga4.totals?.screenPageViews, 0);
    }

    const gscClicks = p.gsc ? toFiniteNumber(p.gsc.totals?.clicks, 0) : null;
    const gscImpressions = p.gsc ? toFiniteNumber(p.gsc.totals?.impressions, 0) : null;
    if (gscClicks !== null) totalGscClicks += gscClicks;
    if (gscImpressions !== null) totalGscImpressions += gscImpressions;

    const smCount = toNonNegativeInt(p.gsc?.sitemapTotals?.count, 0);
    const smPending = toNonNegativeInt(p.gsc?.sitemapTotals?.pendingCount, 0);
    totalSitemaps += smCount;
    totalPendingSitemaps += smPending;

    const errCount = Array.isArray(p.errors) ? p.errors.length : 0;
    totalErrors += errCount;

    const ga4PvCell = hasGa4 ? fmtInt(p.ga4.totals?.screenPageViews) : !p.propertyId ? "미설정" : "N/A";
    const ga4UsersCell = hasGa4 ? fmtInt(p.ga4.totals?.activeUsers) : !p.propertyId ? "미설정" : "N/A";
    const organicCell = hasGa4 ? fmtPct(gate.organicSharePct) : !p.propertyId ? "미설정" : "N/A";
    const sitemapCell = p.gsc
      ? `${fmtInt(p.gsc.sitemapTotals?.submitted)} / ${fmtInt(p.gsc.sitemapTotals?.indexed)} / ${fmtInt(smPending)}`
      : "N/A";
    const statusCell = errCount > 0 ? `오류 ${errCount}건` : "정상";

    lines.push(
      `| **${escapeCell(p.name || p.id)}** | **${escapeCell(gate.verdict)}** | ${ga4PvCell} | ${ga4UsersCell} | ${organicCell} | ${fmtInt(gscClicks)} | ${fmtInt(gscImpressions)} | ${fmtRatioPct(p.gsc?.totals?.ctr)} | ${fmtDecimal(p.gsc?.totals?.position, 1)} | ${sitemapCell} | ${statusCell} |`
    );
  }
  lines.push("");

  lines.push(
    `- **통합 GSC 합계** – 클릭 ${fmtInt(totalGscClicks)}회 · 노출 ${fmtInt(totalGscImpressions)}회 · 등록 사이트맵 ${fmtInt(totalSitemaps)}건 (대기 중 ${fmtInt(totalPendingSitemaps)}건).`
  );
  lines.push(
    `- **통합 GA4 합계** – 연동 프로젝트 ${fmtInt(ga4ConnectedCount)}/${fmtInt(projects.length)}개 · 합산 페이지뷰 ${fmtInt(totalGa4Pv)}회.`
  );
  lines.push(`- **수집 오류 합계** – ${fmtInt(totalErrors)}건.`);
  lines.push("");

  for (const p of projects) {
    const gate = p.gate || evaluateKpiGate({ ga4: p.ga4, gsc: p.gsc, submittedUrls: p.sitemapExpectedUrls });
    const effectivePathPrefix = String(p.pathPrefix || p.gsc?.pathPrefix || "").trim();

    lines.push("---");
    lines.push("");
    lines.push(`## ${escapeCell(p.name || p.id)}`);
    lines.push("");
    lines.push("| 항목 | 값 |");
    lines.push("| :--- | :--- |");
    lines.push(`| **대상 사이트 (GSC)** | \`${escapeCell(p.siteUrl || "미설정")}\` |`);
    if (effectivePathPrefix) {
      lines.push(`| **GSC 경로 필터** | \`${escapeCell(effectivePathPrefix)}\` |`);
    }
    lines.push(`| **GA4 속성 ID** | \`${escapeCell(p.propertyId || "미설정")}\` |`);
    lines.push("");

    appendProjectBodyMarkdown(lines, {
      ga4: p.ga4 || null,
      gsc: p.gsc || null,
      gate,
      propertyId: p.propertyId || "",
      errors: p.errors || [],
      ga4EnvVar: p.ga4EnvVar || "SPECMATRIX_GA4_PROPERTY_ID",
      gscEnvVar: p.gscEnvVar || "SPECMATRIX_GSC_SITE_URL",
      kpiDocRef: p.kpiDocRef ?? null,
    });
  }

  lines.push("### 결론");
  lines.push("");
  const verdictSummary = projects
    .map((p) => {
      const gate = p.gate || evaluateKpiGate({ ga4: p.ga4, gsc: p.gsc, submittedUrls: p.sitemapExpectedUrls });
      return `${p.name || p.id}: **${gate.verdict}**`;
    })
    .join(" · ");
  lines.push(
    `포트폴리오 ${projects.length}개 프로젝트 점검 완료(${verdictSummary || "대상 없음"}, 수집 오류 ${totalErrors}건).`
  );

  return `${lines.join("\n")}\n`;
}

/**
 * Parses CLI flags for ops/telemetry-report.mjs.
 */
export function parseCliArgs(argv = process.argv.slice(2)) {
  const args = {
    all: false,
    doctor: false,
    strict: false,
    help: false,
    json: false,
    days: null,
    pilotDays: null,
    property: null,
    site: null,
    pathPrefix: null,
    inspect: null,
    out: null,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    const readValue = (flagName) => {
      const eqIdx = token.indexOf("=");
      if (eqIdx !== -1) return token.slice(eqIdx + 1);
      if (i + 1 < argv.length && !argv[i + 1].startsWith("--")) {
        i += 1;
        return argv[i];
      }
      throw new Error(`Missing value for ${flagName}`);
    };

    if (token === "--all") args.all = true;
    else if (token === "--doctor") args.doctor = true;
    else if (token === "--strict") args.strict = true;
    else if (token === "--help" || token === "-h") args.help = true;
    else if (token === "--json") args.json = true;
    else if (token === "--days" || token.startsWith("--days=")) {
      args.days = toPositiveInt(readValue("--days"), null);
    } else if (token === "--pilot-days" || token.startsWith("--pilot-days=")) {
      args.pilotDays = toNonNegativeInt(readValue("--pilot-days"), null);
    } else if (token === "--property" || token.startsWith("--property=")) {
      const rawProperty = readValue("--property").trim();
      args.property =
        rawProperty === "" || rawProperty.toLowerCase() === "none"
          ? ""
          : rawProperty.replace(/^properties\//i, "");
    } else if (token === "--site" || token.startsWith("--site=")) {
      args.site = readValue("--site").trim();
    } else if (token === "--path-prefix" || token.startsWith("--path-prefix=")) {
      const rawPrefix = readValue("--path-prefix").trim();
      args.pathPrefix = rawPrefix === "" || rawPrefix.toLowerCase() === "none" ? "" : rawPrefix;
    } else if (token === "--inspect" || token.startsWith("--inspect=")) {
      args.inspect = readValue("--inspect").trim();
    } else if (token === "--out" || token.startsWith("--out=")) {
      args.out = readValue("--out").trim();
    }
  }

  return args;
}

function maskServiceAccountEmail(email) {
  if (typeof email !== "string" || !email.includes("@")) return "[invalid]";
  const [local, domain] = email.split("@");
  if (domain && domain.endsWith(".iam.gserviceaccount.com")) {
    const prefix = local.length > 3 ? `${local.slice(0, 3)}***` : "***";
    return `${prefix}@${domain}`;
  }
  return "[redacted-email]";
}

/**
 * Runs non-destructive diagnostics on env vars and service account JSON without leaking secrets.
 */
export function runDoctorCheck({ cwd = process.cwd(), env = process.env, config = null } = {}) {
  const cfg = config || loadTelemetryConfig({ cwd, env });
  const checks = [];

  const envFilesFound = getTelemetryEnvFileCandidates(cwd)
    .filter((p) => fs.existsSync(p))
    .map((p) => path.relative(cwd, p).replace(/\\/g, "/"));

  checks.push({
    name: "runtime",
    status: "OK",
    detail: `Node.js ${process.version}, built-in node:crypto RS256 ready (zero npm dependencies)`,
  });

  checks.push({
    name: "env_files",
    status: envFilesFound.length > 0 ? "OK" : "INFO",
    detail:
      envFilesFound.length > 0
        ? `Loaded local env file(s): ${envFilesFound.join(", ")}`
        : "No local .env.telemetry.local file found (using process env / defaults; see ops/TELEMETRY-SETUP.md)",
  });

  let keyOk = false;
  if (!cfg.keyPath) {
    checks.push({
      name: "service_account_key",
      status: "MISSING",
      detail:
        "SPECMATRIX_GCP_SA_KEY_PATH / GOOGLE_APPLICATION_CREDENTIALS is not set (see ops/TELEMETRY-SETUP.md)",
    });
  } else {
    const resolvedKeyPath = path.resolve(cwd, expandHomePath(cfg.keyPath));
    if (!fs.existsSync(resolvedKeyPath)) {
      checks.push({
        name: "service_account_key",
        status: "MISSING",
        detail: "Configured key path does not exist on disk (path redacted)",
      });
    } else {
      try {
        const parsed = JSON.parse(fs.readFileSync(resolvedKeyPath, "utf8"));
        const hasType = parsed?.type === "service_account";
        const hasEmail = typeof parsed?.client_email === "string" && parsed.client_email.includes("@");
        const hasPem =
          typeof parsed?.private_key === "string" &&
          parsed.private_key.replace(/\\n/g, "\n").includes("PRIVATE KEY");

        if (hasEmail && hasPem) {
          keyOk = true;
          checks.push({
            name: "service_account_key",
            status: hasType ? "OK" : "WARN",
            detail: `Valid JSON key file (service_account=${hasType}, client_email=${maskServiceAccountEmail(
              parsed.client_email
            )}, private_key=present [redacted])`,
          });
        } else {
          checks.push({
            name: "service_account_key",
            status: "INVALID",
            detail: `Key JSON missing required fields (client_email=${hasEmail}, private_key=${hasPem})`,
          });
        }
      } catch {
        checks.push({
          name: "service_account_key",
          status: "INVALID",
          detail: "Key file exists but is not valid JSON",
        });
      }
    }
  }

  let ga4Ok = false;
  if (!cfg.ga4PropertyId) {
    checks.push({
      name: "ga4_property_id",
      status: "MISSING",
      detail: "SPECMATRIX_GA4_PROPERTY_ID is not set (GA4 report will be skipped unless --property is passed)",
    });
  } else if (/^G-/i.test(cfg.ga4PropertyId)) {
    checks.push({
      name: "ga4_property_id",
      status: "WARN",
      detail:
        "Value looks like a GA4 Measurement ID (G-...); GA4 Data API requires the numeric Property ID from Admin > Property Details",
    });
  } else if (!/^\d+$/.test(cfg.ga4PropertyId)) {
    checks.push({
      name: "ga4_property_id",
      status: "WARN",
      detail: "SPECMATRIX_GA4_PROPERTY_ID should be numeric",
    });
  } else {
    ga4Ok = true;
    checks.push({
      name: "ga4_property_id",
      status: "OK",
      detail: `Configured numeric GA4 property ID (${cfg.ga4PropertyId})`,
    });
  }

  const gscOk = Boolean(cfg.gscSiteUrl);
  const gscPathPrefix = cfg.gscPathPrefix || "";
  checks.push({
    name: "gsc_site_url",
    status: gscOk ? "OK" : "MISSING",
    detail: gscOk
      ? `Configured: ${cfg.gscSiteUrl}${gscPathPrefix ? ` (pathPrefix=${gscPathPrefix})` : ""}`
      : "SPECMATRIX_GSC_SITE_URL is not set",
  });

  const ready = keyOk && (ga4Ok || gscOk);
  return {
    ready,
    checks,
    configSummary: {
      hasKeyPath: Boolean(cfg.keyPath),
      hasGa4PropertyId: Boolean(cfg.ga4PropertyId),
      gscSiteUrl: cfg.gscSiteUrl,
      gscPathPrefix,
      days: cfg.days,
      sitemapExpectedUrls: cfg.sitemapExpectedUrls,
    },
  };
}

function formatDoctorOutput(result) {
  const lines = ["[telemetry:doctor] SpecMatrix Global Headless Telemetry Diagnostics"];
  for (const check of result.checks) {
    lines.push(`  [${check.status}] ${check.name}: ${check.detail}`);
  }
  lines.push(
    result.ready
      ? "[telemetry:doctor] READY — run `npm run report:telemetry` to fetch live GA4 + GSC telemetry."
      : "[telemetry:doctor] SETUP REQUIRED — configure credentials per ops/TELEMETRY-SETUP.md, then re-run `npm run report:telemetry:doctor`."
  );
  return `${lines.join("\n")}\n`;
}

function loadServiceAccountFromFile(keyPath, cwd) {
  const resolved = path.resolve(cwd, expandHomePath(keyPath));
  if (!fs.existsSync(resolved)) {
    throw new Error(
      "Service account key file not found at configured path. Run `npm run report:telemetry:doctor` and check ops/TELEMETRY-SETUP.md."
    );
  }
  try {
    return JSON.parse(fs.readFileSync(resolved, "utf8"));
  } catch {
    throw new Error("Service account key file is not valid JSON.");
  }
}

function printUsage() {
  process.stdout.write(
    [
      "Usage: node ops/telemetry-report.mjs [options]",
      "",
      "Options:",
      "  --all                Fetch combined multi-project portfolio report (SpecMatrix + Pin2Pin)",
      "  --doctor             Verify env vars and service account JSON without printing secrets",
      "  --days <n>           Lookback window in days (default: GA4 7d, GSC 28d)",
      "  --pilot-days <n>     Pilot days elapsed for 21-day KPI gate (default: 10)",
      "  --property <id>      Override SPECMATRIX_GA4_PROPERTY_ID (pass '' or 'none' to skip GA4)",
      "  --site <url>         Override SPECMATRIX_GSC_SITE_URL",
      "  --path-prefix <pfx>  Override SPECMATRIX_GSC_PATH_PREFIX (e.g. /specmatrix-global/; '' or 'none' to clear)",
      "  --inspect <url>      Inspect a specific URL via GSC URL Inspection API",
      "  --json               Output structured JSON instead of Markdown",
      "  --out <path>         Write report output to a file path",
      "  --strict             Exit non-zero from --doctor if setup is incomplete",
      "  --help, -h           Show this help message",
      "",
    ].join("\n")
  );
}

async function runCli(argv = process.argv.slice(2), { cwd = process.cwd(), env = process.env } = {}) {
  const cli = parseCliArgs(argv);
  if (cli.help) {
    printUsage();
    return 0;
  }

  const fileEnv = readTelemetryEnvFiles(cwd);
  const config = loadTelemetryConfig({ cwd, env });
  const propertyId = cli.property !== null ? cli.property : config.ga4PropertyId;
  const siteUrl = cli.site || config.gscSiteUrl;
  const pathPrefix = cli.pathPrefix !== null ? cli.pathPrefix : config.gscPathPrefix;
  const ga4Days = cli.days ?? config.days;
  const gscDays = cli.days ?? DEFAULT_GSC_DAYS;
  const pilotDaysElapsed =
    cli.pilotDays ??
    toNonNegativeInt(
      pickEnvValue(env, fileEnv, ["SPECMATRIX_PILOT_DAYS_ELAPSED"]),
      DEFAULT_PILOT_DAYS_ELAPSED
    );

  if (cli.doctor) {
    const doctorResult = runDoctorCheck({
      cwd,
      env,
      config: {
        ...config,
        ga4PropertyId: propertyId,
        gscSiteUrl: siteUrl,
        gscPathPrefix: pathPrefix,
        days: ga4Days,
      },
    });
    const output = cli.json
      ? `${JSON.stringify(doctorResult, null, 2)}\n`
      : formatDoctorOutput(doctorResult);
    if (cli.out) {
      const outPath = path.resolve(cwd, cli.out);
      fs.mkdirSync(path.dirname(outPath), { recursive: true });
      fs.writeFileSync(outPath, output, "utf8");
    } else {
      process.stdout.write(output);
    }
    return cli.strict && !doctorResult.ready ? 1 : 0;
  }

  if (!config.keyPath) {
    throw new Error(
      "Missing service account key path (SPECMATRIX_GCP_SA_KEY_PATH or GOOGLE_APPLICATION_CREDENTIALS). Run `npm run report:telemetry:doctor` and see ops/TELEMETRY-SETUP.md."
    );
  }

  const sa = loadServiceAccountFromFile(config.keyPath, cwd);

  if (cli.all) {
    const projects = resolvePortfolioProjects({ cwd, env, cli });
    const scopes = [];
    if (projects.some((p) => Boolean(p.propertyId))) scopes.push(GA4_READONLY_SCOPE);
    if (projects.some((p) => Boolean(p.siteUrl))) scopes.push(GSC_READONLY_SCOPE);
    if (scopes.length === 0) {
      throw new Error(
        "No GA4 property ID or GSC site URL is configured across portfolio projects. Configure .env.telemetry.local."
      );
    }

    const accessToken = await exchangeJwtForAccessToken(sa, scopes);
    const results = await fetchPortfolioTelemetry({
      accessToken,
      projects,
      ga4Days,
      gscDays,
      inspectUrl: cli.inspect,
      secrets: [sa.private_key],
    });

    const allErrors = results.flatMap((p) => p.errors.map((e) => `${p.name}: ${e}`));
    const generatedAt = new Date().toISOString();
    const output = cli.json
      ? `${JSON.stringify(
          {
            mode: "portfolio",
            generatedAt,
            days: { ga4: ga4Days, gsc: gscDays },
            projects: results.map((p) => ({
              id: p.id,
              name: p.name,
              siteUrl: p.siteUrl,
              pathPrefix: p.pathPrefix || null,
              propertyId: p.propertyId || null,
              ga4: p.ga4,
              gsc: p.gsc,
              gate: p.gate,
              errors: p.errors,
            })),
            errors: allErrors,
          },
          null,
          2
        )}\n`
      : formatPortfolioMarkdownReport({
          projects: results,
          ga4Days,
          gscDays,
        });

    if (cli.out) {
      const outPath = path.resolve(cwd, cli.out);
      fs.mkdirSync(path.dirname(outPath), { recursive: true });
      fs.writeFileSync(outPath, output, "utf8");
      process.stdout.write(
        `[telemetry] Wrote portfolio report to ${cli.out} (projects=${results.length}, errors=${allErrors.length})\n`
      );
    } else {
      process.stdout.write(output);
    }

    const allFailed =
      results.length > 0 && results.every((p) => p.ga4 === null && p.gsc === null && p.errors.length > 0);
    return allFailed ? 1 : 0;
  }

  const scopes = [];
  if (propertyId) scopes.push(GA4_READONLY_SCOPE);
  if (siteUrl) scopes.push(GSC_READONLY_SCOPE);
  if (scopes.length === 0) {
    throw new Error(
      "Neither GA4 property ID nor GSC site URL is configured. Pass --property or --site, or configure .env.telemetry.local."
    );
  }

  const accessToken = await exchangeJwtForAccessToken(sa, scopes);
  const errors = [];
  let ga4 = null;
  let gsc = null;

  const tasks = [];
  if (propertyId) {
    tasks.push(
      fetchGa4Summary({ accessToken, propertyId, days: ga4Days })
        .then((res) => {
          ga4 = res;
        })
        .catch((err) => {
          errors.push(`GA4: ${sanitizeSecretText(err.message, [sa.private_key, accessToken])}`);
        })
    );
  }
  if (siteUrl) {
    tasks.push(
      fetchGscSummary({
        accessToken,
        siteUrl,
        days: gscDays,
        inspectUrl: cli.inspect,
        pathPrefix,
      })
        .then((res) => {
          gsc = res;
        })
        .catch((err) => {
          errors.push(`GSC: ${sanitizeSecretText(err.message, [sa.private_key, accessToken])}`);
        })
    );
  }

  await Promise.all(tasks);

  const gate = evaluateKpiGate({
    ga4,
    gsc,
    submittedUrls: config.sitemapExpectedUrls,
    pilotDaysElapsed,
  });

  const generatedAt = new Date().toISOString();
  const output = cli.json
    ? `${JSON.stringify(
        {
          generatedAt,
          siteUrl,
          pathPrefix: pathPrefix || null,
          propertyId: propertyId || null,
          days: { ga4: ga4Days, gsc: gscDays },
          ga4,
          gsc,
          gate,
          errors,
        },
        null,
        2
      )}\n`
    : formatMarkdownReport({
        ga4,
        gsc,
        gate,
        siteUrl,
        pathPrefix,
        propertyId,
        days: ga4Days,
        errors,
      });

  if (cli.out) {
    const outPath = path.resolve(cwd, cli.out);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, output, "utf8");
    process.stdout.write(`[telemetry] Wrote report to ${cli.out} (verdict=${gate.verdict})\n`);
  } else {
    process.stdout.write(output);
  }

  return ga4 === null && gsc === null && errors.length > 0 ? 1 : 0;
}

function isDirectRun(metaUrl) {
  if (!process.argv[1]) return false;
  const a = path.resolve(fileURLToPath(metaUrl));
  const b = path.resolve(process.argv[1]);
  return process.platform === "win32" ? a.toLowerCase() === b.toLowerCase() : a === b;
}

if (isDirectRun(import.meta.url)) {
  runCli()
    .then((code) => {
      if (code !== 0) process.exit(code);
    })
    .catch((err) => {
      console.error("[telemetry] Error:", sanitizeSecretText(err?.message || String(err)));
      process.exit(1);
    });
}
