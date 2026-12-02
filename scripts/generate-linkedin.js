const fs = require("fs");
const path = require("path");

const POSTS_PATH = "data/posts.json";
const KNOWLEDGE_PATH = "data/brand-knowledge.json";
const GEMINI_KEY = process.env.GEMINI_API_KEY;
const TARGET_PILLAR = String(process.env.TARGET_PILLAR || "").trim();
const CUSTOM_URL = String(process.env.CUSTOM_URL || "").trim();

const GEMINI_MODELS = ["gemini-3.5-flash-lite", "gemini-3.8-flash"];
const POSTS_PER_RUN = TARGET_PILLAR ? 1 : 3;

const ALL_FIVE_PILLARS = [
  "Product Spotlight",
  "Certifications",
  "Sustainability",
  "Thought Leadership",
  "Legacy"
];

const CERTIFICATION_SOURCES = [
  {
    key: "cert-bifma-compliant",
    certBadge: "BIFMA Compliant",
    label: "BIFMA Compliant (ANSI/BIFMA structural safety, stability, and durability testing — 31 verified listings)",
    exactUrl: "https://compliant.bifma.org/?brand-name=DURIAN"
  },
  {
    key: "cert-greenguard-gold",
    certBadge: "GREENGUARD Gold",
    label: "UL GREENGUARD & GREENGUARD Gold (low chemical and VOC emissions for healthier indoor air quality — 115 verified listings)",
    exactUrl: "https://spot.ul.com/main-app/products/catalog/?keywords=durian"
  },
  {
    key: "cert-greenpro",
    certBadge: "CII GreenPro",
    label: "CII GreenPro Ecolabel (verified green-building product alignment in India — 500 verified listings)",
    exactUrl: "https://ciigreenpro.com/ecolabelled-products/manufacturer"
  },
  {
    key: "cert-bifma-level",
    certBadge: "BIFMA LEVEL",
    label: "BIFMA LEVEL (multi-attribute sustainability evaluation for commercial furniture — 7 verified listings)",
    exactUrl: "https://level.bifma.org/?brand-name=Durian"
  },
  {
    key: "cert-griha",
    certBadge: "GRIHA V 2019",
    label: "GRIHA V 2019 (Indian green-building compliance and 30 / Innovation credit support — 10 verified listings)",
    exactUrl: "https://grihaindia.org/node/928?all=1"
  },
  {
    key: "cert-greenco-silver",
    certBadge: "CII GreenCo Silver",
    label: "CII GreenCo Silver Rating (facility-level environmental sustainability and resource efficiency)",
    exactUrl: "https://ciigreenpro.com/ecolabelled-products/manufacturer"
  }
];

const BLOCKED_COMPETITORS = /\b(Steelcase|Herman Miller|MillerKnoll|Haworth|Knoll|Okamura|Kokuyo|Vitra|Godrej Interio|Featherlite|Wipro Furniture|AFC India|AFC Furniture Solutions|AFC|GroundLab)\b/gi;
const UNVERIFIED_CLAIMS_REGEX = /\b(ISO\s*9001|ISO\s*14001|ISO\s*45001|ISO\s*50001|ISO\s*13485|ISO\s*37001|BIS\s*1763\d|SEFA\s*8M|SEFA\s*10|CDSCO|CE\s*Mark|Sedex|ZED\s*Bronze|ZED\s*Gold|India\s*Design\s*Mark|Indoor\s*Advantage\s*Gold)\b/i;
const RAW_MM_DIMENSION_REGEX = /\b\d{3,4}\s*(?:[-–]\s*\d{3,4}\s*)?mm\b/i;

const NON_FINAL_PATH_SLUGS = new Set([
  "blog", "blogs", "news", "insights", "insights-research", "people-planet",
  "research", "resources", "articles", "publications", "products", "catalog",
  "categories", "category", "en", "asia-en", "in", "topics", "privacy", "design",
  "hybrid-work", "wellbeing", "sustainability", "culture", "technology", "tag", "tags", "author"
]);

const WORKSPACE_RELEVANT_REGEX = /\b(office|workplace|workspace|ergonomic|chair|desk|workstation|acoustic|privacy|focus|collaborat|hybrid|shift|gcc|posture|sit-stand|height-adjustable|indoor-air|wellbeing|floorplate|meeting|conference|pod|booth|modular|commercial|interior|design|space)\b/i;
const IRRELEVANT_TOPIC_REGEX = /\b(bedroom|dining-table|wardrobe|mattress|kitchen|hospital-bed|school-uniform|investor-relations|quarterly-results|press-release|award-ceremony|showroom-opening)\b/i;

