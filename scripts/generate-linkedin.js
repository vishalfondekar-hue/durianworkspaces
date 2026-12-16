const fs = require("fs");
const path = require("path");

const POSTS_PATH = "data/posts.json";
const KNOWLEDGE_PATH = "data/brand-knowledge.json";
// Use independently provisioned Gemini API projects in priority order.
const GEMINI_KEYS = [
  process.env.GEMINI_API_KEY_1,
  process.env.GEMINI_API_KEY_2,
  process.env.GEMINI_API_KEY_3,
  process.env.GEMINI_API_KEY // legacy single-key fallback
].map(value => String(value || "").trim()).filter(Boolean);
const TARGET_PILLAR = String(process.env.TARGET_PILLAR || "").trim();
const CUSTOM_URL = String(process.env.CUSTOM_URL || "").trim();
const TOPIC_HINT = String(process.env.TOPIC_HINT || "").trim();

const TEXT_MODELS = ["gemini-3.8-flash", "gemini-3.5-flash-lite", "gemini-3.6-flash"];
// Keep hourly API load predictable: one approved text post per run.
const POSTS_PER_RUN = 1;

const ALL_FIVE_PILLARS = [
  "Product Spotlight",
  "Certifications",
  "Sustainability",
  "Thought Leadership",
  "Legacy"
];

function cleanUrl(raw = "") {
  const str = String(raw || "").trim();
  const mdMatch = str.match(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/i);
  if (mdMatch) return mdMatch[2].trim();
  const urlMatch = str.match(/https?:\/\/[^\s)\]]+/i);
  return urlMatch ? urlMatch[0].trim() : str;
}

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
];

const BLOCKED_COMPETITORS = /\b(Steelcase|Herman Miller|MillerKnoll|Haworth|Knoll|Okamura|Kokuyo|Vitra|Godrej Interio|Featherlite|Wipro Furniture|AFC India|AFC Furniture Solutions|AFC|GroundLab)\b/gi;
const BLOCKED_SOURCE_HOSTS = /(afcindia|steelcase|hermanmiller|millerknoll|haworth|godrej|featherlite|wipro|okamura|kokuyo|vitra|knoll)/i;
const APPROVED_RESEARCH_SOURCES = ["https://www.sciencedirect.com/science/article/pii/S0360132325001271","https://pubmed.ncbi.nlm.nih.gov/40392136/","https://www.cbre.co.in/insights/reports/2025-india-office-occupier-survey","https://link.springer.com/article/10.1007/s43545-026-01654-8","https://www.gallup.com/workplace/713372/rebuilding-indian-workplaces-for-the-future-report.aspx"];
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

if (GEMINI_KEYS.length === 0) {
  console.error("ERROR: Add GEMINI_API_KEY_1, GEMINI_API_KEY_2 and GEMINI_API_KEY_3 (or legacy GEMINI_API_KEY) to GitHub Actions secrets.");
  process.exit(1);
}

function safeJsonParse(raw, fallback = null) {
  if (typeof raw !== "string") return fallback;
  const cleaned = raw
    .replace(/^\s*```(?:json|javascript|js)?\s*/i, "")
    .replace(/\s*```(?:\[cite:[^\]]*\])?\s*$/i, "")
    .replace(/\[cite:[^\]]*\]/gi, "")
    .trim();
  return JSON.parse(cleaned);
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
    const normalized = cleanUrl(rawUrl);
    const parsed = new URL(normalized);
    if (!/^https?:$/i.test(parsed.protocol)) return false;
    if (/vertexaisearch\.cloud\.google\.com/i.test(parsed.hostname)) return false;
    if (BLOCKED_SOURCE_HOSTS.test(parsed.hostname)) return false;
    if (APPROVED_RESEARCH_SOURCES.includes(normalized)) return true;

    const parts = parsed.pathname.split("/").filter(Boolean);
    const lastPart = (parts[parts.length - 1] || "").toLowerCase();
    if (parsed.search.length > 2 && /brand-name=|keywords=|node\/\d+|all=1/i.test(parsed.href)) return true;
    if (parts.length === 0) return false;
    if (NON_FINAL_PATH_SLUGS.has(lastPart)) return false;
    if (IRRELEVANT_TOPIC_REGEX.test(parsed.pathname)) return false;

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
  const sourceUrl = cleanUrl(post.sourceUrl || "");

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
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&ndash;|&mdash;/gi, "-")
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)));
}

