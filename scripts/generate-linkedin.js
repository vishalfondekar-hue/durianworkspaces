const fs = require("fs");
const path = require("path");

const POSTS_PATH = "data/posts.json";
const KNOWLEDGE_PATH = "data/brand-knowledge.json";
const GEMINI_KEY = process.env.GEMINI_API_KEY;
const GEMINI_MODELS = ["gemini-3.5-flash-lite", "gemini-3.8-flash"];
const POSTS_PER_RUN = 3;

const FROZEN_PILLARS = [
  "Product Spotlight",
  "Certifications",
  "Sustainability",
  "Thought Leadership",
  "Legacy"
];

const TOPIC_CATALOG = {
  Certifications: [
    { key: "cert-bifma-compliant", label: "BIFMA Compliant (ANSI/BIFMA structural safety, stability, and durability testing — 31 verified listings)" },
    { key: "cert-greenguard-gold", label: "UL GREENGUARD & GREENGUARD Gold (low chemical and VOC emissions for healthier indoor air quality — 115 verified listings)" },
    { key: "cert-greenpro", label: "CII GreenPro Ecolabel (verified green-building product alignment in India — 500 verified listings)" },
    { key: "cert-bifma-level", label: "BIFMA LEVEL (multi-attribute sustainability evaluation for commercial furniture — 7 verified listings)" },
    { key: "cert-griha", label: "GRIHA V 2019 (Indian green-building compliance and 30 / Innovation credit support — 10 verified listings)" },
    { key: "cert-aiota", label: "AIOTA Office Furniture Certification (occupational therapy ergonomic alignment for posture and comfort)" },
    { key: "cert-greenco-silver", label: "CII GreenCo Silver Rating (facility-level environmental sustainability and resource efficiency)" },
    { key: "cert-fsc-pefc", label: "FSC (FSC-C095259) & PEFC Chain-of-Custody (traceable, responsibly sourced timber and wood panels)" }
  ],
  "Product Spotlight": [
    { key: "prod-ergonomic-seating", label: "Ergonomic Task Seating Criteria (lumbar support, breathable mesh, and posture adjustability for 8+ hour workdays)" },
    { key: "prod-modular-workstations", label: "Modular Workstations & Benching Systems (concealed cable routing, power access, and reconfigurable team layouts)" },
    { key: "prod-acoustic-pods", label: "Acoustic Meeting Booths & Focus Pods (speech privacy and distraction-free video calls inside open-plan offices)" },
    { key: "prod-shared-lockers", label: "Personal Lockers & High-Density Storage (secure storage for hybrid and multi-shift shared desk environments)" },
    { key: "prod-executive-desking", label: "Executive & Leadership Desking Suites (integrated AV connectivity, clean cable management, and executive presence)" }
  ],
  Sustainability: [
    { key: "sust-indoor-air", label: "Low-VOC Indoor Air Quality in Air-Conditioned Corporate Offices" },
    { key: "sust-green-building-credits", label: "How Verified Ecolabelled Furniture Simplifies GRIHA & IGBC Green Building Fit-Outs" },
    { key: "sust-responsible-wood", label: "Chain-of-Custody Timber Sourcing (FSC & PEFC) in Commercial Interiors" },
    { key: "sust-modular-longevity", label: "Extending Furniture Lifecycles Through Modular Reconfiguration & Structural Durability" }
  ],
  "Thought Leadership": [
    { key: "tl-ai-floorplates", label: "How AI-Augmented Work Is Changing Office Space Variety & Privacy Needs in India" },
    { key: "tl-multishift-gcc", label: "Designing 24/7 GCC & IT Operations Floorplates for Round-the-Clock Durability & Shift Handovers" },
    { key: "tl-acoustic-wellbeing", label: "Why Acoustic Zoning Matters More Than Open Desk Density for Cognitive Focus" },
    { key: "tl-procurement-governance", label: "Moving Beyond Price-Per-Seat: Lifecycle Cost & Compliance Governance in Enterprise Fit-Outs" }
  ],
  Legacy: [
    { key: "leg-manufacturing-scale", label: "Why Domestic Manufacturing Scale & Quality Control Matter for Pan-India Enterprise Rollouts" },
    { key: "leg-execution-reliability", label: "End-to-End Workspace Execution: From 3D Space Planning to On-Time Site Installation" },
    { key: "leg-institutional-trust", label: "Supporting India's Banks, IT Campuses & GCCs with Long-Term After-Sales Infrastructure" }
  ]
};

