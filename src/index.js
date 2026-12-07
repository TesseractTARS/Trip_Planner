const PRIMARY_MODEL = "gemini-3.8-flash";
const FALLBACK_MODELS = [
  "gemini-3.5-flash-lite",
  "gemini-4-hydrogen"
];

const CURATED_IMAGES = {
  Americas: [
    "https://images.unsplash.com/photo-1519046904884-53103b34b206?auto=format&fit=crop&w=900&q=80",
    "https://images.unsplash.com/photo-1518659526054-190340b32735?auto=format&fit=crop&w=900&q=80",
    "https://images.unsplash.com/photo-1501785888041-af3ef285b470?auto=format&fit=crop&w=900&q=80",
    "https://images.unsplash.com/photo-1599420186946-7b6fb4e297f0?auto=format&fit=crop&w=900&q=80",
    "https://images.unsplash.com/photo-1583531176951-433855414b37?auto=format&fit=crop&w=900&q=80"
  ],
  Caribbean: [
    "https://images.unsplash.com/photo-1580237541049-2d715a09486e?auto=format&fit=crop&w=900&q=80",
    "https://images.unsplash.com/photo-1589394815804-964ed0be2eb5?auto=format&fit=crop&w=900&q=80",
    "https://images.unsplash.com/photo-1507525428034-b723cf961d3e?auto=format&fit=crop&w=900&q=80",
    "https://images.unsplash.com/photo-1540541338287-41700207dee6?auto=format&fit=crop&w=900&q=80"
  ],
  Europe: [
    "https://images.unsplash.com/photo-1555881400-74d7acaacd8b?auto=format&fit=crop&w=900&q=80",
    "https://images.unsplash.com/photo-1555993539-1732b0258235?auto=format&fit=crop&w=900&q=80",
    "https://images.unsplash.com/photo-1558642452-9d2a7deb7f62?auto=format&fit=crop&w=900&q=80",
    "https://images.unsplash.com/photo-1523906834658-6e24ef2386f9?auto=format&fit=crop&w=900&q=80",
    "https://images.unsplash.com/photo-1499856871958-5b9627545d1a?auto=format&fit=crop&w=900&q=80"
  ],
  Global: [
    "https://images.unsplash.com/photo-1540959733332-eab4deabeeaf?auto=format&fit=crop&w=900&q=80",
    "https://images.unsplash.com/photo-1537996194471-e657df975ab4?auto=format&fit=crop&w=900&q=80",
    "https://images.unsplash.com/photo-1512453979798-5ea266f8880c?auto=format&fit=crop&w=900&q=80",
    "https://images.unsplash.com/photo-1524231757912-21f4fe3a7200?auto=format&fit=crop&w=900&q=80"
  ]
};

