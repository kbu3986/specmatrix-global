import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const OAUTH_TOKEN_URL = "https://oauth2.googleapis.com/token";
export const GA4_READONLY_SCOPE = "https://www.googleapis.com/auth/analytics.readonly";
export const GSC_READONLY_SCOPE = "https://www.googleapis.com/auth/webmasters.readonly";

export const FALLBACK_SITEMAP_EXPECTED_URLS = 257;

export const PRIVATE_KEY_BLOCK_RE =
  /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g;
export const JWT_TOKEN_RE = /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g;
export const GOOGLE_ACCESS_TOKEN_RE = /\bya29\.[A-Za-z0-9._-]{10,}\b/g;
export const BEARER_TOKEN_RE = /\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi;

export function expandHomePath(filePath) {
  if (!filePath || typeof filePath !== "string") return "";
  const trimmed = filePath.trim();
  if (trimmed === "~") return os.homedir();
  if (trimmed.startsWith("~/") || trimmed.startsWith("~\\")) {
    return path.join(os.homedir(), trimmed.slice(2));
  }
  return trimmed;
}

/**
 * Scrubs private keys, PEM body snippets, JWT assertions, Google tokens,
 * Bearer tokens, and caller-provided secret values from error/log text.
 */
export function sanitizeSecretText(rawText, secrets = []) {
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
    for (const line of normalized.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (trimmed.length >= 16 && out.includes(trimmed)) {
        out = out.split(trimmed).join("[REDACTED]");
      }
    }
  }

  return out.replace(/\s+/g, " ").trim();
}

export async function readResponsePayload(res) {
  if (typeof res?.text === "function") {
    const raw = await res.text();
    if (!raw) return { data: null, raw: "" };
    try {
      return { data: JSON.parse(raw), raw };
    } catch {
      return { data: null, raw };
    }
  }
  if (typeof res?.json === "function") {
    try {
      const data = await res.json();
      return { data, raw: JSON.stringify(data) };
    } catch {
      return { data: null, raw: "" };
    }
  }
  return { data: null, raw: "" };
}

export function extractApiErrorDetail(payload, secrets = []) {
  const data = payload?.data;
  const candidate =
    data?.error_description ||
    data?.error?.message ||
    (typeof data?.error === "string" ? data.error : "") ||
    payload?.raw ||
    "Unknown API error";
  return sanitizeSecretText(String(candidate).slice(0, 300), secrets) || "Unknown API error";
}