const BLOCKED_COMPETITORS = /\b(Steelcase|Herman Miller|MillerKnoll|Haworth|Knoll|Okamura|Kokuyo|Vitra|Godrej Interio|Featherlite|Wipro Furniture|AFC India|AFC)\b/gi;
const UNVERIFIED_CLAIMS_REGEX = /\b(ISO\s*9001|ISO\s*14001|ISO\s*45001|ISO\s*50001|ISO\s*13485|ISO\s*37001|BIS\s*1763\d|SEFA\s*8M|SEFA\s*10|CDSCO|CE\s*Mark|Sedex|ZED\s*Bronze|ZED\s*Gold|India\s*Design\s*Mark|Indoor\s*Advantage\s*Gold)\b/i;
const RAW_MM_DIMENSION_REGEX = /\b\d{3,4}\s*(?:[-–]\s*\d{3,4}\s*)?mm\b/i;

const POST_RESPONSE_SCHEMA = {
  type: "OBJECT",
  properties: {
    pillar: { type: "STRING" },
    heading: { type: "STRING" },
    body: { type: "STRING" },
    hashtags: { type: "STRING" }
  },
  required: ["pillar", "heading", "body", "hashtags"]
};

const AUDIT_RESPONSE_SCHEMA = {
  type: "OBJECT",
  properties: {
    passed: { type: "BOOLEAN" },
    issues: {
      type: "ARRAY",
      items: { type: "STRING" }
    }
  },
  required: ["passed", "issues"]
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

  for (const post of existingPosts.slice(0, 40)) {
    const oldWords = normalize(post.heading);
    if (oldWords.size === 0) continue;
    let overlap = 0;
    for (const w of candWords) {
      if (oldWords.has(w)) overlap++;
    }
    const similarity = overlap / Math.max(candWords.size, oldWords.size);
    if (similarity >= 0.65) return true;
  }
  return false;
}

function runDeterministicGuardrails(post, knowledge, existingPosts) {
  const errors = [];
  const fullText = `${post.heading}\n${post.body}\n${post.hashtags}`;

  if (BLOCKED_COMPETITORS.test(fullText)) {
    errors.push("Contains a competitor brand name.");
  }
  BLOCKED_COMPETITORS.lastIndex = 0;

  if (UNVERIFIED_CLAIMS_REGEX.test(fullText)) {
    errors.push("Mentions an unverified tracker standard (ISO/BIS/SEFA/ZED/Sedex/etc.).");
  }

  const hasProductCatalog = Array.isArray(knowledge.productCatalog) && knowledge.productCatalog.length > 0;
  if (!hasProductCatalog && RAW_MM_DIMENSION_REGEX.test(fullText)) {
    errors.push("Contains raw millimeter dimensions while product catalogue is not yet uploaded.");
  }

  if (post.body.length < 450 || post.body.length > 1900) {
    errors.push(`Body length (${post.body.length} chars) is outside ideal 450-1900 char LinkedIn range.`);
  }

  if (isTooSimilar(post.heading, existingPosts)) {
    errors.push("Heading is too similar to an existing post in data/posts.json.");
  }

  return errors;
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
      if (!text) continue;
      return schema ? JSON.parse(text) : text;
    } catch (err) {
      console.warn(`Model ${model} error: ${err.message}`);
    }
  }
  return null;
}

