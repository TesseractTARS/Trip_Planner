/**
 * BreakRadar Cloudflare Worker Backend (src/index.js)
 * Handles POST /api/discover using Gemini with Google Search Grounding
 * and serves static site assets via env.ASSETS.
 */

const PRIMARY_MODEL = "gemini-2.5-flash";
const FALLBACK_MODEL = "gemini-2.5-flash-lite";
const SECONDARY_FALLBACK_MODEL = "gemini-3.5-flash-lite";

const CURATED_IMAGES = {
  Americas: [
    "https://images.unsplash.com/photo-1519046904884-53103b34b206?auto=format&fit=crop&w=900&q=80",
    "https://images.unsplash.com/photo-1518659526054-190340b32735?auto=format&fit=crop&w=900&q=80",
    "https://images.unsplash.com/photo-1583531176951-433855414b37?auto=format&fit=crop&w=900&q=80",
    "https://images.unsplash.com/photo-1501785888041-af3ef285b470?auto=format&fit=crop&w=900&q=80"
  ],
  Caribbean: [
    "https://images.unsplash.com/photo-1580237541049-2d715a09486e?auto=format&fit=crop&w=900&q=80",
    "https://images.unsplash.com/photo-1507525428034-b723cf961d3e?auto=format&fit=crop&w=900&q=80",
    "https://images.unsplash.com/photo-1589394815804-964ed0be2eb5?auto=format&fit=crop&w=900&q=80",
    "https://images.unsplash.com/photo-1540541338287-41700207dee6?auto=format&fit=crop&w=900&q=80"
  ],
  Europe: [
    "https://images.unsplash.com/photo-1555881400-74d7acaacd8b?auto=format&fit=crop&w=900&q=80",
    "https://images.unsplash.com/photo-1558642452-9d2a7deb7f62?auto=format&fit=crop&w=900&q=80",
    "https://images.unsplash.com/photo-1555993539-1732b0258235?auto=format&fit=crop&w=900&q=80",
    "https://images.unsplash.com/photo-1523906834658-6e24ef2386f9?auto=format&fit=crop&w=900&q=80"
  ],
  Global: [
    "https://images.unsplash.com/photo-1493976040374-85c8e12f0c0e?auto=format&fit=crop&w=900&q=80",
    "https://images.unsplash.com/photo-1537996194471-e657df975ab4?auto=format&fit=crop&w=900&q=80",
    "https://images.unsplash.com/photo-1528127269322-539801943592?auto=format&fit=crop&w=900&q=80",
    "https://images.unsplash.com/photo-1506929562872-bb421503ef21?auto=format&fit=crop&w=900&q=80"
  ]
};

const STAY_IMAGES = {
  airbnb: "https://images.unsplash.com/photo-1522708323590-d24dbb6b0267?auto=format&fit=crop&w=900&q=80",
  hotel: "https://images.unsplash.com/photo-1566073771259-6a8506099945?auto=format&fit=crop&w=900&q=80",
  resort: "https://images.unsplash.com/photo-1571896349842-33c89424de2d?auto=format&fit=crop&w=900&q=80"
};

function getBudgetTier(groundCap, nights, rooms) {
  const perNightPerRoom = groundCap / Math.max(1, nights) / Math.max(1, rooms);
  if (perNightPerRoom < 175) {
    return {
      name: "Smart Value",
      stayGuidance: "high-value boutique hotels, charming well-reviewed Airbnbs, and budget-friendly all-inclusives where available",
      activityGuidance: "free scenic walks, markets, beaches, and 1–2 affordable signature local tours"
    };
  }
  if (perNightPerRoom < 320) {
    return {
      name: "Mid-Range & Boutique",
      stayGuidance: "top-rated 4-star boutique hotels, stylish centrally located Airbnbs with terraces/pools, and solid 4-star all-inclusive resorts",
      activityGuidance: "classic must-do excursions, boat tours, guided cultural experiences, and great sit-down dining"
    };
  }
  if (perNightPerRoom < 520) {
    return {
      name: "Upscale & Resort",
      stayGuidance: "upscale 4.5–5-star beachfront resorts, luxury all-inclusives, and designer Airbnbs/villas with ocean or skyline views",
      activityGuidance: "upgraded experiences that unlock at this budget: catamaran charters, VIP skip-the-line passes, wine/tasting dinners, and guided day trips"
    };
  }
  return {
    name: "Luxury & Bucket-List",
    stayGuidance: "iconic 5-star luxury hotels, premier all-inclusive resorts, and private luxury villas/penthouses",
    activityGuidance: "bucket-list premium attractions that only fit a high budget: private yachts/boats, helicopter or hot-air balloon rides, fine-dining tasting menus, and private guides"
  };
}

