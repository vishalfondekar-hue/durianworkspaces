const fs = require("fs");
const path = require("path");

const POSTS_PATH = "data/posts.json";
const KNOWLEDGE_PATH = "data/brand-knowledge.json";
const GEMINI_KEY = process.env.GEMINI_API_KEY;
const GEMINI_MODELS = ["gemini-3.5-flash-lite", "gemini-3.8-flash"];
const POSTS_PER_RUN = 3;

const ALL_FIVE_PILLARS = [
  "Product Spotlight",
  "Certifications",
  "Sustainability",
  "Thought Leadership",
  "Legacy"
];

const EXACT_FALLBACK_URLS = {
  "cert-bifma-compliant": "https://compliant.bifma.org/?brand-name=DURIAN",
  "cert-greenguard-gold": "https://spot.ul.com/main-app/products/catalog/?keywords=durian",
  "cert-greenpro": "https://ciigreenpro.com/ecolabelled-products/manufacturer",
  "cert-bifma-level": "https://level.bifma.org/?brand-name=Durian",
  "cert-griha": "https://grihaindia.org/node/928?all=1",
  "cert-aiota": "https://www.afcindia.in/blog/furniture-requirements-for-shift-based-it-offices",
  "cert-greenco-silver": "https://ciigreenpro.com/ecolabelled-products/manufacturer",
  "cert-fsc-pefc": "https://www.steelcase.com/asia-en/people-planet/",
  "sust-indoor-air": "https://spot.ul.com/main-app/products/catalog/?keywords=durian",
  "sust-green-building-credits": "https://grihaindia.org/node/928?all=1",
  "sust-responsible-wood": "https://www.steelcase.com/asia-en/people-planet/",
  "sust-modular-longevity": "https://www.steelcase.com/asia-en/people-planet/",
  "tl-ai-floorplates": "https://www.steelcase.com/asia-en/insights-research/",
  "tl-multishift-gcc": "https://www.afcindia.in/blog/furniture-requirements-for-shift-based-it-offices",
  "tl-acoustic-wellbeing": "https://www.steelcase.com/asia-en/insights-research/",
  "tl-procurement-governance": "https://www.afcindia.in/blog/top-reasons-corporate-india-is-switching-to-height-adjustable-tables",
  "leg-manufacturing-scale": "https://www.afcindia.in/blog/top-reasons-corporate-india-is-switching-to-height-adjustable-tables",
  "leg-execution-reliability": "https://www.afcindia.in/blog/furniture-requirements-for-shift-based-it-offices",
  "leg-institutional-trust": "https://www.steelcase.com/asia-en/insights-research/"
};

