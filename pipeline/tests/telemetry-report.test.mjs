import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import {
  DEFAULT_GSC_SITE_URL,
  DEFAULT_GSC_PATH_PREFIX,
  DEFAULT_PIN2PIN_GSC_SITE_URL,
  DEFAULT_TELEMETRY_DAYS,
  DEFAULT_SITEMAP_EXPECTED_URLS,
  OAUTH_TOKEN_URL,
  GA4_READONLY_SCOPE,
  GSC_READONLY_SCOPE,
  parseDotEnv,
  loadTelemetryConfig,
  createServiceAccountJwt,
  exchangeJwtForAccessToken,
  fetchGa4Summary,
  fetchGscSummary,
  evaluateKpiGate,
  formatMarkdownReport,
  resolvePortfolioProjects,
  fetchPortfolioTelemetry,
  formatPortfolioMarkdownReport,
  parseCliArgs,
  runDoctorCheck,
  deriveSitemapExpectedUrls,
} from "../../ops/telemetry-report.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..", "..");
const TELEMETRY_CLI_PATH = path.join(REPO_ROOT, "ops", "telemetry-report.mjs");

const FORBIDDEN_DISPLAY_RE = /\bNaN\b|\bundefined\b|\bInfinity\b|\[object Object\]/;

function buildSanitizedChildEnv(overrides = {}) {
  const env = { ...process.env };
  const keysToClear = [
    "SPECMATRIX_GCP_SA_KEY_PATH",
    "GOOGLE_APPLICATION_CREDENTIALS",
    "SPECMATRIX_GA4_PROPERTY_ID",
    "SPECMATRIX_GSC_SITE_URL",
    "SPECMATRIX_GSC_PATH_PREFIX",
    "SPECMATRIX_TELEMETRY_DAYS",
    "SPECMATRIX_GA4_DAYS",
    "SPECMATRIX_SITEMAP_EXPECTED_URLS",
    "SPECMATRIX_PILOT_DAYS_ELAPSED",
    "PIN2PIN_GSC_SITE_URL",
    "PIN2PIN_GSC_PATH_PREFIX",
    "PIN2PIN_GA4_PROPERTY_ID",
    "PIN2PIN_SITEMAP_EXPECTED_URLS",
    "PIN2PIN_PILOT_DAYS_ELAPSED",
  ];
  for (const key of keysToClear) {
    delete env[key];
  }
  return { ...env, ...overrides };
}

function makeMockResponse({ ok = true, status = 200, json = null, text = null } = {}) {
  const rawText = text !== null ? text : json !== null ? JSON.stringify(json) : "";
  return {
    ok,
    status,
    async text() {
      return rawText;
    },
    async json() {
      return json !== null ? json : JSON.parse(rawText);
    },
  };
}

function extractPemBodyLines(pem) {
  return pem
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length >= 24 && !line.startsWith("-----"));
}

// =============================================================================
// 1. parseDotEnv & loadTelemetryConfig
// =============================================================================

describe("parseDotEnv", () => {
  it("strips UTF-8 BOM, CR/LF, comments, quotes, export prefixes, and preserves URL fragments", () => {
    const raw = [
      "\uFEFF# Top-level comment",
      "   # Indented comment",
      "",
      "SPECMATRIX_GA4_PROPERTY_ID=properties/123456789 # inline comment",
      'export SPECMATRIX_GSC_SITE_URL="https://example.org/site/#anchor"',
      "SINGLE_QUOTED='value with # hash and spaces'",
      'ESCAPED_DOUBLE="line1\\nline2\\t\\"quoted\\"\\\\end"',
      "EMPTY_VALUE=",
      "INVALID-KEY=ignored",
      "NO_EQUALS_LINE",
      "UNQUOTED_FRAGMENT=https://example.org/docs#overview",
    ].join("\r\n");

    const parsed = parseDotEnv(raw);

    assert.equal(parsed.SPECMATRIX_GA4_PROPERTY_ID, "properties/123456789");
    assert.equal(parsed.SPECMATRIX_GSC_SITE_URL, "https://example.org/site/#anchor");
    assert.equal(parsed.SINGLE_QUOTED, "value with # hash and spaces");
    assert.equal(parsed.ESCAPED_DOUBLE, 'line1\nline2\t"quoted"\\end');
    assert.equal(parsed.EMPTY_VALUE, "");
    assert.equal(parsed.UNQUOTED_FRAGMENT, "https://example.org/docs#overview");
    assert.equal("INVALID-KEY" in parsed, false);
    assert.equal("NO_EQUALS_LINE" in parsed, false);
  });

  it("returns an empty object for empty or non-string inputs", () => {
    assert.deepEqual(parseDotEnv(""), {});
    assert.deepEqual(parseDotEnv(null), {});
    assert.deepEqual(parseDotEnv(undefined), {});
  });
});