const POST_RESPONSE_SCHEMA = {
  type: "OBJECT",
  properties: {
    heading: { type: "STRING" },
    body: { type: "STRING" },
    hashtags: { type: "STRING" },
    creativeHeroHeadline: { type: "STRING" },
    creativeBadgeTitle: { type: "STRING" },
    creativeSubtext: { type: "STRING" }
  },
  required: ["heading", "body", "hashtags", "creativeHeroHeadline", "creativeBadgeTitle", "creativeSubtext"]
};

const CHECK_RESPONSE_SCHEMA = {
  type: "OBJECT",
  properties: {
    passed: { type: "BOOLEAN" },
    reason: { type: "STRING" }
  },
  required: ["passed", "reason"]
};

if (!GEMINI_KEY) {
  console.error("ERROR: GEMINI_API_KEY secret is missing in GitHub Actions secrets.");
  process.exit(1);
}

function formatTimestamps(dateObj = new Date()) {
  const istLabel = dateObj.toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true
  });
  return {
    createdAt: dateObj.toISOString(),
    istTimestamp: `${istLabel} IST`,
    utcTimestamp: dateObj.toUTCString()
  };
}

function sanitizeBrandCopy(text) {
  return String(text || "")
    .replace(BLOCKED_COMPETITORS, "leading workplace")
    .replace(/leading workplace's/gi, "recent")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

function formatHashtags(rawTags) {
  const tokens = String(rawTags || "")
    .split(/[\s,]+/)
    .map(t => t.replace(/[^a-zA-Z0-9_]/g, ""))
    .filter(Boolean);

  const unique = [];
  for (const token of tokens) {
    const tag = `#${token}`;
    if (!unique.some(existing => existing.toLowerCase() === tag.toLowerCase())) {
      unique.push(tag);
    }
  }
  if (!unique.some(t => t.toLowerCase() === "#durianworkspaces")) {
    unique.unshift("#DurianWorkspaces");
  }
  return unique.slice(0, 5).join(" ");
}

function isStrictFinalArticleUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    if (!/^https?:$/i.test(parsed.protocol)) return false;
    if (/vertexaisearch\.cloud\.google\.com/i.test(parsed.hostname)) return false;

    const parts = parsed.pathname.split("/").filter(Boolean);
    if (parts.length === 0) return false;

    const lastPart = parts[parts.length - 1].toLowerCase();
    if (NON_FINAL_PATH_SLUGS.has(lastPart)) return false;
    if (IRRELEVANT_TOPIC_REGEX.test(parsed.pathname)) return false;

    if (parsed.search.length > 2 && /brand-name=|keywords=|node\/\d+/i.test(parsed.href)) {
      return true;
    }

    const slugWords = lastPart.split("-").filter(Boolean);
    if (slugWords.length < 3) return false;

    return WORKSPACE_RELEVANT_REGEX.test(lastPart);
  } catch (_) {
    return false;
  }
}

function computeSeoGeoScore(post) {
  const heading = String(post.heading || "");
  const body = String(post.body || "");
  const tags = String(post.hashtags || "");
  const sourceUrl = String(post.sourceUrl || "");

  let seoScore = heading.length >= 28 && heading.length <= 85 ? 15 : 8;
  const paragraphs = body.split(/\n\s*\n/).map(p => p.trim()).filter(Boolean);
  const avgParaLen = paragraphs.length ? body.length / paragraphs.length : body.length;
  seoScore += paragraphs.length >= 5 && avgParaLen <= 165 ? 15 : 7;
  if (/\?\s*$/.test(body.trim())) seoScore += 10;
  const tagCount = tags.split(/\s+/).filter(t => t.startsWith("#")).length;
  seoScore += tagCount >= 4 && tagCount <= 5 ? 10 : 5;

  let geoScore = 0;
  if (/durian workspaces/i.test(body) || /#durianworkspaces/i.test(tags)) geoScore += 15;
  if (/\b(India|Indian|GCC|GCCs|enterprise|workplace|ergonomic|BIFMA|GREENGUARD|GreenPro|GRIHA|AIOTA|FSC|PEFC|GreenCo)\b/i.test(body)) geoScore += 15;
  if (isStrictFinalArticleUrl(sourceUrl)) geoScore += 12;
  if (body.length >= 450 && body.length <= 980) geoScore += 8;

  const total = Math.min(100, seoScore + geoScore);
  const grade = total >= 90 ? "A+" : total >= 82 ? "A" : total >= 74 ? "B+" : "B";
  return { total, seoScore, geoScore, grade };
}

function decodeHtmlEntities(str = "") {
  return str
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/