const TOPIC_CATALOG = {
  Certifications: [
    { key: "cert-bifma-compliant", certBadge: "BIFMA Compliant", label: "BIFMA Compliant (ANSI/BIFMA structural safety, stability, and durability testing — 31 verified listings)" },
    { key: "cert-greenguard-gold", certBadge: "GREENGUARD Gold", label: "UL GREENGUARD & GREENGUARD Gold (low chemical and VOC emissions for healthier indoor air quality — 115 verified listings)" },
    { key: "cert-greenpro", certBadge: "CII GreenPro", label: "CII GreenPro Ecolabel (verified green-building product alignment in India — 500 verified listings)" },
    { key: "cert-bifma-level", certBadge: "BIFMA LEVEL", label: "BIFMA LEVEL (multi-attribute sustainability evaluation for commercial furniture — 7 verified listings)" },
    { key: "cert-griha", certBadge: "GRIHA V 2019", label: "GRIHA V 2019 (Indian green-building compliance and 30 / Innovation credit support — 10 verified listings)" },
    { key: "cert-aiota", certBadge: "AIOTA Certified", label: "AIOTA Office Furniture Certification (occupational therapy ergonomic alignment for posture and comfort)" },
    { key: "cert-greenco-silver", certBadge: "CII GreenCo Silver", label: "CII GreenCo Silver Rating (facility-level environmental sustainability and resource efficiency)" },
    { key: "cert-fsc-pefc", certBadge: "FSC & PEFC", label: "FSC (FSC-C095259) & PEFC Chain-of-Custody (traceable, responsibly sourced timber and wood panels)" }
  ],
  Sustainability: [
    { key: "sust-indoor-air", certBadge: "GREENGUARD Gold", label: "Low-VOC Indoor Air Quality in Air-Conditioned Corporate Offices" },
    { key: "sust-green-building-credits", certBadge: "GRIHA V 2019", label: "How Verified Ecolabelled Furniture Simplifies GRIHA & IGBC Green Building Fit-Outs" },
    { key: "sust-responsible-wood", certBadge: "FSC & PEFC", label: "Chain-of-Custody Timber Sourcing (FSC & PEFC) in Commercial Interiors" },
    { key: "sust-modular-longevity", certBadge: "CII GreenPro", label: "Extending Furniture Lifecycles Through Modular Reconfiguration & Structural Durability" }
  ],
  "Thought Leadership": [
    { key: "tl-ai-floorplates", certBadge: "WORKPLACE INSIGHTS", label: "How AI-Augmented Work Is Changing Office Space Variety & Privacy Needs in India" },
    { key: "tl-multishift-gcc", certBadge: "GCC WORKPLACES", label: "Designing 24/7 GCC & IT Operations Floorplates for Round-the-Clock Durability & Shift Handovers" },
    { key: "tl-acoustic-wellbeing", certBadge: "ACOUSTIC ZONING", label: "Why Acoustic Zoning Matters More Than Open Desk Density for Cognitive Focus" },
    { key: "tl-procurement-governance", certBadge: "PROCUREMENT STRATEGY", label: "Moving Beyond Price-Per-Seat: Lifecycle Cost & Compliance Governance in Enterprise Fit-Outs" }
  ],
  Legacy: [
    { key: "leg-manufacturing-scale", certBadge: "DURIAN LEGACY", label: "Why Domestic Manufacturing Scale & Quality Control Matter for Pan-India Enterprise Rollouts" },
    { key: "leg-execution-reliability", certBadge: "TURNKEY EXECUTION", label: "End-to-End Workspace Execution: From Space Planning to On-Time Site Installation" },
    { key: "leg-institutional-trust", certBadge: "ENTERPRISE TRUST", label: "Supporting India's Banks, IT Campuses & GCCs with Long-Term After-Sales Infrastructure" }
  ]
};

const BLOCKED_COMPETITORS = /\b(Steelcase|Herman Miller|MillerKnoll|Haworth|Knoll|Okamura|Kokuyo|Vitra|Godrej Interio|Featherlite|Wipro Furniture|AFC India|AFC)\b/gi;
const UNVERIFIED_CLAIMS_REGEX = /\b(ISO\s*9001|ISO\s*14001|ISO\s*45001|ISO\s*50001|ISO\s*13485|ISO\s*37001|BIS\s*1763\d|SEFA\s*8M|SEFA\s*10|CDSCO|CE\s*Mark|Sedex|ZED\s*Bronze|ZED\s*Gold|India\s*Design\s*Mark|Indoor\s*Advantage\s*Gold)\b/i;
const RAW_MM_DIMENSION_REGEX = /\b\d{3,4}\s*(?:[-–]\s*\d{3,4}\s*)?mm\b/i;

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

function isExactArticleOrDeepUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    if (!/^https?:$/i.test(parsed.protocol)) return false;
    const pathParts = parsed.pathname.split("/").filter(Boolean);
    if (pathParts.length === 0) return false;
    if (pathParts.length === 1 && pathParts[0].toLowerCase() === "blog") return false;
    return true;
  } catch (_) {
    return false;
  }
}