async function fetchHtml(rawUrl) {
  const url = cleanUrl(rawUrl);
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        "User-Agent": "Mozilla/5.0 (compatible; DurianWorkspacesResearchBot/1.0)"
      }
    });
    clearTimeout(timer);
    if (!res.ok) return null;
    return await res.text();
  } catch (err) {
    console.warn(`Fetch failed for ${url}: ${err.message}`);
    return null;
  }
}

async function crawlWorkspaceArticles(knowledge) {
  const refs = Array.isArray(knowledge.referenceResearchUrls) ? knowledge.referenceResearchUrls : [];
  const discovered = new Set();

  for (const rawRef of refs) {
    const ref = cleanUrl(rawRef);
    // Certification registries are handled by the Certifications pillar, never as article candidates.
    if (CERTIFICATION_SOURCES.some(item => cleanUrl(item.exactUrl) === ref)) continue;
    if (isStrictFinalArticleUrl(ref)) {
      discovered.add(ref);
      continue;
    }
    console.log(`Crawling hub page for final workspace articles: ${ref}`);
    const html = await fetchHtml(ref);
    if (!html) continue;

    let baseParsed;
    try {
      baseParsed = new URL(ref);
    } catch (_) {
      continue;
    }

    const hrefRegex = /href=["']([^"'#]+)["']/gi;
    let match;
    while ((match = hrefRegex.exec(html)) !== null) {
      try {
        const resolved = new URL(match[1], ref);
        resolved.hash = "";
        resolved.search = "";
        if (resolved.hostname !== baseParsed.hostname) continue;
        const normalizedUrl = resolved.toString();
        if (isStrictFinalArticleUrl(normalizedUrl)) {
          discovered.add(normalizedUrl);
        }
      } catch (_) {}
    }
  }

  console.log(`Discovered ${discovered.size} final, workspace-aligned article URLs.`);
  return Array.from(discovered);
}

async function readFullArticleFromUrl(rawArticleUrl) {
  const articleUrl = cleanUrl(rawArticleUrl);
  const html = await fetchHtml(articleUrl);
  if (!html) return null;

  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const h1Match = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
  const rawTitle = decodeHtmlEntities((h1Match?.[1] || titleMatch?.[1] || "").replace(/<[^>]+>/g, " "))
    .replace(/\s+/g, " ")
    .trim();

  const cleanedBodyHtml = html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<nav[\s\S]*?<\/nav>/gi, " ")
    .replace(/<footer[\s\S]*?<\/footer>/gi, " ")
    .replace(/<header[\s\S]*?<\/header>/gi, " ");

  const paragraphs = [];
  const pRegex = /<(?:p|h2|h3|li)[^>]*>([\s\S]*?)<\/(?:p|h2|h3|li)>/gi;
  let m;
  while ((m = pRegex.exec(cleanedBodyHtml)) !== null) {
    const line = decodeHtmlEntities(m[1].replace(/<[^>]+>/g, " "))
      .replace(/\s+/g, " ")
      .trim();
    if (line.length >= 45 && line.length <= 900) {
      paragraphs.push(line);
    }
  }

  const fullText = paragraphs.slice(0, 28).join("\n\n");
  if (fullText.length < 300) return null;

  if (!WORKSPACE_RELEVANT_REGEX.test(fullText) || IRRELEVANT_TOPIC_REGEX.test(rawTitle)) {
    return null;
  }

  return {
    url: articleUrl,
    title: sanitizeBrandCopy(rawTitle || articleUrl),
    content: fullText.slice(0, 6500)
  };
}

