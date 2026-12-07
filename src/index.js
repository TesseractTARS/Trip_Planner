const GEMINI_MODEL = "gemini-3.5-flash-lite";
const GEMINI_ENDPOINT = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`;

function buildPrompt({ airport, travelers, groundCap, flightCap, seed, region, startDate, endDate, nights }) {
  const rooms = Math.max(1, Math.ceil(travelers / 2));
  const tripNights = Math.max(1, Number(nights) || 7);
  const dateWindow = startDate && endDate
    ? `Travel dates: ${startDate} to ${endDate} (${tripNights} nights).`
    : `Duration: ${tripNights} nights.`;
  const regionClause =
    region && region !== "all"
      ? `Focus on the ${region} region.`
      : "Include a mix of Americas, Caribbean, and Europe destinations.";

  const targetGroundMin = Math.round(groundCap * 0.78);
  const targetGroundMax = Math.round(groundCap * 0.96);
  const targetFlightMin = Math.round(flightCap * 0.72);
  const targetFlightMax = Math.round(flightCap * 0.96);

  return `
Provide travel pricing estimates and top-rated stays (Airbnbs, boutique hotels, and resorts) for a ${travelers}-adult trip (${rooms} room${rooms > 1 ? "s" : ""}) departing from ${airport}.
${dateWindow}
Budget ceiling & value-maximization rules:
- Ground ceiling: $${groundCap} total for the trip (lodging + food + local transit + attraction tickets). NEVER exceed $${groundCap}. Because the user set a $${groundCap} ceiling to get the best experience possible within budget, aim for each destination's all-in ground total to land around $${targetGroundMin}–$${targetGroundMax} (roughly 78%–96% of $${groundCap}) by picking upscale/well-located stays, stronger dining/excursion budgets, and complete multi-night pricing for ${tripNights} nights.
- Flight ceiling: $${flightCap} total round-trip for all ${travelers} traveler${travelers > 1 ? "s" : ""} from ${airport} (roughly $${Math.round(flightCap / travelers)}/person max). NEVER exceed $${flightCap}. Aim toward $${targetFlightMin}–$${targetFlightMax} total when helpful for better direct/convenient flights while staying <= $${flightCap}.
${regionClause}
Variation seed: ${seed} (choose varied cities/countries and distinct stays when seed > 0).