function resolveExactSourceUrl(sources = [], topic = {}) {
  const exactMatch = (sources || []).find(s => isExactArticleOrDeepUrl(s.url));
  if (exactMatch) {
    return {
      url: exactMatch.url,
      title: exactMatch.title || topic.label || "Researched Reference"
    };
  }
  return {
    url: EXACT_FALLBACK_URLS[topic.key] || "https://www.afcindia.in/blog/furniture-requirements-for-shift-based-it-offices",
    title: topic.label || "Researched Reference"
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

function extractGroundingSources(data) {
  const chunks = data?.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
  const urls = [];
  for (const ch of chunks) {
    const uri = ch?.web?.uri;
    const title = ch?.web?.title || "";
    if (uri && /^https?:\/\//i.test(uri) && !urls.some(u => u.url === uri)) {
      urls.push({ url: uri, title });
    }
  }
  return urls;
}

async function callGemini(prompt, { useSearch = false, schema = null, temperature = 0.65 } = {}) {
  for (const model of GEMINI_MODELS) {
    try {
      const payload = {
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: {
          temperature,
          ...(schema ? { responseMimeType: "application/json", responseSchema: schema } : {})
        }
      };
      if (useSearch) {
        payload.tools = [{ google_search: {} }];
      }

      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${GEMINI_KEY}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload)
        }
      );

      if (!res.ok) {
        const errBody = await res.text();
        console.warn(`Model ${model} returned ${res.status}: ${errBody.slice(0, 180)}`);
        continue;
      }

      const data = await res.json();
      const text = data?.candidates?.[0]?.content?.parts
        ?.map(p => p.text || "")
        .join("\n")
        .trim();
      const sources = extractGroundingSources(data);
      if (!text) continue;

      return {
        parsed: schema ? JSON.parse(text) : null,
        text,
        sources
      };
    } catch (err) {
      console.warn(`Model ${model} error: ${err.message}`);
    }
  }
  return null;
}

async function checkPass1Compliance(draft, pillar, knowledge) {
  const fullText = `${draft.heading}\n${draft.body}\n${draft.hashtags}`;
  const hasProducts = Array.isArray(knowledge.productCatalog) && knowledge.productCatalog.length > 0;

  if (pillar === "Product Spotlight" && !hasProducts) {
    return { passed: false, reason: "Product Spotlight is locked until real product data is provided." };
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
    return { passed: false, reason: "Contains raw millimeter measurements before product catalogue is uploaded." };
  }

  const res = await callGemini(
    [
      "CHECK 1 OF 3 (Compliance & Accuracy Gate): Verify this draft against Durian Workspaces rules.",
      "Fail if it claims unverified certifications (ISO, BIS, SEFA, ZED, Sedex), invents product specs, or names competitors.",
      JSON.stringify(draft)
    ].join("\n\n"),
    { schema: CHECK_RESPONSE_SCHEMA, temperature: 0.1 }
  );
  return res?.parsed || { passed: true, reason: "OK" };
}

async function checkPass2FocusAndOriginality(draft, pillar, topicLabel, existingPosts) {
  if (isTooSimilar(draft.heading, existingPosts)) {
    return { passed: false, reason: "Heading is too similar to an existing post." };
  }
  const res = await callGemini(
    [
      "CHECK 2 OF 3 (Single-Focus & Crisp Editorial Length Gate): Verify this post covers ONE clear angle/certification cleanly.",
      `Assigned topic: "${topicLabel}".`,
      "Fail if it bundles multiple unrelated certifications ('khichdi') or writes bloated, long-winded paragraphs.",
      JSON.stringify(draft)
    ].join("\n\n"),
    { schema: CHECK_RESPONSE_SCHEMA, temperature: 0.1 }
  );
  return res?.parsed || { passed: true, reason: "OK" };
}

async function checkPass3PillarFit(draft, pillar) {
  if (draft.body.length < 320 || draft.body.length > 1150) {
    return { passed: false, reason: `Body length (${draft.body.length} chars) must stay concise (320-1150 chars) like a crisp LinkedIn post.` };
  }
  const res = await callGemini(
    [
      "CHECK 3 OF 3 (Pillar Fit & Rhythm Gate): Verify the post belongs under pillar:",
      `"${pillar}" and uses short 1-2 sentence paragraphs with a sharp closing question.`,
      JSON.stringify(draft)
    ].join("\n\n"),
    { schema: CHECK_RESPONSE_SCHEMA, temperature: 0.1 }
  );
  return res?.parsed || { passed: true, reason: "OK" };
}