function isTooSimilar(candidateHeading, existingPosts) {
  const normalize = s =>
    new Set(
      String(s || "")
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, "")
        .split(/\s+/)
        .filter(w => w.length > 3)
    );
  const candWords = normalize(candidateHeading);
  if (candWords.size === 0) return false;

  for (const post of existingPosts.slice(0, 45)) {
    const oldWords = normalize(post.heading);
    if (oldWords.size === 0) continue;
    let overlap = 0;
    for (const w of candWords) {
      if (oldWords.has(w)) overlap++;
    }
    if (overlap / Math.max(candWords.size, oldWords.size) >= 0.65) return true;
  }
  return false;
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function callGemini(prompt, { useSearch = false, schema = null, temperature = 0.65 } = {}) {
  const retryableStatuses = new Set([408, 429, 500, 502, 503, 504]);
  for (const model of TEXT_MODELS) {
    for (let keyIndex = 0; keyIndex < GEMINI_KEYS.length; keyIndex++) {
      const apiKey = GEMINI_KEYS[keyIndex];
      for (let attempt = 1; attempt <= 2; attempt++) {
        try {
          const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;
          const payload = {
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: {
              temperature,
              ...(schema ? { responseMimeType: "application/json", responseSchema: schema } : {})
            }
          };
          if (useSearch) payload.tools = [{ google_search: {} }];

          const res = await fetch(endpoint, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload)
          });

          if (!res.ok) {
            const errBody = await res.text();
            const quotaError = res.status === 429 || /quota|rate.?limit|resource.?exhausted/i.test(errBody);
            console.warn(`Model ${model}, Gemini key ${keyIndex + 1}/${GEMINI_KEYS.length} returned ${res.status} (attempt ${attempt}/2): ${errBody.slice(0, 180)}`);
            // Quota is project/key specific: move immediately to the next independent project.
            if (quotaError) break;
            if (retryableStatuses.has(res.status) && attempt < 2) {
              await sleep(1200 * attempt);
              continue;
            }
            break;
          }

          const data = await res.json();
          const responseText = data?.candidates?.[0]?.content?.parts
            ?.map(p => p.text || "")
            .join("\\n")
            .trim();
          if (!responseText) {
            console.warn(`Model ${model}, Gemini key ${keyIndex + 1} returned no text content.`);
            break;
          }

          let parsed = null;
          if (schema) {
            try {
              parsed = safeJsonParse(responseText);
            } catch (err) {
              console.warn(`Model ${model}, Gemini key ${keyIndex + 1} returned invalid structured JSON: ${err.message}`);
              break;
            }
            if (!parsed) break;
          }
          if (keyIndex > 0) console.log(`Gemini fallback key ${keyIndex + 1} succeeded with model ${model}.`);
          return { parsed, text: responseText };
        } catch (err) {
          console.warn(`Model ${model}, Gemini key ${keyIndex + 1}/${GEMINI_KEYS.length} error (attempt ${attempt}/2): ${err.message}`);
          if (attempt < 2) await sleep(1200 * attempt);
        }
      }
    }
  }
  console.error(`All ${GEMINI_KEYS.length} configured Gemini API key(s) and text models were exhausted or unavailable.`);
  return null;
}
async function checkPass1Compliance(draft, pillar, sourceUrl, hasProducts, sourceTitle, sourceText, extractedInsights, knowledge) {
  const fullText = `${draft.heading}\n${draft.body}\n${draft.hashtags}`;

  if (pillar === "Product Spotlight" && !hasProducts) {
    return { passed: false, reason: "Product Spotlight requires spec-verified promoted products." };
  }
  const isApprovedRegistry = pillar === "Certifications" && CERTIFICATION_SOURCES.some(item => cleanUrl(item.exactUrl) === cleanUrl(sourceUrl));
  const isVerifiedDurianCatalogue = pillar === "Product Spotlight" && hasProducts && /^https:\/\/www\.durian\.in\/?$/i.test(cleanUrl(sourceUrl));
  if (!isApprovedRegistry && !isVerifiedDurianCatalogue && !isStrictFinalArticleUrl(sourceUrl)) {
    return { passed: false, reason: "Source URL (" + sourceUrl + ") is not an approved article/registry URL." };
  }
  if (BLOCKED_COMPETITORS.test(fullText)) {
    BLOCKED_COMPETITORS.lastIndex = 0;
    return { passed: false, reason: "Contains a competitor brand name." };
  }
  BLOCKED_COMPETITORS.lastIndex = 0;

  if (UNVERIFIED_CLAIMS_REGEX.test(fullText)) {
    return { passed: false, reason: "Mentions an unverified tracker item (ISO/BIS/SEFA/ZED/Sedex)." };
  }
  if (!hasProducts && RAW_MM_DIMENSION_REGEX.test(fullText)) {
    return { passed: false, reason: "Contains raw millimeter measurements before verified product specs are available." };
  }

  const res = await callGemini(
    [
      "CHECK 1 OF 3 (Compliance, Source Neutrality & Brand-Universal Gate): Verify this draft against Durian Workspaces rules.",
      "CRITICAL EXTERNAL-SOURCE FIREWALL: The source may belong to another furniture brand or describe that source brand's own product. Separate transferable, generic workplace knowledge from source-owned/proprietary information.",
      "ALLOW: broad workplace principles, general design considerations, commonly understood furniture categories, neutral ergonomic concepts, and general observations that do not identify or imply ownership of the source brand's product.",
      "DO NOT TRANSFER TO DURIAN: source company's name, product/model/range names, proprietary feature names, unique mechanisms or technology, exact specifications/dimensions/materials/finishes/configurations, performance or safety claims, certifications, warranties, pricing, manufacturing claims, product availability, and distinctive marketing language. These may be used for Durian only if independently confirmed in the supplied Durian brand knowledge or verified product catalogue.",
      "Do not convert a source brand's product claim into first-person Durian language such as 'our', 'we offer', 'our workstations', or imply Durian sells the same product. If a category or capability is not verified for Durian, discuss it only as a general industry/workplace consideration, without product ownership or a Durian sales claim.",
      "Reject close paraphrases of source copy. The post must be independently written and should communicate only the generic insight that remains after proprietary details are removed.",
      "Also fail for unverified certifications (ISO, BIS, SEFA, ZED, Sedex), invented Durian product specs, competitor names, or unsupported Durian product/service claims.",
      "Source title: " + String(sourceTitle || ""),
      "Source text for comparison: " + String(sourceText || "").slice(0, 6500),
      "Permitted generic insight brief: " + String(extractedInsights || ""),
      "Durian verified brand knowledge: " + JSON.stringify({
        brand: knowledge?.brand,
        productCatalog: (knowledge?.productCatalog || []).filter(p => p.promotedOnLinkedIn === true && p.catalogueSpecsUploaded === true),
        verifiedProductCertifications: knowledge?.verifiedProductCertifications,
        confirmedOrganizationalAndErgonomicCredentials: knowledge?.confirmedOrganizationalAndErgonomicCredentials
      }),
      "Draft to audit: " + JSON.stringify(draft)
    ].join("\n\n"),
    { schema: CHECK_RESPONSE_SCHEMA, temperature: 0.1 }
  );
  return res?.parsed || { passed: false, reason: "AI audit unavailable or invalid JSON; fail closed." };
}

