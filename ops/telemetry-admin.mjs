import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  DEFAULT_GSC_SITE_URL,
  DEFAULT_PIN2PIN_GSC_SITE_URL,
  GA4_READONLY_SCOPE,
  GSC_READONLY_SCOPE,
  exchangeJwtForAccessToken,
  loadTelemetryConfig,
  parseDotEnv,
  resolvePortfolioProjects,
} from "./telemetry-report.mjs";

export const GA4_EDIT_SCOPE = "https://www.googleapis.com/auth/analytics.edit";
export const GSC_WRITE_SCOPE = "https://www.googleapis.com/auth/webmasters";

export const GA4_ADMIN_API_BASE = "https://analyticsadmin.googleapis.com/v1beta";
export const GSC_WEBMASTERS_API_BASE = "https://www.googleapis.com/webmasters/v3";

export const DEFAULT_SPECMATRIX_GSC_ROOT_URL = "https://kbu3986.github.io/";
export const DEFAULT_SPECMATRIX_PATH_PREFIX = "/specmatrix-global/";

export const SPECMATRIX_SITEMAP_FILES = Object.freeze([
  "sitemap-index.xml",
  "sitemap-core.xml",
  "sitemap-wattcheck-en.xml",
  "sitemap-wattcheck-ko.xml",
  "sitemap-puregram-en.xml",
  "sitemap-puregram-ko.xml",
  "sitemap-cyclegear-en.xml",
  "sitemap-cyclegear-ko.xml",
  "sitemap-hometech-en.xml",
  "sitemap-hometech-ko.xml",
]);

export const PIN2PIN_SITEMAP_FILES = Object.freeze(["sitemap.xml"]);

export const DEFAULT_ADMIN_SPECS = Object.freeze({
  specmatrix: Object.freeze({
    id: "specmatrix",
    name: "SpecMatrix Global",
    ga4EnvVar: "SPECMATRIX_GA4_PROPERTY_ID",
    gscEnvVar: "SPECMATRIX_GSC_SITE_URL",
    defaultSiteUrl: DEFAULT_SPECMATRIX_GSC_ROOT_URL,
    defaultPathPrefix: DEFAULT_SPECMATRIX_PATH_PREFIX,
    ga4: Object.freeze({
      retention: "FOURTEEN_MONTHS",
      resetUserDataOnNewActivity: true,
      keyEvents: Object.freeze([
        Object.freeze({ eventName: "affiliate_click", countingMethod: "ONCE_PER_EVENT" }),
        Object.freeze({ eventName: "site_search_select", countingMethod: "ONCE_PER_EVENT" }),
        Object.freeze({ eventName: "matrix_filter", countingMethod: "ONCE_PER_EVENT" }),
      ]),
      customDimensions: Object.freeze([
        Object.freeze({
          parameterName: "store",
          displayName: "Affiliate Store",
          scope: "EVENT",
          description: "Outbound affiliate store (coupang/amazon)",
        }),
        Object.freeze({
          parameterName: "vertical",
          displayName: "Product Vertical",
          scope: "EVENT",
          description: "SpecMatrix vertical (wattcheck/puregram/cyclegear/hometech)",
        }),
        Object.freeze({
          parameterName: "sku",
          displayName: "Product SKU",
          scope: "EVENT",
          description: "Audited product slug",
        }),
        Object.freeze({
          parameterName: "link_mode",
          displayName: "Affiliate Link Mode",
          scope: "EVENT",
          description: "direct_asin / search / shortlink",
        }),
        Object.freeze({
          parameterName: "locale",
          displayName: "Site Locale",
          scope: "EVENT",
          description: "Active page locale (en/ko)",
        }),
      ]),
    }),
    gsc: Object.freeze({
      sitemapFiles: SPECMATRIX_SITEMAP_FILES,
    }),
  }),
  pin2pin: Object.freeze({
    id: "pin2pin",
    name: "Pin2Pin Global",
    ga4EnvVar: "PIN2PIN_GA4_PROPERTY_ID",
    gscEnvVar: "PIN2PIN_GSC_SITE_URL",
    defaultSiteUrl: DEFAULT_PIN2PIN_GSC_SITE_URL,
    defaultPathPrefix: "",
    ga4: Object.freeze({
      retention: "FOURTEEN_MONTHS",
      resetUserDataOnNewActivity: true,
      keyEvents: Object.freeze([
        Object.freeze({ eventName: "affiliate_click", countingMethod: "ONCE_PER_EVENT" }),
        Object.freeze({ eventName: "datasheet_pdf_click", countingMethod: "ONCE_PER_EVENT" }),
        Object.freeze({ eventName: "compare_launch", countingMethod: "ONCE_PER_EVENT" }),
        Object.freeze({ eventName: "copy_opn", countingMethod: "ONCE_PER_EVENT" }),
        Object.freeze({
          eventName: "engineering_report_download",
          countingMethod: "ONCE_PER_EVENT",
        }),
      ]),
      customDimensions: Object.freeze([
        Object.freeze({
          parameterName: "partner",
          displayName: "Affiliate Partner",
          scope: "EVENT",
          description: "Outbound partner (amazon_us/coupang_kr)",
        }),
        Object.freeze({
          parameterName: "category",
          displayName: "Part Category",
          scope: "EVENT",
          description: "Semiconductor part category",
        }),
        Object.freeze({
          parameterName: "item_title",
          displayName: "Affiliate Item Title",
          scope: "EVENT",
          description: "Recommended bench gear item",
        }),
        Object.freeze({
          parameterName: "opn",
          displayName: "Orderable Part Number",
          scope: "EVENT",
          description: "Semiconductor OPN copied or inspected",
        }),
        Object.freeze({
          parameterName: "package_code",
          displayName: "JEDEC Package Code",
          scope: "EVENT",
          description: "IC package code inspected",
        }),
      ]),
    }),
    gsc: Object.freeze({
      sitemapFiles: PIN2PIN_SITEMAP_FILES,
    }),
  }),
});