function buildPrompt({ airport, travelers, groundCap, flightCap, seed, region, startDate, endDate, nights, excludeCities }) {
  const rooms = Math.max(1, Math.ceil(travelers / 2));
  const tripNights = Math.max(2, Math.min(21, Number(nights) || 7));
  const flightPerPersonMax = Math.round(flightCap / Math.max(1, travelers));
  const tier = getBudgetTier(groundCap, tripNights, rooms);

  const regionClause =
    region && region !== "all"
      ? `Focus ONLY on destinations in the "${region}" region.`
      : "Pick a diverse global mix across Americas, Caribbean, Europe, and Global/Asia (wherever flights fit the flight cap).";

  const excludeClause =
    Array.isArray(excludeCities) && excludeCities.length > 0
      ? `CRITICAL: Do NOT repeat ANY of these cities: ${excludeCities.join(", ")}. Pick 4 completely different cities.`
      : "Pick 4 distinct, exciting, real-world destinations.";

  const targetGroundLow = Math.round(groundCap * 0.72);
  const targetGroundHigh = Math.round(groundCap * 0.97);

  return `
You are an expert live travel researcher. Search the web for current, realistic travel pricing for:
- Departure Airport: ${airport}
- Travelers: ${travelers} adult${travelers > 1 ? "s" : ""} (${rooms} room${rooms > 1 ? "s" : ""})
- Dates: ${startDate} to ${endDate} (${tripNights} nights)
- MAX Round-Trip Flight Budget (ALL ${travelers} travelers combined): $${flightCap} (max ~$${flightPerPersonMax}/person)
- MAX Ground Budget (lodging for ${rooms} room${rooms > 1 ? "s" : ""} + food + local transit + attraction tickets for ${travelers} adult${travelers > 1 ? "s" : ""}): $${groundCap}
- Detected Budget Tier: ${tier.name}

GOAL:
Find 4 REAL destinations around the world that travelers can fly to from ${airport} on ${startDate}–${endDate} within the $${flightCap} total flight cap AND enjoy an amazing ${tripNights}-night trip within the $${groundCap} ground cap.
${regionClause}
${excludeClause}

CRITICAL BUDGET-TIER RULES:
1. Flights: Every destination's round-trip flight total for ${travelers} adults from ${airport} MUST be realistic and <= $${flightCap}.
2. Maximize Quality Within the $${groundCap} Ground Cap: Do NOT give cheap $800 trips if the user has a $${groundCap} ground cap! Instead, match the "${tier.name}" tier—aim for each city's featured stay + food + transit + attractions to land roughly between $${targetGroundLow} and $${targetGroundHigh} (always <= $${groundCap}).
3. 3 REAL Stays Per City: For EVERY destination, provide exactly 3 real, named stay options representing a combo of:
   - "airbnb" (vacation rental / villa / loft / boutique apartment)
   - "hotel" (real boutique or luxury hotel)
   - "resort" (real all-inclusive resort, or if the city doesn't have all-inclusives, an upscale spa/resort hotel)
   Focus on ${tier.stayGuidance}.
   IMPORTANT: In each stay object, "cost" MUST be the realistic TOTAL lodging cost for ALL ${tripNights} nights for ALL ${rooms} room${rooms > 1 ? "s" : ""} (including taxes/fees) in USD.
4. Budget-Unlocked Itineraries & Attractions: Tailor the "attractions" list and the "relaxing", "mixed", and "attractions" itineraries to this "${tier.name}" budget (${tier.activityGuidance}). Include exact realistic costs for ${travelers} adults.
5. Variation seed: ${seed}.

Return ONLY a raw, valid JSON object (no markdown fences, no commentary before or after, double quotes only, no trailing commas) with this exact schema:
{
  "meta": {
    "lastUpdated": "${new Date().toISOString().slice(0, 10)}",
    "budgetTier": "${tier.name}",
    "startDate": "${startDate}",
    "endDate": "${endDate}",
    "nights": ${tripNights}
  },
  "destinations": [
    {
      "id": "city-slug",
      "name": "City, Country",
      "short": "City",
      "region": "Americas | Caribbean | Europe | Global",
      "nights": ${tripNights},
      "temp": "78°F sunny",
      "nonstopFrom": ["${airport}"],
      "noPassport": false,
      "flightTotal": 950,
      "flightNote": "Nonstop or 1-stop round-trip est. from ${airport} for ${travelers} adults",
      "foodCost": 520,
      "transportCost": 140,
      "transportMode": "Airport transfer + local transit/rideshare summary",
      "foodNote": "Dining style & daily food estimate matching ${tier.name} tier.",
      "summary": "2 vivid sentences explaining why this city shines for ${startDate}–${endDate} at this budget tier.",
      "coords": [20.6120, -105.2350],
      "tags": {
        "warmWater": true,
        "mountain": false,
        "europe": false,
        "cheap": false,
        "privacy": true,
        "easyTransit": true,
        "foodie": true,
        "nightlife": true,
        "city": false,
        "noPassport": false,
        "winter": false
      },
      "transitIntel": {
        "score": 9.0,
        "label": "9.0/10 · Walkable + Rideshare",
        "risk": "low",
        "airportToStay": "Airport to stay transfer mode, time & price.",
        "frequency": "Operating hours & wait time.",
        "localMoving": "Best way to get around locally.",
        "missWarning": "1 practical transit tip."
      },
      "doorToDoor": {
        "arrivalSteps": ["Step 1 from airport arrivals", "Step 2 to stay"],
        "groceries": "Nearby supermarkets or markets.",
        "diningAccess": "Nearby dining districts.",
        "quickHops": [
          { "to": "Airport ↔ Stay", "mode": "Uber/Train", "time": "25 min", "cost2": "$25 OW" },
          { "to": "Top Sight", "mode": "Walk/Transit", "time": "15 min", "cost2": "$10 RT" }
        ],
        "dayLegs": {
          "arrive": { "route": "Airport transfer to stay", "cost": 25 },
          "depart": { "route": "Stay transfer to airport", "cost": 25 },
          "walk": { "route": "Walkable neighborhood core", "cost": 0 },
          "metro": { "route": "Local transit or rideshare", "cost": 16 },
          "daytrip": { "route": "Guided excursion or day-trip transfer", "cost": 45 }
        }
      },
      "attractions": [
        { "kw": "catamaran|boat|snorkel", "label": "Signature Excursion Name (~$85/pp)", "cost": 170 },
        { "kw": "museum|castle|palace|tour", "label": "Top Cultural / VIP Experience (~$45/pp)", "cost": 90 },
        { "kw": "dinner|tasting|show|spa", "label": "Budget-Unlocked Highlight (~$60/pp)", "cost": 120 }
      ],
      "stays": [
        {
          "type": "hotel",
          "name": "Real Boutique Hotel Name (Neighborhood)",
          "rating": "4.8★ (840)",
          "cost": 1150,
          "priceType": "Est. ${tripNights}-night total (${rooms} rm, tax incl.)",
          "highlight": "Specific real perks (rooftop pool, breakfast, location)"
        },
        {
          "type": "airbnb",
          "name": "Real-Style Airbnb / Villa in Neighborhood",
          "rating": "4.92★ (195)",
          "cost": 1280,
          "priceType": "Est. ${tripNights}-night total (all fees incl.)",
          "highlight": "Specific perks (terrace, kitchen, ocean/city view)"
        },
        {
          "type": "resort",
          "name": "Real Resort or All-Inclusive Name (Area)",
          "rating": "4.6★ (2,140)",
          "cost": 1650,
          "allInclusive": true,
          "priceType": "Est. ${tripNights}-night All-Inclusive total",
          "highlight": "Pools, beach access, dining & drinks included"
        }
      ],
      "itineraries": {
        "relaxing": [
          ["Day 1 Title", "Short daytime plan (max 10 words)", "Short evening plan (max 8 words)"]
        ],
        "mixed": [
          ["Day 1 Title", "Short daytime plan (max 10 words)", "Short evening plan (max 8 words)"]
        ],
        "attractions": [
          ["Day 1 Title", "Short daytime plan (max 10 words)", "Short evening plan (max 8 words)"]
        ]
      }
    }
  ]
}
Keep itinerary strings concise (under 12 words each) so the JSON stays compact. Ensure each itinerary ("relaxing", "mixed", "attractions") has ${Math.min(tripNights, 7)} day arrays.
`.trim();
}