async function checkPass2FocusAndOriginality(draft, topicLabel, existingPosts) {
  if (isTooSimilar(draft.heading, existingPosts)) {
    return { passed: false, reason: "Heading is too similar to an existing post." };
  }
  const res = await callGemini(
    [
      "CHECK 2 OF 3 (Single-Focus & Crisp Editorial Length Gate): Verify this post covers ONE clear angle/certification cleanly.",
      `Assigned topic: "${topicLabel}".`,
      "Fail if it bundles multiple unrelated certifications ('khichdi') or writes bloated paragraphs.",
      JSON.stringify(draft)
    ].join("\n\n"),
    { schema: CHECK_RESPONSE_SCHEMA, temperature: 0.1 }
  );
  return res?.parsed || { passed: false, reason: "AI audit unavailable or invalid JSON; fail closed." };
}

function ensureClosingQuestion(body, pillar) {
  const text = String(body || "").trim();
  if (/\?["'”’)]?\s*$/.test(text)) return text;
  const questions = {
    "Product Spotlight": "What would the right product change about your team's workday?",
    "Certifications": "How does verified quality shape the workplace you want to create?",
    "Sustainability": "What role should sustainability play in your next workplace decision?",
    "Thought Leadership": "Is your workplace designed around how people actually work?",
    "Legacy": "What should a lasting workplace experience make possible next?"
  };
  return text + "\n\n" + (questions[pillar] || "How well does your workplace support the way your people work?");
}

async function checkPass3PillarFit(draft, pillar) {
  if (draft.body.length < 320 || draft.body.length > 1150) {
    return { passed: false, reason: `Body length (${draft.body.length} chars) must stay concise (320-1150 chars).` };
  }
  if (!/\?["'”’)]?\s*$/.test(draft.body.trim())) {
    return { passed: false, reason: "Post must end with a sharp closing question." };
  }
  const res = await callGemini(
    [
      "CHECK 3 OF 3 (Pillar Fit & Rhythm Gate): Verify the post belongs under pillar:",
      `"${pillar}" and uses short 1-2 sentence paragraphs with a sharp closing question at the end.`,
      JSON.stringify(draft)
    ].join("\n\n"),
    { schema: CHECK_RESPONSE_SCHEMA, temperature: 0.1 }
  );
  return res?.parsed || { passed: false, reason: "AI audit unavailable or invalid JSON; fail closed." };
}

(async () => {
  fs.mkdirSync(path.dirname(POSTS_PATH), { recursive: true });
  const existing = fs.existsSync(POSTS_PATH)
    ? safeJsonParse(fs.readFileSync(POSTS_PATH, "utf8"), [])
    : [];
  const knowledge = fs.existsSync(KNOWLEDGE_PATH)
    ? safeJsonParse(fs.readFileSync(KNOWLEDGE_PATH, "utf8"), { brand: "Durian Workspaces", productCatalog: [] })
    : { brand: "Durian Workspaces", productCatalog: [] };

  const verifiedProductCatalog = Array.isArray(knowledge.productCatalog)
    ? knowledge.productCatalog.filter(
        item => item && item.promotedOnLinkedIn === true && item.catalogueSpecsUploaded === true
      )
    : [];

  const hasProductData =
    knowledge.productCatalogLockedUntilCatalogueUpload !== true &&
    verifiedProductCatalog.length > 0;

  const activePillars = hasProductData
    ? ALL_FIVE_PILLARS
    : ALL_FIVE_PILLARS.filter(p => p !== "Product Spotlight");

  const cleanExisting = hasProductData
    ? existing
    : existing.filter(p => p.pillar !== "Product Spotlight");

  if (TARGET_PILLAR === "Product Spotlight" && !hasProductData) {
    console.error("ERROR: Product Spotlight requires catalogue-verified promoted products.");
    process.exit(1);
  }

  const discoveredSubpages = await crawlWorkspaceArticles(knowledge);
  const usedUrls = new Set(cleanExisting.map(p => cleanUrl(p.sourceUrl || "")).filter(Boolean));
  const unreadSubpages = discoveredSubpages.filter(u => !usedUrls.has(u));
  const candidateArticlePool = unreadSubpages.length > 0 ? unreadSubpages : discoveredSubpages;

  let pillarsToGenerate = [];
  if (TARGET_PILLAR && activePillars.includes(TARGET_PILLAR)) {
    // Manual dispatch may still request a specific pillar.
    pillarsToGenerate = [TARGET_PILLAR];
  } else {
    // Every scheduled run rotates through ALL active pillars automatically.
    // Product and certification posts use verified first-party data; editorial
    // pillars use the configured research articles discovered above.
    const scheduledPillars = activePillars.slice();
    const latestScheduledPost = cleanExisting.find(p => scheduledPillars.includes(p.pillar));
    const lastIdx = latestScheduledPost ? scheduledPillars.indexOf(latestScheduledPost.pillar) : -1;
    pillarsToGenerate = [scheduledPillars[(lastIdx + 1) % scheduledPillars.length]];
    console.log(`Automatic pillar rotation: ${pillarsToGenerate[0]} (of ${scheduledPillars.length} active pillars).`);
  }

  const addedPosts = [];
  let articleCursor = 0;

  for (let i = 0; i < pillarsToGenerate.length; i++) {
    const pillar = pillarsToGenerate[i];
    const combinedHistory = [...addedPosts, ...cleanExisting];
    const recentHeadings = combinedHistory.slice(0, 35).map(p => `- ${p.heading}`).join("\n");

    let exactSourceUrl = "";
    let exactSourceTitle = "";
    let topicKey = "";
    let certBadge = pillar;
    let topicLabel = "";
    let articleBodyForExtraction = "";
    let featuredProduct = null;

    if (CUSTOM_URL && i === 0) {
      const cleanCustom = cleanUrl(CUSTOM_URL);
      if (!isStrictFinalArticleUrl(cleanCustom)) {
        console.error(`ERROR: CUSTOM_URL (${cleanCustom}) must be a final, workspace-aligned article URL.`);
        process.exit(1);
      }
      const loaded = await readFullArticleFromUrl(cleanCustom);
      if (!loaded) {
        console.error(`ERROR: Could not extract workspace-relevant article text from ${cleanCustom}.`);
        process.exit(1);
      }
      exactSourceUrl = loaded.url;
      exactSourceTitle = loaded.title;
      topicKey = `custom-${path.basename(new URL(loaded.url).pathname).slice(0, 40)}`;
      certBadge = pillar.toUpperCase();
      topicLabel = loaded.title;
      articleBodyForExtraction = loaded.content;
    } else if (pillar === "Product Spotlight") {
      const recentProdIds = combinedHistory.map(p => p.featuredProductId).filter(Boolean);
      featuredProduct =
        verifiedProductCatalog
          .slice()
          .sort((a, b) => {
            const idxA = recentProdIds.indexOf(a.id);
            const idxB = recentProdIds.indexOf(b.id);
            const scoreA = idxA === -1 ? 9999 : idxA;
            const scoreB = idxB === -1 ? 9999 : idxB;
            return scoreB - scoreA;
          })[0] || null;

      exactSourceUrl = "https://www.durian.in";
      exactSourceTitle = "Durian Workspaces Verified Catalogue — " + featuredProduct.parentName + " (" + featuredProduct.categoryLevel2 + ")";
      topicKey = "prod-" + featuredProduct.id;
      certBadge = featuredProduct.parentName;
      topicLabel = featuredProduct.parentName + " " + featuredProduct.categoryLevel2;
      articleBodyForExtraction = [
        "Verified Durian Workspaces product: " + featuredProduct.parentName + ".",
        "Category: " + featuredProduct.categoryLevel1 + " / " + featuredProduct.categoryLevel2 + ".",
        featuredProduct.material ? "Catalogue material: " + featuredProduct.material + "." : "",
        featuredProduct.colour ? "Catalogue colour: " + featuredProduct.colour + "." : "",
        Array.isArray(featuredProduct.features) ? "Verified catalogue features: " + featuredProduct.features.join(", ") + "." : "",
        featuredProduct.dimensionsMm ? "Catalogue dimensions: " + featuredProduct.dimensionsMm + "." : ""
      ].filter(Boolean).join(" ");

    } else if (pillar === "Certifications") {
      const recentKeys = combinedHistory.map(p => p.topicKey).filter(Boolean);
      const certItem = CERTIFICATION_SOURCES
        .slice()
        .sort((a, b) => {
          const scoreA = recentKeys.indexOf(a.key) === -1 ? 9999 : recentKeys.indexOf(a.key);
          const scoreB = recentKeys.indexOf(b.key) === -1 ? 9999 : recentKeys.indexOf(b.key);
          return scoreB - scoreA;
        })[0];

      exactSourceUrl = cleanUrl(certItem.exactUrl);
      exactSourceTitle = certItem.label;
      topicKey = certItem.key;
      certBadge = certItem.certBadge;
      topicLabel = certItem.label;
      articleBodyForExtraction = `Verified Credential Focus: ${certItem.label}. Registry URL: ${exactSourceUrl}.`;
    } else {
      let loadedArticle = null;
      while (articleCursor < candidateArticlePool.length && !loadedArticle) {
        const nextUrl = candidateArticlePool[articleCursor++];
        if (addedPosts.some(p => p.sourceUrl === nextUrl)) continue;
        console.log(`Reading final subpage article: ${nextUrl}`);
        loadedArticle = await readFullArticleFromUrl(nextUrl);
      }

      if (!loadedArticle) {
        console.warn(`No readable workspace-aligned article left for [${pillar}]; skipping.`);
        continue;
      }

      exactSourceUrl = loadedArticle.url;
      exactSourceTitle = loadedArticle.title;
      topicKey = `article-${path.basename(new URL(loadedArticle.url).pathname).slice(0, 40)}`;
      certBadge = pillar.toUpperCase();
      topicLabel = loadedArticle.title;
      articleBodyForExtraction = loadedArticle.content;
    }

    console.log(`[${i + 1}/${pillarsToGenerate.length}] Extracting generalized editorial brief from [${exactSourceUrl}] for ${pillar}...`);
    const insightRes = await callGemini(
      [
        `Read this extracted source text from ${exactSourceUrl}:`,
        articleBodyForExtraction,
        TOPIC_HINT && i === 0 ? `Editorial Angle Hint from User: "${TOPIC_HINT}"` : "",
        pillar === "Product Spotlight"
          ? "For Product Spotlight, use ONLY the supplied verified Durian catalogue facts. Preserve the exact product line, category and listed attributes. Do not add unlisted features, dimensions, materials, finishes or performance claims."
          : pillar === "Certifications"
            ? "For Certifications, use the exact credential, verified listing count, registry evidence and business meaning supplied in Durian brand knowledge. These are Durian-verified facts and must be the subject of the post; do not replace them with generic workplace advice or invent additional credentials."
            : "For non-product, non-certification editorial pillars, extract only generic, transferable workplace knowledge from independent research. Never treat a third-party company claim as a Durian capability.",
        "Apply a strict SOURCE-TO-BRAND FIREWALL before writing:",
        pillar === "Certifications"
          ? "- KEEP only the exact Durian-verified credential, registry evidence, verified listing count and supplied business meaning for this single certification."
          : "- KEEP only general industry knowledge, broad workplace principles, neutral design considerations, and commonly understood category-level concepts that are not exclusive to the source company.",
        pillar === "Certifications"
          ? "- DISCARD unverified credentials, unrelated certifications, unsupported performance claims, competitor references and any details not present in the supplied verified brand knowledge."
          : "- DISCARD the source company's identity, product/model/range names, branded terminology, proprietary features, distinctive mechanisms/technology, unique configurations, exact dimensions/specifications/materials/finishes, product-level performance or safety claims, warranties, prices, certifications, manufacturing/installation claims, and sales promises.",
        "- Never imply Durian offers a product or capability merely because it appears on the source website. A capability can be attributed to Durian only when independently supported by the verified Durian brand knowledge/product catalogue supplied below.",
        "- Do not paraphrase the source's marketing copy. Reframe the generic idea in original language and keep the source URL only as research provenance.",
        "Rules:",
        "- Write 3 short, clear bullet points in plain, natural words (no jargon, no stiff corporate filler).",
        "- For Product Spotlight, reference ONLY the verified promoted product name, category, and catalogue attributes provided above.",
        "- Strip out ALL competitor brand names and unverified certifications.",
        pillar === "Certifications"
          ? "- If no exact verified credential evidence remains in the supplied registry and brand knowledge, return exactly: NO_TRANSFERABLE_INSIGHT."
          : "- If no genuinely generic and useful insight remains after removing proprietary details, return exactly: NO_TRANSFERABLE_INSIGHT."
      ].filter(Boolean).join("\n\n"),
      { useSearch: false, temperature: 0.35 }
    );

    if (!insightRes?.text) {
      console.warn(`Skipping [${pillar}]: research extraction failed; no fallback content will be invented.`);
      continue;
    }
    const extractedInsights = sanitizeBrandCopy(insightRes.text);
    if (/NO_TRANSFERABLE_INSIGHT/i.test(extractedInsights)) {
      console.warn(`Skipping [${pillar}]: source contains no safe, transferable generic insight.`);
      continue;
    }

    let feedbackNotes = "";
    let approvedPost = null;

    for (let attempt = 1; attempt <= 2; attempt++) {
      const writePrompt = [
        "You are the B2B LinkedIn content writer for Durian Workspaces (commercial office furniture & workspaces in India).",
        `Write 1 crisp, human, high-impact LinkedIn post strictly for pillar "${pillar}" based directly on the editorial brief below.`,
        `Final Source URL: ${exactSourceUrl}`,
        `Source Article Title: "${exactSourceTitle}"`,
        TOPIC_HINT && i === 0 ? `Requested Angle Hint: "${TOPIC_HINT}"` : "",
        "STYLE BENCHMARK (MATCH THIS LENGTH & RHYTHM):",
        `"An office is more than a collection of rooms.\n\nIt is an environment that influences how people focus, collaborate, communicate, recharge and move through their workday.\n\nDifferent tasks demand different conditions. Deep work requires concentration. Collaboration needs openness and interaction.\n\nThe strongest workplaces don't force every activity into the same environment.\n\nBecause when a workplace is designed around behaviour, the space doesn't just accommodate work—it actively enables it.\n\nDoes your workplace support the different ways your people actually work?"`,
        "STRICT RULES:",
        "1. CONCISE LINKEDIN LENGTH: Keep body between 500 and 950 characters total (6 to 9 short, punchy 1-2 sentence paragraphs separated by blank lines). Never write long blog essays.",
        "2. ONE FOCUS PER POST: Stay focused on one clear idea, product line, or single certification ('no khichdi').",
        "3. SOURCE-TO-BRAND FIREWALL: Use only generic, non-proprietary workplace insights from external sources. Never transfer another brand's product/model names, unique features, technology, specifications, finishes, performance/safety claims, certifications, warranties, pricing, manufacturing claims, or marketing language to Durian.",
        "4. DURIAN CLAIMS MUST BE VERIFIED: Do not say 'our' or 'we offer' for a product/category/capability unless it is explicitly supported by the verified Durian brand knowledge or a promoted product with uploaded catalogue specifications. Otherwise discuss it only as a general industry principle, not a Durian offering.",
        "5. UNIVERSAL WORKSPACE ALIGNMENT: Zero competitor names, zero unverified ISO/BIS/SEFA/ZED/Sedex claims.",
        "6. HASHTAGS: 4 to 5 space-separated #CamelCase hashtags starting with #DurianWorkspaces (no commas).",
        "7. CAMPAIGN CREATIVE FIELDS:",
        "   - creativeHeroHeadline: Short 4-7 word poster headline.",
        "   - creativeBadgeTitle: Short badge title.",
        "   - creativeSubtext: Crisp 1-sentence subtext (max 115 chars) for the creative poster.",
        "8. AVOID DUPLICATES: Do not repeat any of the Recent Headings below.",
        feedbackNotes ? `FIX THESE AUDIT NOTES:\n${feedbackNotes}` : "",
        "Editorial Brief:\n" + extractedInsights,
        "Verified Brand Knowledge:\n" + JSON.stringify({
          brand: knowledge.brand,
          parentCompany: knowledge.parentCompany,
          featuredProduct,
          verifiedProductCertifications: knowledge.verifiedProductCertifications,
          confirmedOrganizationalAndErgonomicCredentials: knowledge.confirmedOrganizationalAndErgonomicCredentials
        }),
        "Recent Headings:\n" + recentHeadings
      ].filter(Boolean).join("\n\n");

      const genRes = await callGemini(writePrompt, {
        useSearch: false,
        schema: POST_RESPONSE_SCHEMA,
        temperature: attempt === 1 ? 0.68 : 0.45
      });

      const draftRaw = genRes?.parsed;
      if (!draftRaw?.heading || !draftRaw?.body || !draftRaw?.hashtags) continue;

      const candidate = {
        pillar,
        heading: sanitizeBrandCopy(draftRaw.heading),
        body: ensureClosingQuestion(sanitizeBrandCopy(draftRaw.body), pillar),
        hashtags: formatHashtags(sanitizeBrandCopy(draftRaw.hashtags)),
        creativeHeroHeadline: sanitizeBrandCopy(draftRaw.creativeHeroHeadline || draftRaw.heading),
        creativeBadgeTitle: sanitizeBrandCopy(draftRaw.creativeBadgeTitle || certBadge),
        creativeSubtext: sanitizeBrandCopy(draftRaw.creativeSubtext || draftRaw.body.split("\n")[0])
      };

      const c1 = await checkPass1Compliance(
        candidate, pillar, exactSourceUrl, Boolean(featuredProduct),
        exactSourceTitle, articleBodyForExtraction, extractedInsights, knowledge
      );
      if (!c1.passed) {
        feedbackNotes = `Check 1 failed: ${c1.reason}`;
        console.warn(`Attempt ${attempt} [${pillar}] failed Check 1: ${c1.reason}`);
        continue;
      }

      const c2 = await checkPass2FocusAndOriginality(candidate, topicLabel, combinedHistory);
      if (!c2.passed) {
        feedbackNotes = `Check 2 failed: ${c2.reason}`;
        console.warn(`Attempt ${attempt} [${pillar}] failed Check 2: ${c2.reason}`);
        continue;
      }

      const c3 = await checkPass3PillarFit(candidate, pillar);
      if (!c3.passed) {
        feedbackNotes = `Check 3 failed: ${c3.reason}`;
        console.warn(`Attempt ${attempt} [${pillar}] failed Check 3: ${c3.reason}`);
        continue;
      }

      const stamps = formatTimestamps(new Date(Date.now() + i * 1000));
      approvedPost = {
        id: `dw-${Date.now()}-${i}`,
        topicKey,
        certBadge,
        featuredProductId: featuredProduct ? featuredProduct.id : null,
        featuredProductName: featuredProduct ? featuredProduct.parentName : null,
        sourceUrl: exactSourceUrl,
        sourceTitle: exactSourceTitle,
        extractedInsights,
        checkedTimes: 3,
        ...candidate,
        ...stamps
      };
      approvedPost.seoGeo = computeSeoGeoScore(approvedPost);

      // Scheduled content generation is text-only; no image API requests are made.
      approvedPost.imageUrl = "";
      approvedPost.imagePrompt = "";
      break;
    }

    if (approvedPost) {
      addedPosts.push(approvedPost);
      console.log(`3x-Checked & Approved [${pillar}] (SEO/GEO ${approvedPost.seoGeo.total}/100): ${approvedPost.heading} | Creative: ${approvedPost.imageUrl || "none"}`);
    } else {
      console.warn(`Skipped [${pillar}] after failing the 3-check gate.`);
    }
  }

  if (addedPosts.length === 0) {
    console.log("No new post met the source and editorial gates in this run. Existing approved posts are preserved.");
    process.exit(0);
  }

  const finalPosts = [...addedPosts, ...cleanExisting].slice(0, 150);
  fs.writeFileSync(POSTS_PATH, JSON.stringify(finalPosts, null, 2));
  console.log(`Saved ${addedPosts.length} 3x-checked posts to ${POSTS_PATH} (total: ${finalPosts.length}).`);
})();