const STAY_IMAGES = {
  airbnb: [
    "https://images.unsplash.com/photo-1522708323590-d24dbb6b0267?auto=format&fit=crop&w=900&q=80",
    "https://images.unsplash.com/photo-1502672260266-1c1ef2d93688?auto=format&fit=crop&w=900&q=80",
    "https://images.unsplash.com/photo-1582719508461-905c673771fd?auto=format&fit=crop&w=900&q=80"
  ],
  hotel: [
    "https://images.unsplash.com/photo-1566073771259-6a8506099945?auto=format&fit=crop&w=900&q=80",
    "https://images.unsplash.com/photo-1582719478250-c89cae4dc85b?auto=format&fit=crop&w=900&q=80",
    "https://images.unsplash.com/photo-1590490360182-c33d57733427?auto=format&fit=crop&w=900&q=80"
  ],
  resort: [
    "https://images.unsplash.com/photo-1571896349842-33c89424de2d?auto=format&fit=crop&w=900&q=80",
    "https://images.unsplash.com/photo-1540541338287-41700207dee6?auto=format&fit=crop&w=900&q=80",
    "https://images.unsplash.com/photo-1520250497591-112f2f40a3f4?auto=format&fit=crop&w=900&q=80"
  ]
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Maps the user's ground cap to a real hospitality & experience tier
function getBudgetTier(groundCap, nights, rooms) {
  const perNightPerRoom = groundCap / Math.max(1, nights) / Math.max(1, rooms);
  if (perNightPerRoom < 175) {
    return {
      name: "Smart Value",
      stayGuidance: "highly rated budget-friendly Airbnbs, charming 3-star boutique hotels, and value all-inclusives",
      activityGuidance: "free beaches/plazas, street food markets, walking tours, and 1-2 standout affordable excursions"
    };
  }
  if (perNightPerRoom < 320) {
async function callGemini(apiKey, model, promptText, useGoogleSearch, timeoutMs = 25000) {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const isGemini4 = model.startsWith("gemini-4");
  const generationConfig = {
    temperature: 0.7,
    maxOutputTokens: 8192,
    thinkingConfig: {
      thinkingLevel: isGemini4 ? "LOW" : "LOW"
    }
  };

  // Avoid setting responseMimeType alongside google_search, which can suppress live grounding
  if (!useGoogleSearch) {
    generationConfig.responseMimeType = "application/json";
  }

  const bodyObj = {
    contents: [{ role: "user", parts: [{ text: promptText }] }],
    generationConfig
  };

function sanitizeDirectUrl(rawUrl, allowedDomains, requiredPathRegex = null) {
  if (!rawUrl || typeof rawUrl !== "string") return "";
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== "https:") return "";
    const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
    const matchesDomain = allowedDomains.some((dom) => {
      const cleanDom = dom.toLowerCase().replace(/^www\./, "");
      return host === cleanDom || host.endsWith("." + cleanDom);
    });
    if (!matchesDomain) return "";
    if (requiredPathRegex && !requiredPathRegex.test(parsed.pathname)) return "";
    return parsed.toString();
  } catch (_) {
    return "";
  }
}

// Builds a direct, date- and passenger-prefilled Kayak flight booking link (with Google Flights fallback)
function buildVerifiedFlightUrl({ airport, destAirport, short, startDate, endDate, travelers }) {
  if (destAirport && /^[A-Z]{3}$/.test(destAirport) && startDate && endDate) {
    return `https://www.kayak.com/flights/${airport}-${destAirport}/${startDate}/${endDate}/${travelers}adults?sort=price_a`;
  }
  const destTarget = destAirport && /^[A-Z]{3}$/.test(destAirport) ? destAirport : short;
  const query = `Flights from ${airport} to ${destTarget} on ${startDate} through ${endDate} for ${travelers} adult${travelers > 1 ? "s" : ""}`;
  return `https://www.google.com/travel/flights?q=${encodeURIComponent(query)}`;
}

// Builds a direct booking link for exact properties (Booking.com / Expedia / Airbnb)
function buildVerifiedStayUrl({ type, stayName, neighborhood, city, countryName, startDate, endDate, travelers, rooms, directUrl, fallbackRoomUrl }) {
  if (type === "airbnb") {
    // Prefer a real verified Airbnb room listing URL returned by Google Search grounding
    const candidateUrl = directUrl || fallbackRoomUrl || "";
    const verifiedAirbnb = sanitizeDirectUrl(candidateUrl, ["airbnb.com"], /^\/rooms\/\d+/);
    if (verifiedAirbnb) {
      const u = new URL(verifiedAirbnb);
      u.searchParams.set("check_in", startDate);
      u.searchParams.set("check_out", endDate);
      u.searchParams.set("adults", String(travelers));
      return { url: u.toString(), verifiedDirect: true };
    }
    // Canonical Airbnb location path (reliably loads live bookable stays for exact dates & adults)
    const locationStr = (countryName && countryName.includes(",") ? countryName : city)
      .replace(/,\s*/g, "--")
      .replace(/\s+/g, "-");
    const params = new URLSearchParams({
      checkin: startDate,
      checkout: endDate,
      adults: String(travelers)
    });
    return {
      url: `https://www.airbnb.com/s/${encodeURIComponent(locationStr)}/homes?${params.toString()}`,
      verifiedDirect: false
    };
  }

  // For hotels/resorts, use a real direct listing page if Google Search grounding returned one
  const trustedDirect = sanitizeDirectUrl(directUrl, [
    "booking.com",
    "expedia.com",
    "hotels.com",
    "tripadvisor.com"
  ]);
  if (trustedDirect) return { url: trustedDirect, verifiedDirect: true };

  // Booking.com exact-property search pins the named hotel/resort to the #1 spot with live dates & Book button
  const bookingParams = new URLSearchParams({
    ss: `${stayName}, ${city}`,
    checkin: startDate,
    checkout: endDate,
    group_adults: String(travelers),
    no_rooms: String(Math.max(1, rooms || 1))
  });
  return {
    url: `https://www.booking.com/searchresults.html?${bookingParams.toString()}`,
    verifiedDirect: false
  };
}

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
Find 4 REAL destinations that travelers can fly to from ${airport} on ${startDate}-${endDate} within the $${flightCap} total flight cap AND enjoy an amazing ${tripNights}-night trip within the $${groundCap} ground cap.
${regionClause}
${excludeClause}

CRITICAL BUDGET-TIER & VERIFICATION RULES:
1. Realistic Flights (Per-Person): Search Google Flights / current seasonal airfares from ${airport} for ${startDate} to ${endDate}. Account for peak/spring-break/holiday demand and standard economy fares (with carry-on, taxes included—do NOT lowball). Return the realistic round-trip fare for **1 single adult** in "flightPerPerson" (in USD), ensuring flightPerPerson * ${travelers} <= $${flightCap}. Include the destination's 3-letter IATA airport code in "destAirport" (e.g., "PVR", "LIS", "SJU") and typical airline(s) in "airline".
2. Maximize Quality Within the $${groundCap} Ground Cap: Match the "${tier.name}" tier—aim for each city's featured stay + food + transit + attractions to land roughly between $${targetGroundLow} and $${targetGroundHigh} (always <= $${groundCap}).
3. 3 REAL Stays Per City: For EVERY destination, provide exactly 3 real, named stay options representing a combo of:
   - "airbnb" (vacation rental / villa / loft / boutique apartment with specific neighborhood — search Google for real airbnb.com/rooms/ listings in that city and include the exact https://www.airbnb.com/rooms/... URL in "sourceUrl" whenever found)
   - "hotel" (real boutique or luxury hotel)
   - "resort" (real all-inclusive resort, or if the city doesn't have all-inclusives, an upscale spa/resort hotel)
   Focus on ${tier.stayGuidance}.
   IMPORTANT: In each stay object, "cost" MUST be the realistic TOTAL lodging cost for ALL ${tripNights} nights for ALL ${rooms} room${rooms > 1 ? "s" : ""} (including taxes/fees) in USD.
   Include "neighborhood" (e.g., "Zona Romantica") and include a verified "sourceUrl" whenever Google Search grounding returns a direct Airbnb room or hotel/resort page. NEVER invent fake URLs.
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
      "destAirport": "PVR",
      "airline": "American Airlines / United",
      "region": "Americas | Caribbean | Europe | Global",
      "nights": ${tripNights},
      "temp": "78°F sunny",
      "nonstopFrom": ["${airport}"],
      "noPassport": false,
      "flightPerPerson": 520,
      "flightNote": "Nonstop or 1-stop round-trip economy est. from ${airport}",
      "foodCost": 520,
      "transportCost": 140,
      "transportMode": "Airport transfer + local transit/rideshare summary",
      "foodNote": "Dining style & daily food estimate matching ${tier.name} tier.",
      "summary": "2 vivid sentences explaining why this city shines for ${startDate}-${endDate} at this budget tier.",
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
          "arrive": { "route": "Airport to stay transfer", "cost": 25 },
          "depart": { "route": "Stay to airport transfer", "cost": 25 },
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
        {
          "type": "airbnb",
          "name": "Real-Style Airbnb / Villa Name (Neighborhood)",
          "neighborhood": "Neighborhood",
          "rating": "4.9★ (180)",
          "cost": 1150,
          "allInclusive": false,
          "sourceUrl": "",
          "priceType": "Est. ${tripNights}-night total (${rooms} rm, fees incl.)",
          "highlight": "Key terrace, pool, view, or neighborhood perk"
        },
        {
          "type": "hotel",
          "name": "Real Boutique / Luxury Hotel Name (Neighborhood)",
          "neighborhood": "Neighborhood",
          "rating": "4.7★ (920)",
          "cost": 1250,
          "allInclusive": false,
          "sourceUrl": "",
          "priceType": "Est. ${tripNights}-night total (${rooms} rm w/ tax)",
          "highlight": "Key design, rooftop, spa, or walkable perk"
        },
        {
          "type": "resort",
          "name": "Real All-Inclusive or Resort Name (Beach/Zone)",
          "neighborhood": "Beach Zone",
          "rating": "4.6★ (2,140)",
          "cost": 1580,
          "allInclusive": true,
          "sourceUrl": "",
          "priceType": "Est. ${tripNights}-night All-Inclusive total (${rooms} rm)",
          "highlight": "Meals, drinks, pools & beachfront/resort perks"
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
Keep day descriptions concise (1 sentence each) and provide exactly ${Math.min(tripNights, 7)} day arrays per itinerary pace.
`.trim();
}

// Safely extracts and repairs valid JSON even if a model adds markdown fences or trailing commas
function extractAndRepairJson(rawText) {
  if (!rawText) return null;
  let cleaned = String(rawText)
    .replace(/^\x60\x60\x60json\s*/i, "")
    .replace(/^\x60\x60\x60\s*/i, "")
    .replace(/\x60\x60\x60\s*$/i, "")
    .trim();

  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) return null;

  cleaned = cleaned.slice(start, end + 1).replace(/,\s*([}\]])/g, "$1");
  try {
    return JSON.parse(cleaned);
  } catch (_) {
    const sanitized = cleaned.replace(/[\u0000-\u0019]+/g, " ");
    return JSON.parse(sanitized);
  }
}

function normalizeDestinations(parsed, payload, groundingSources, batchIdx = 0) {
  const rooms = Math.max(1, Math.ceil(payload.travelers / 2));
  const rawList = Array.isArray(parsed.destinations) ? parsed.destinations : [];
  const validRegions = new Set(["Americas", "Caribbean", "Europe", "Global"]);

  // Pool any real airbnb.com/rooms/<id> URLs returned in Google Search grounding
  const groundedRoomUrls = (groundingSources || [])
    .map((s) => sanitizeDirectUrl(s.url, ["airbnb.com"], /^\/rooms\/\d+/))
    .filter(Boolean);
  let roomUrlCursor = 0;

  const normalized = rawList
    .filter((d) => d && (d.name || d.short))
    .map((d, idx) => {
      const short = String(d.short || d.name.split(",")[0]).trim();
      const name = String(d.name || short).trim();
      const destAirport = String(d.destAirport || "").toUpperCase().replace(/[^A-Z]/g, "").slice(0, 3);
      const airline = String(d.airline || "Major Carriers").trim();
      const region = validRegions.has(d.region) ? d.region : "Global";
      const slugBase = short.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || `dest-${batchIdx}-${idx}`;
      const id = `${slugBase}-${payload.seed}-${batchIdx}-${idx}`;
      const nights = Math.max(2, Number(d.nights) || payload.nights || 7);

      const regionPool = CURATED_IMAGES[region] || CURATED_IMAGES.Global;
      const destImg = regionPool[(idx + batchIdx + payload.seed) % regionPool.length];

      const flightUrl = buildVerifiedFlightUrl({
        airport: payload.airport,
        destAirport,
        short,
        startDate: payload.startDate,
        endDate: payload.endDate,
        travelers: payload.travelers
      });

      // Normalize 3 stays with verified direct or date-prefilled booking/listing links
      const rawStays = Array.isArray(d.stays) ? d.stays : [];
      const stays = rawStays.slice(0, 3).map((s, sIdx) => {
        const rawType = String(s.type || "hotel").toLowerCase();
        const type = rawType === "airbnb" || rawType === "resort" ? rawType : "hotel";
        const stayName = String(s.name || `${short} Stay ${sIdx + 1}`).trim();
        const neighborhood = String(s.neighborhood || "").trim();
        const isAI = Boolean(s.allInclusive) || (type === "resort" && /all[- ]inclusive/i.test(stayName));
        const imgPool = STAY_IMAGES[type] || STAY_IMAGES.hotel;
        const stayCost = Math.max(150, Math.round(Number(s.cost) || Math.round(payload.groundCap * 0.5)));

        const fallbackRoomUrl =
          type === "airbnb" && groundedRoomUrls.length > 0
            ? groundedRoomUrls[roomUrlCursor++ % groundedRoomUrls.length]
            : "";

        const linkInfo = buildVerifiedStayUrl({
          type,
          stayName,
          neighborhood,
          city: short,
          countryName: name,
          startDate: payload.startDate,
          endDate: payload.endDate,
          travelers: payload.travelers,
          rooms,
          directUrl: s.sourceUrl || s.url || "",
          fallbackRoomUrl
        });

        const platformLabel =
          type === "airbnb"
            ? (linkInfo.verifiedDirect ? "Airbnb Listing" : "Airbnb")
            : (linkInfo.verifiedDirect ? "Direct Listing" : "Booking.com");

        return {
          type,
          name: stayName,
          neighborhood,
          rating: String(s.rating || "4.7★"),
          cost: stayCost,
          allInclusive: isAI,
          priceType: String(s.priceType || `Est. ${nights}-night total (${rooms} rm)`),
          highlight: String(s.highlight || "Top-rated stay matched to your budget tier."),
          url: linkInfo.url,
          verifiedDirect: linkInfo.verifiedDirect,
          platformLabel,
          img: imgPool[(idx + batchIdx + sIdx) % imgPool.length]
        };
      });

      const coords =
        Array.isArray(d.coords) && d.coords.length === 2 && !Number.isNaN(Number(d.coords[0])) && !Number.isNaN(Number(d.coords[1]))
          ? [Number(d.coords[0]), Number(d.coords[1])]
          : [20.0 + idx * 4, -80.0 + idx * 10];

      // Compute realistic per-person fare and multiply cleanly by travelers so totals are never half-priced
      const regionalFloorPP = region === "Global" ? 680 : region === "Europe" ? 520 : 240;
      let rawPP = Number(d.flightPerPerson);
      if (!rawPP || Number.isNaN(rawPP) || rawPP < 80) {
        const rawTot = Number(d.flightTotal);
        rawPP = rawTot && !Number.isNaN(rawTot) ? Math.round(rawTot / Math.max(1, payload.travelers)) : Math.round((payload.flightCap * 0.8) / Math.max(1, payload.travelers));
      }
      const flightPerPerson = Math.max(regionalFloorPP, Math.round(rawPP));
      const flightTotal = flightPerPerson * payload.travelers;

      const safeItin = (arr) =>
        Array.isArray(arr) && arr.length > 0
          ? arr.map((day, dIdx) =>
              Array.isArray(day) && day.length >= 3
                ? [String(day[0]), String(day[1]), String(day[2])]
                : [`Day ${dIdx + 1} in ${short}`, "Explore top local sights.", "Local dining & evening stroll."]
            )
          : [[`Day 1 in ${short}`, "Arrive & check into your stay.", "Welcome dinner."]];

      const itineraries = {
        relaxing: safeItin(d.itineraries?.relaxing),
        mixed: safeItin(d.itineraries?.mixed),
        attractions: safeItin(d.itineraries?.attractions)
      };

      return {
        id,
        name,
        short,
        destAirport,
        airline,
        region,
        nights,
        temp: String(d.temp || "75°F pleasant"),
        nonstopFrom: Array.isArray(d.nonstopFrom) ? d.nonstopFrom : [payload.airport],
        noPassport: Boolean(d.noPassport),
        flightPerPerson,
        flightTotal,
        flightUrl,
        flightNote: String(d.flightNote || `~$${flightPerPerson}/pp round-trip est. from ${payload.airport}`),
        img: destImg,
        foodCost: Math.max(100, Math.round(Number(d.foodCost) || Math.round(payload.groundCap * 0.2))),
        transportCost: Math.max(40, Math.round(Number(d.transportCost) || Math.round(payload.groundCap * 0.08))),
        transportMode: String(d.transportMode || "Airport transfer + walkable core / rideshare"),
        foodNote: String(d.foodNote || "Local dining tailored to your budget tier."),
        summary: String(d.summary || `Top-rated destination from ${payload.airport} for ${payload.startDate} to ${payload.endDate}.`),
        coords,
        tags: d.tags && typeof d.tags === "object" ? d.tags : { easyTransit: true, foodie: true },
        transitIntel: d.transitIntel || {
          score: 8.5,
          label: "8.5/10 · Walkable + Rideshare",
          risk: "low",
          airportToStay: "Direct airport transfer or rideshare available.",
          frequency: "Available throughout the day.",
          localMoving: "Walkable core + local transit/rideshare.",
          missWarning: "Confirm transfer times in advance."
        },
        doorToDoor: d.doorToDoor || {
          arrivalSteps: ["Exit airport arrivals and take rideshare or express transit to your stay."],
          groceries: "Local markets and supermarkets nearby.",
          diningAccess: "Restaurants and cafes within walking distance.",
          quickHops: [{ to: "Airport ↔ Stay", mode: "Transfer/Rideshare", time: "25 min", cost2: "$25 OW" }],
          dayLegs: {
            arrive: { route: "Airport to stay transfer", cost: 25 },
            depart: { route: "Stay to airport transfer", cost: 25 },
            walk: { route: "Walkable neighborhood", cost: 0 },
            metro: { route: "Local rideshare/transit", cost: 15 },
            daytrip: { route: "Excursion transfer", cost: 40 }
          }
        },
        attractions: Array.isArray(d.attractions)
          ? d.attractions.map((a) => ({
              kw: String(a.kw || "tour|museum|boat"),
              label: String(a.label || "Local Highlight"),
              cost: Math.max(0, Math.round(Number(a.cost) || 0))
            }))
          : [],
        stays,
        itineraries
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
      sources: groundingSources.slice(0, 8)
    },
    destinations: normalized
  };
}

async function callGemini(apiKey, model, promptText, useGoogleSearch) {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const generationConfig = {
    temperature: 0.75,
    maxOutputTokens: 16384
  };

  // Avoid setting responseMimeType alongside google_search, which can suppress live grounding
  if (!useGoogleSearch) {
    generationConfig.responseMimeType = "application/json";
  }

  const bodyObj = {
    contents: [{ role: "user", parts: [{ text: promptText }] }],
    generationConfig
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
  const attempts = [];
  if (payload.useSearch !== false) {
    attempts.push({ model: PRIMARY_MODEL, search: true, timeoutMs: 25000 });
    attempts.push({ model: "gemini-3.5-flash-lite", search: true, timeoutMs: 20000 });
  }
  attempts.push({ model: "gemini-3.5-flash-lite", search: false, timeoutMs: 18000 });
  attempts.push({ model: PRIMARY_MODEL, search: false, timeoutMs: 18000 });

  const errors = [];
  let sawQuota429 = false;
  for (let i = 0; i < attempts.length; i++) {
    const { model, search, timeoutMs } = attempts[i];
    try {
      const res = await callGemini(env.GEMINI_API_KEY, model, promptText, search, timeoutMs);
      if (!res.ok) {
        if (res.status === 429) sawQuota429 = true;
        const errText = await res.text();
        errors.push(`B${batchIdx + 1}:${model}(search=${search}) HTTP ${res.status}: ${errText.slice(0, 120)}`);
        await sleep(res.status === 429 ? 400 : 200);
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
      return { destinations: normalized.destinations, sources, errors, sawQuota429: false };
    } catch (err) {
      const isTimeout = err && err.name === "AbortError";
      errors.push(`B${batchIdx + 1}:${model}(search=${search}) ${isTimeout ? "timeout" : String(err).slice(0, 100)}`);
      await sleep(150);
    }
  }
  return { destinations: [], sources: [], errors, sawQuota429 };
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
    excludeCities: Array.isArray(body.excludeCities) ? body.excludeCities.slice(0, 40) : [],
    useSearch: body.useSearch !== false
  };

  const batchConfigs = getBatchConfigs(payload.region);
  const rooms = Math.max(1, Math.ceil(payload.travelers / 2));

  // Single-batch progressive streaming endpoint
  const hasBatchIdx = body.batchIdx !== undefined && body.batchIdx !== null && body.batchIdx !== "";
  if (hasBatchIdx) {
    const idx = Math.max(0, Math.min(batchConfigs.length - 1, Number(body.batchIdx) || 0));
    const single = await runBatchDiscovery(env, payload, batchConfigs[idx], idx);
    if (single.destinations.length === 0) {
      return new Response(
        JSON.stringify({
          error: single.sawQuota429
            ? "Gemini API quota exceeded (HTTP 429). Wait ~60s or enable Pay-As-You-Go in Google AI Studio."
            : `Batch ${idx + 1} search failed`,
          quotaExceeded: single.sawQuota429,
          details: single.errors.slice(0, 2).join(" | ")
        }),
        { status: single.sawQuota429 ? 429 : 502, headers }
      );
    }
    return new Response(
      JSON.stringify({
        meta: {
          lastUpdated: new Date().toISOString().slice(0, 10),
          source: single.sources.length > 0 ? "Live Gemini + Google Search" : "Live Gemini AI",
          budgetTier: getBudgetTier(payload.groundCap, payload.nights, rooms).name,
          startDate: payload.startDate,
          endDate: payload.endDate,
          nights: payload.nights,
          grounded: single.sources.length > 0,
          sources: single.sources.slice(0, 4),
          batchIdx: idx
        },
        destinations: single.destinations
      }),
      { status: 200, headers }
    );
  }

  // Fallback: run all 4 parallel regional batches at once if no batchIdx is provided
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