function extractAndRepairJson(rawText) {
  if (!rawText) throw new Error("Empty model response");
  let cleaned = rawText
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/```\s*$/i, "")
    .trim();

  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) {
    throw new Error("No JSON object boundaries found");
  }

  cleaned = cleaned.slice(start, end + 1);
  // Remove trailing commas before closing brackets/braces
  cleaned = cleaned.replace(/,\s*([}\]])/g, "$1");
  return JSON.parse(cleaned);
}

function normalizeDestinations(parsed, payload, groundingSources) {
  const rooms = Math.max(1, Math.ceil(payload.travelers / 2));
  const rawList = Array.isArray(parsed.destinations) ? parsed.destinations : [];
  const validRegions = new Set(["Americas", "Caribbean", "Europe", "Global"]);

  const normalized = rawList
    .filter((d) => d && (d.name || d.short))
    .map((d, idx) => {
      const short = String(d.short || d.name.split(",")[0]).trim();
      const name = String(d.name || short).trim();
      const region = validRegions.has(d.region) ? d.region : "Global";
      const slugBase = short.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || `dest-${idx}`;
      const id = `${slugBase}-${payload.seed}-${idx}`;
      const nights = Math.max(2, Number(d.nights) || payload.nights || 7);

      const regionPool = CURATED_IMAGES[region] || CURATED_IMAGES.Global;
      const destImg = regionPool[(idx + payload.seed) % regionPool.length];

      // Normalize flight cost (total for all travelers)
      let flightTotal = Number(d.flightTotal);
      if (!Number.isFinite(flightTotal) || flightTotal <= 0) {
        const map = d.flightsPerPerson || {};
        const pp = Number(map[payload.airport]) || Number(Object.values(map)[0]) || Math.round((payload.flightCap * 0.7) / payload.travelers);
        flightTotal = Math.round(pp * payload.travelers);
      }
      flightTotal = Math.max(120 * payload.travelers, Math.round(flightTotal));

      // Normalize stays (always 3 stays with real search links)
      const rawStays = Array.isArray(d.stays) ? d.stays : [];
      const stays = rawStays.slice(0, 3).map((s, sIdx) => {
        const type = ["airbnb", "hotel", "resort"].includes(String(s.type).toLowerCase())
          ? String(s.type).toLowerCase()
          : (sIdx === 0 ? "hotel" : sIdx === 1 ? "airbnb" : "resort");
        const sName = String(s.name || `${short} ${type === "airbnb" ? "Boutique Loft" : type === "resort" ? "Resort" : "Hotel"}`).trim();
        const isAI = Boolean(s.allInclusive) || (type === "resort" && /all[- ]inclusive/i.test(sName));
        const cost = Math.max(180, Math.round(Number(s.cost) || Math.round(payload.groundCap * 0.5)));

        let url = "";
        if (type === "airbnb") {
          url = `https://www.airbnb.com/s/${encodeURIComponent(name)}/homes?checkin=${encodeURIComponent(payload.startDate)}&checkout=${encodeURIComponent(payload.endDate)}&adults=${payload.travelers}`;
        } else if (type === "resort") {
          url = `https://www.expedia.com/Hotel-Search?destination=${encodeURIComponent(sName + " " + short)}&startDate=${encodeURIComponent(payload.startDate)}&endDate=${encodeURIComponent(payload.endDate)}&adults=${payload.travelers}`;
        } else {
          url = `https://www.google.com/travel/hotels?q=${encodeURIComponent(sName + " " + short)}`;
        }

        return {
          type,
          name: sName,
          rating: String(s.rating || "4.7★"),
          cost,
          allInclusive: isAI,
          priceType: String(s.priceType || `Est. ${nights}-night total (${rooms} rm)`),
          highlight: String(s.highlight || "Top-rated centrally located stay matching your budget."),
          url,
          img: STAY_IMAGES[type] || destImg
        };
      });

      const coords =
        Array.isArray(d.coords) && d.coords.length === 2 && Number.isFinite(Number(d.coords[0])) && Number.isFinite(Number(d.coords[1]))
          ? [Number(d.coords[0]), Number(d.coords[1])]
          : [20.612, -105.235];

      const defaultDay = (i) => [
        `Day ${i + 1} in ${short}`,
        `Explore ${short}'s signature neighborhoods, landmarks & local cuisine.`,
        `Sunset viewpoint and dinner matching your ${getBudgetTier(payload.groundCap, nights, rooms).name} budget.`
      ];
      const fixItin = (arr) => {
        const clean = Array.isArray(arr)
          ? arr.filter((x) => Array.isArray(x) && x.length >= 3).map((x) => [String(x[0]), String(x[1]), String(x[2])])
          : [];
        while (clean.length < Math.min(nights, 7)) clean.push(defaultDay(clean.length));
        return clean;
      };

      const rawItin = d.itineraries || {};
      return {
        id,
        name,
        short,
        region,
        nights,
        temp: String(d.temp || "75°F pleasant"),
        nonstopFrom: Array.isArray(d.nonstopFrom) ? d.nonstopFrom : [],
        noPassport: Boolean(d.noPassport),
        flightTotal,
        flightNote: String(d.flightNote || `Est. round-trip from ${payload.airport} for ${payload.travelers} adults`),
        img: destImg,
        foodCost: Math.max(100, Math.round(Number(d.foodCost) || Math.round(payload.groundCap * 0.2))),
        transportCost: Math.max(40, Math.round(Number(d.transportCost) || Math.round(payload.groundCap * 0.08))),
        transportMode: String(d.transportMode || "Airport transfer + local transit & rideshare"),
        foodNote: String(d.foodNote || "Local dining & cafes tailored to your budget tier."),
        summary: String(d.summary || `Discover ${name} for ${nights} nights with curated stays and itineraries.`),
        coords,
        tags: d.tags && typeof d.tags === "object" ? d.tags : { warmWater: false, mountain: false, europe: region === "Europe", cheap: false, privacy: true, easyTransit: true, foodie: true, nightlife: true, city: true, noPassport: Boolean(d.noPassport), winter: false },
        transitIntel: d.transitIntel || {
          score: 8.5,
          label: "8.5/10 · Reliable Local Transit",
          risk: "low",
          airportToStay: "Direct airport transfer or rideshare available.",
          frequency: "Frequent daily service.",
          localMoving: "Walkable core + local transit/rideshare.",
          missWarning: "Book airport transfers ahead for late-night arrivals."
        },
        doorToDoor: d.doorToDoor || {
          arrivalSteps: ["Exit airport arrivals and take rideshare, train, or pre-booked transfer to your stay."],
          groceries: "Local markets and supermarkets within walking distance.",
          diningAccess: "Wide range of cafes and restaurants nearby.",
          quickHops: [{ to: "Airport ↔ Stay", mode: "Rideshare / Transit", time: "25 min", cost2: "$25 OW" }],
          dayLegs: {
            arrive: { route: "Airport to stay transfer", cost: 25 },
            depart: { route: "Stay to airport transfer", cost: 25 },
            walk: { route: "Walkable neighborhood", cost: 0 },
            metro: { route: "Local rideshare / transit", cost: 14 },
            daytrip: { route: "Excursion / day-trip transfer", cost: 40 }
          }
        },
        attractions: Array.isArray(d.attractions)
          ? d.attractions.map((a) => ({
              kw: String(a.kw || "tour|excursion"),
              label: String(a.label || "Local Signature Experience"),
              cost: Math.max(0, Math.round(Number(a.cost) || 0))
            }))
          : [],
        stays,
        itineraries: {
          relaxing: fixItin(rawItin.relaxing),
          mixed: fixItin(rawItin.mixed),
          attractions: fixItin(rawItin.attractions)
        }
      };
    });

  return {
    meta: {
      lastUpdated: new Date().toISOString().slice(0, 10),
      source: groundingSources.length > 0 ? "Live Gemini + Google Search" : "Live Gemini AI",
      budgetTier: getBudgetTier(payload.groundCap, payload.nights, rooms).name,
      startDate: payload.startDate,
      endDate: payload.endDate,
      nights: payload.nights,
      grounded: groundingSources.length > 0,
      sources: groundingSources.slice(0, 6)
    },
    destinations: normalized
  };
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function callGemini(apiKey, model, promptText, useGoogleSearch) {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const bodyObj = {
    contents: [{ role: "user", parts: [{ text: promptText }] }],
    generationConfig: {
      temperature: 0.7,
      maxOutputTokens: 16384
    }
  };

  // Disable thinking tokens on 2.5 models so responses stay fast and never truncate JSON
  if (model.startsWith("gemini-2.5")) {
    bodyObj.generationConfig.thinkingConfig = { thinkingBudget: 0 };
  }

  if (useGoogleSearch) {
    bodyObj.tools = [{ google_search: {} }];
  } else {
    bodyObj.generationConfig.responseMimeType = "application/json";
  }

  return fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(bodyObj)
  });
}

