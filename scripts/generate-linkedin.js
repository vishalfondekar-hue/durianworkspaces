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

const SINGLE_CERT_TOPICS = [
  "BIFMA Compliant (ANSI/BIFMA mechanical safety, stability, and durability testing)",
  "UL GREENGUARD Gold (low chemical and VOC emissions for healthier indoor air quality)",
  "CII GreenPro Ecolabel (verified green-building product alignment in India)",
  "BIFMA LEVEL (multi-attribute sustainability evaluation for commercial furniture)",
  "GRIHA V 2019 (green-building alignment and credit support in India)",
  "AIOTA Office Furniture (ergonomic alignment for workplace posture and comfort)",
  "CII GreenCo Silver (facility-level environmental sustainability performance)",
  "FSC & PEFC Chain-of-Custody (responsible wood and forestry sourcing)"
];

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

function extractJsonObject(rawText) {
  if (!rawText) return null;
  const cleaned = rawText.replace(/```json\s*/gi, "").replace(/```\s*/g, "").trim();
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) return null;
  try {
    return JSON.parse(cleaned.slice(start, end + 1));
  } catch (_) {
    return null;
  }
}

async function callGemini(prompt, useSearch = false, useJsonMode = false) {
  for (const model of GEMINI_MODELS) {
    try {
      const payload = {
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: {
          temperature: useSearch ? 0.3 : 0.72,
          ...(useJsonMode ? { responseMimeType: "application/json" } : {})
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
        console.warn(`Model ${model} returned ${res.status}: ${errBody.slice(0, 200)}`);
        continue;
      }

      const data = await res.json();
      const text = data?.candidates?.[0]?.content?.parts
        ?.map(p => p.text || "")
        .join("\n")
        .trim();
      if (text) return text;
    } catch (err) {
      console.warn(`Model ${model} request error: ${err.message}`);
    }
  }
  return null;
}

function buildResearchQuery(pillar, singleTopic) {
  switch (pillar) {
    case "Certifications":
      return `Search websites and LinkedIn style posts by standards bodies and commercial furniture brands explaining ${singleTopic}: what it verifies, how buyers/architects talk about it, and why it matters in commercial interiors.`;
    case "Product Spotlight":
      return "Search commercial office furniture websites and LinkedIn posts on how brands present a single category or workspace element (such as task seating, benching systems, or storage) by focusing on real buyer problems, ergonomics, and space planning—without inventing unverified SKUs.";
    case "Sustainability":
      return "Search commercial interior and green building articles/LinkedIn posts on a single sustainability theme (such as low-VOC indoor air quality, circular materials, or green building standards) and how organizations explain its practical impact.";
    case "Thought Leadership":
      return "Search Steelcase Asia-Pacific insights and workplace research articles on how hybrid work, AI workflows, and space variety change how offices are used in India and APAC.";
    case "Legacy":
      return "Search Indian commercial real estate and corporate interior articles on how long-standing manufacturing capability, execution reliability, and service scale matter to enterprise buyers.";
    default:
      return "Search commercial workspace design and procurement insights on LinkedIn and industry blogs.";
  }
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

  const recentHeadings = existing.slice(0, 30).map(p => `- ${p.heading}`).join("\n");
  const addedPosts = [];

  for (let i = 0; i < pillarsToGenerate.length; i++) {
    const pillar = pillarsToGenerate[i];
    const singleCertTopic = SINGLE_CERT_TOPICS[(existing.length + i) % SINGLE_CERT_TOPICS.length];
    const researchQuery = buildResearchQuery(pillar, singleCertTopic);

    console.log(`[${i + 1}/${pillarsToGenerate.length}] Researching web for ${pillar}...`);
    const researchSummary = await callGemini(
      [
        researchQuery,
        "Summarize how industry websites and LinkedIn writers frame this topic clearly and practically in 4 short points. Do not copy phrases verbatim; synthesize the patterns and facts."
      ].join("\n"),
      true,
      false
    );

    const webBrief = researchSummary && researchSummary.length > 50
      ? researchSummary
      : "Focus on clear buyer language used on commercial furniture websites and LinkedIn: explain what the standard or practice is, why it matters practically, and how decision-makers apply it.";

    const singleFocusRule = pillar === "Certifications"
      ? `FOCUS ON ONE CERTIFICATION ONLY: Write strictly about "${singleCertTopic}". Do NOT list or bundle multiple certifications in the same post. Explain what this single credential means, why it exists, and how workspace buyers and architects weigh it.`
      : `ONE FOCUSED ANGLE ONLY: Pick one clear angle within "${pillar}" and develop it cleanly from start to finish rather than cramming multiple unrelated topics together. Do not treat certification sheets as a product list or invent product specs before a product list is provided.`;

    const writePrompt = [
      "You are writing a LinkedIn post for Durian Workspaces (commercial office furniture & workspaces in India) for an internal AEO & GEO content hub.",
      `Pillar: "${pillar}"`,
      singleFocusRule,
      "STYLE & FORMATTING RULES:",
      "1. Learn from how commercial furniture brands and standards websites explain topics on LinkedIn and the web—clear, practical, natural B2B language, not a raw data dump.",
      "2. Keep paragraphs short and well-spaced so the post looks neat and easy to read.",
      "3. Preserve strong vocabulary and natural phrasing—do not over-compress or turn it into stiff jargon.",
      "4. Never repeat any of the Recent Headings below.",
      "Return ONLY a single raw JSON object with keys: pillar, heading, body, hashtags.",
      "Web Research Patterns:\n" + webBrief,
      "Brand Context (Reference Only — Do Not Dump Everything):\n" + JSON.stringify(knowledge),
      "Recent Headings to Avoid:\n" + recentHeadings
    ].join("\n\n");

    const rawPost = await callGemini(writePrompt, false, true);
    const generated = extractJsonObject(rawPost);

    if (!generated || !generated.heading || !generated.body || !generated.hashtags) {
      console.warn(`Skipping failed generation for pillar ${pillar}:`, rawPost || "(empty)");
      continue;
    }

    const stamps = formatTimestamps(new Date(Date.now() + i * 1000));
    const postObj = {
      id: `dw-${Date.now()}-${i}`,
      pillar,
      heading: String(generated.heading).trim(),
      body: String(generated.body).trim(),
      hashtags: String(generated.hashtags).trim(),
      ...stamps
    };

    addedPosts.push(postObj);
    console.log(`Generated [${pillar}]: ${postObj.heading} (${postObj.istTimestamp})`);
  }

  if (addedPosts.length === 0) {
    console.error("ERROR: No valid posts were generated in this run.");
    process.exit(1);
  }

  const updated = [...addedPosts, ...existing].slice(0, 150);
  fs.writeFileSync(POSTS_PATH, JSON.stringify(updated, null, 2));
  console.log(`Updated ${POSTS_PATH}: added ${addedPosts.length} posts (new total: ${updated.length}).`);
})();