Return ONLY valid JSON matching this exact structure (use double quotes everywhere, no trailing commas):
{
  "meta": {
    "lastUpdated": "${new Date().toISOString().slice(0, 10)}",
    "source": "Gemini Live Search",
    "startDate": "${startDate || ""}",
    "endDate": "${endDate || ""}",
    "nights": ${tripNights}
  },
  "destinations": [
    {
      "id": "unique-slug",
      "name": "City, Country",
      "short": "City",
      "region": "Americas",
      "nights": ${tripNights},
      "temp": "78°F sunny",
      "nonstopFrom": ["${airport}"],
      "noPassport": false,
      "flightsPerPerson": { "${airport}": ${Math.min(Math.round(flightCap / travelers), Math.max(180, Math.round((flightCap * 0.86) / travelers)))}, "DFW": 385, "ORD": 410, "JFK": 450, "LAX": 360, "ATL": 395, "MIA": 340, "DEN": 390, "SEA": 420 },
      "img": "https://images.unsplash.com/photo-1519046904884-53103b34b206?auto=format&fit=crop&w=900&q=80",
      "foodCost": ${Math.round(groundCap * 0.22)},
      "transportCost": ${Math.round(groundCap * 0.08)},
      "transportMode": "Airport transfer + walkable core / rideshare",
      "foodNote": "Local dining & grocery notes.",
      "summary": "2-sentence overview of vibe, scenery, and appeal.",
      "coords": [20.6120, -105.2350],
      "tags": {
        "warmWater": true,
        "mountain": false,
        "europe": false,
        "cheap": true,
        "privacy": true,
        "easyTransit": true,
        "foodie": true,
        "nightlife": false,
        "city": false,
        "noPassport": false,
        "winter": false
      },
      "transitIntel": {
        "score": 9.0,
        "label": "9.0/10 · Walkable + Rideshare",
        "risk": "low",
        "airportToStay": "Airport to neighborhood transfer details and typical price.",
        "frequency": "Schedule/hours info.",
        "localMoving": "How to get around locally.",
        "missWarning": "Practical transit tip."
      },
      "doorToDoor": {
        "arrivalSteps": ["Step-by-step arrival from airport to stay."],
        "groceries": "Nearby grocery options.",
        "diningAccess": "Nearby restaurants/cafes.",
        "quickHops": [
          { "to": "Airport ↔ Stay", "mode": "Rideshare/Transit", "time": "25 min", "cost2": "$15 OW" }
        ],
        "dayLegs": {
          "arrive": { "route": "Airport to stay", "cost": 15 },
          "depart": { "route": "Stay to airport", "cost": 15 },
          "walk": { "route": "Walkable core", "cost": 0 },
          "metro": { "route": "Local transit/rideshare", "cost": 10 },
          "daytrip": { "route": "Nearby excursion", "cost": 35 }
        }
      },
      "attractions": [
        { "kw": "tour|boat|museum", "label": "Top Local Excursion (~$35/pp)", "cost": 70 }
      ],
      "stays": [
        {
          "type": "airbnb",
          "name": "Airbnb or rental style stay in neighborhood",
          "rating": "4.9★ (140)",
          "cost": ${Math.max(250, Math.round((groundCap * 0.54) / rooms))},
          "priceType": "Est. ${tripNights}-night total (all fees incl.)",
          "highlight": "Key amenities & location perk",
          "url": "https://www.airbnb.com/s/City--Country/homes",
          "img": "https://images.unsplash.com/photo-1522708323590-d24dbb6b0267?auto=format&fit=crop&w=900&q=80"
        },
        {
          "type": "hotel",
          "name": "Hotel in neighborhood",
          "rating": "4.7★ (620)",
          "cost": ${Math.max(250, Math.round((groundCap * 0.48) / rooms))},
          "priceType": "Est. ${tripNights}-night total w/ tax",
          "highlight": "Key amenities & location perk",
          "url": "https://www.google.com/travel/hotels?q=City+Country+hotel",
          "img": "https://images.unsplash.com/photo-1566073771259-6a8506099945?auto=format&fit=crop&w=900&q=80"
        }
      ],
      "itineraries": {
        "relaxing": [
          ["Day 1 Title", "Daytime plan", "Evening plan"],
          ["Day 2 Title", "Daytime plan", "Evening plan"],
          ["Day 3 Title", "Daytime plan", "Evening plan"],
          ["Day 4 Title", "Daytime plan", "Evening plan"],
          ["Day 5 Title", "Daytime plan", "Evening plan"],
          ["Day 6 Title", "Daytime plan", "Evening plan"],
          ["Day 7 Title", "Daytime plan", "Evening plan"]
        ],
        "mixed": [
          ["Day 1 Title", "Daytime plan", "Evening plan"],
          ["Day 2 Title", "Daytime plan", "Evening plan"],
          ["Day 3 Title", "Daytime plan", "Evening plan"],
          ["Day 4 Title", "Daytime plan", "Evening plan"],
          ["Day 5 Title", "Daytime plan", "Evening plan"],
          ["Day 6 Title", "Daytime plan", "Evening plan"],
          ["Day 7 Title", "Daytime plan", "Evening plan"]
        ],
        "attractions": [
          ["Day 1 Title", "Daytime plan", "Evening plan"],
          ["Day 2 Title", "Daytime plan", "Evening plan"],
          ["Day 3 Title", "Daytime plan", "Evening plan"],
          ["Day 4 Title", "Daytime plan", "Evening plan"],
          ["Day 5 Title", "Daytime plan", "Evening plan"],
          ["Day 6 Title", "Daytime plan", "Evening plan"],
          ["Day 7 Title", "Daytime plan", "Evening plan"]
        ]
      }
    }
  ]
}
Provide 5 varied destinations in "destinations". Keep every destination's all-in ground cost <= $${groundCap} (ideally near $${targetGroundMin}–$${targetGroundMax}) and total flights <= $${flightCap} for ${travelers} adult${travelers > 1 ? "s" : ""} and ${rooms} room${rooms > 1 ? "s" : ""}.
`.trim();
}

function extractJsonPayload(rawText) {
  if (!rawText) return null;
  let cleaned = rawText
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/```$/i, "")
    .trim();
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) return null;
  cleaned = cleaned.slice(start, end + 1).replace(/,\s*([}\]])/g, "$1");
  return JSON.parse(cleaned);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function handleDiscover(request, env) {
  const headers = {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": "*",
    "Cache-Control": "no-store"
  };

  if (!env.GEMINI_API_KEY) {
    return new Response(JSON.stringify({ error: "Missing GEMINI_API_KEY secret on Worker" }), { status: 500, headers });
  }

  let body = {};
  if (request.method === "POST") {
    try { body = await request.json(); } catch (_) {}
  } else {
    const u = new URL(request.url);
    body = {
      airport: u.searchParams.get("airport") || "DFW",
      travelers: Number(u.searchParams.get("travelers") || 2),
      groundCap: Number(u.searchParams.get("groundCap") || 1500),
      flightCap: Number(u.searchParams.get("flightCap") || 2100),
      seed: Number(u.searchParams.get("seed") || 0),
      region: u.searchParams.get("region") || "all",
      startDate: u.searchParams.get("startDate") || "",
      endDate: u.searchParams.get("endDate") || "",
      nights: Number(u.searchParams.get("nights") || 7)
    };
  }

  const rawStart = String(body.startDate || "");
  const rawEnd = String(body.endDate || "");
  let computedNights = Number(body.nights) || 7;
  if (rawStart && rawEnd) {
    const diffDays = Math.round((new Date(rawEnd + "T00:00:00Z") - new Date(rawStart + "T00:00:00Z")) / 86400000);
    if (diffDays > 0 && diffDays <= 30) computedNights = diffDays;
  }

  const payload = {
    airport: String(body.airport || "DFW").toUpperCase(),
    travelers: Math.min(8, Math.max(1, Number(body.travelers) || 2)),
    groundCap: Math.max(300, Number(body.groundCap) || 1500),
    flightCap: Math.max(200, Number(body.flightCap) || 2100),
    seed: Math.max(0, Number(body.seed) || 0),
    region: String(body.region || "all"),
    startDate: rawStart,
    endDate: rawEnd,
    nights: computedNights
  };

  const requestBody = JSON.stringify({
    contents: [{ role: "user", parts: [{ text: buildPrompt(payload) }] }],
    generationConfig: {
      temperature: 0.7,
      maxOutputTokens: 8192,
      responseMimeType: "application/json"
    }
  });

  let geminiRes = null;
  const maxAttempts = 3;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    geminiRes = await fetch(`${GEMINI_ENDPOINT}?key=${encodeURIComponent(env.GEMINI_API_KEY)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: requestBody
    });

    if (geminiRes.ok || (geminiRes.status !== 503 && geminiRes.status !== 429) || attempt === maxAttempts) {
      break;
    }
    await sleep(500 * attempt);
  }

  if (!geminiRes.ok) {
    const errText = await geminiRes.text();
    return new Response(
      JSON.stringify({
        error: "Gemini API request failed",
        status: geminiRes.status,
        details: errText
      }),
      { status: 502, headers }
    );
  }

  const geminiJson = await geminiRes.json();
  const parts = geminiJson?.candidates?.[0]?.content?.parts || [];
  const combinedText = parts.map(p => p.text || "").join("\n");

  let parsed = null;
  try {
    parsed = extractJsonPayload(combinedText);
  } catch (err) {
    return new Response(
      JSON.stringify({
        error: "Failed to parse JSON from Gemini response",
        details: String(err)
      }),
      { status: 502, headers }
    );
  }

  if (!parsed || !Array.isArray(parsed.destinations) || parsed.destinations.length === 0) {
    return new Response(
      JSON.stringify({ error: "No destinations returned by Gemini" }),
      { status: 502, headers }
    );
  }

  return new Response(JSON.stringify(parsed), { status: 200, headers });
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