async function handleDiscover(request, env) {
  const headers = {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": "*",
    "Cache-Control": "no-store"
  };

  if (!env.GEMINI_API_KEY) {
    return new Response(
      JSON.stringify({ error: "Missing GEMINI_API_KEY secret on Cloudflare Worker." }),
      { status: 500, headers }
    );
  }

  let body = {};
  if (request.method === "POST") {
    try {
      body = await request.json();
    } catch (_) {}
  }

  const rawStart = String(body.startDate || "2027-03-13");
  const rawEnd = String(body.endDate || "2027-03-20");
  let computedNights = Number(body.nights) || 7;
  if (rawStart && rawEnd) {
    const diffDays = Math.round((new Date(rawEnd + "T00:00:00Z") - new Date(rawStart + "T00:00:00Z")) / 86400000);
    if (diffDays > 0 && diffDays <= 21) computedNights = diffDays;
  }

  const payload = {
    airport: String(body.airport || "DFW").toUpperCase().replace(/[^A-Z]/g, "").slice(0, 3) || "DFW",
    travelers: Math.min(8, Math.max(1, Number(body.travelers) || 2)),
    groundCap: Math.min(20000, Math.max(400, Number(body.groundCap) || 1500)),
    flightCap: Math.min(20000, Math.max(250, Number(body.flightCap) || 2100)),
    seed: Math.max(0, Number(body.seed) || 0),
    region: String(body.region || "all"),
    startDate: rawStart,
    endDate: rawEnd,
    nights: computedNights,
    excludeCities: Array.isArray(body.excludeCities) ? body.excludeCities.slice(0, 25) : []
  };

  const promptText = buildPrompt(payload);

  // Strategy: 1) gemini-2.5-flash WITH Google Search Grounding
  //           2) gemini-2.5-flash JSON mode
  //           3) gemini-2.5-flash-lite JSON mode
  //           4) gemini-3.5-flash-lite JSON mode
  const attempts = [
    { model: PRIMARY_MODEL, search: true },
    { model: PRIMARY_MODEL, search: false },
    { model: FALLBACK_MODEL, search: false },
    { model: SECONDARY_FALLBACK_MODEL, search: false }
  ];

  const attemptErrors = [];

  for (let i = 0; i < attempts.length; i++) {
    const { model, search } = attempts[i];
    try {
      const res = await callGemini(env.GEMINI_API_KEY, model, promptText, search);
      if (!res.ok) {
        const errText = await res.text();
        attemptErrors.push(`${model}(search=${search}) HTTP ${res.status}: ${errText.slice(0, 180)}`);
        await sleep(300);
        continue;
      }

      const geminiJson = await res.json();
      const candidate = geminiJson?.candidates?.[0];
      const parts = candidate?.content?.parts || [];
      const combinedText = parts.map((p) => p.text || "").join("\n");

      const parsed = extractAndRepairJson(combinedText);
      if (!parsed || !Array.isArray(parsed.destinations) || parsed.destinations.length === 0) {
        attemptErrors.push(`${model}(search=${search}) returned empty destinations`);
        continue;
      }

      // Extract Google Search grounding sources if present
      const chunks = candidate?.groundingMetadata?.groundingChunks || [];
      const sources = chunks
        .map((c) => c?.web)
        .filter((w) => w && w.uri && w.title)
        .map((w) => ({ title: w.title, url: w.uri }));

      const normalized = normalizeDestinations(parsed, payload, sources);
      return new Response(JSON.stringify(normalized), { status: 200, headers });
    } catch (err) {
      attemptErrors.push(`${model}(search=${search}) error: ${String(err)}`);
      await sleep(250);
    }
  }

  return new Response(
    JSON.stringify({
      error: "All Gemini live search attempts failed",
      details: attemptErrors.join(" | ")
    }),
    { status: 502, headers }
  );
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/api/discover") {
      if (request.method === "OPTIONS") {
        return new Response(null, {
          status: 204,
          headers: {
            "Access-Control-Allow-Origin": "*",
            "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
            "Access-Control-Allow-Headers": "Content-Type"
          }
        });
      }
      return handleDiscover(request, env);
    }
    return env.ASSETS.fetch(request);
  }
};