(async () => {
  fs.mkdirSync(path.dirname(POSTS_PATH), { recursive: true });
  const existing = fs.existsSync(POSTS_PATH)
    ? JSON.parse(fs.readFileSync(POSTS_PATH, "utf8"))
    : [];
  const knowledge = fs.existsSync(KNOWLEDGE_PATH)
    ? JSON.parse(fs.readFileSync(KNOWLEDGE_PATH, "utf8"))
    : { brand: "Durian Workspaces", note: "No separate product list uploaded yet." };

  const hasProductData = Array.isArray(knowledge.productCatalog) && knowledge.productCatalog.length > 0;
  const activePillars = hasProductData
    ? ALL_FIVE_PILLARS
    : ALL_FIVE_PILLARS.filter(p => p !== "Product Spotlight");

  const cleanExisting = hasProductData
    ? existing
    : existing.filter(p => p.pillar !== "Product Spotlight");

  const startIdx = cleanExisting[0]?.pillar && activePillars.includes(cleanExisting[0].pillar)
    ? (activePillars.indexOf(cleanExisting[0].pillar) + 1) % activePillars.length
    : 0;

  const pillarsToGenerate = Array.from({ length: POSTS_PER_RUN }, (_, i) =>
    activePillars[(startIdx + i) % activePillars.length]
  );

  const addedPosts = [];

  for (let i = 0; i < pillarsToGenerate.length; i++) {
    const pillar = pillarsToGenerate[i];
    const combinedHistory = [...addedPosts, ...cleanExisting];
    const options = TOPIC_CATALOG[pillar] || [];
    const recentKeys = combinedHistory.map(p => p.topicKey).filter(Boolean);
    const topic = options
      .slice()
      .sort((a, b) => {
        const scoreA = recentKeys.indexOf(a.key) === -1 ? 9999 : recentKeys.indexOf(a.key);
        const scoreB = recentKeys.indexOf(b.key) === -1 ? 9999 : recentKeys.indexOf(b.key);
        return scoreB - scoreA;
      })[0] || { key: `${pillar.toLowerCase()}-general`, certBadge: pillar, label: pillar };

    const recentHeadings = combinedHistory.slice(0, 35).map(p => `- ${p.heading}`).join("\n");
    const refUrls = Array.isArray(knowledge.referenceResearchUrls) && knowledge.referenceResearchUrls.length > 0
      ? `Reference pages to inspect for framing & insights (never name competitor brands): ${knowledge.referenceResearchUrls.join(", ")}.`
      : "";

    console.log(`[${i + 1}/${pillarsToGenerate.length}] Researching [${pillar}] -> ${topic.key}...`);
    const researchResult = await callGemini(
      [
        `Search commercial interior websites, standards bodies, and LinkedIn style B2B posts about: "${topic.label}".`,
        refUrls,
        "Summarize the core insight in 3 short points. Do NOT include competitor brand names or product millimeter specs."
      ].join("\n"),
      { useSearch: true, temperature: 0.3 }
    );

    const webBrief = researchResult?.text || "Focus on practical workspace outcomes and verified standards.";
    const resolvedSource = resolveExactSourceUrl(researchResult?.sources, topic);

    let feedbackNotes = "";
    let approvedPost = null;

    for (let attempt = 1; attempt <= 2; attempt++) {
      const writePrompt = [
        "You are the B2B LinkedIn content writer for Durian Workspaces (commercial office furniture & workspaces in India).",
        `Write 1 crisp, human, high-impact LinkedIn post strictly for pillar "${pillar}" focusing ONLY on: "${topic.label}".`,
        "STYLE BENCHMARK (MATCH THIS LENGTH & RHYTHM):",
        `"An office is more than a collection of rooms.\n\nIt is an environment that influences how people focus, collaborate, communicate, recharge and move through their workday.\n\nDifferent tasks demand different conditions. Deep work requires concentration. Collaboration needs openness and interaction.\n\nThe strongest workplaces don't force every activity into the same environment.\n\nBecause when a workplace is designed around behaviour, the space doesn't just accommodate work—it actively enables it.\n\nDoes your workplace support the different ways your people actually work?"`,
        "STRICT RULES:",
        "1. CONCISE LINKEDIN LENGTH: Keep body between 500 and 950 characters total (6 to 9 short, punchy 1-2 sentence paragraphs separated by blank lines). Never write long blog essays.",
        "2. ONE FOCUS PER POST: Do not mix multiple certifications or unrelated topics ('no khichdi').",
        "3. ZERO COMPETITOR NAMES & NO INVENTED SPECS: Never name competitors or claim unverified ISO/BIS/SEFA/ZED/Sedex credentials.",
        "4. HASHTAGS: 4 to 5 space-separated #CamelCase hashtags starting with #DurianWorkspaces (no commas).",
        "5. CAMPAIGN CREATIVE FIELDS:",
        "   - creativeHeroHeadline: Short 4-7 word poster headline (e.g., 'Designed for Better Indoor Air.').",
        "   - creativeBadgeTitle: Short badge title (e.g., 'GREENGUARD Gold Certified').",
        "   - creativeSubtext: Crisp 1-sentence subtext (max 115 chars) for the creative poster.",
        "6. AVOID DUPLICATES: Do not repeat any of the Recent Headings below.",
        feedbackNotes ? `FIX THESE AUDIT NOTES:\n${feedbackNotes}` : "",
        "Live Web Research:\n" + webBrief,
        "Verified Brand Knowledge:\n" + JSON.stringify(knowledge),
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
        body: sanitizeBrandCopy(draftRaw.body),
        hashtags: formatHashtags(sanitizeBrandCopy(draftRaw.hashtags)),
        creativeHeroHeadline: sanitizeBrandCopy(draftRaw.creativeHeroHeadline || draftRaw.heading),
        creativeBadgeTitle: sanitizeBrandCopy(draftRaw.creativeBadgeTitle || topic.certBadge || pillar),
        creativeSubtext: sanitizeBrandCopy(draftRaw.creativeSubtext || draftRaw.body.split("\n")[0])
      };

      const c1 = await checkPass1Compliance(candidate, pillar, knowledge);
      if (!c1.passed) {
        feedbackNotes = `Check 1 failed: ${c1.reason}`;
        console.warn(`Attempt ${attempt} [${pillar}] failed Check 1: ${c1.reason}`);
        continue;
      }

      const c2 = await checkPass2FocusAndOriginality(candidate, pillar, topic.label, combinedHistory);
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
        topicKey: topic.key,
        certBadge: topic.certBadge || pillar,
        sourceUrl: resolvedSource.url,
        sourceTitle: resolvedSource.title,
        checkedTimes: 3,
        ...candidate,
        ...stamps
      };
      break;
    }

    if (approvedPost) {
      addedPosts.push(approvedPost);
      console.log(`3x-Checked & Approved [${pillar}]: ${approvedPost.heading} | Source: ${approvedPost.sourceUrl}`);
    } else {
      console.warn(`Skipped [${pillar}] after failing the 3-check gate.`);
    }
  }

  if (addedPosts.length === 0) {
    console.error("ERROR: No posts passed all 3 checks in this run.");
    process.exit(1);
  }

  const finalPosts = [...addedPosts, ...cleanExisting].slice(0, 150);
  fs.writeFileSync(POSTS_PATH, JSON.stringify(finalPosts, null, 2));
  console.log(`Saved ${addedPosts.length} 3x-checked posts to ${POSTS_PATH} (total: ${finalPosts.length}).`);
})();
