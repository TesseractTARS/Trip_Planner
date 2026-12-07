// ... existing code ...
function buildPrompt({ airport, travelers, groundCap, flightCap, seed, region, startDate, endDate, nights, excludeCities, batchFocus }) {
  const rooms = Math.max(1, Math.ceil(travelers / 2));
  const tripNights = Math.max(2, Math.min(21, Number(nights) || 7));
  const flightPerPersonMax = Math.round(flightCap / Math.max(1, travelers));
  const tier = getBudgetTier(groundCap, tripNights, rooms);

  const regionClause = batchFocus
    ? `CRITICAL REGION FOCUS: Pick ${batchFocus}.`
    : region && region !== "all"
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
Find 4 REAL destinations that travelers can fly to from ${airport} on ${startDate}–${endDate} within the $${flightCap} total flight cap AND enjoy an amazing ${tripNights}-night trip within the $${groundCap} ground cap.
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
4. Rich Attractions (6 to 8 Per City) & Budget-Unlocked Itineraries: Provide 6 to 8 real, varied attractions/experiences per city in "attractions" (mixing iconic sights, local tours, and high-tier experiences that unlock at the "${tier.name}" budget: ${tier.activityGuidance}). Include exact realistic costs for ${travelers} adults in USD, and weave those attractions into the "relaxing", "mixed", and "attractions" itineraries.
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
        { "kw": "catamaran|boat|snorkel", "label": "Signature Boat / Snorkel Excursion (~$85/pp)", "cost": 170 },
        { "kw": "museum|castle|palace", "label": "Top Historic Landmark / VIP Entry (~$45/pp)", "cost": 90 },
        { "kw": "food|tasting|cooking|market", "label": "Guided Culinary or Tasting Tour (~$65/pp)", "cost": 130 },
        { "kw": "hike|park|waterfall|view", "label": "Scenic Nature Park or Overlook (~$20/pp)", "cost": 40 },
        { "kw": "day trip|island|ruins|wine", "label": "Signature Half/Full-Day Excursion (~$95/pp)", "cost": 190 },
        { "kw": "show|spa|rooftop|sunset", "label": "Evening Cultural Show or Spa (~$55/pp)", "cost": 110 }
      ],
      "stays": [
// ... existing code ...
function normalizeDestinations(parsed, payload, groundingSources, batchIdx = 0) {
  const rooms = Math.max(1, Math.ceil(payload.travelers / 2));
  const rawList = Array.isArray(parsed.destinations) ? parsed.destinations : [];
  const validRegions = new Set(["Americas", "Caribbean", "Europe", "Global"]);

  const normalized = rawList
    .filter((d) => d && (d.name || d.short))
    .map((d, idx) => {
      const short = String(d.short || d.name.split(",")[0]).trim();
      const name = String(d.name || short).trim();
      const region = validRegions.has(d.region) ? d.region : "Global";
      const slugBase = short.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || `dest-${batchIdx}-${idx}`;
      const id = `${slugBase}-${payload.seed}-${batchIdx}-${idx}`;
      const nights = Math.max(2, Number(d.nights) || payload.nights || 7);

      const regionPool = CURATED_IMAGES[region] || CURATED_IMAGES.Global;
      const destImg = regionPool[(idx + batchIdx + payload.seed) % regionPool.length];
// ... existing code ...
async function callGemini(apiKey, model, promptText, useGoogleSearch) {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const bodyObj = {
    contents: [{ role: "user", parts: [{ text: promptText }] }],
    generationConfig: {
      temperature: 0.75,
      maxOutputTokens: 16384,
      responseMimeType: "application/json"
    }
  };

  if (useGoogleSearch) {
    bodyObj.tools = [{ google_search: {} }];
  }

  return fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(bodyObj)
  });
}

function getBatchConfigs(region) {
  if (region === "Americas") {
    return [
      "4 distinct coastal or beach cities in Mexico & Central America",
      "4 distinct cultural, colonial, or mountain cities in Mexico & Central America",
      "4 distinct cities in South America (Colombia, Peru, Argentina, Chile, Brazil, Ecuador)",
      "4 distinct vibrant or scenic cities in the US & Canada"
    ];
  }
  if (region === "Caribbean") {
    return [
      "4 distinct Western Caribbean destinations (Jamaica, Cayman Islands, Cozumel/Riviera Maya, Belize)",
      "4 distinct Eastern Caribbean islands (Puerto Rico, USVI, St. Lucia, Barbados, Antigua)",
      "4 distinct Southern Caribbean islands (Aruba, Curaçao, Bonaire, Grenada, St. Maarten)",
      "4 distinct Northern Caribbean & Atlantic escapes (Dominican Republic, Bahamas, Turks & Caicos, Bermuda)"
    ];
  }
  if (region === "Europe") {
    return [
      "4 distinct Southern/Iberian cities in Portugal & Spain",
      "4 distinct Mediterranean cities in Italy, Greece, Croatia, or Malta",
      "4 distinct Western European cities in France, UK, Ireland, Netherlands, or Belgium",
      "4 distinct Central/Northern European cities in Czechia, Hungary, Austria, Germany, or Poland"
    ];
  }
  if (region === "Global") {
    return [
      "4 distinct East Asian cities (Japan, South Korea, Taiwan, Hong Kong)",
      "4 distinct Southeast Asian destinations (Thailand, Vietnam, Bali/Indonesia, Singapore)",
      "4 distinct Middle East & North Africa destinations (Morocco, Turkey, UAE/Dubai, Jordan, Egypt)",
      "4 distinct Oceania, South Asia, or Africa destinations (Australia, New Zealand, South Africa, Fiji)"
    ];
  }
  return [
    "4 distinct cities in the Americas (Mexico, Central/South America, Canada, or US)",
    "4 distinct island or beach destinations in the Caribbean",
    "4 distinct cities in Europe (Southern, Western, or Central Europe)",
    "4 distinct destinations in Global/Asia/Africa/Middle East (or secondary Europe/Americas gems if flight cap is tight)"
  ];
}

async function runBatchDiscovery(env, payload, batchFocus, batchIdx) {
  const promptText = buildPrompt({ ...payload, batchFocus, seed: payload.seed + batchIdx * 11 });
  const attempts = [
    { model: PRIMARY_MODEL, search: true },
    { model: PRIMARY_MODEL, search: false },
    { model: FALLBACK_MODEL, search: false },
    { model: SECONDARY_FALLBACK_MODEL, search: false }
  ];

  const errors = [];
  for (let i = 0; i < attempts.length; i++) {
    const { model, search } = attempts[i];
    try {
      const res = await callGemini(env.GEMINI_API_KEY, model, promptText, search);
      if (!res.ok) {
        const errText = await res.text();
        errors.push(`B${batchIdx + 1}:${model}(search=${search}) HTTP ${res.status}: ${errText.slice(0, 120)}`);
        await sleep(250);
        continue;
      }

      const geminiJson = await res.json();
      const candidate = geminiJson?.candidates?.[0];
      const parts = candidate?.content?.parts || [];
      const combinedText = parts.map((p) => p.text || "").join("\n");

      const parsed = extractAndRepairJson(combinedText);
      if (!parsed || !Array.isArray(parsed.destinations) || parsed.destinations.length === 0) {
        errors.push(`B${batchIdx + 1}:${model} empty destinations`);
        continue;
      }

      const chunks = candidate?.groundingMetadata?.groundingChunks || [];
      const sources = chunks
        .map((c) => c?.web)
        .filter((w) => w && w.uri && w.title)
        .map((w) => ({ title: w.title, url: w.uri }));

      const normalized = normalizeDestinations(parsed, payload, sources, batchIdx);
      return { destinations: normalized.destinations, sources, errors };
    } catch (err) {
      errors.push(`B${batchIdx + 1}:${model} err: ${String(err).slice(0, 100)}`);
      await sleep(200);
    }
  }
  return { destinations: [], sources: [], errors };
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
    excludeCities: Array.isArray(body.excludeCities) ? body.excludeCities.slice(0, 40) : []
  };

  // Run 4 parallel regional batches (4 cities each = up to 16 distinct cities with 6-8 attractions each)
  const batchConfigs = getBatchConfigs(payload.region);
  const batchResults = await Promise.all(
    batchConfigs.map((focus, idx) => runBatchDiscovery(env, payload, focus, idx))
  );

  const seenCities = new Set();
  const mergedDestinations = [];
  const seenUrls = new Set();
  const mergedSources = [];
  const allErrors = [];

  for (const res of batchResults) {
    if (Array.isArray(res.errors)) allErrors.push(...res.errors);
    for (const d of res.destinations) {
      const key = String(d.short || d.name).toLowerCase().trim();
      if (!seenCities.has(key)) {
        seenCities.add(key);
        mergedDestinations.push(d);
      }
    }
    for (const s of res.sources) {
      if (!seenUrls.has(s.url)) {
        seenUrls.add(s.url);
        mergedSources.push(s);
      }
    }
  }

  if (mergedDestinations.length === 0) {
    return new Response(
      JSON.stringify({
        error: "All Gemini live search attempts failed",
        details: allErrors.slice(0, 4).join(" | ")
      }),
      { status: 502, headers }
    );
  }

  const rooms = Math.max(1, Math.ceil(payload.travelers / 2));
  return new Response(
    JSON.stringify({
      meta: {
        lastUpdated: new Date().toISOString().slice(0, 10),
        source: mergedSources.length > 0 ? "Live Gemini + Google Search" : "Live Gemini AI",
        budgetTier: getBudgetTier(payload.groundCap, payload.nights, rooms).name,
        startDate: payload.startDate,
        endDate: payload.endDate,
        nights: payload.nights,
        grounded: mergedSources.length > 0,
        sources: mergedSources.slice(0, 8)
      },
      destinations: mergedDestinations
    }),
    { status: 200, headers }
  );
}
// ... existing code ...
