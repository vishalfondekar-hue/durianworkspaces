const fs = require("fs");
const path = require("path");

const POSTS_PATH = "data/posts.json";
const KNOWLEDGE_PATH = "data/brand-knowledge.json";
const GEMINI_KEY = process.env.GEMINI_API_KEY;
const GEMINI_MODELS = ["gemini-2.5-flash", "gemini-2.0-flash"];

const FROZEN_PILLARS = [
  "Product Spotlight",
  "Certifications",
  "Sustainability",
  "Thought Leadership",
  "Legacy"
];

const PILLAR_RESEARCH_QUERIES = {
  "Product Spotlight": "Search live web sources on Steelcase Asia-Pacific insights, AFC India commercial workspace trends, and Indian enterprise office fit-outs for buyer criteria in commercial seating, workstations, and storage.",
  "Certifications": "Search live web sources on BIFMA Compliant, BIFMA LEVEL, UL GREENGUARD Gold, CII GreenPro Ecolabel, and GRIHA V 2019 in commercial office furniture and procurement.",
  "Sustainability": "Search live web sources on Steelcase People + Planet, corporate ESG goals, low-VOC indoor air quality, and sustainable commercial office furniture.",
  "Thought Leadership": "Search live web sources on Steelcase Asia-Pacific workplace research, hybrid office trends, acoustic privacy, and multi-zone workplace design in India and APAC.",
  "Legacy": "Search live web sources on Indian commercial real estate, GCC office growth, and domestic commercial furniture manufacturing trends."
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

async function researchWeb(pillar) {
  const prompt = [
    PILLAR_RESEARCH_QUERIES[pillar],
    "Return 4 concise, factual bullet points from live web search results with source names. Do not invent facts."
  ].join("\n");

  for (const model of GEMINI_MODELS) {
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${GEMINI_KEY}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            tools: [{ google_search: {} }],
            generationConfig: { temperature: 0.3 }
          })
        }
      );
      if (!res.ok) continue;
      const data = await res.json();
      const text = data?.candidates?.[0]?.content?.parts
        ?.map(p => p.text || "")
        .join("\n")
        .trim();
      if (text && text.length > 60) return text;
    } catch (_) {}
  }
  return "Focus on verified buyer priorities in commercial workspaces, ergonomic design, indoor air quality, and sustainable procurement.";
}

async function generatePostJson(prompt) {
  for (const model of GEMINI_MODELS) {
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${GEMINI_KEY}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: { responseMimeType: "application/json", temperature: 0.7 }
          })
        }
      );
      if (!res.ok) continue;
      const data = await res.json();
      const text = data?.candidates?.[0]?.content?.parts
        ?.map(p => p.text || "")
        .join("\n");
      const parsed = extractJsonObject(text);
      if (parsed && parsed.heading && parsed.body && parsed.hashtags) {
        return parsed;
      }
    } catch (_) {}
  }
  return null;
}

(async () => {
  fs.mkdirSync(path.dirname(POSTS_PATH), { recursive: true });
  const existing = fs.existsSync(POSTS_PATH)
    ? JSON.parse(fs.readFileSync(POSTS_PATH, "utf8"))
    : [];
  const knowledge = fs.existsSync(KNOWLEDGE_PATH)
    ? JSON.parse(fs.readFileSync(KNOWLEDGE_PATH, "utf8"))
    : { brand: "Durian Workspaces", note: "No separate product list uploaded yet." };

  const lastPillar = existing[0]?.pillar;
  const nextPillar = lastPillar && FROZEN_PILLARS.includes(lastPillar)
    ? FROZEN_PILLARS[(FROZEN_PILLARS.indexOf(lastPillar) + 1) % FROZEN_PILLARS.length]
    : FROZEN_PILLARS[0];

  const recentHeadings = existing.slice(0, 25).map(p => `- ${p.heading}`).join("\n");
  console.log(`Researching web for pillar: ${nextPillar}...`);
  const webBrief = await researchWeb(nextPillar);

  const prompt = [
    "You are the B2B LinkedIn content writer for Durian Workspaces (commercial office furniture & workspaces in India).",
    `Write 1 original, clean, AEO- and GEO-friendly LinkedIn post strictly for the pillar: "${nextPillar}".`,
    "RULES:",
    "1. Ground insights in the Live Web Research Brief and Brand Knowledge JSON below.",
    "2. Do not treat certification sheets as a product list or invent product specs before a product list is provided.",
    "3. Keep body copy neat, scannable, and well-aligned with short paragraphs and clean bullets.",
    "4. Do not repeat any of the Recent Headings below.",
    "Return ONLY valid JSON with keys: pillar, heading, body, hashtags.",
    "Live Web Research Brief:\n" + webBrief,
    "Brand Knowledge JSON:\n" + JSON.stringify(knowledge),
    "Recent Headings to Avoid:\n" + recentHeadings
  ].join("\n\n");

  const generated = await generatePostJson(prompt);
  if (!generated) {
    console.error("ERROR: Failed to generate valid post JSON from Gemini.");
    process.exit(1);
  }

  const stamps = formatTimestamps(new Date());
  const newPost = {
    id: `dw-${Date.now()}`,
    pillar: nextPillar,
    heading: String(generated.heading).trim(),
    body: String(generated.body).trim(),
    hashtags: String(generated.hashtags).trim(),
    ...stamps
  };

  const updated = [newPost, ...existing].slice(0, 120);
  fs.writeFileSync(POSTS_PATH, JSON.stringify(updated, null, 2));
  console.log(`Added [${nextPillar}] at ${stamps.istTimestamp}: ${newPost.heading}`);
})();
