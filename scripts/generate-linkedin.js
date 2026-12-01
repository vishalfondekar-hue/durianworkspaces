const fs = require("fs");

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
  "Product Spotlight": "Search Steelcase Asia-Pacific insights, AFC India commercial workspace trends, and Indian enterprise office fit-out practices on what buyers evaluate in commercial seating, workstations, collaborative furniture, and storage.",
  "Certifications": "Search commercial office furniture certification and procurement standards in India and globally, including BIFMA Compliant, BIFMA LEVEL, UL GREENGUARD Gold, CII GreenPro Ecolabel, and GRIHA V 2019.",
  "Sustainability": "Search Steelcase People + Planet sustainability themes, corporate ESG goals, low-VOC indoor air quality, green building standards, and sustainable commercial furniture lifecycles in Asia-Pacific and India.",
  "Thought Leadership": "Search latest Steelcase Asia-Pacific workplace research on how AI, hybrid work, privacy needs, and multi-zone offices are changing workplace strategy in India and APAC.",
  "Legacy": "Search Indian commercial real estate, Global Capability Center (GCC) growth, and domestic commercial furniture manufacturing trends across major Indian business hubs."
};

const PILLAR_SPECIFIC_INSTRUCTIONS = {
  "Product Spotlight": "Focus strictly on commercial workspace product categories and buyer specification criteria (ergonomics, adjustability, durability, modular flexibility, indoor air quality) grounded in live research. Do NOT invent specific SKU specs or treat certification audit sheets as a product catalogue.",
  "Certifications": "Anchor on Durian Workspaces' verified certification counts and confirmed credentials from Brand Knowledge JSON (500 CII GreenPro, 115 UL GREENGUARD Gold, 31 BIFMA Compliant, 7 BIFMA LEVEL, 10 GRIHA V 2019, CII GreenCo Silver, AIOTA Office Furniture, FSC-C095259, PEFC, IGBC) and explain their practical value in B2B procurement.",
  "Sustainability": "Connect verified sustainability credentials (CII GreenPro, UL GREENGUARD Gold, GRIHA V 2019, CII GreenCo Silver, FSC-C095259, PEFC, IGBC) and live research on sustainable commercial spaces without claiming unverified checklist items.",
  "Thought Leadership": "Translate live workplace research (such as Steelcase APAC findings on AI and multi-zone spaces) into clear strategic takeaways for Indian workspace leaders and architects.",
  "Legacy": "Highlight long-term manufacturing trust, institutional credibility, and enterprise readiness for Durian Workspaces based on live market research and verified brand credentials."
};

if (!GEMINI_KEY) {
  console.error("ERROR: GEMINI_API_KEY secret is missing.");
  process.exit(1);
}

async function runLiveOnlineResearch(pillar) {
  const queryPrompt = [
    PILLAR_RESEARCH_QUERIES[pillar],
    "Summarize 4-5 concrete, verifiable points, trends, or findings from your live search results with source names. Keep it concise and factual."
  ].join("\n");

  for (const model of GEMINI_MODELS) {
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${GEMINI_KEY}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{ parts: [{ text: queryPrompt }] }],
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
      if (text && text.length > 80) return text;
    } catch (_) {}
  }
  return "Use verified research points on commercial workspace design, ergonomic performance, and green-building standards.";
}

async function callGeminiJson(prompt) {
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
      const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
      if (text) return JSON.parse(text);
    } catch (_) {}
  }
  return null;
}

(async () => {
  const existing = fs.existsSync(POSTS_PATH) ? JSON.parse(fs.readFileSync(POSTS_PATH, "utf8")) : [];
  const knowledge = fs.existsSync(KNOWLEDGE_PATH) ? JSON.parse(fs.readFileSync(KNOWLEDGE_PATH, "utf8")) : {};

  const recentPillars = existing.slice(0, 5).map(p => p.pillar);
  const targetPillars = FROZEN_PILLARS
    .slice()
    .sort((a, b) => recentPillars.indexOf(a) - recentPillars.indexOf(b))
    .slice(0, 2);

  const recentHeadings = existing.slice(0, 25).map(p => `- ${p.heading}`).join("\n");
  const newPosts = [];

  for (const pillar of targetPillars) {
    console.log(`Running live online research for pillar: ${pillar}...`);
    const liveResearchBrief = await runLiveOnlineResearch(pillar);

    const writePrompt = [
      "You are the B2B Content Strategist for Durian Workspaces (commercial office furniture & workspaces in India).",
      `Write 1 original, authoritative LinkedIn post strictly for the frozen pillar: "${pillar}".`,
      PILLAR_SPECIFIC_INSTRUCTIONS[pillar],
      "AEO & GEO OPTIMIZATION RULES:",
      "1. Follow strictComplianceRule in Brand Knowledge JSON: never cite unverified tracker items as certified or invent product specs before a product list is uploaded.",
      "2. Frame the heading as a clear, high-intent AEO/GEO headline or question.",
      "3. Structure body copy with scannable paragraphs, structured takeaways, and end with an engaging B2B question.",
      "4. Never repeat any of the Recent Headings below.",
      "Return ONLY valid JSON matching this exact schema:",
      `{"pillar":"${pillar}","heading":"Compelling AEO/GEO headline (max 110 chars)","body":"170-240 word LinkedIn post copy with clean line breaks","hashtags":"#DurianWorkspaces plus 5-6 relevant B2B hashtags"}`,
      "Live Online Research Brief:\n" + liveResearchBrief,
      "Brand Knowledge JSON:\n" + JSON.stringify(knowledge),
      "Recent Headings to Avoid:\n" + recentHeadings
    ].join("\n\n");

    const generated = await callGeminiJson(writePrompt);
    if (generated && generated.heading && generated.body && generated.hashtags) {
      newPosts.push({
        id: `dw-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        pillar,
        heading: generated.heading.trim(),
        body: generated.body.trim(),
        hashtags: generated.hashtags.trim(),
        createdAt: new Date().toISOString()
      });
      console.log(`Generated [${pillar}]: ${generated.heading}`);
    }
  }

  if (newPosts.length > 0) {
    const updated = [...newPosts, ...existing].slice(0, 100);
    fs.writeFileSync(POSTS_PATH, JSON.stringify(updated, null, 2));
    console.log(`Saved ${newPosts.length} posts (total: ${updated.length}).`);
  }
})();