const PRIVATE_KEY_BLOCK_RE =
  /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g;
const JWT_TOKEN_RE = /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g;
const GOOGLE_ACCESS_TOKEN_RE = /\bya29\.[A-Za-z0-9._-]{10,}\b/g;
const BEARER_TOKEN_RE = /\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi;

function expandHomePath(filePath) {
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
export function sanitizeAdminSecretText(rawText, secrets = []) {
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

async function readResponsePayload(res) {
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

function extractApiErrorDetail(payload, secrets = []) {
  const data = payload?.data;
  const candidate =
    data?.error_description ||
    data?.error?.message ||
    (typeof data?.error === "string" ? data.error : "") ||
    payload?.raw ||
    "Unknown API error";
  return sanitizeAdminSecretText(String(candidate).slice(0, 300), secrets) || "Unknown API error";
}

function normalizePropertyId(raw) {
  return String(raw || "")
    .trim()
    .replace(/^properties\//i, "");
}

function toDisplayNameFromParam(paramName) {
  return String(paramName || "")
    .split(/[_\-\s]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function normalizeDesiredKeyEvent(entry) {
  if (typeof entry === "string") {
    const eventName = entry.trim();
    return eventName ? { eventName, countingMethod: "ONCE_PER_EVENT" } : null;
  }
  if (entry && typeof entry === "object") {
    const eventName = String(entry.eventName || entry.name || "").trim();
    if (!eventName) return null;
    return {
      eventName,
      countingMethod: String(entry.countingMethod || "ONCE_PER_EVENT").trim(),
    };
  }
  return null;
}

function normalizeDesiredCustomDimension(entry) {
  if (typeof entry === "string") {
    const parameterName = entry.trim();
    if (!parameterName) return null;
    return {
      parameterName,
      displayName: toDisplayNameFromParam(parameterName),
      scope: "EVENT",
      description: "",
    };
  }
  if (entry && typeof entry === "object") {
    const parameterName = String(entry.parameterName || entry.name || "").trim();
    if (!parameterName) return null;
    return {
      parameterName,
      displayName: String(entry.displayName || toDisplayNameFromParam(parameterName)).trim(),
      scope: String(entry.scope || "EVENT").trim().toUpperCase(),
      description: String(entry.description || "").trim(),
    };
  }
  return null;
}

function buildExpectedSitemapUrls(siteUrl, pathPrefix, sitemapFiles, defaultSubPath = "") {
  const cleanSite = String(siteUrl || "").trim();
  if (!cleanSite) return [];

  let baseUrl = cleanSite;
  if (baseUrl.startsWith("sc-domain:")) {
    const domain = baseUrl.slice("sc-domain:".length).replace(/^\/+|\/+$/g, "");
    baseUrl = `https://${domain}/`;
  }
  if (!baseUrl.endsWith("/")) {
    baseUrl = `${baseUrl}/`;
  }

  const normalizedPrefix = String(pathPrefix || "").trim();
  const effectivePrefix =
    normalizedPrefix ||
    (defaultSubPath && !baseUrl.includes(defaultSubPath.replace(/^\/+/, "")) ? defaultSubPath : "");

  if (effectivePrefix) {
    const cleanSegment = effectivePrefix.replace(/^\/+|\/+$/g, "");
    if (cleanSegment && !baseUrl.endsWith(`/${cleanSegment}/`)) {
      baseUrl = `${baseUrl}${cleanSegment}/`;
    }
  }

  return (Array.isArray(sitemapFiles) ? sitemapFiles : [])
    .map((file) => String(file || "").trim())
    .filter(Boolean)
    .map((file) => (/^https?:\/\//i.test(file) ? file : `${baseUrl}${file.replace(/^\/+/, "")}`));
}

function hasExplicitEnvKey(cwd, env, key) {
  if (env?.[key] !== undefined && env?.[key] !== null && String(env[key]).trim() !== "") {
    return true;
  }
  const candidates = [
    path.join(cwd, "ops", ".env.telemetry.local"),
    path.join(cwd, ".env.telemetry.local"),
  ];
  for (const candidate of candidates) {
    if (!fs.existsSync(candidate)) continue;
    const parsed = parseDotEnv(fs.readFileSync(candidate, "utf8"));
    if (parsed[key] !== undefined && String(parsed[key]).trim() !== "") {
      return true;
    }
  }
  return false;
}

/**
 * Resolves declarative desired state + live runtime config for SpecMatrix Global and Pin2Pin Global.
 */
export function resolveAdminTargets({ cwd = process.cwd(), env = process.env, project = "all" } = {}) {
  const config = loadTelemetryConfig({ cwd, env });
  const portfolio = resolvePortfolioProjects({ cwd, env });
  const byId = new Map(portfolio.map((item) => [item.id, item]));
  const explicitSpecSite = hasExplicitEnvKey(cwd, env, "SPECMATRIX_GSC_SITE_URL");

  const filter = String(project || "all").trim().toLowerCase();
  const targetIds =
    filter === "all" || filter === ""
      ? ["specmatrix", "pin2pin"]
      : Object.keys(DEFAULT_ADMIN_SPECS).filter((id) => id === filter);

  const targets = targetIds.map((id) => {
    const spec = DEFAULT_ADMIN_SPECS[id];
    const runtime = byId.get(id) || {};

    let siteUrl = runtime.siteUrl || spec.defaultSiteUrl;
    if (id === "specmatrix" && !explicitSpecSite && siteUrl === DEFAULT_GSC_SITE_URL) {
      siteUrl = spec.defaultSiteUrl;
    }
    const pathPrefix =
      runtime.pathPrefix !== undefined && runtime.pathPrefix !== ""
        ? runtime.pathPrefix
        : spec.defaultPathPrefix;

    const desiredSitemaps = buildExpectedSitemapUrls(
      siteUrl,
      pathPrefix,
      spec.gsc.sitemapFiles,
      spec.defaultPathPrefix
    );

    return {
      id: spec.id,
      name: spec.name,
      propertyId: normalizePropertyId(runtime.propertyId || ""),
      siteUrl,
      pathPrefix,
      ga4EnvVar: spec.ga4EnvVar,
      gscEnvVar: spec.gscEnvVar,
      desired: {
        ga4: {
          retention: spec.ga4.retention,
          resetUserDataOnNewActivity: spec.ga4.resetUserDataOnNewActivity,
          keyEvents: spec.ga4.keyEvents.map((e) => ({ ...e })),
          customDimensions: spec.ga4.customDimensions.map((d) => ({ ...d })),
        },
        gsc: {
          sitemaps: desiredSitemaps,
        },
      },
    };
  });

  return {
    keyPath: config.keyPath,
    projects: targets,
  };
}

/**
 * 1. Pure helper: computes GA4 Admin diff for dataRetentionSettings, keyEvents, and customDimensions.
 *    Presence-based for keyEvents & customDimensions (never deletes built-in events such as `purchase`).
 */
export function computeGa4AdminDiff(desired = {}, actual = {}) {
  const desiredRetentionValue = String(
    desired?.retention || desired?.eventDataRetention || "FOURTEEN_MONTHS"
  ).trim();
  const desiredUserRetentionValue = String(
    desired?.userDataRetention || desiredRetentionValue
  ).trim();
  const checkResetFlag = desired?.resetUserDataOnNewActivity !== undefined;
  const desiredResetFlag = checkResetFlag ? Boolean(desired.resetUserDataOnNewActivity) : true;

  const actualRetentionObj = actual?.retention || actual?.dataRetentionSettings || {};
  const actualEventRetention =
    typeof actualRetentionObj?.eventDataRetention === "string"
      ? actualRetentionObj.eventDataRetention.trim()
      : null;
  const actualUserRetention =
    typeof actualRetentionObj?.userDataRetention === "string"
      ? actualRetentionObj.userDataRetention.trim()
      : null;
  const actualResetFlag =
    typeof actualRetentionObj?.resetUserDataOnNewActivity === "boolean"
      ? actualRetentionObj.resetUserDataOnNewActivity
      : null;

  const updateMask = [];
  if (actualEventRetention !== desiredRetentionValue) {
    updateMask.push("event_data_retention");
  }
  if (actualUserRetention !== null && actualUserRetention !== desiredUserRetentionValue) {
    updateMask.push("user_data_retention");
  }
  if (checkResetFlag && actualResetFlag !== desiredResetFlag) {
    updateMask.push("reset_user_data_on_new_activity");
  }

  const retentionDrifted = updateMask.length > 0;

  // Normalize keyEvents
  const desiredKeyEvents = (Array.isArray(desired?.keyEvents) ? desired.keyEvents : [])
    .map(normalizeDesiredKeyEvent)
    .filter(Boolean);
  const rawActualKeyEvents = Array.isArray(actual?.keyEvents)
    ? actual.keyEvents
    : Array.isArray(actual?.keyEvents?.keyEvents)
      ? actual.keyEvents.keyEvents
      : [];
  const actualKeyEventSet = new Set(
    rawActualKeyEvents
      .map((item) => (typeof item === "string" ? item.trim() : String(item?.eventName || "").trim()))
      .filter(Boolean)
  );
  const desiredKeyEventNameSet = new Set(desiredKeyEvents.map((e) => e.eventName));

  const presentKeyEvents = [];
  const missingKeyEvents = [];
  for (const item of desiredKeyEvents) {
    if (actualKeyEventSet.has(item.eventName)) {
      presentKeyEvents.push(item.eventName);
    } else {
      missingKeyEvents.push(item);
    }
  }
  const extraKeyEvents = [...actualKeyEventSet].filter((name) => !desiredKeyEventNameSet.has(name));

  // Normalize customDimensions
  const desiredDimensions = (
    Array.isArray(desired?.customDimensions) ? desired.customDimensions : []
  )
    .map(normalizeDesiredCustomDimension)
    .filter(Boolean);
  const rawActualDimensions = Array.isArray(actual?.customDimensions)
    ? actual.customDimensions
    : Array.isArray(actual?.customDimensions?.customDimensions)
      ? actual.customDimensions.customDimensions
      : [];

  const actualDimensionMap = new Map();
  for (const item of rawActualDimensions) {
    if (typeof item === "string") {
      const p = item.trim();
      if (p) actualDimensionMap.set(p, { parameterName: p, scope: "EVENT" });
    } else if (item && typeof item === "object") {
      const p = String(item.parameterName || "").trim();
      if (p) {
        actualDimensionMap.set(p, {
          parameterName: p,
          scope: String(item.scope || "EVENT").trim().toUpperCase(),
          displayName: item.displayName || "",
          description: item.description || "",
        });
      }
    }
  }

  const desiredDimParamSet = new Set(desiredDimensions.map((d) => d.parameterName));
  const presentDimensions = [];
  const missingDimensions = [];
  for (const dim of desiredDimensions) {
    const existing = actualDimensionMap.get(dim.parameterName);
    if (existing && (!existing.scope || existing.scope === dim.scope)) {
      presentDimensions.push(dim.parameterName);
    } else {
      missingDimensions.push(dim);
    }
  }
  const extraDimensions = [...actualDimensionMap.keys()].filter(
    (param) => !desiredDimParamSet.has(param)
  );

  const driftCount =
    (retentionDrifted ? 1 : 0) + missingKeyEvents.length + missingDimensions.length;

  return {
    hasDrift: driftCount > 0,
    driftCount,
    retention: {
      drifted: retentionDrifted,
      desired: {
        eventDataRetention: desiredRetentionValue,
        userDataRetention: desiredUserRetentionValue,
        resetUserDataOnNewActivity: desiredResetFlag,
      },
      actual: {
        eventDataRetention: actualEventRetention,
        userDataRetention: actualUserRetention,
        resetUserDataOnNewActivity: actualResetFlag,
      },
      updateMask,
    },
    keyEvents: {
      drifted: missingKeyEvents.length > 0,
      desired: desiredKeyEvents,
      present: presentKeyEvents,
      missing: missingKeyEvents,
      extra: extraKeyEvents,
    },
    customDimensions: {
      drifted: missingDimensions.length > 0,
      desired: desiredDimensions,
      present: presentDimensions,
      missing: missingDimensions,
      extra: extraDimensions,
    },
  };
}

/**
 * 2. Pure helper: computes GSC Sitemaps diff (subset check so sibling sitemaps on a shared root are untouched).
 */
export function computeGscSitemapDiff(desiredSitemaps = [], actualSitemaps = []) {
  const desired = [...new Set(
    (Array.isArray(desiredSitemaps) ? desiredSitemaps : [])
      .map((u) => String(u || "").trim())
      .filter(Boolean)
  )];

  const rawList = Array.isArray(actualSitemaps)
    ? actualSitemaps
    : Array.isArray(actualSitemaps?.sitemap)
      ? actualSitemaps.sitemap
      : [];

  const actualMap = new Map();
  for (const entry of rawList) {
    if (typeof entry === "string") {
      const p = entry.trim();
      if (p) actualMap.set(p, { path: p, warnings: 0, errors: 0, isPending: false });
    } else if (entry && typeof entry === "object") {
      const p = String(entry.path || "").trim();
      if (p) {
        actualMap.set(p, {
          path: p,
          warnings: Number(entry.warnings) || 0,
          errors: Number(entry.errors) || 0,
          isPending: Boolean(entry.isPending),
        });
      }
    }
  }

  const desiredSet = new Set(desired);
  const present = [];
  const missing = [];
  let warnings = 0;
  let errors = 0;

  for (const url of desired) {
    const found = actualMap.get(url);
    if (found) {
      present.push(url);
      warnings += found.warnings;
      errors += found.errors;
    } else {
      missing.push(url);
    }
  }

  const extra = [...actualMap.keys()].filter((url) => !desiredSet.has(url));

  return {
    hasDrift: missing.length > 0,
    driftCount: missing.length,
    desired,
    present,
    missing,
    extra,
    warnings,
    errors,
  };
}

function normalizePlanEntries(input) {
  if (Array.isArray(input)) return input;
  if (input && typeof input === "object") {
    if (Array.isArray(input.projects)) return input.projects;
    return [input];
  }
  return [];
}

/**
 * 3. Pure helper: builds a deterministic, idempotent HTTP mutation plan from GA4 & GSC diffs.
 *    Accepts either a single `{ project, ga4Diff, gscDiff }` / project audit object,
 *    an array of project audit objects, or `{ projects: [...] }`.
 */
export function buildAdminPlan(input) {
  const entries = normalizePlanEntries(input);
  const allActions = [];
  const byProject = [];

  for (const entry of entries) {
    const project = entry?.project || entry || {};
    const projectId = String(project.id || "default");
    const projectName = String(project.name || projectId);
    const propertyId = normalizePropertyId(project.propertyId || entry?.propertyId || "");
    const siteUrl = String(project.siteUrl || entry?.siteUrl || "").trim();
    const ga4Diff = entry?.ga4Diff || null;
    const gscDiff = entry?.gscDiff || null;

    const actions = [];

    if (propertyId && ga4Diff) {
      const encodedProp = encodeURIComponent(propertyId);

      if (ga4Diff.retention?.drifted && Array.isArray(ga4Diff.retention.updateMask) && ga4Diff.retention.updateMask.length > 0) {
        const body = {};
        for (const field of ga4Diff.retention.updateMask) {
          if (field === "event_data_retention") {
            body.eventDataRetention = ga4Diff.retention.desired.eventDataRetention;
          } else if (field === "user_data_retention") {
            body.userDataRetention = ga4Diff.retention.desired.userDataRetention;
          } else if (field === "reset_user_data_on_new_activity") {
            body.resetUserDataOnNewActivity = ga4Diff.retention.desired.resetUserDataOnNewActivity;
          }
        }
        const maskParam = ga4Diff.retention.updateMask.join(",");
        actions.push({
          projectId,
          projectName,
          service: "ga4",
          kind: "retention",
          method: "PATCH",
          url: `${GA4_ADMIN_API_BASE}/properties/${encodedProp}/dataRetentionSettings?updateMask=${encodeURIComponent(maskParam)}`,
          body,
          resourceKey: "dataRetentionSettings",
          summary: `Update GA4 data retention (${maskParam} -> ${ga4Diff.retention.desired.eventDataRetention})`,
        });
      }

      for (const ke of ga4Diff.keyEvents?.missing || []) {
        actions.push({
          projectId,
          projectName,
          service: "ga4",
          kind: "keyEvent",
          method: "POST",
          url: `${GA4_ADMIN_API_BASE}/properties/${encodedProp}/keyEvents`,
          body: {
            eventName: ke.eventName,
            countingMethod: ke.countingMethod || "ONCE_PER_EVENT",
          },
          resourceKey: ke.eventName,
          summary: `Create GA4 key event '${ke.eventName}'`,
        });
      }

      for (const dim of ga4Diff.customDimensions?.missing || []) {
        const body = {
          parameterName: dim.parameterName,
          displayName: dim.displayName || toDisplayNameFromParam(dim.parameterName),
          scope: dim.scope || "EVENT",
        };
        if (dim.description) {
          body.description = dim.description;
        }
        actions.push({
          projectId,
          projectName,
          service: "ga4",
          kind: "customDimension",
          method: "POST",
          url: `${GA4_ADMIN_API_BASE}/properties/${encodedProp}/customDimensions`,
          body,
          resourceKey: dim.parameterName,
          summary: `Create GA4 custom dimension '${dim.parameterName}' (${body.scope})`,
        });
      }
    }

    if (siteUrl && gscDiff) {
      const encodedSite = encodeURIComponent(siteUrl);
      for (const sitemapUrl of gscDiff.missing || []) {
        actions.push({
          projectId,
          projectName,
          service: "gsc",
          kind: "sitemap",
          method: "PUT",
          url: `${GSC_WEBMASTERS_API_BASE}/sites/${encodedSite}/sitemaps/${encodeURIComponent(sitemapUrl)}`,
          body: null,
          resourceKey: sitemapUrl,
          summary: `Submit GSC sitemap '${sitemapUrl}'`,
        });
      }
    }

    allActions.push(...actions);
    byProject.push({
      projectId,
      projectName,
      totalActions: actions.length,
      hasChanges: actions.length > 0,
      actions,
    });
  }

  return {
    actions: allActions,
    totalActions: allActions.length,
    hasChanges: allActions.length > 0,
    byProject,
  };
}

function buildAdminApiError(service, status, targetLabel, detail, mode = "audit") {
  let hint = "";
  if (service === "ga4") {
    if (status === 403) {
      const role = mode === "apply" ? "'Editor' (or Administrator)" : "'Viewer' (or higher)";
      hint = ` Action required: enable 'Google Analytics Admin API' in Google Cloud Console and grant the service account ${role} access in GA4 Admin > Property Access Management.`;
    } else if (status === 404) {
      hint =
        " Action required: verify the configured GA4 Property ID is the numeric Property ID (not G-XXXXXXXX).";
    }
  } else if (service === "gsc") {
    if (status === 403) {
      const role = mode === "apply" ? "'Full' (or Owner)" : "'Restricted' or 'Full'";
      hint = ` Action required: grant the service account ${role} permission in Google Search Console > Settings > Users and permissions and ensure 'Google Search Console API' is enabled.`;
    } else if (status === 404) {
      hint =
        " Action required: verify the GSC site URL matches the exact verified property (URL-prefix with trailing slash or sc-domain:<domain>).";
    }
  }

  const label = service === "ga4" ? `GA4 Admin API` : `Google Search Console API`;
  const err = new Error(`${label} HTTP ${status} for ${targetLabel}: ${detail}.${hint}`);
  err.status = status;
  return err;
}

async function requestGoogleJson({
  url,
  method = "GET",
  body = undefined,
  accessToken,
  fetchImpl = fetch,
  service,
  targetLabel,
  mode = "audit",
  secrets = [],
}) {
  const safeSecrets = [...secrets, accessToken].filter(Boolean);
  let res;
  try {
    const headers = { Authorization: `Bearer ${accessToken}` };
    if (body !== undefined && body !== null) {
      headers["Content-Type"] = "application/json";
    }
    res = await fetchImpl(url, {
      method,
      headers,
      ...(body !== undefined && body !== null ? { body: JSON.stringify(body) } : {}),
    });
  } catch (err) {
    const apiName = service === "ga4" ? "GA4 Admin API" : "Google Search Console API";
    throw new Error(
      `${apiName} network failure: ${sanitizeAdminSecretText(err?.message || "Network error", safeSecrets)}`
    );
  }

  const payload = await readResponsePayload(res);
  if (!res.ok) {
    throw buildAdminApiError(
      service,
      res.status,
      targetLabel,
      extractApiErrorDetail(payload, safeSecrets),
      mode
    );
  }
  return { status: res.status, data: payload.data || {} };
}

async function fetchPaginatedGa4List({
  baseUrl,
  listKey,
  accessToken,
  fetchImpl,
  targetLabel,
  secrets,
}) {
  const items = [];
  let pageToken = "";
  let pageCount = 0;

  while (pageCount < 20) {
    pageCount += 1;
    const sep = baseUrl.includes("?") ? "&" : "?";
    const url = pageToken
      ? `${baseUrl}${sep}pageSize=200&pageToken=${encodeURIComponent(pageToken)}`
      : `${baseUrl}${sep}pageSize=200`;
    const { data } = await requestGoogleJson({
      url,
      method: "GET",
      accessToken,
      fetchImpl,
      service: "ga4",
      targetLabel,
      mode: "audit",
      secrets,
    });
    if (Array.isArray(data?.[listKey])) {
      items.push(...data[listKey]);
    }
    if (!data?.nextPageToken) break;
    pageToken = String(data.nextPageToken);
  }

  return items;
}

/**
 * 4. Inspects live GA4 Admin + GSC Sitemaps state across target projects (100% read-only).
 */
export async function runAdminAudit({
  accessToken,
  projects = [],
  fetchImpl = fetch,
  secrets = [],
} = {}) {
  if (typeof accessToken !== "string" || !accessToken.trim()) {
    throw new Error("runAdminAudit requires a non-empty accessToken.");
  }
  if (typeof fetchImpl !== "function") {
    throw new Error("runAdminAudit requires fetchImpl to be a function.");
  }

  const safeSecrets = [...secrets, accessToken].filter(Boolean);

  const auditedProjects = await Promise.all(
    projects.map(async (project) => {
      const propertyId = normalizePropertyId(project.propertyId || "");
      const siteUrl = String(project.siteUrl || "").trim();
      const projectErrors = [];

      let ga4Actual = null;
      let ga4Diff = null;
      let gscActual = null;
      let gscDiff = null;

      const tasks = [];

      if (propertyId) {
        const encodedProp = encodeURIComponent(propertyId);
        const propLabel = `property ${propertyId}`;
        tasks.push(
          (async () => {
            // Fetch retention first so 403/404 fails fast cleanly.
            const retentionRes = await requestGoogleJson({
              url: `${GA4_ADMIN_API_BASE}/properties/${encodedProp}/dataRetentionSettings`,
              method: "GET",
              accessToken,
              fetchImpl,
              service: "ga4",
              targetLabel: propLabel,
              mode: "audit",
              secrets: safeSecrets,
            });
            const [keyEvents, customDimensions] = await Promise.all([
              fetchPaginatedGa4List({
                baseUrl: `${GA4_ADMIN_API_BASE}/properties/${encodedProp}/keyEvents`,
                listKey: "keyEvents",
                accessToken,
                fetchImpl,
                targetLabel: propLabel,
                secrets: safeSecrets,
              }),
              fetchPaginatedGa4List({
                baseUrl: `${GA4_ADMIN_API_BASE}/properties/${encodedProp}/customDimensions`,
                listKey: "customDimensions",
                accessToken,
                fetchImpl,
                targetLabel: propLabel,
                secrets: safeSecrets,
              }),
            ]);
            ga4Actual = {
              retention: retentionRes.data,
              keyEvents,
              customDimensions,
            };
            ga4Diff = computeGa4AdminDiff(project.desired?.ga4 || {}, ga4Actual);
          })().catch((err) => {
            projectErrors.push(`GA4: ${sanitizeAdminSecretText(err.message, safeSecrets)}`);
          })
        );
      }

      if (siteUrl) {
        const encodedSite = encodeURIComponent(siteUrl);
        tasks.push(
          requestGoogleJson({
            url: `${GSC_WEBMASTERS_API_BASE}/sites/${encodedSite}/sitemaps`,
            method: "GET",
            accessToken,
            fetchImpl,
            service: "gsc",
            targetLabel: `site ${siteUrl}`,
            mode: "audit",
            secrets: safeSecrets,
          })
            .then(({ data }) => {
              gscActual = Array.isArray(data?.sitemap) ? data.sitemap : [];
              gscDiff = computeGscSitemapDiff(project.desired?.gsc?.sitemaps || [], gscActual);
            })
            .catch((err) => {
              projectErrors.push(`GSC: ${sanitizeAdminSecretText(err.message, safeSecrets)}`);
            })
        );
      }

      await Promise.all(tasks);

      const driftCount = (ga4Diff?.driftCount || 0) + (gscDiff?.driftCount || 0);
      return {
        id: project.id,
        name: project.name,
        propertyId: propertyId || null,
        siteUrl: siteUrl || null,
        ga4Skipped: !propertyId,
        gscSkipped: !siteUrl,
        ga4Actual,
        gscActual,
        ga4Diff,
        gscDiff,
        driftCount,
        hasDrift: driftCount > 0,
        errors: projectErrors,
      };
    })
  );

  const plan = buildAdminPlan(auditedProjects);
  const totalDrift = auditedProjects.reduce((acc, p) => acc + p.driftCount, 0);
  const allErrors = auditedProjects.flatMap((p) => p.errors.map((e) => `${p.name}: ${e}`));

  return {
    mode: "audit",
    generatedAt: new Date().toISOString(),
    projects: auditedProjects,
    plan,
    totalDrift,
    hasDrift: totalDrift > 0,
    errors: allErrors,
  };
}

/**
 * 5. Idempotently reconciles only missing/drifted GA4 Admin + GSC Sitemaps items.
 *    Performs ZERO write HTTP calls when live state already matches desired state.
 */
export async function runAdminApply({
  accessToken,
  projects = [],
  fetchImpl = fetch,
  secrets = [],
  dryRun = false,
  verifyAfter = false,
} = {}) {
  const safeSecrets = [...secrets, accessToken].filter(Boolean);
  const auditBefore = await runAdminAudit({ accessToken, projects, fetchImpl, secrets: safeSecrets });
  const plan = auditBefore.plan;

  if (dryRun || plan.totalActions === 0) {
    return {
      mode: "apply",
      dryRun,
      generatedAt: new Date().toISOString(),
      alreadyClean: plan.totalActions === 0 && auditBefore.errors.length === 0,
      projects: auditBefore.projects,
      plan,
      applied: [],
      failed: [],
      totalDriftBefore: auditBefore.totalDrift,
      totalDriftAfter: auditBefore.totalDrift,
      hasDriftAfter: auditBefore.hasDrift,
      errors: [...auditBefore.errors],
      afterAudit: null,
    };
  }

  const applied = [];
  const failed = [];
  const applyErrors = [...auditBefore.errors];

  for (const action of plan.actions) {
    const targetLabel =
      action.service === "ga4"
        ? `property ${action.projectId}`
        : `site ${action.projectId}`;
    try {
      const res = await requestGoogleJson({
        url: action.url,
        method: action.method,
        body: action.body,
        accessToken,
        fetchImpl,
        service: action.service,
        targetLabel,
        mode: "apply",
        secrets: safeSecrets,
      });
      applied.push({
        ...action,
        status: "APPLIED",
        httpStatus: res.status,
      });
    } catch (err) {
      const safeMessage = sanitizeAdminSecretText(err?.message || String(err), safeSecrets);
      failed.push({
        ...action,
        status: "FAILED",
        httpStatus: err?.status || null,
        error: safeMessage,
      });
      applyErrors.push(`${action.projectName} [${action.kind}:${action.resourceKey}]: ${safeMessage}`);
    }
  }

  let afterAudit = null;
  let totalDriftAfter = Math.max(0, auditBefore.totalDrift - applied.length);
  if (verifyAfter) {
    afterAudit = await runAdminAudit({ accessToken, projects, fetchImpl, secrets: safeSecrets });
    totalDriftAfter = afterAudit.totalDrift;
    for (const err of afterAudit.errors) {
      if (!applyErrors.includes(err)) applyErrors.push(err);
    }
  }

  return {
    mode: "apply",
    dryRun: false,
    generatedAt: new Date().toISOString(),
    alreadyClean: false,
    projects: afterAudit ? afterAudit.projects : auditBefore.projects,
    plan,
    applied,
    failed,
    totalDriftBefore: auditBefore.totalDrift,
    totalDriftAfter,
    hasDriftAfter: totalDriftAfter > 0,
    errors: applyErrors,
    afterAudit,
  };
}

function escapeCell(text) {
  return String(text ?? "")
    .replace(/\|/g, "\\|")
    .replace(/\r?\n/g, " ")
    .trim();
}

function formatRetentionCell(project) {
  if (project.ga4Skipped) return "건너뜀 (미설정)";
  if (!project.ga4Diff) return "조회 실패";
  const r = project.ga4Diff.retention;
  const actualVal = r.actual.eventDataRetention || "UNKNOWN";
  if (!r.drifted) return `OK (${actualVal})`;
  return `DRIFT (${actualVal} -> ${r.desired.eventDataRetention})`;
}

function formatCountCell(diffSection, skipped, failed) {
  if (skipped) return "건너뜀";
  if (failed || !diffSection) return "조회 실패";
  const total = diffSection.desired.length;
  const present = diffSection.present.length;
  const missing = diffSection.missing.length;
  return missing === 0 ? `OK (${present}/${total})` : `DRIFT (${present}/${total}, -${missing})`;
}

/**
 * Formats a clean Korean Markdown report with drift summary table and details.
 */
export function formatAdminMarkdownReport(result) {
  const mode = result?.mode === "apply" ? "apply" : "audit";
  const projects = Array.isArray(result?.projects) ? result.projects : [];
  const errors = Array.isArray(result?.errors) ? result.errors : [];
  const nowIso = String(result?.generatedAt || new Date().toISOString()).replace(/\.\d{3}Z$/, "Z");
  const lines = [];

  lines.push(
    mode === "apply"
      ? "# Telemetry Admin Sync — GA4 Admin & GSC Sitemaps 동기화 결과"
      : "# Telemetry Admin Audit — GA4 Admin & GSC Sitemaps 드리프트 점검"
  );
  lines.push("");
  lines.push("| 항목 | 값 |");
  lines.push("| :--- | :--- |");
  lines.push(`| **실행 모드** | \`--${mode}\`${result?.dryRun ? " (dry-run)" : ""} |`);
  lines.push(`| **대상 프로젝트** | ${escapeCell(projects.map((p) => p.name).join(", ") || "없음")} |`);
  lines.push(`| **생성 시각 (UTC)** | \`${nowIso}\` |`);
  if (mode === "apply") {
    lines.push(
      `| **동기화 요약** | 적용 ${result.applied?.length ?? 0}건 · 실패 ${result.failed?.length ?? 0}건 · 잔여 드리프트 ${result.totalDriftAfter ?? 0}건 |`
    );
  } else {
    lines.push(
      `| **드리프트 합계** | ${result?.totalDrift ?? 0}건 (오류 ${errors.length}건) |`
    );
  }
  lines.push("");

  lines.push("### 프로젝트별 구성 상태 표");
  lines.push("");
  lines.push(
    "| 프로젝트 | GA4 속성 | 데이터 보관 | 주요 이벤트 | 맞춤 측정기준 | GSC 사이트맵 | 드리프트 | 상태 |"
  );
  lines.push("| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |");

  for (const p of projects) {
    const ga4Failed = !p.ga4Skipped && !p.ga4Diff;
    const gscFailed = !p.gscSkipped && !p.gscDiff;
    const statusText =
      p.errors.length > 0
        ? `ERROR (${p.errors.length})`
        : p.driftCount === 0
          ? "CLEAN"
          : `DRIFT (${p.driftCount})`;

    lines.push(
      `| **${escapeCell(p.name)}** | \`${escapeCell(p.propertyId || "미설정")}\` | ${escapeCell(
        formatRetentionCell(p)
      )} | ${escapeCell(formatCountCell(p.ga4Diff?.keyEvents, p.ga4Skipped, ga4Failed))} | ${escapeCell(
        formatCountCell(p.ga4Diff?.customDimensions, p.ga4Skipped, ga4Failed)
      )} | ${escapeCell(formatCountCell(p.gscDiff, p.gscSkipped, gscFailed))} | ${p.driftCount} | **${statusText}** |`
    );
  }
  lines.push("");

  if (mode === "audit" && result?.plan?.actions?.length > 0) {
    lines.push("### 감지된 드리프트 및 예정 작업");
    lines.push("");
    for (const action of result.plan.actions) {
      lines.push(
        `- **${escapeCell(action.projectName)}** (\`${action.method}\` ${action.service}/${action.kind}) – ${escapeCell(action.summary)}`
      );
    }
    lines.push("");
  }

  if (mode === "apply") {
    if (result.applied?.length > 0) {
      lines.push("### 적용 완료 항목");
      lines.push("");
      for (const item of result.applied) {
        lines.push(
          `- **${escapeCell(item.projectName)}** (\`${item.method}\` HTTP ${item.httpStatus}) – ${escapeCell(item.summary)}`
        );
      }
      lines.push("");
    }
    if (result.failed?.length > 0) {
      lines.push("### 적용 실패 항목");
      lines.push("");
      for (const item of result.failed) {
        lines.push(
          `- **${escapeCell(item.projectName)}** (\`${item.method}\` ${item.kind}:${escapeCell(item.resourceKey)}) – ${escapeCell(item.error)}`
        );
      }
      lines.push("");
    }
  }

  if (errors.length > 0) {
    lines.push("### 오류 내역");
    lines.push("");
    for (const errMsg of errors) {
      lines.push(`- ${escapeCell(errMsg)}`);
    }
    lines.push("");
  }

  lines.push("### 결론");
  lines.push("");
  if (errors.length > 0) {
    lines.push(
      `일부 API 호출에서 오류(${errors.length}건)가 발생했습니다. GCP API 활성화 상태와 서비스 계정 권한을 확인하세요.`
    );
  } else if (mode === "apply") {
    if (result.alreadyClean) {
      lines.push("모든 프로젝트의 GA4 Admin 및 GSC 사이트맵 구성이 이미 기준 상태와 일치합니다(추가 변경 0건).");
    } else if ((result.failed?.length ?? 0) === 0 && (result.totalDriftAfter ?? 0) === 0) {
      lines.push(
        `총 ${result.applied?.length ?? 0}건의 드리프트 항목을 멱등 동기화하여 잔여 드리프트 0건 상태를 달성했습니다.`
      );
    } else {
      lines.push(
        `동기화 후 잔여 드리프트 ${result.totalDriftAfter ?? 0}건·실패 ${result.failed?.length ?? 0}건이 남아 있습니다.`
      );
    }
  } else if ((result?.totalDrift ?? 0) === 0) {
    lines.push("모든 대상 프로젝트의 GA4 Admin 및 GSC 사이트맵 구성이 드리프트 0건(CLEAN) 상태입니다.");
  } else {
    lines.push(
      `총 ${result.totalDrift}건의 구성 드리프트가 감지되었습니다. \`npm run telemetry:sync-admin\`으로 누락 항목만 안전하게 동기화할 수 있습니다.`
    );
  }

  return `${lines.join("\n")}\n`;
}

/**
 * Parses CLI flags for ops/telemetry-admin.mjs.
 */
export function parseAdminCliArgs(argv = process.argv.slice(2)) {
  let sawAudit = false;
  let sawApply = false;

  const args = {
    mode: "audit",
    strict: false,
    json: false,
    dryRun: false,
    help: false,
    project: "all",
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

    if (token === "--audit") {
      sawAudit = true;
      args.mode = "audit";
    } else if (token === "--apply") {
      sawApply = true;
      args.mode = "apply";
    } else if (token === "--strict") {
      args.strict = true;
    } else if (token === "--json") {
      args.json = true;
    } else if (token === "--dry-run") {
      args.dryRun = true;
    } else if (token === "--help" || token === "-h") {
      args.help = true;
    } else if (token === "--project" || token.startsWith("--project=")) {
      const value = readValue("--project").trim().toLowerCase();
      if (!["all", "specmatrix", "pin2pin"].includes(value)) {
        throw new Error(`Invalid --project value '${value}'. Expected: all, specmatrix, or pin2pin.`);
      }
      args.project = value;
    } else if (token === "--out" || token.startsWith("--out=")) {
      args.out = readValue("--out").trim();
    } else {
      throw new Error(`Unknown CLI argument: ${token}`);
    }
  }

  if (sawAudit && sawApply) {
    throw new Error("Cannot combine --audit and --apply in the same invocation.");
  }

  return args;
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

function getUsageText() {
  return [
    "Usage: node ops/telemetry-admin.mjs [options]",
    "",
    "Modes:",
    "  --audit                 Read-only audit of GA4 Admin & GSC Sitemaps (default)",
    "  --apply                 Idempotently reconcile only missing/drifted items",
    "",
    "Options:",
    "  --strict                Exit with code 1 in --audit mode if any drift or API error is found",
    "  --json                  Print machine-readable JSON instead of Markdown",
    "  --project <id>          Filter target project: all | specmatrix | pin2pin (default: all)",
    "  --dry-run               With --apply, compute and print plan without mutating live APIs",
    "  --out <path>            Write output to a file path",
    "  --help, -h              Show this help message",
    "",
  ].join("\n");
}

/**
 * Executes the CLI flow (exported for clean testing with mocked fetch/token/streams).
 */
export async function runAdminCli(
  argv = process.argv.slice(2),
  {
    cwd = process.cwd(),
    env = process.env,
    fetchImpl = fetch,
    exchangeTokenImpl = exchangeJwtForAccessToken,
    stdout = process.stdout,
  } = {}
) {
  const cli = parseAdminCliArgs(argv);
  if (cli.help) {
    stdout.write(getUsageText());
    return 0;
  }

  const { keyPath, projects } = resolveAdminTargets({ cwd, env, project: cli.project });
  if (!keyPath) {
    throw new Error(
      "Missing service account key path (SPECMATRIX_GCP_SA_KEY_PATH or GOOGLE_APPLICATION_CREDENTIALS). Run `npm run report:telemetry:doctor` and see ops/TELEMETRY-SETUP.md."
    );
  }

  const hasGa4 = projects.some((p) => Boolean(p.propertyId));
  const hasGsc = projects.some((p) => Boolean(p.siteUrl));
  if (!hasGa4 && !hasGsc) {
    throw new Error(
      "No GA4 property ID or GSC site URL is configured. Check .env.telemetry.local and ops/TELEMETRY-SETUP.md."
    );
  }

  const sa = loadServiceAccountFromFile(keyPath, cwd);
  const needsWriteScopes = cli.mode === "apply" && !cli.dryRun;
  const scopes = [];
  if (hasGa4) scopes.push(needsWriteScopes ? GA4_EDIT_SCOPE : GA4_READONLY_SCOPE);
  if (hasGsc) scopes.push(needsWriteScopes ? GSC_WRITE_SCOPE : GSC_READONLY_SCOPE);

  const accessToken = await exchangeTokenImpl(sa, scopes, fetchImpl);
  const secrets = [sa.private_key, accessToken].filter(Boolean);

  const result =
    cli.mode === "apply"
      ? await runAdminApply({
          accessToken,
          projects,
          fetchImpl,
          secrets,
          dryRun: cli.dryRun,
          verifyAfter: !cli.dryRun,
        })
      : await runAdminAudit({
          accessToken,
          projects,
          fetchImpl,
          secrets,
        });

  const output = cli.json
    ? `${JSON.stringify(result, null, 2)}\n`
    : formatAdminMarkdownReport(result);

  if (cli.out) {
    const outPath = path.resolve(cwd, cli.out);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, output, "utf8");
    stdout.write(
      `[telemetry-admin] Wrote ${cli.mode} report to ${cli.out} (errors=${result.errors.length})\n`
    );
  } else {
    stdout.write(output);
  }

  if (result.errors.length > 0) return 1;
  if (cli.mode === "apply" && result.failed.length > 0) return 1;
  if (cli.mode === "audit" && cli.strict && result.hasDrift) return 1;
  return 0;
}

function isDirectRun(metaUrl) {
  if (!process.argv[1]) return false;
  const a = path.resolve(fileURLToPath(metaUrl));
  const b = path.resolve(process.argv[1]);
  return process.platform === "win32" ? a.toLowerCase() === b.toLowerCase() : a === b;
}

if (isDirectRun(import.meta.url)) {
  runAdminCli()
    .then((code) => {
      if (code !== 0) process.exit(code);
    })
    .catch((err) => {
      console.error("[telemetry-admin] Error:", sanitizeAdminSecretText(err?.message || String(err)));
      process.exit(1);
    });
}