export function normalizePropertyId(raw) {
  return String(raw || "")
    .trim()
    .replace(/^properties\//i, "");
}

export function escapeCell(text) {
  return String(text ?? "")
    .replace(/\|/g, "\\|")
    .replace(/\r?\n/g, " ")
    .trim();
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
 * Parses KEY=VALUE dotenv text, stripping comments, quotes, and CR/LF.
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

export function getTelemetryEnvFileCandidates(cwd) {
  return [
    path.join(cwd, "ops", ".env.telemetry.local"),
    path.join(cwd, ".env.telemetry.local"),
  ];
}

export function readTelemetryEnvFiles(cwd) {
  const fileEnv = {};
  for (const candidate of getTelemetryEnvFileCandidates(cwd)) {
    if (fs.existsSync(candidate)) {
      const content = fs.readFileSync(candidate, "utf8");
      Object.assign(fileEnv, parseDotEnv(content));
    }
  }
  return fileEnv;
}

export function pickEnvValue(env, fileEnv, keys) {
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

export function hasExplicitEnvKey(cwd, env, key) {
  if (env?.[key] !== undefined && env?.[key] !== null && String(env[key]).trim() !== "") {
    return true;
  }
  const fileEnv = readTelemetryEnvFiles(cwd);
  return fileEnv[key] !== undefined && String(fileEnv[key]).trim() !== "";
}

export function loadServiceAccountFromFile(keyPath, cwd) {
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

export function isDirectRun(metaUrl) {
  if (!process.argv[1]) return false;
  const a = path.resolve(fileURLToPath(metaUrl));
  const b = path.resolve(process.argv[1]);
  return process.platform === "win32" ? a.toLowerCase() === b.toLowerCase() : a === b;
}

/**
 * Validates service account fields and builds an RS256-signed OAuth2 JWT assertion.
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
 * Exchanges an RS256 Service Account JWT for a Google OAuth2 Bearer access token.
 * Never prints or leaks private key or token material in thrown errors.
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

function extractXmlLocs(xml) {
  const locs = [];
  const re = /<loc>\s*([^<\s][^<]*?)\s*<\/loc>/gi;
  let m;
  while ((m = re.exec(String(xml || ""))) !== null) {
    locs.push(m[1].trim());
  }
  return locs;
}

/**
 * Counts unique URLs across child sitemaps referenced by `web/dist/sitemap-index.xml`.
 */
export function countBuiltSitemapUrls(repoDir) {
  try {
    const distDir = path.join(repoDir, "web", "dist");
    const indexPath = path.join(distDir, "sitemap-index.xml");
    if (!fs.existsSync(indexPath)) return null;

    const indexLocs = extractXmlLocs(fs.readFileSync(indexPath, "utf8"));
    if (indexLocs.length === 0) return null;

    const resolvedDist = path.resolve(distDir);
    const uniqueUrls = new Set();
    let loadedChildren = 0;

    for (const loc of indexLocs) {
      let fileName = "";
      try {
        fileName = path.basename(new URL(loc).pathname);
      } catch {
        fileName = path.basename(loc);
      }
      if (!fileName || !fileName.endsWith(".xml")) continue;
      const childPath = path.resolve(distDir, fileName);
      if (!childPath.startsWith(resolvedDist) || !fs.existsSync(childPath)) continue;
      loadedChildren += 1;
      for (const u of extractXmlLocs(fs.readFileSync(childPath, "utf8"))) {
        uniqueUrls.add(u);
      }
    }

    return loadedChildren > 0 && uniqueUrls.size > 0 ? uniqueUrls.size : null;
  } catch {
    return null;
  }
}

function countStaticAstroRoutes(dir, { excludeTopLevelSlugs = new Set() } = {}, relParts = []) {
  if (!fs.existsSync(dir)) return 0;
  let count = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.includes("[") || entry.name.includes("]")) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      count += countStaticAstroRoutes(full, { excludeTopLevelSlugs }, [...relParts, entry.name]);
    } else if (entry.isFile() && entry.name.endsWith(".astro")) {
      const stem = entry.name.slice(0, -".astro".length).toLowerCase();
      if (stem === "404" || stem === "500") continue;
      if (relParts.length === 0 && excludeTopLevelSlugs.has(stem)) continue;
      count += 1;
    }
  }
  return count;
}

/**
 * Derives expected sitemap URL count from `data/pilot-manifest.json` + static Astro pages
 * so expected counts remain accurate even before `web/dist` is built.
 */
export function deriveManifestSitemapExpectedUrls(repoDir) {
  try {
    const manifestPath = path.join(repoDir, "data", "pilot-manifest.json");
    if (!fs.existsSync(manifestPath)) return null;

    const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
    const localesCount =
      Array.isArray(manifest?.active_locales) && manifest.active_locales.length > 0
        ? manifest.active_locales.length
        : 2;

    const sumBuckets = (obj) =>
      Object.values(obj || {}).reduce((acc, arr) => acc + (Array.isArray(arr) ? arr.length : 0), 0);

    const itemsPerLocale = sumBuckets(manifest?.items);
    const vsPerLocale = sumBuckets(manifest?.vs_pairs);
    const matrixCompatPerLocale = sumBuckets(manifest?.matrix_compat);
    const legalList = Array.isArray(manifest?.legal_trust)
      ? manifest.legal_trust.map((s) => String(s).trim().toLowerCase()).filter(Boolean)
      : [];
    const legalPerLocale = legalList.length;

    const perLocaleManifest = itemsPerLocale + vsPerLocale + matrixCompatPerLocale + legalPerLocale;
    if (perLocaleManifest <= 0) return null;

    const pagesDir = path.join(repoDir, "web", "src", "pages");
    if (fs.existsSync(pagesDir)) {
      let rootStaticCount = 0;
      for (const entry of fs.readdirSync(pagesDir, { withFileTypes: true })) {
        if (!entry.isFile() || !entry.name.endsWith(".astro")) continue;
        const stem = entry.name.slice(0, -".astro".length).toLowerCase();
        if (stem === "404" || stem === "500" || stem.includes("[")) continue;
        rootStaticCount += 1;
      }

      const localePagesDir = path.join(pagesDir, "[locale]");
      const localeStaticExtraCount = countStaticAstroRoutes(localePagesDir, {
        excludeTopLevelSlugs: new Set(legalList),
      });

      return rootStaticCount + localesCount * (perLocaleManifest + localeStaticExtraCount);
    }

    const manifestTotal = localesCount * perLocaleManifest;
    const declaredTarget = Number(manifest?.target_core_pages);
    return Number.isFinite(declaredTarget) && declaredTarget > manifestTotal
      ? declaredTarget
      : manifestTotal;
  } catch {
    return null;
  }
}

/**
 * Resolves expected sitemap URL count from built `web/dist/sitemap-*.xml`,
 * falling back to `data/pilot-manifest.json` + static routes, then `fallback`.
 */
export function deriveSitemapExpectedUrls(repoDir, { fallback = FALLBACK_SITEMAP_EXPECTED_URLS } = {}) {
  if (!repoDir || typeof repoDir !== "string") return fallback;
  const fromDist = countBuiltSitemapUrls(repoDir);
  if (fromDist !== null && fromDist > 0) return fromDist;
  const fromManifest = deriveManifestSitemapExpectedUrls(repoDir);
  if (fromManifest !== null && fromManifest > 0) return fromManifest;
  return fallback;
}