describe("loadTelemetryConfig", () => {
  let tmpDir;

  before(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "specmatrix-telemetry-cfg-"));
  });

  after(() => {
    if (tmpDir && fs.existsSync(tmpDir)) {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("returns sensible defaults when neither env files nor process env are set", () => {
    const emptyDir = path.join(tmpDir, "empty-case");
    fs.mkdirSync(emptyDir, { recursive: true });

    const cfg = loadTelemetryConfig({ cwd: emptyDir, env: {} });
    assert.deepEqual(cfg, {
      keyPath: "",
      ga4PropertyId: "",
      gscSiteUrl: DEFAULT_GSC_SITE_URL,
      gscPathPrefix: DEFAULT_GSC_PATH_PREFIX,
      days: DEFAULT_TELEMETRY_DAYS,
      sitemapExpectedUrls: DEFAULT_SITEMAP_EXPECTED_URLS,
    });
  });

  it("merges ops/.env.telemetry.local < .env.telemetry.local < process env in strict priority order", () => {
    const projectDir = path.join(tmpDir, "priority-case");
    fs.mkdirSync(path.join(projectDir, "ops"), { recursive: true });

    fs.writeFileSync(
      path.join(projectDir, "ops", ".env.telemetry.local"),
      [
        "# Ops fallback config",
        'GOOGLE_APPLICATION_CREDENTIALS="secrets/ops-sa.json"',
        "SPECMATRIX_GA4_PROPERTY_ID=properties/111111111",
        "SPECMATRIX_GSC_SITE_URL=https://ops.example.org/",
        "SPECMATRIX_GSC_PATH_PREFIX=/ops-sub/",
        "SPECMATRIX_TELEMETRY_DAYS=14",
        "SPECMATRIX_SITEMAP_EXPECTED_URLS=300",
      ].join("\n"),
      "utf8"
    );

    fs.writeFileSync(
      path.join(projectDir, ".env.telemetry.local"),
      [
        "# Root local config overrides ops/",
        "SPECMATRIX_GCP_SA_KEY_PATH='secrets/root-sa.json'",
        "SPECMATRIX_GA4_PROPERTY_ID=properties/222222222 # strip prefix",
        "SPECMATRIX_GSC_PATH_PREFIX=/specmatrix-global/",
        "SPECMATRIX_TELEMETRY_DAYS=21",
      ].join("\r\n"),
      "utf8"
    );

    // 1) File precedence only (.env.telemetry.local overrides ops/.env.telemetry.local)
    const fromFiles = loadTelemetryConfig({ cwd: projectDir, env: {} });
    assert.equal(fromFiles.keyPath, "secrets/root-sa.json");
    assert.equal(fromFiles.ga4PropertyId, "222222222");
    assert.equal(fromFiles.gscSiteUrl, "https://ops.example.org/");
    assert.equal(fromFiles.gscPathPrefix, "/specmatrix-global/");
    assert.equal(fromFiles.days, 21);
    assert.equal(fromFiles.sitemapExpectedUrls, 300);

    // 2) Caller env takes strict precedence over all local files
    const fromEnvOverride = loadTelemetryConfig({
      cwd: projectDir,
      env: {
        SPECMATRIX_GCP_SA_KEY_PATH: "secrets/env-override.json",
        SPECMATRIX_GA4_PROPERTY_ID: "PROPERTIES/999888777",
        SPECMATRIX_GSC_SITE_URL: "sc-domain:example.org",
        SPECMATRIX_GSC_PATH_PREFIX: "/custom-prefix/",
        SPECMATRIX_TELEMETRY_DAYS: "30",
        SPECMATRIX_SITEMAP_EXPECTED_URLS: "512",
      },
    });
    assert.equal(fromEnvOverride.keyPath, "secrets/env-override.json");
    assert.equal(fromEnvOverride.ga4PropertyId, "999888777");
    assert.equal(fromEnvOverride.gscSiteUrl, "sc-domain:example.org");
    assert.equal(fromEnvOverride.gscPathPrefix, "/custom-prefix/");
    assert.equal(fromEnvOverride.days, 30);
    assert.equal(fromEnvOverride.sitemapExpectedUrls, 512);

    // 3) GOOGLE_APPLICATION_CREDENTIALS fallback works when SPECMATRIX_GCP_SA_KEY_PATH is absent
    const fallbackDir = path.join(tmpDir, "gac-fallback");
    fs.mkdirSync(fallbackDir, { recursive: true });
    const gacOnly = loadTelemetryConfig({
      cwd: fallbackDir,
      env: { GOOGLE_APPLICATION_CREDENTIALS: "secrets/gac-only.json" },
    });
    assert.equal(gacOnly.keyPath, "secrets/gac-only.json");
  });
});

// =============================================================================
// 2. createServiceAccountJwt (Ephemeral RSA-2048 Keypair at Runtime)
// =============================================================================

describe("createServiceAccountJwt", () => {
  let publicKey;
  let privateKey;
  const serviceAccountEmail = "telemetry-reader@specmatrix-example.iam.gserviceaccount.com";

  before(() => {
    const pair = crypto.generateKeyPairSync("rsa", {
      modulusLength: 2048,
      publicKeyEncoding: { type: "spki", format: "pem" },
      privateKeyEncoding: { type: "pkcs8", format: "pem" },
    });
    publicKey = pair.publicKey;
    privateKey = pair.privateKey;
  });

  it("produces a valid RS256 JWT whose header, payload, and RSA-SHA256 signature verify cryptographically", () => {
    const fixedNow = 1764681600;
    const scopes = [GA4_READONLY_SCOPE, GSC_READONLY_SCOPE];

    const jwt = createServiceAccountJwt(
      { client_email: serviceAccountEmail, private_key: privateKey },
      scopes,
      fixedNow
    );

    const parts = jwt.split(".");
    assert.equal(parts.length, 3, "JWT must have header.payload.signature");
    const [encodedHeader, encodedPayload, encodedSig] = parts;

    const header = JSON.parse(Buffer.from(encodedHeader, "base64url").toString("utf8"));
    const payload = JSON.parse(Buffer.from(encodedPayload, "base64url").toString("utf8"));

    assert.deepEqual(header, { alg: "RS256", typ: "JWT" });
    assert.deepEqual(payload, {
      iss: serviceAccountEmail,
      scope: `${GA4_READONLY_SCOPE} ${GSC_READONLY_SCOPE}`,
      aud: OAUTH_TOKEN_URL,
      iat: fixedNow,
      exp: fixedNow + 3600,
    });

    const signingInput = Buffer.from(`${encodedHeader}.${encodedPayload}`, "utf8");
    const signature = Buffer.from(encodedSig, "base64url");
    assert.equal(
      crypto.verify("RSA-SHA256", signingInput, publicKey, signature),
      true,
      "RS256 signature must verify with the matching RSA-2048 public key"
    );

    // Tampered payload must fail cryptographic verification
    const tamperedInput = Buffer.from(`${encodedHeader}.${encodedPayload}x`, "utf8");
    assert.equal(crypto.verify("RSA-SHA256", tamperedInput, publicKey, signature), false);
  });

  it("supports escaped \\n newlines in private_key and space-delimited scope strings", () => {
    const escapedPrivateKey = privateKey.replace(/\n/g, "\\n");
    const fixedNow = 1764685200;

    const jwt = createServiceAccountJwt(
      { client_email: serviceAccountEmail, private_key: escapedPrivateKey },
      `  ${GA4_READONLY_SCOPE}   ${GSC_READONLY_SCOPE} `,
      fixedNow
    );

    const [encodedHeader, encodedPayload, encodedSig] = jwt.split(".");
    const payload = JSON.parse(Buffer.from(encodedPayload, "base64url").toString("utf8"));
    assert.equal(payload.scope, `${GA4_READONLY_SCOPE} ${GSC_READONLY_SCOPE}`);

    const ok = crypto.verify(
      "RSA-SHA256",
      Buffer.from(`${encodedHeader}.${encodedPayload}`, "utf8"),
      publicKey,
      Buffer.from(encodedSig, "base64url")
    );
    assert.equal(ok, true);
  });

  it("rejects invalid service account fields, empty scopes, or corrupted RSA keys cleanly", () => {
    assert.throws(
      () => createServiceAccountJwt(null, [GA4_READONLY_SCOPE]),
      /expected an object/i
    );
    assert.throws(
      () => createServiceAccountJwt({ client_email: "not-an-email", private_key: privateKey }, [GA4_READONLY_SCOPE]),
      /client_email/i
    );
    assert.throws(
      () => createServiceAccountJwt({ client_email: serviceAccountEmail, private_key: "missing-pem" }, [GA4_READONLY_SCOPE]),
      /private_key/i
    );
    assert.throws(
      () => createServiceAccountJwt({ client_email: serviceAccountEmail, private_key: privateKey }, []),
      /scopes/i
    );
    assert.throws(
      () => createServiceAccountJwt({ client_email: serviceAccountEmail, private_key: privateKey }, [GA4_READONLY_SCOPE], Number.NaN),
      /nowSec/i
    );

    // Corrupt a runtime-generated key body without leaking it in errors
    const lines = privateKey.split("\n");
    lines[2] = "AAAA_CORRUPTED_KEY_MATERIAL_AAAA";
    const brokenKey = lines.join("\n");
    assert.throws(
      () => createServiceAccountJwt({ client_email: serviceAccountEmail, private_key: brokenKey }, [GA4_READONLY_SCOPE]),
      /Failed to sign service account JWT/i
    );
  });
});

// =============================================================================
// 3. exchangeJwtForAccessToken
// =============================================================================

describe("exchangeJwtForAccessToken", () => {
  let publicKey;
  let privateKey;
  const saEmail = "oauth-tester@specmatrix-example.iam.gserviceaccount.com";

  before(() => {
    const pair = crypto.generateKeyPairSync("rsa", {
      modulusLength: 2048,
      publicKeyEncoding: { type: "spki", format: "pem" },
      privateKeyEncoding: { type: "pkcs8", format: "pem" },
    });
    publicKey = pair.publicKey;
    privateKey = pair.privateKey;
  });

  it("posts form-urlencoded JWT assertion and returns trimmed access_token on success", async () => {
    let capturedUrl = null;
    let capturedOptions = null;

    const mockFetch = async (url, options) => {
      capturedUrl = url;
      capturedOptions = options;
      return makeMockResponse({
        ok: true,
        status: 200,
        json: { access_token: "  mock-bearer-token-success-001  ", expires_in: 3600, token_type: "Bearer" },
      });
    };

    const token = await exchangeJwtForAccessToken(
      { client_email: saEmail, private_key: privateKey },
      [GA4_READONLY_SCOPE, GSC_READONLY_SCOPE],
      mockFetch
    );

    assert.equal(token, "mock-bearer-token-success-001");
    assert.equal(capturedUrl, OAUTH_TOKEN_URL);
    assert.equal(capturedOptions.method, "POST");
    assert.equal(capturedOptions.headers["Content-Type"], "application/x-www-form-urlencoded");

    const params = new URLSearchParams(capturedOptions.body);
    assert.equal(params.get("grant_type"), "urn:ietf:params:oauth:grant-type:jwt-bearer");

    const assertion = params.get("assertion");
    assert.ok(assertion, "assertion must be present in form body");
    const [h, p, s] = assertion.split(".");
    assert.equal(
      crypto.verify("RSA-SHA256", Buffer.from(`${h}.${p}`, "utf8"), publicKey, Buffer.from(s, "base64url")),
      true
    );
  });

  it("sanitizes HTTP error responses so private keys, PEM lines, JWTs, and Bearer tokens NEVER leak", async () => {
    const pemBodyLines = extractPemBodyLines(privateKey);
    assert.ok(pemBodyLines.length > 0, "ephemeral RSA key must contain PEM body lines");
    const leakedSnippet = pemBodyLines[0];
    const syntheticGoogleToken = ["ya29", "syntheticMockSecretValue987654321"].join(".");

    let capturedAssertion = "";
    const mockFetch = async (_url, options) => {
      capturedAssertion = new URLSearchParams(options.body).get("assertion") || "";
      return makeMockResponse({
        ok: false,
        status: 400,
        json: {
          error: "invalid_grant",
          error_description: `Bad grant: key=${privateKey} chunk=${leakedSnippet} jwt=${capturedAssertion} tok=${syntheticGoogleToken} Bearer secretBearer123456`,
        },
      });
    };

    await assert.rejects(
      () =>
        exchangeJwtForAccessToken(
          { client_email: saEmail, private_key: privateKey },
          [GA4_READONLY_SCOPE],
          mockFetch
        ),
      (err) => {
        assert.equal(err.status, 400);
        assert.match(err.message, /HTTP 400/);
        assert.equal(err.message.includes(privateKey), false, "full private key must never leak");
        assert.equal(err.message.includes(leakedSnippet), false, "PEM body line must never leak");
        assert.equal(err.message.includes("PRIVATE KEY"), false, "PEM header must never leak");
        assert.equal(err.message.includes(capturedAssertion), false, "signed JWT assertion must never leak");
        assert.equal(err.message.includes(syntheticGoogleToken), false, "Google access token must never leak");
        assert.equal(err.message.includes("secretBearer123456"), false, "Bearer token must never leak");
        return true;
      }
    );
  });

  it("sanitizes network errors and rejects responses missing access_token", async () => {
    const pemLine = extractPemBodyLines(privateKey)[0];
    const failingFetch = async () => {
      throw new Error(`ECONNRESET while sending ${pemLine}`);
    };

    await assert.rejects(
      () =>
        exchangeJwtForAccessToken(
          { client_email: saEmail, private_key: privateKey },
          [GA4_READONLY_SCOPE],
          failingFetch
        ),
      (err) => {
        assert.match(err.message, /Google OAuth2 token request failed/);
        assert.equal(err.message.includes(pemLine), false);
        return true;
      }
    );

    const emptyTokenFetch = async () =>
      makeMockResponse({ ok: true, status: 200, json: { token_type: "Bearer" } });

    await assert.rejects(
      () =>
        exchangeJwtForAccessToken(
          { client_email: saEmail, private_key: privateKey },
          [GA4_READONLY_SCOPE],
          emptyTokenFetch
        ),
      /omitted access_token/i
    );
  });
});

// =============================================================================
// 4. fetchGa4Summary & fetchGscSummary
// =============================================================================

describe("fetchGa4Summary", () => {
  it("parses totals, channels, top 5 countries, top 10 pages, and affiliate_click counts", async () => {
    const calls = [];
    const mockFetch = async (url, options) => {
      const body = JSON.parse(options.body);
      calls.push({ url, headers: options.headers, body });

      const dimName = body.dimensions?.[0]?.name || null;

      if (!dimName) {
        return makeMockResponse({
          json: {
            metricHeaders: [
              { name: "activeUsers" },
              { name: "screenPageViews" },
              { name: "sessions" },
              { name: "eventCount" },
              { name: "keyEvents" },
            ],
            rows: [
              {
                metricValues: [
                  { value: "420" },
                  { value: "1260" },
                  { value: "500" },
                  { value: "3890" },
                  { value: "64" },
                ],
              },
            ],
          },
        });
      }

      if (dimName === "sessionDefaultChannelGroup") {
        return makeMockResponse({
          json: {
            metricHeaders: [{ name: "sessions" }, { name: "activeUsers" }, { name: "screenPageViews" }],
            rows: [
              {
                dimensionValues: [{ value: "Organic Search" }],
                metricValues: [{ value: "350" }, { value: "300" }, { value: "900" }],
              },
              {
                dimensionValues: [{ value: "Direct" }],
                metricValues: [{ value: "150" }, { value: "120" }, { value: "360" }],
              },
            ],
          },
        });
      }

      if (dimName === "country") {
        return makeMockResponse({
          json: {
            metricHeaders: [{ name: "activeUsers" }, { name: "sessions" }, { name: "screenPageViews" }],
            rows: [
              { dimensionValues: [{ value: "United States" }], metricValues: [{ value: "210" }, { value: "240" }, { value: "640" }] },
              { dimensionValues: [{ value: "South Korea" }], metricValues: [{ value: "130" }, { value: "150" }, { value: "380" }] },
              { dimensionValues: [{ value: "Japan" }], metricValues: [{ value: "40" }, { value: "50" }, { value: "120" }] },
              { dimensionValues: [{ value: "Germany" }], metricValues: [{ value: "20" }, { value: "30" }, { value: "60" }] },
              { dimensionValues: [{ value: "Canada" }], metricValues: [{ value: "15" }, { value: "20" }, { value: "45" }] },
              { dimensionValues: [{ value: "United Kingdom" }], metricValues: [{ value: "5" }, { value: "10" }, { value: "15" }] },
            ],
          },
        });
      }

      if (dimName === "pagePath") {
        return makeMockResponse({
          json: {
            metricHeaders: [{ name: "screenPageViews" }, { name: "activeUsers" }, { name: "sessions" }],
            rows: [
              {
                dimensionValues: [{ value: "/specmatrix-global/en/wattcheck/item/anker-prime-27650mah-250w/" }],
                metricValues: [{ value: "410" }, { value: "180" }, { value: "210" }],
              },
              {
                dimensionValues: [{ value: "/specmatrix-global/ko/puregram/matrix/energy-gels/" }],
                metricValues: [{ value: "290" }, { value: "110" }, { value: "130" }],
              },
            ],
          },
        });
      }

      if (dimName === "eventName") {
        assert.equal(body.dimensionFilter?.filter?.stringFilter?.value, "affiliate_click");
        return makeMockResponse({
          json: {
            metricHeaders: [{ name: "eventCount" }],
            rows: [
              {
                dimensionValues: [{ value: "affiliate_click" }],
                metricValues: [{ value: "112" }],
              },
            ],
          },
        });
      }

      throw new Error(`Unexpected GA4 dimension: ${dimName}`);
    };

    const summary = await fetchGa4Summary({
      accessToken: "mock-ga4-token-xyz",
      propertyId: "properties/456789012",
      days: 14,
      fetchImpl: mockFetch,
    });

    assert.equal(calls.length, 5);
    assert.equal(
      calls[0].url,
      "https://analyticsdata.googleapis.com/v1beta/properties/456789012:runReport"
    );
    assert.equal(calls[0].headers.Authorization, "Bearer mock-ga4-token-xyz");
    assert.deepEqual(calls[0].body.dateRanges, [{ startDate: "14daysAgo", endDate: "today" }]);

    assert.equal(summary.propertyId, "456789012");
    assert.equal(summary.days, 14);
    assert.deepEqual(summary.totals, {
      activeUsers: 420,
      screenPageViews: 1260,
      sessions: 500,
      eventCount: 3890,
      keyEvents: 64,
    });
    assert.equal(summary.channels.length, 2);
    assert.equal(summary.channels[0].channel, "Organic Search");
    assert.equal(summary.channels[0].sessions, 350);
    assert.equal(summary.topCountries.length, 5, "topCountries must cap at 5");
    assert.equal(summary.topCountries[0].country, "United States");
    assert.equal(summary.topPages.length, 2);
    assert.equal(summary.affiliateClicks, 112);
  });

  it("throws actionable 403/404 errors on first request without leaking accessToken", async () => {
    let callCount = 0;
    const secretToken = "mock-secret-ga4-access-token-99999";

    const mock403 = async () => {
      callCount += 1;
      return makeMockResponse({
        ok: false,
        status: 403,
        json: {
          error: {
            code: 403,
            message: `User does not have sufficient permissions for property (Bearer ${secretToken})`,
          },
        },
      });
    };

    await assert.rejects(
      () =>
        fetchGa4Summary({
          accessToken: secretToken,
          propertyId: "456789012",
          days: 7,
          fetchImpl: mock403,
        }),
      (err) => {
        assert.equal(err.status, 403);
        assert.match(err.message, /GA4 Data API HTTP 403/);
        assert.match(err.message, /Viewer/i);
        assert.match(err.message, /Google Analytics Data API/i);
        assert.equal(err.message.includes(secretToken), false, "accessToken must never leak");
        return true;
      }
    );
    assert.equal(callCount, 1, "403 should fail fast on totals request");

    const mock404 = async () =>
      makeMockResponse({
        ok: false,
        status: 404,
        json: { error: { code: 404, message: "Property not found" } },
      });

    await assert.rejects(
      () =>
        fetchGa4Summary({
          accessToken: secretToken,
          propertyId: "999999999",
          days: 7,
          fetchImpl: mock404,
        }),
      (err) => {
        assert.equal(err.status, 404);
        assert.match(err.message, /numeric GA4 Property ID/i);
        return true;
      }
    );
  });
});

describe("fetchGscSummary", () => {
  const siteUrl = DEFAULT_GSC_SITE_URL;
  const encodedSite = encodeURIComponent(siteUrl);

  function buildGscMock(calls) {
    return async (url, options) => {
      calls.push({ url, method: options.method, headers: options.headers, body: options.body ? JSON.parse(options.body) : null });

      if (url.endsWith(`/sites/${encodedSite}/sitemaps`)) {
        return makeMockResponse({
          json: {
            sitemap: [
              {
                path: `${siteUrl}sitemap-index.xml`,
                isSitemapsIndex: true,
                isPending: false,
                lastDownloaded: "2026-12-02T06:00:00Z",
                warnings: "0",
                errors: "0",
                contents: [{ type: "web", submitted: "257", indexed: "212" }],
              },
              {
                path: `${siteUrl}sitemap-wattcheck-en.xml`,
                isSitemapsIndex: false,
                isPending: false,
                lastDownloaded: "2026-12-02T06:05:00Z",
                warnings: "1",
                errors: "0",
                contents: [{ type: "web", submitted: "130", indexed: "110" }],
              },
              {
                path: `${siteUrl}sitemap-puregram-en.xml`,
                isSitemapsIndex: false,
                isPending: false,
                lastDownloaded: "2026-12-02T06:06:00Z",
                warnings: "0",
                errors: "0",
                contents: [{ type: "web", submitted: "127", indexed: "102" }],
              },
            ],
          },
        });
      }

      if (url.endsWith(`/sites/${encodedSite}/searchAnalytics/query`)) {
        const body = JSON.parse(options.body);
        if (!body.dimensions) {
          return makeMockResponse({
            json: {
              rows: [{ clicks: 312, impressions: 14820, ctr: 0.02105, position: 11.4 }],
            },
          });
        }
        if (body.dimensions[0] === "query") {
          return makeMockResponse({
            json: {
              rows: [
                { keys: ["anker prime 27650wh airline"], clicks: 84, impressions: 1200, ctr: 0.07, position: 4.2 },
                { keys: ["maurten gel 100 carb ratio"], clicks: 41, impressions: 950, ctr: 0.0431, position: 7.8 },
              ],
            },
          });
        }
        if (body.dimensions[0] === "page") {
          return makeMockResponse({
            json: {
              rows: [
                {
                  keys: [`${siteUrl}en/wattcheck/item/anker-prime-27650mah-250w/`],
                  clicks: 120,
                  impressions: 2400,
                  ctr: 0.05,
                  position: 5.1,
                },
              ],
            },
          });
        }
      }

      if (url === "https://searchconsole.googleapis.com/v1/urlInspection/index:inspect") {
        return makeMockResponse({
          json: {
            inspectionResult: {
              inspectionResultLink: "https://search.google.com/search-console/inspect?resource_id=example",
              indexStatusResult: {
                verdict: "PASS",
                coverageState: "Submitted and indexed",
                robotsTxtState: "ALLOWED",
                indexingState: "INDEXING_ALLOWED",
                pageFetchState: "SUCCESSFUL",
                lastCrawlTime: "2026-12-01T14:22:00Z",
                googleCanonical: `${siteUrl}en/wattcheck/item/anker-prime-27650mah-250w/`,
                userCanonical: `${siteUrl}en/wattcheck/item/anker-prime-27650mah-250w/`,
                crawledAs: "MOBILE",
              },
            },
          },
        });
      }

      throw new Error(`Unexpected GSC URL: ${url}`);
    };
  }

  it("parses sitemaps without double-counting index+children, searchAnalytics, and optional urlInspection", async () => {
    const callsNoInspect = [];
    const summaryNoInspect = await fetchGscSummary({
      accessToken: "mock-gsc-token-01",
      siteUrl,
      days: 28,
      fetchImpl: buildGscMock(callsNoInspect),
    });

    assert.equal(callsNoInspect.length, 4, "urlInspection must not be called when inspectUrl is omitted");
    assert.equal(summaryNoInspect.urlInspection, null);
    assert.equal(summaryNoInspect.pathPrefix, null);
    assert.equal(summaryNoInspect.sitemapTotals.count, 3);
    assert.equal(summaryNoInspect.sitemapTotals.pendingCount, 0);
    assert.equal(summaryNoInspect.submittedUrls, 257, "must not double-count sitemap-index + children");
    assert.equal(summaryNoInspect.indexedUrls, 212);
    assert.equal(summaryNoInspect.sitemapTotals.warnings, 1);
    for (const call of callsNoInspect.filter((c) => c.url.endsWith("/searchAnalytics/query"))) {
      assert.equal(
        "dimensionFilterGroups" in call.body,
        false,
        "dimensionFilterGroups must not be attached when pathPrefix is empty"
      );
    }
    assert.deepEqual(summaryNoInspect.totals, {
      clicks: 312,
      impressions: 14820,
      ctr: 0.02105,
      position: 11.4,
    });
    assert.equal(summaryNoInspect.topQueries.length, 2);
    assert.equal(summaryNoInspect.topQueries[0].query, "anker prime 27650wh airline");
    assert.equal(summaryNoInspect.topPages.length, 1);

    const callsWithInspect = [];
    const inspectTarget = `${siteUrl}en/wattcheck/item/anker-prime-27650mah-250w/`;
    const summaryWithInspect = await fetchGscSummary({
      accessToken: "mock-gsc-token-01",
      siteUrl,
      days: 28,
      inspectUrl: inspectTarget,
      fetchImpl: buildGscMock(callsWithInspect),
    });

    assert.equal(callsWithInspect.length, 5, "urlInspection must be called when inspectUrl is provided");
    assert.ok(summaryWithInspect.urlInspection);
    assert.equal(summaryWithInspect.urlInspection.inspectionUrl, inspectTarget);
    assert.equal(summaryWithInspect.urlInspection.verdict, "PASS");
    assert.equal(summaryWithInspect.urlInspection.coverageState, "Submitted and indexed");
    assert.equal(summaryWithInspect.urlInspection.robotsTxtState, "ALLOWED");
    assert.equal(summaryWithInspect.urlInspection.googleCanonical, inspectTarget);
  });

  it("applies pathPrefix dimensionFilterGroups to all searchAnalytics calls, filters sitemaps, and counts pendingCount", async () => {
    const rootSiteUrl = "https://kbu3986.github.io/";
    const encodedRoot = encodeURIComponent(rootSiteUrl);
    const prefix = "/specmatrix-global/";
    const calls = [];

    const mockRootFetch = async (url, options) => {
      const parsedBody = options.body ? JSON.parse(options.body) : null;
      calls.push({ url, method: options.method, body: parsedBody });

      if (url.endsWith(`/sites/${encodedRoot}/sitemaps`)) {
        return makeMockResponse({
          json: {
            sitemap: [
              {
                path: "https://kbu3986.github.io/specmatrix-global/sitemap-index.xml",
                isSitemapsIndex: true,
                isPending: true,
                warnings: "0",
                errors: "0",
                contents: [{ type: "web", submitted: "257" }],
              },
              {
                path: "https://kbu3986.github.io/specmatrix-global/sitemap-0.xml",
                isSitemapsIndex: false,
                isPending: false,
                lastDownloaded: "2026-12-02T05:00:00Z",
                warnings: "0",
                errors: "0",
                contents: [{ type: "web", submitted: "257", indexed: "88" }],
              },
              {
                path: "https://kbu3986.github.io/pin2pin-global/sitemap.xml",
                isSitemapsIndex: false,
                isPending: true,
                warnings: "2",
                errors: "1",
                contents: [{ type: "web", submitted: "999", indexed: "500" }],
              },
            ],
          },
        });
      }

      if (url.endsWith(`/sites/${encodedRoot}/searchAnalytics/query`)) {
        if (!parsedBody.dimensions) {
          return makeMockResponse({
            json: { rows: [{ clicks: 19, impressions: 640, ctr: 0.02968, position: 8.5 }] },
          });
        }
        if (parsedBody.dimensions[0] === "query") {
          return makeMockResponse({
            json: { rows: [{ keys: ["specmatrix wattcheck"], clicks: 11, impressions: 300, ctr: 0.0366, position: 6.2 }] },
          });
        }
        if (parsedBody.dimensions[0] === "page") {
          return makeMockResponse({
            json: {
              rows: [
                {
                  keys: ["https://kbu3986.github.io/specmatrix-global/en/"],
                  clicks: 12,
                  impressions: 350,
                  ctr: 0.0342,
                  position: 7.4,
                },
              ],
            },
          });
        }
      }

      throw new Error(`Unexpected URL: ${url}`);
    };

    const summary = await fetchGscSummary({
      accessToken: "mock-gsc-root-token",
      siteUrl: rootSiteUrl,
      days: 28,
      pathPrefix: prefix,
      fetchImpl: mockRootFetch,
    });

    const analyticsCalls = calls.filter((c) => c.url.endsWith("/searchAnalytics/query"));
    assert.equal(analyticsCalls.length, 3, "must make totals, query, and page searchAnalytics calls");
    for (const call of analyticsCalls) {
      assert.deepEqual(call.body.dimensionFilterGroups, [
        {
          filters: [
            {
              dimension: "page",
              operator: "contains",
              expression: prefix,
            },
          ],
        },
      ]);
    }

    assert.equal(summary.pathPrefix, prefix);
    assert.equal(summary.sitemaps.length, 2, "must exclude pin2pin sitemap outside pathPrefix");
    assert.equal(
      summary.sitemaps.every((s) => s.path.includes(prefix)),
      true
    );
    assert.equal(summary.sitemapTotals.count, 2);
    assert.equal(summary.sitemapTotals.pendingCount, 1, "must count only pending sitemaps within pathPrefix");
    assert.equal(summary.sitemapTotals.warnings, 0, "must exclude warnings from filtered-out sitemaps");
    assert.equal(summary.sitemapTotals.errors, 0, "must exclude errors from filtered-out sitemaps");
    assert.equal(summary.submittedUrls, 257);
    assert.equal(summary.indexedUrls, 88);
    assert.equal(summary.totals.clicks, 19);
  });

  it("throws actionable 403/404 errors on sitemaps check without leaking accessToken", async () => {
    let callCount = 0;
    const secretToken = "mock-secret-gsc-token-77777";

    const mock403 = async () => {
      callCount += 1;
      return makeMockResponse({
        ok: false,
        status: 403,
        json: {
          error: {
            code: 403,
            message: `User does not have sufficient permission for site (Bearer ${secretToken})`,
          },
        },
      });
    };

    await assert.rejects(
      () =>
        fetchGscSummary({
          accessToken: secretToken,
          siteUrl,
          fetchImpl: mock403,
        }),
      (err) => {
        assert.equal(err.status, 403);
        assert.match(err.message, /Google Search Console API HTTP 403/);
        assert.match(err.message, /Users and permissions/i);
        assert.match(err.message, /Google Search Console API/i);
        assert.equal(err.message.includes(secretToken), false, "accessToken must never leak");
        return true;
      }
    );
    assert.equal(callCount, 1, "403 should fail fast on sitemaps request");

    const mock404 = async () =>
      makeMockResponse({
        ok: false,
        status: 404,
        json: { error: { code: 404, message: "Site not found" } },
      });

    await assert.rejects(
      () =>
        fetchGscSummary({
          accessToken: secretToken,
          siteUrl: "https://unknown.example.org/",
          fetchImpl: mock404,
        }),
      (err) => {
        assert.equal(err.status, 404);
        assert.match(err.message, /SPECMATRIX_GSC_SITE_URL/i);
        return true;
      }
    );
  });
});

// =============================================================================
// 5. evaluateKpiGate & formatMarkdownReport
// =============================================================================

describe("evaluateKpiGate", () => {
  const sampleGa4 = {
    days: 7,
    totals: {
      activeUsers: 1800,
      screenPageViews: 2800,
      sessions: 2000,
      eventCount: 11200,
      keyEvents: 150,
    },
    channels: [
      { channel: "Organic Search", sessions: 1400, activeUsers: 1250, screenPageViews: 2100 },
      { channel: "Direct", sessions: 600, activeUsers: 550, screenPageViews: 700 },
    ],
    affiliateClicks: 252,
  };

  it("returns GO (Pilot GREEN) when index rate is >= 80% and calculates projected PV & organic share", () => {
    const gate = evaluateKpiGate({
      ga4: sampleGa4,
      gsc: { sitemapTotals: { submitted: 257, indexed: 212 } },
      submittedUrls: 257,
      pilotDaysElapsed: 18,
    });

    assert.equal(gate.verdict, "GO");
    assert.equal(gate.indexRatePct, 82.5);
    assert.equal(gate.monthlyProjectedPv, 12000);
    assert.equal(gate.organicSharePct, 70);
    assert.ok(gate.reasons.length >= 3);
    assert.ok(gate.reasons.some((r) => r.includes("GO")));
    assert.ok(gate.reasons.some((r) => r.includes("100,000")));
  });

  it("returns GO at the exact 80.0% boundary", () => {
    const gate = evaluateKpiGate({
      ga4: sampleGa4,
      gsc: { sitemapTotals: { submitted: 100, indexed: 80 } },
      submittedUrls: 100,
      pilotDaysElapsed: 21,
    });

    assert.equal(gate.verdict, "GO");
    assert.equal(gate.indexRatePct, 80);
  });

  it("returns WAIT during <21-day observation window even when index rate is <50%", () => {
    const gate = evaluateKpiGate({
      ga4: sampleGa4,
      gsc: { sitemapTotals: { submitted: 257, indexed: 90 } },
      submittedUrls: 257,
      pilotDaysElapsed: 10,
    });

    assert.equal(gate.verdict, "WAIT");
    assert.equal(gate.indexRatePct, 35);
    assert.ok(gate.reasons.some((r) => r.includes("10/21일차")));
  });

  it("returns WAIT when index rate is in 50-79% caution band at >=21 days", () => {
    const gateMid = evaluateKpiGate({
      ga4: sampleGa4,
      gsc: { sitemapTotals: { submitted: 100, indexed: 65 } },
      submittedUrls: 100,
      pilotDaysElapsed: 21,
    });
    assert.equal(gateMid.verdict, "WAIT");
    assert.equal(gateMid.indexRatePct, 65);

    const gateBoundary = evaluateKpiGate({
      ga4: sampleGa4,
      gsc: { sitemapTotals: { submitted: 100, indexed: 50 } },
      submittedUrls: 100,
      pilotDaysElapsed: 28,
    });
    assert.equal(gateBoundary.verdict, "WAIT");
    assert.equal(gateBoundary.indexRatePct, 50);
  });

  it("returns FREEZE when index rate is <50% after 21+ pilot days", () => {
    const gate = evaluateKpiGate({
      ga4: sampleGa4,
      gsc: { sitemapTotals: { submitted: 257, indexed: 105 } },
      submittedUrls: 257,
      pilotDaysElapsed: 21,
    });

    assert.equal(gate.verdict, "FREEZE");
    assert.equal(gate.indexRatePct, 40.9);
    assert.ok(gate.reasons.some((r) => r.includes("RELEASE_WAVE_MAX")));
  });

  it("handles missing GA4 or unreported GSC indexed counts without NaN", () => {
    const gate = evaluateKpiGate({
      ga4: null,
      gsc: { sitemapTotals: { submitted: 257, indexed: null } },
      submittedUrls: 257,
      pilotDaysElapsed: 25,
    });

    assert.equal(gate.verdict, "WAIT");
    assert.equal(gate.indexRatePct, null);
    assert.equal(gate.monthlyProjectedPv, null);
    assert.equal(gate.organicSharePct, null);
    assert.ok(gate.reasons.every((r) => !FORBIDDEN_DISPLAY_RE.test(r)));
  });
});

describe("formatMarkdownReport", () => {
  it("renders Korean Markdown tables, escapes pipe characters, and contains zero NaN/undefined", () => {
    const ga4 = {
      propertyId: "456789012",
      days: 7,
      totals: { activeUsers: 420, screenPageViews: 1260, sessions: 500, eventCount: 3890, keyEvents: 64 },
      channels: [
        { channel: "Organic Search", sessions: 350, activeUsers: 300, screenPageViews: 900 },
        { channel: "Direct", sessions: 150, activeUsers: 120, screenPageViews: 360 },
      ],
      topCountries: [{ country: "United States", activeUsers: 210, sessions: 240, screenPageViews: 640 }],
      topPages: [{ pagePath: "/en/wattcheck/item/anker-prime-27650mah-250w/", screenPageViews: 410, activeUsers: 180, sessions: 210 }],
      affiliateClicks: 112,
    };

    const gsc = {
      siteUrl: DEFAULT_GSC_SITE_URL,
      days: 28,
      sitemapTotals: { count: 2, submitted: 257, indexed: 212, hasIndexedCount: true, warnings: 0, errors: 0 },
      submittedUrls: 257,
      indexedUrls: 212,
      totals: { clicks: 312, impressions: 14820, ctr: 0.02105, position: 11.4 },
      sitemaps: [
        {
          path: `${DEFAULT_GSC_SITE_URL}sitemap-index.xml`,
          submitted: 257,
          indexed: 212,
          warnings: 0,
          errors: 0,
          lastDownloaded: "2026-12-02T06:00:00Z",
        },
      ],
      topQueries: [
        { query: "anker prime | 27650 airline", clicks: 84, impressions: 1200, ctr: 0.07, position: 4.2 },
      ],
      topPages: [
        { page: `${DEFAULT_GSC_SITE_URL}en/wattcheck/item/anker-prime-27650mah-250w/`, clicks: 120, impressions: 2400, ctr: 0.05, position: 5.1 },
      ],
      urlInspection: {
        inspectionUrl: `${DEFAULT_GSC_SITE_URL}en/wattcheck/item/anker-prime-27650mah-250w/`,
        verdict: "PASS",
        coverageState: "Submitted and indexed",
        robotsTxtState: "ALLOWED",
        indexingState: "INDEXING_ALLOWED",
        lastCrawlTime: "2026-12-01T14:22:00Z",
        googleCanonical: `${DEFAULT_GSC_SITE_URL}en/wattcheck/item/anker-prime-27650mah-250w/`,
      },
    };

    const gate = evaluateKpiGate({ ga4, gsc, submittedUrls: 257, pilotDaysElapsed: 21 });
    const md = formatMarkdownReport({
      ga4,
      gsc,
      gate,
      siteUrl: DEFAULT_GSC_SITE_URL,
      propertyId: "456789012",
      days: 7,
    });

    assert.equal(FORBIDDEN_DISPLAY_RE.test(md), false, "Markdown must not contain NaN/undefined/Infinity");
    assert.match(md, /# SpecMatrix Global — 헤드리스 텔레메트리 리포트/);
    assert.match(md, /### KPI 게이트 판정/);
    assert.match(md, /\*\*GO\*\*/);
    assert.match(md, /### GA4 트래픽 요약/);
    assert.match(md, /#### 유입 채널별 현황/);
    assert.match(md, /#### 상위 5개 국가/);
    assert.match(md, /#### 상위 10개 페이지/);
    assert.match(md, /### Google Search Console \(GSC\) 요약/);
    assert.match(md, /#### 사이트맵 현황/);
    assert.match(md, /#### 상위 10개 검색어/);
    assert.match(md, /#### 상위 10개 노출 페이지/);
    assert.match(md, /#### URL 색인 검사 결과/);
    assert.match(md, /anker prime \\\| 27650 airline/, "Pipe characters in cells must be escaped");
    assert.match(md, /### 결론/);
  });

  it("renders cleanly when GA4/GSC are missing and includes error warnings and FREEZE conclusion", () => {
    const freezeGate = evaluateKpiGate({
      ga4: null,
      gsc: { sitemapTotals: { submitted: 257, indexed: 60 } },
      submittedUrls: 257,
      pilotDaysElapsed: 22,
    });

    const md = formatMarkdownReport({
      ga4: null,
      gsc: null,
      gate: freezeGate,
      siteUrl: DEFAULT_GSC_SITE_URL,
      propertyId: "",
      days: 7,
      errors: ["GA4: HTTP 403 permission denied"],
    });

    assert.equal(FORBIDDEN_DISPLAY_RE.test(md), false);
    assert.match(md, /### 수집 경고 및 오류/);
    assert.match(md, /GA4: HTTP 403 permission denied/);
    assert.match(md, /\*\*FREEZE\*\*/);
    assert.match(md, /GA4 데이터가 수집되지 않았습니다/);
    assert.match(md, /GSC 데이터가 수집되지 않았습니다/);
  });

  it("displays pathPrefix metadata and pendingCount status in markdown output", () => {
    const gscWithPending = {
      siteUrl: "https://kbu3986.github.io/",
      pathPrefix: "/specmatrix-global/",
      days: 28,
      sitemapTotals: {
        count: 2,
        submitted: 257,
        indexed: null,
        hasIndexedCount: false,
        pendingCount: 1,
        warnings: 0,
        errors: 0,
      },
      submittedUrls: 257,
      indexedUrls: null,
      totals: { clicks: 0, impressions: 12, ctr: 0, position: 19.5 },
      sitemaps: [
        {
          path: "https://kbu3986.github.io/specmatrix-global/sitemap-index.xml",
          isPending: true,
          submitted: 257,
          indexed: null,
          warnings: 0,
          errors: 0,
          lastDownloaded: null,
        },
      ],
      topQueries: [],
      topPages: [],
      urlInspection: null,
    };

    const gate = evaluateKpiGate({ ga4: null, gsc: gscWithPending, submittedUrls: 257, pilotDaysElapsed: 10 });
    const md = formatMarkdownReport({
      ga4: null,
      gsc: gscWithPending,
      gate,
      siteUrl: "https://kbu3986.github.io/",
      pathPrefix: "/specmatrix-global/",
      propertyId: "",
      days: 28,
      errors: [],
    });

    assert.equal(FORBIDDEN_DISPLAY_RE.test(md), false);
    assert.match(md, /\*\*GSC 경로 필터\*\* \| `\/specmatrix-global\/`/);
    assert.match(md, /대기 중\(Pending\)/);
    assert.match(md, /\| Pending \|/);
    assert.match(md, /대기 중 사이트맵 1건/);
    assert.match(md, /미설정으로 건너뜀/);
  });
});

// =============================================================================
// 5b. Multi-Project Portfolio Mode (--all)
// =============================================================================

describe("Portfolio multi-project telemetry (--all)", () => {
  let tmpDir;

  before(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "specmatrix-telemetry-portfolio-"));
  });

  after(() => {
    if (tmpDir && fs.existsSync(tmpDir)) {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("resolves SpecMatrix Global + Pin2Pin Global projects and honors --property none", () => {
    const workDir = path.join(tmpDir, "portfolio-resolve");
    fs.mkdirSync(workDir, { recursive: true });
    fs.writeFileSync(
      path.join(workDir, ".env.telemetry.local"),
      [
        "SPECMATRIX_GA4_PROPERTY_ID=333444555",
        "SPECMATRIX_GSC_SITE_URL=https://kbu3986.github.io/",
        "SPECMATRIX_GSC_PATH_PREFIX=/specmatrix-global/",
      ].join("\n"),
      "utf8"
    );

    const projects = resolvePortfolioProjects({ cwd: workDir, env: {}, cli: {} });
    assert.equal(projects.length, 2);
    assert.equal(projects[0].id, "specmatrix");
    assert.equal(projects[0].name, "SpecMatrix Global");
    assert.equal(projects[0].siteUrl, "https://kbu3986.github.io/");
    assert.equal(projects[0].pathPrefix, "/specmatrix-global/");
    assert.equal(projects[0].propertyId, "333444555");

    assert.equal(projects[1].id, "pin2pin");
    assert.equal(projects[1].name, "Pin2Pin Global");
    assert.equal(projects[1].siteUrl, DEFAULT_PIN2PIN_GSC_SITE_URL);
    assert.equal(projects[1].pathPrefix, "");
    assert.equal(projects[1].propertyId, "", "Pin2Pin GA4 property should default to empty without error");

    // Passing --property "" or none skips GA4 across portfolio without crashing
    const skipped = resolvePortfolioProjects({
      cwd: workDir,
      env: { PIN2PIN_GA4_PROPERTY_ID: "987654321" },
      cli: parseCliArgs(["--all", "--property", "none"]),
    });
    assert.equal(skipped[0].propertyId, "");
    assert.equal(skipped[1].propertyId, "");
  });

  it("fetches both SpecMatrix (GA4 + path-filtered GSC) and Pin2Pin (GSC only when GA4 empty) with 0 errors and formats portfolio markdown", async () => {
    const calls = [];
    const rootSite = "https://kbu3986.github.io/";
    const pinSite = DEFAULT_PIN2PIN_GSC_SITE_URL;
    const encodedRoot = encodeURIComponent(rootSite);
    const encodedPin = encodeURIComponent(pinSite);

    const mockFetch = async (url, options) => {
      const body = options.body ? JSON.parse(options.body) : null;
      calls.push({ url, method: options.method, body });

      if (url.includes("/properties/333444555:runReport")) {
        const dim = body.dimensions?.[0]?.name || null;
        if (!dim) {
          return makeMockResponse({
            json: {
              metricHeaders: [
                { name: "activeUsers" },
                { name: "screenPageViews" },
                { name: "sessions" },
                { name: "eventCount" },
                { name: "keyEvents" },
              ],
              rows: [{ metricValues: [{ value: "25" }, { value: "80" }, { value: "30" }, { value: "240" }, { value: "4" }] }],
            },
          });
        }
        if (dim === "sessionDefaultChannelGroup") {
          return makeMockResponse({
            json: {
              metricHeaders: [{ name: "sessions" }, { name: "activeUsers" }, { name: "screenPageViews" }],
              rows: [{ dimensionValues: [{ value: "Organic Search" }], metricValues: [{ value: "18" }, { value: "15" }, { value: "50" }] }],
            },
          });
        }
        return makeMockResponse({ json: { rows: [] } });
      }

      if (url.endsWith(`/sites/${encodedRoot}/sitemaps`)) {
        return makeMockResponse({
          json: {
            sitemap: [
              {
                path: "https://kbu3986.github.io/specmatrix-global/sitemap-index.xml",
                isSitemapsIndex: true,
                isPending: true,
                warnings: "0",
                errors: "0",
                contents: [{ type: "web", submitted: "257" }],
              },
              {
                path: "https://kbu3986.github.io/pin2pin-global/sitemap.xml",
                isSitemapsIndex: false,
                isPending: false,
                warnings: "0",
                errors: "0",
                contents: [{ type: "web", submitted: "42", indexed: "20" }],
              },
            ],
          },
        });
      }

      if (url.endsWith(`/sites/${encodedRoot}/searchAnalytics/query`)) {
        assert.equal(body.dimensionFilterGroups?.[0]?.filters?.[0]?.expression, "/specmatrix-global/");
        if (!body.dimensions) {
          return makeMockResponse({
            json: { rows: [{ clicks: 5, impressions: 150, ctr: 0.0333, position: 12.1 }] },
          });
        }
        return makeMockResponse({ json: { rows: [] } });
      }

      if (url.endsWith(`/sites/${encodedPin}/sitemaps`)) {
        return makeMockResponse({
          json: {
            sitemap: [
              {
                path: "https://kbu3986.github.io/pin2pin-global/sitemap.xml",
                isSitemapsIndex: false,
                isPending: false,
                lastDownloaded: "2026-12-02T01:00:00Z",
                warnings: "0",
                errors: "0",
                contents: [{ type: "web", submitted: "64", indexed: "52" }],
              },
            ],
          },
        });
      }

      if (url.endsWith(`/sites/${encodedPin}/searchAnalytics/query`)) {
        assert.equal("dimensionFilterGroups" in body, false);
        if (!body.dimensions) {
          return makeMockResponse({
            json: { rows: [{ clicks: 14, impressions: 420, ctr: 0.0333, position: 9.4 }] },
          });
        }
        return makeMockResponse({ json: { rows: [] } });
      }

      throw new Error(`Unexpected portfolio fetch URL: ${url}`);
    };

    const projects = [
      {
        id: "specmatrix",
        name: "SpecMatrix Global",
        siteUrl: rootSite,
        pathPrefix: "/specmatrix-global/",
        propertyId: "333444555",
        sitemapExpectedUrls: 257,
        pilotDaysElapsed: 10,
        ga4EnvVar: "SPECMATRIX_GA4_PROPERTY_ID",
        gscEnvVar: "SPECMATRIX_GSC_SITE_URL",
        kpiDocRef: "docs/05-RISK-AND-KPI-AUDIT.md",
      },
      {
        id: "pin2pin",
        name: "Pin2Pin Global",
        siteUrl: pinSite,
        pathPrefix: "",
        propertyId: "",
        sitemapExpectedUrls: null,
        pilotDaysElapsed: 10,
        ga4EnvVar: "PIN2PIN_GA4_PROPERTY_ID",
        gscEnvVar: "PIN2PIN_GSC_SITE_URL",
        kpiDocRef: null,
      },
    ];

    const results = await fetchPortfolioTelemetry({
      accessToken: "mock-portfolio-token",
      projects,
      ga4Days: 28,
      gscDays: 28,
      fetchImpl: mockFetch,
    });

    assert.equal(results.length, 2);
    assert.deepEqual(results[0].errors, []);
    assert.deepEqual(results[1].errors, []);

    // SpecMatrix has GA4 + filtered GSC (with 1 pending sitemap)
    assert.equal(results[0].ga4.totals.screenPageViews, 80);
    assert.equal(results[0].gsc.sitemapTotals.count, 1);
    assert.equal(results[0].gsc.sitemapTotals.pendingCount, 1);
    assert.equal(results[0].gsc.totals.clicks, 5);
    assert.equal(results[0].gate.verdict, "WAIT");

    // Pin2Pin skipped GA4 cleanly without error and evaluated GO (52/64 = 81.3%)
    assert.equal(results[1].ga4, null);
    assert.equal(results[1].gsc.sitemapTotals.count, 1);
    assert.equal(results[1].gsc.sitemapTotals.pendingCount, 0);
    assert.equal(results[1].gsc.totals.clicks, 14);
    assert.equal(results[1].gate.verdict, "GO");

    const ga4Calls = calls.filter((c) => c.url.includes("analyticsdata.googleapis.com"));
    assert.equal(ga4Calls.length, 5, "only SpecMatrix should invoke GA4 Data API");

    const md = formatPortfolioMarkdownReport({ projects: results, ga4Days: 28, gscDays: 28 });
    assert.equal(FORBIDDEN_DISPLAY_RE.test(md), false, "Portfolio markdown must not contain NaN/undefined");
    assert.match(md, /# 포트폴리오 통합 — 헤드리스 텔레메트리 리포트/);
    assert.match(md, /### 포트폴리오 비교 요약/);
    assert.match(md, /\*\*SpecMatrix Global\*\*/);
    assert.match(md, /\*\*Pin2Pin Global\*\*/);
    assert.match(md, /## SpecMatrix Global/);
    assert.match(md, /## Pin2Pin Global/);
    assert.match(md, /미설정/);
    assert.match(md, /대기 중\(Pending\)/);
    assert.match(md, /수집 오류 0건/);
  });
});

// =============================================================================
// 6. CLI --doctor, parseCliArgs & Secret-Safety Checks
// =============================================================================

describe("CLI --doctor and parseCliArgs", () => {
  let tmpDir;
  let ephemeralPrivateKey;

  before(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "specmatrix-telemetry-cli-"));
    const pair = crypto.generateKeyPairSync("rsa", {
      modulusLength: 2048,
      publicKeyEncoding: { type: "spki", format: "pem" },
      privateKeyEncoding: { type: "pkcs8", format: "pem" },
    });
    ephemeralPrivateKey = pair.privateKey;
  });

  after(() => {
    if (tmpDir && fs.existsSync(tmpDir)) {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("parses CLI flags in both space-separated and equals forms, including --all, --path-prefix, and --property empty/none", () => {
    const parsed = parseCliArgs([
      "--all",
      "--doctor",
      "--strict",
      "--days",
      "14",
      "--pilot-days=21",
      "--property",
      "properties/555444333",
      "--site=https://example.org/",
      "--path-prefix",
      "/specmatrix-global/",
      "--inspect",
      "https://example.org/en/",
      "--json",
      "--out",
      "data/audit/telemetry-report.json",
    ]);

    assert.deepEqual(parsed, {
      all: true,
      doctor: true,
      strict: true,
      help: false,
      json: true,
      days: 14,
      pilotDays: 21,
      property: "555444333",
      site: "https://example.org/",
      pathPrefix: "/specmatrix-global/",
      inspect: "https://example.org/en/",
      out: "data/audit/telemetry-report.json",
    });

    assert.equal(parseCliArgs(["--property", ""]).property, "");
    assert.equal(parseCliArgs(["--property="]).property, "");
    assert.equal(parseCliArgs(["--property", "none"]).property, "");
    assert.equal(parseCliArgs(["--property=NONE"]).property, "");
    assert.equal(parseCliArgs(["--path-prefix="]).pathPrefix, "");
    assert.equal(parseCliArgs(["--path-prefix", "none"]).pathPrefix, "");
    assert.equal(parseCliArgs(["--path-prefix=/sub/"]).pathPrefix, "/sub/");

    assert.throws(() => parseCliArgs(["--days"]), /Missing value for --days/);
    assert.throws(() => parseCliArgs(["--path-prefix"]), /Missing value for --path-prefix/);
  });

  it("exits 0 cleanly on missing-config --doctor run without leaking secrets, and exits 1 with --strict", () => {
    const emptyWorkDir = path.join(tmpDir, "missing-config");
    fs.mkdirSync(emptyWorkDir, { recursive: true });
    const cleanEnv = buildSanitizedChildEnv();

    const res = spawnSync(process.execPath, [TELEMETRY_CLI_PATH, "--doctor"], {
      cwd: emptyWorkDir,
      env: cleanEnv,
      encoding: "utf8",
    });

    assert.equal(res.status, 0, `Expected exit 0, got ${res.status}; stderr=${res.stderr}`);
    assert.equal(res.stderr, "");
    assert.match(res.stdout, /\[telemetry:doctor\]/);
    assert.match(res.stdout, /\[MISSING\] service_account_key/);
    assert.match(res.stdout, /\[MISSING\] ga4_property_id/);
    assert.match(res.stdout, /SETUP REQUIRED/);
    assert.equal(res.stdout.includes("PRIVATE KEY"), false);

    const strictRes = spawnSync(process.execPath, [TELEMETRY_CLI_PATH, "--doctor", "--strict"], {
      cwd: emptyWorkDir,
      env: cleanEnv,
      encoding: "utf8",
    });
    assert.equal(strictRes.status, 1, "--doctor --strict must exit 1 when setup is incomplete");
  });

  it("validates a real ephemeral service account JSON in --doctor --json while redacting secrets and masking emails", () => {
    const readyWorkDir = path.join(tmpDir, "ready-config");
    fs.mkdirSync(readyWorkDir, { recursive: true });

    const keyFilePath = path.join(readyWorkDir, "ephemeral-sa.json");
    const fullEmail = "specmatrix-telemetry@example-proj.iam.gserviceaccount.com";
    fs.writeFileSync(
      keyFilePath,
      JSON.stringify({
        type: "service_account",
        project_id: "example-proj",
        client_email: fullEmail,
        private_key: ephemeralPrivateKey,
      }),
      "utf8"
    );

    const pemLines = extractPemBodyLines(ephemeralPrivateKey);
    const res = spawnSync(process.execPath, [TELEMETRY_CLI_PATH, "--doctor", "--json"], {
      cwd: readyWorkDir,
      env: buildSanitizedChildEnv({
        SPECMATRIX_GCP_SA_KEY_PATH: keyFilePath,
        SPECMATRIX_GA4_PROPERTY_ID: "properties/321654987",
        SPECMATRIX_GSC_SITE_URL: DEFAULT_GSC_SITE_URL,
      }),
      encoding: "utf8",
    });

    assert.equal(res.status, 0, `Expected exit 0, got ${res.status}; stderr=${res.stderr}`);
    assert.equal(res.stdout.includes(ephemeralPrivateKey), false, "private key must never appear in stdout");
    for (const line of pemLines) {
      assert.equal(res.stdout.includes(line), false, "PEM body line must never appear in stdout");
    }
    assert.equal(res.stdout.includes(fullEmail), false, "unmasked email must never appear in stdout");
    assert.equal(res.stdout.includes(keyFilePath), false, "absolute local key path must never appear in stdout");

    const parsed = JSON.parse(res.stdout);
    assert.equal(parsed.ready, true);
    const keyCheck = parsed.checks.find((c) => c.name === "service_account_key");
    assert.equal(keyCheck?.status, "OK");
    assert.match(keyCheck.detail, /spe\*\*\*@example-proj\.iam\.gserviceaccount\.com/);
    const ga4Check = parsed.checks.find((c) => c.name === "ga4_property_id");
    assert.equal(ga4Check?.status, "OK");
    assert.match(ga4Check.detail, /321654987/);
  });

  it("redacts missing key paths and warns on G- measurement IDs in runDoctorCheck", () => {
    const warnDir = path.join(tmpDir, "warn-config");
    fs.mkdirSync(warnDir, { recursive: true });
    const secretFolderName = "never-echo-this-secret-folder-name";

    const result = runDoctorCheck({
      cwd: warnDir,
      env: {
        SPECMATRIX_GCP_SA_KEY_PATH: `${secretFolderName}/missing-sa.json`,
        SPECMATRIX_GA4_PROPERTY_ID: "G-12345ABCDE",
        SPECMATRIX_GSC_SITE_URL: DEFAULT_GSC_SITE_URL,
      },
    });

    assert.equal(result.ready, false);
    const serialized = JSON.stringify(result);
    assert.equal(serialized.includes(secretFolderName), false, "missing key path must be redacted");
    const ga4Check = result.checks.find((c) => c.name === "ga4_property_id");
    assert.equal(ga4Check?.status, "WARN");
    assert.match(ga4Check.detail, /Measurement ID/i);

    // Invalid JSON key file and non-GCP email redaction
    const badJsonPath = path.join(warnDir, "broken-sa.json");
    fs.writeFileSync(badJsonPath, "{not-valid-json", "utf8");
    const badRes = runDoctorCheck({
      cwd: warnDir,
      env: { SPECMATRIX_GCP_SA_KEY_PATH: badJsonPath },
    });
    assert.equal(badRes.ready, false);
    assert.equal(
      badRes.checks.find((c) => c.name === "service_account_key")?.status,
      "INVALID"
    );

    const personalDomainKeyPath = path.join(warnDir, "non-iam-sa.json");
    fs.writeFileSync(
      personalDomainKeyPath,
      JSON.stringify({
        type: "service_account",
        client_email: "operator@example.com",
        private_key: ephemeralPrivateKey,
      }),
      "utf8"
    );
    const maskedRes = runDoctorCheck({
      cwd: warnDir,
      env: { SPECMATRIX_GCP_SA_KEY_PATH: personalDomainKeyPath },
    });
    const maskedStr = JSON.stringify(maskedRes);
    assert.equal(maskedStr.includes("operator@example.com"), false, "non-IAM emails must be redacted");
    assert.match(maskedStr, /\[redacted-email\]/);
  });

  it("handles zero-traffic brand-new sites cleanly in fetchGa4Summary and fetchGscSummary", async () => {
    const emptyFetch = async () => makeMockResponse({ ok: true, status: 200, json: {} });

    const ga4Empty = await fetchGa4Summary({
      accessToken: "mock-empty-token",
      propertyId: "123456789",
      days: 7,
      fetchImpl: emptyFetch,
    });
    assert.deepEqual(ga4Empty.totals, {
      activeUsers: 0,
      screenPageViews: 0,
      sessions: 0,
      eventCount: 0,
      keyEvents: 0,
    });
    assert.deepEqual(ga4Empty.channels, []);
    assert.equal(ga4Empty.affiliateClicks, 0);

    const gscEmpty = await fetchGscSummary({
      accessToken: "mock-empty-token",
      siteUrl: DEFAULT_GSC_SITE_URL,
      days: 28,
      fetchImpl: emptyFetch,
    });
    assert.deepEqual(gscEmpty.totals, { clicks: 0, impressions: 0, ctr: 0, position: 0 });
    assert.equal(gscEmpty.submittedUrls, 0);
    assert.equal(gscEmpty.indexedUrls, null);
    assert.equal(gscEmpty.sitemapTotals.pendingCount, 0);
    assert.deepEqual(gscEmpty.topQueries, []);
    assert.deepEqual(gscEmpty.topPages, []);
  });

  it("allows --property none / '' to skip GA4 and forwards --path-prefix in --doctor --json", () => {
    const cliDir = path.join(tmpDir, "cli-override");
    fs.mkdirSync(cliDir, { recursive: true });
    const keyFilePath = path.join(cliDir, "ephemeral-override-sa.json");
    fs.writeFileSync(
      keyFilePath,
      JSON.stringify({
        type: "service_account",
        project_id: "example-proj",
        client_email: "override-reader@example-proj.iam.gserviceaccount.com",
        private_key: ephemeralPrivateKey,
      }),
      "utf8"
    );

    const res = spawnSync(
      process.execPath,
      [
        TELEMETRY_CLI_PATH,
        "--doctor",
        "--json",
        "--property",
        "none",
        "--site",
        "https://kbu3986.github.io/",
        "--path-prefix",
        "/specmatrix-global/",
      ],
      {
        cwd: cliDir,
        env: buildSanitizedChildEnv({
          SPECMATRIX_GCP_SA_KEY_PATH: keyFilePath,
          SPECMATRIX_GA4_PROPERTY_ID: "321654987",
        }),
        encoding: "utf8",
      }
    );

    assert.equal(res.status, 0, `Expected exit 0, got ${res.status}; stderr=${res.stderr}`);
    const parsed = JSON.parse(res.stdout);
    assert.equal(parsed.ready, true, "GSC + valid key must remain ready even when GA4 is skipped");
    assert.equal(parsed.configSummary.hasGa4PropertyId, false);
    assert.equal(parsed.configSummary.gscSiteUrl, "https://kbu3986.github.io/");
    assert.equal(parsed.configSummary.gscPathPrefix, "/specmatrix-global/");
    const gscCheck = parsed.checks.find((c) => c.name === "gsc_site_url");
    assert.match(gscCheck.detail, /pathPrefix=\/specmatrix-global\//);
  });
});

describe("deriveSitemapExpectedUrls", () => {
  let tmpDir;

  before(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "specmatrix-sitemap-derive-"));
  });

  after(() => {
    if (tmpDir && fs.existsSync(tmpDir)) {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("counts unique URLs from built web/dist/sitemap-index.xml children when present", () => {
    const repo = path.join(tmpDir, "with-dist");
    const dist = path.join(repo, "web", "dist");
    fs.mkdirSync(dist, { recursive: true });
    fs.writeFileSync(
      path.join(dist, "sitemap-index.xml"),
      `<?xml version="1.0"?><sitemapindex><sitemap><loc>https://example.org/sitemap-a.xml</loc></sitemap><sitemap><loc>https://example.org/sitemap-b.xml</loc></sitemap></sitemapindex>`,
      "utf8"
    );
    fs.writeFileSync(
      path.join(dist, "sitemap-a.xml"),
      `<urlset><url><loc>https://example.org/</loc></url><url><loc>https://example.org/en/</loc></url></urlset>`,
      "utf8"
    );
    fs.writeFileSync(
      path.join(dist, "sitemap-b.xml"),
      `<urlset><url><loc>https://example.org/ko/</loc></url><url><loc>https://example.org/en/</loc></url></urlset>`,
      "utf8"
    );

    assert.equal(deriveSitemapExpectedUrls(repo), 3);
    assert.equal(loadTelemetryConfig({ cwd: repo, env: {} }).sitemapExpectedUrls, 3);
  });

  it("derives expected URLs from data/pilot-manifest.json + static pages without double-counting legal routes", () => {
    const repo = path.join(tmpDir, "manifest-only");
    fs.mkdirSync(path.join(repo, "data"), { recursive: true });
    fs.mkdirSync(path.join(repo, "web", "src", "pages", "[locale]", "tools"), { recursive: true });
    fs.writeFileSync(
      path.join(repo, "data", "pilot-manifest.json"),
      JSON.stringify({
        active_locales: ["en", "ko"],
        items: { wattcheck: ["a", "b"], puregram: ["c"] },
        vs_pairs: { wattcheck: [["a", "b"]] },
        matrix_compat: { wattcheck: [{ archetype: "matrix", slug: "power-banks" }] },
        legal_trust: ["about", "methodology", "contact"],
      }),
      "utf8"
    );
    fs.writeFileSync(path.join(repo, "web", "src", "pages", "index.astro"), "", "utf8");
    fs.writeFileSync(path.join(repo, "web", "src", "pages", "404.astro"), "", "utf8");
    fs.writeFileSync(path.join(repo, "web", "src", "pages", "[locale]", "index.astro"), "", "utf8");
    fs.writeFileSync(path.join(repo, "web", "src", "pages", "[locale]", "compare.astro"), "", "utf8");
    fs.writeFileSync(path.join(repo, "web", "src", "pages", "[locale]", "methodology.astro"), "", "utf8");
    fs.writeFileSync(path.join(repo, "web", "src", "pages", "[locale]", "[legal].astro"), "", "utf8");
    fs.writeFileSync(path.join(repo, "web", "src", "pages", "[locale]", "tools", "index.astro"), "", "utf8");

    // 1 root + 2 locales * (3 items + 1 vs + 1 matrix + 3 legal_trust + 3 non-legal static [index, compare, tools/index]) = 1 + 2*11 = 23
    assert.equal(deriveSitemapExpectedUrls(repo), 23);
  });
});