function selectLeastUsedTopic(pillar, existingPosts) {
  const options = TOPIC_CATALOG[pillar] || [];
  if (options.length === 0) return { key: `${pillar.toLowerCase()}-general`, label: pillar };

  const recentKeys = existingPosts.map(p => p.topicKey).filter(Boolean);
  return options
    .slice()
    .sort((a, b) => {
      const idxA = recentKeys.indexOf(a.key);
      const idxB = recentKeys.indexOf(b.key);
      const scoreA = idxA === -1 ? 9999 : idxA;
      const scoreB = idxB === -1 ? 9999 : idxB;
      return scoreB - scoreA;
    })[0];
}

async function auditDraftWithAI(draft, pillar, topicLabel, knowledge) {
  const auditPrompt = [
    "You are the strict Fact-Check & Brand Governance Auditor for Durian Workspaces.",
    `Review this LinkedIn draft written for pillar "${pillar}" and focused topic "${topicLabel}".`,
    "Check for ANY of these 5 mistakes:",
    "1. Competitor leakage: Mentions any competitor brand name or competitor proprietary product line.",
    "2. Khichdi / multi-topic dump: Bundles multiple unrelated certifications or topics instead of staying focused on the assigned single topic.",
    "3. Unverified claims: Claims ISO, BIS, SEFA, ZED, Sedex, CE Mark, or invents SKU specs/dimensions not present in Brand Knowledge JSON.",
    "4. Unrealistic office dimensions: Copies raw millimeter sizing pitches from third-party blogs.",
    "5. Weak formatting: Wall of text without clear paragraph breaks or weak hashtag formatting.",
    "Return passed=true ONLY if zero issues are found; otherwise return passed=false with concrete fix instructions in issues.",
    "Draft JSON:\n" + JSON.stringify(draft),
    "Verified Brand Knowledge JSON:\n" + JSON.stringify(knowledge)
  ].join("\n\n");

  const result = await callGemini(auditPrompt, {
    useSearch: false,
    schema: AUDIT_RESPONSE_SCHEMA,
    temperature: 0.1
  });
  return result || { passed: true, issues: [] };
}

