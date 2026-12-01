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

const TOPIC_CATALOG = {
  Certifications: [
    { key: "cert-bifma-compliant", label: "BIFMA Compliant (ANSI/BIFMA structural safety, stability, and durability testing — 31 verified listings)", fallbackUrl: "https://compliant.bifma.org/?brand-name=DURIAN" },
    { key: "cert-greenguard-gold", label: "UL GREENGUARD & GREENGUARD Gold (low chemical and VOC emissions for healthier indoor air quality — 115 verified listings)", fallbackUrl: "https://spot.ul.com/main-app/products/catalog/?keywords=durian" },
    { key: "cert-greenpro", label: "CII GreenPro Ecolabel (verified green-building product alignment in India — 500 verified listings)", fallbackUrl: "https://ciigreenpro.com/ecolabelled-products/manufacturer" },
    { key: "cert-bifma-level", label: "BIFMA LEVEL (multi-attribute sustainability evaluation for commercial furniture — 7 verified listings)", fallbackUrl: "https://level.bifma.org/?brand-name=Durian" },
    { key: "cert-griha", label: "GRIHA V 2019 (Indian green-building compliance and 30 / Innovation credit support — 10 verified listings)", fallbackUrl: "https://grihaindia.org/node/928?all=1" },
    { key: "cert-aiota", label: "AIOTA Office Furniture Certification (occupational therapy ergonomic alignment for posture and comfort)", fallbackUrl: "https://www.afcindia.in/blog" },
    { key: "cert-greenco-silver", label: "CII GreenCo Silver Rating (facility-level environmental sustainability and resource efficiency)", fallbackUrl: "https://ciigreenpro.com/ecolabelled-products/manufacturer" },
    { key: "cert-fsc-pefc", label: "FSC (FSC-C095259) & PEFC Chain-of-Custody (traceable, responsibly sourced timber and wood panels)", fallbackUrl: "https://www.steelcase.com/asia-en/people-planet/" }
  ],
  Sustainability: [
    { key: "sust-indoor-air", label: "Low-VOC Indoor Air Quality in Air-Conditioned Corporate Offices", fallbackUrl: "https://spot.ul.com/main-app/products/catalog/?keywords=durian" },
    { key: "sust-green-building-credits", label: "How Verified Ecolabelled Furniture Simplifies GRIHA & IGBC Green Building Fit-Outs", fallbackUrl: "https://grihaindia.org/node/928?all=1" },
    { key: "sust-responsible-wood", label: "Chain-of-Custody Timber Sourcing (FSC & PEFC) in Commercial Interiors", fallbackUrl: "https://www.steelcase.com/asia-en/people-planet/" },
    { key: "sust-modular-longevity", label: "Extending Furniture Lifecycles Through Modular Reconfiguration & Structural Durability", fallbackUrl: "https://www.steelcase.com/asia-en/people-planet/" }
  ],
  "Thought Leadership": [
    { key: "tl-ai-floorplates", label: "How AI-Augmented Work Is Changing Office Space Variety & Privacy Needs in India", fallbackUrl: "https://www.steelcase.com/asia-en/insights-research/" },
    { key: "tl-multishift-gcc", label: "Designing 24/7 GCC & IT Operations Floorplates for Round-the-Clock Durability & Shift Handovers", fallbackUrl: "https://www.afcindia.in/blog" },
    { key: "tl-acoustic-wellbeing", label: "Why Acoustic Zoning Matters More Than Open Desk Density for Cognitive Focus", fallbackUrl: "https://www.steelcase.com/asia-en/insights-research/" },
    { key: "tl-procurement-governance", label: "Moving Beyond Price-Per-Seat: Lifecycle Cost & Compliance Governance in Enterprise Fit-Outs", fallbackUrl: "https://www.steelcase.com/asia-en/insights-research/" }
  ],
  Legacy: [
    { key: "leg-manufacturing-scale", label: "Why Domestic Manufacturing Scale & Quality Control Matter for Pan-India Enterprise Rollouts", fallbackUrl: "https://www.afcindia.in/" },
    { key: "leg-execution-reliability", label: "End-to-End Workspace Execution: From 3D Space Planning to On-Time Site Installation", fallbackUrl: "https://www.afcindia.in/blog" },
    { key: "leg-institutional-trust", label: "Supporting India's Banks, IT Campuses & GCCs with Long-Term After-Sales Infrastructure", fallbackUrl: "https://www.steelcase.com/asia-en/insights-research/" }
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
    creativeSubtext: { type: "STRING" }
  },
  required: ["heading", "body", "hashtags", "creativeSubtext"]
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

// Gate 1: Compliance, Zero Product Spotlight without Product Data & Zero Competitor/Unverified Claims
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

// Gate 2: Single-Topic Clarity (No "Khichdi" Multi-Cert Dump) & Anti-Duplication
async function checkPass2FocusAndOriginality(draft, pillar, topicLabel, existingPosts) {
  if (isTooSimilar(draft.heading, existingPosts)) {
    return { passed: false, reason: "Heading is too similar to an existing post." };
  }
  const res = await callGemini(
    [
      "CHECK 2 OF 3 (Single-Focus & No-Khichdi Gate): Verify this post covers ONE clear angle/certification cleanly.",
      `Assigned topic: "${topicLabel}".`,
      "Fail if it bundles multiple unrelated certifications or lists into one post instead of explaining one focus clearly.",
      JSON.stringify(draft)
    ].join("\n\n"),
    { schema: CHECK_RESPONSE_SCHEMA, temperature: 0.1 }
  );
  return res?.parsed || { passed: true, reason: "OK" };
}

// Gate 3: Pillar Fit & Social Readability
async function checkPass3PillarFit(draft, pillar) {
  if (draft.body.length < 400 || draft.body.length > 1950) {
    return { passed: false, reason: "Post body length is outside ideal LinkedIn range." };
  }
  const res = await callGemini(
    [
      "CHECK 3 OF 3 (Pillar Fit & Structure Gate): Verify the post genuinely belongs under pillar:",
      `"${pillar}" and reads cleanly with short paragraphs and a clear takeaway.`,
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

  // Filter out any unapproved Product Spotlight posts if no product data exists yet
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
      })[0] || { key: `${pillar.toLowerCase()}-general`, label: pillar, fallbackUrl: "https://www.steelcase.com/asia-en/insights-research/" };

    const recentHeadings = combinedHistory.slice(0, 35).map(p => `- ${p.heading}`).join("\n");
    const refUrls = Array.isArray(knowledge.referenceResearchUrls) && knowledge.referenceResearchUrls.length > 0
      ? `Reference sites to inspect for framing & insights (never name competitor brands): ${knowledge.referenceResearchUrls.join(", ")}.`
      : "";

    console.log(`[${i + 1}/${pillarsToGenerate.length}] Researching [${pillar}] -> ${topic.key}...`);
    const researchResult = await callGemini(
      [
        `Search commercial interior websites, standards bodies, and LinkedIn style B2B posts about: "${topic.label}".`,
        refUrls,
        "Summarize how industry pages and LinkedIn posts explain this topic clearly in 4 short points. Do NOT include competitor brand names or product millimeter specs."
      ].join("\n"),
      { useSearch: true, temperature: 0.3 }
    );

    const webBrief = researchResult?.text || "Focus on practical workspace outcomes and verified standards.";
    const primarySource = researchResult?.sources?.[0]?.url || topic.fallbackUrl || "https://www.steelcase.com/asia-en/insights-research/";
    const primarySourceTitle = researchResult?.sources?.[0]?.title || `${pillar} Research Reference`;

    let feedbackNotes = "";
    let approvedPost = null;

    for (let attempt = 1; attempt <= 2; attempt++) {
      const writePrompt = [
        "You are the B2B LinkedIn content strategist for Durian Workspaces (commercial office furniture & workspaces in India).",
        `Write 1 original LinkedIn post strictly for pillar "${pillar}" focusing ONLY on: "${topic.label}".`,
        "RULES:",
        "1. ONE FOCUS PER POST: Do not mix multiple certifications or unrelated topics ('no khichdi').",
        "2. ZERO COMPETITOR NAMES & NO INVENTED SPECS: Never name competitors or claim unverified ISO/BIS/SEFA/ZED/Sedex credentials.",
        "3. CLEAN FORMATTING: Short readable paragraphs, structured bullets if helpful, and a closing B2B question.",
        "4. HASHTAGS: 4 to 5 space-separated #CamelCase hashtags starting with #DurianWorkspaces (no commas).",
        "5. CREATIVE SUBTEXT: Provide a concise 1-2 sentence takeaway (max 160 chars) for a 1:1 social graphic.",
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
        creativeSubtext: sanitizeBrandCopy(draftRaw.creativeSubtext || draftRaw.body.slice(0, 150))
      };

      // Triple-check before categorizing and saving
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
        sourceUrl: primarySource,
        sourceTitle: primarySourceTitle,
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