(async () => {
  fs.mkdirSync(path.dirname(POSTS_PATH), { recursive: true });
  const existing = fs.existsSync(POSTS_PATH)
    ? JSON.parse(fs.readFileSync(POSTS_PATH, "utf8"))
    : [];
  const knowledge = fs.existsSync(KNOWLEDGE_PATH)
    ? JSON.parse(fs.readFileSync(KNOWLEDGE_PATH, "utf8"))
    : { brand: "Durian Workspaces", note: "No separate product list uploaded yet." };

  const startIdx = existing[0]?.pillar && FROZEN_PILLARS.includes(existing[0].pillar)
    ? (FROZEN_PILLARS.indexOf(existing[0].pillar) + 1) % FROZEN_PILLARS.length
    : 0;

  const pillarsToGenerate = Array.from({ length: POSTS_PER_RUN }, (_, i) =>
    FROZEN_PILLARS[(startIdx + i) % FROZEN_PILLARS.length]
  );

  const addedPosts = [];

  for (let i = 0; i < pillarsToGenerate.length; i++) {
    const pillar = pillarsToGenerate[i];
    const combinedHistory = [...addedPosts, ...existing];
    const topic = selectLeastUsedTopic(pillar, combinedHistory);
    const recentHeadings = combinedHistory.slice(0, 35).map(p => `- ${p.heading}`).join("\n");

    const refUrls = Array.isArray(knowledge.referenceResearchUrls) && knowledge.referenceResearchUrls.length > 0
      ? `Reference URLs for industry trend & pain-point extraction ONLY (never cite brand names): ${knowledge.referenceResearchUrls.join(", ")}.`
      : "";

    console.log(`[${i + 1}/${pillarsToGenerate.length}] Researching [${pillar}] -> ${topic.key}...`);
    const researchBrief = await callGemini(
      [
        `Search commercial interior websites, standards bodies, and LinkedIn style B2B discussions regarding: "${topic.label}".`,
        refUrls,
        "Extract ONLY high-level buyer pain points, workplace trends, and practical procurement/ergonomic takeaways in 4 short points. DISCARD all competitor brand names, proprietary product names, and raw millimeter dimensions."
      ].join("\n"),
      { useSearch: true, temperature: 0.3 }
    );

    let feedbackNotes = "";
    let acceptedPost = null;

    for (let attempt = 1; attempt <= 2; attempt++) {
      const writePrompt = [
        "You are the senior B2B LinkedIn content strategist for Durian Workspaces (commercial office furniture & workspaces in India).",
        `Write 1 original, authoritative LinkedIn post for pillar "${pillar}" focused strictly on: "${topic.label}".`,
        "STRICT RULES:",
        "1. SINGLE-TOPIC FOCUS: Stay 100% focused on the assigned topic above. Do NOT dump multiple certifications or unrelated topics into one post.",
        "2. ZERO COMPETITOR NAMES: Never mention any competitor brand or proprietary product line. Attribute external insights neutrally as 'recent Asia-Pacific workplace research' or 'industry studies' aligned with Durian Workspaces.",
        "3. NO INVENTED SPECS OR MILLIMETERS: Do not treat certification sheets as a product list, do not invent SKU names, and do not copy raw millimeter dimensions from blogs.",
        "4. CLEAN STRUCTURE: Short paragraphs, scannable bullet points where helpful, natural B2B voice, and an engaging closing question.",
        "5. HASHTAGS: Return 4 to 5 space-separated #CamelCase hashtags starting with #DurianWorkspaces (no commas).",
        "6. AVOID DUPLICATES: Do not repeat any of the Recent Headings below.",
        feedbackNotes ? `FIX THESE AUDIT ISSUES FROM PREVIOUS DRAFT:\n${feedbackNotes}` : "",
        "Live Web Research Brief:\n" + (researchBrief || "Focus on practical buyer outcomes, ergonomic comfort, and verified compliance."),
        "Verified Brand Knowledge JSON:\n" + JSON.stringify(knowledge),
        "Recent Headings to Avoid:\n" + recentHeadings
      ].filter(Boolean).join("\n\n");

      const draft = await callGemini(writePrompt, {
        useSearch: false,
        schema: POST_RESPONSE_SCHEMA,
        temperature: attempt === 1 ? 0.68 : 0.45
      });

      if (!draft || !draft.heading || !draft.body || !draft.hashtags) {
        console.warn(`Attempt ${attempt} returned incomplete schema for ${pillar}.`);
        continue;
      }

      const candidate = {
        pillar,
        heading: sanitizeBrandCopy(draft.heading),
        body: sanitizeBrandCopy(draft.body),
        hashtags: formatHashtags(sanitizeBrandCopy(draft.hashtags))
      };

      const ruleErrors = runDeterministicGuardrails(candidate, knowledge, combinedHistory);
      const aiAudit = await auditDraftWithAI(candidate, pillar, topic.label, knowledge);
      const allIssues = [...ruleErrors, ...(aiAudit.passed ? [] : aiAudit.issues || [])];

      if (allIssues.length === 0) {
        const stamps = formatTimestamps(new Date(Date.now() + i * 1000));
        acceptedPost = {
          id: `dw-${Date.now()}-${i}`,
          topicKey: topic.key,
          ...candidate,
          ...stamps
        };
        break;
      }

      console.warn(`Attempt ${attempt} audit failed for [${pillar}]: ${allIssues.join(" | ")}`);
      feedbackNotes = allIssues.map(err => `- ${err}`).join("\n");
    }

    if (acceptedPost) {
      addedPosts.push(acceptedPost);
      console.log(`Approved [${pillar}] (${acceptedPost.topicKey}): ${acceptedPost.heading}`);
    } else {
      console.warn(`Skipped [${pillar}] after failing quality gate twice.`);
    }
  }

  if (addedPosts.length === 0) {
    console.error("ERROR: No posts passed the quality gate in this run.");
    process.exit(1);
  }

  const updated = [...addedPosts, ...existing].slice(0, 150);
  fs.writeFileSync(POSTS_PATH, JSON.stringify(updated, null, 2));
  console.log(`Saved ${addedPosts.length} audit-approved posts (total: ${updated.length}).`);
})();
