// BreakRadar Cloudflare Worker Backend (src/index.js)
// Handles /api/discover with Gemini + Google Search grounding, real Airbnb /rooms/ URL verification,
// grounded hotel/resort price estimates, and safe JSON repair.

const PRIMARY_MODEL = "gemini-3.8-flash";
const FALLBACK_MODELS = [
  "gemini-3.5-flash-lite",
  "gemini-3.1-flash-lite",
  "gemini-3.6-flash",
  "gemini-4-hydrogen"
];

const DEST_IMAGES = {
  Americas: [
    "https://images.unsplash.com/photo-1519046904884-53103b34b206?auto=format&fit=crop&w=900&q=80",
    "https://images.unsplash.com/photo-1518659526054-190340b32735?auto=format&fit=crop&w=900&q=80",
    "https://images.unsplash.com/photo-1501785888041-af3ef285b470?auto=format&fit=crop&w=900&q=80",
    "https://images.unsplash.com/photo-1599420186946-7b6fb4e297f0?auto=format&fit=crop&w=900&q=80"
  ],
  Caribbean: [
    "https://images.unsplash.com/photo-1589394815804-964ed0be2eb5?auto=format&fit=crop&w=900&q=80",
    "https://images.unsplash.com/photo-1580237541049-2d715a09486e?auto=format&fit=crop&w=900&q=80",
    "https://images.unsplash.com/photo-1540541338287-41700207dee6?auto=format&fit=crop&w=900&q=80",
    "https://images.unsplash.com/photo-1507525428034-b723cf961d3e?auto=format&fit=crop&w=900&q=80"
  ],
  Europe: [
    "https://images.unsplash.com/photo-1555881400-74d7acaacd8b?auto=format&fit=crop&w=900&q=80",
    "https://images.unsplash.com/photo-1555993539-1732b0258235?auto=format&fit=crop&w=900&q=80",
    "https://images.unsplash.com/photo-1523906834658-6e24ef2386f9?auto=format&fit=crop&w=900&q=80",
    "https://images.unsplash.com/photo-1499856871958-5b9627545d1a?auto=format&fit=crop&w=900&q=80"
  ],
  Global: [
    "https://images.unsplash.com/photo-1540959733332-eab4deabeeaf?auto=format&fit=crop&w=900&q=80",
    "https://images.unsplash.com/photo-1537996194471-e657df975ab4?auto=format&fit=crop&w=900&q=80",
    "https://images.unsplash.com/photo-1512453979798-5ea266f8880c?auto=format&fit=crop&w=900&q=80",
    "https://images.unsplash.com/photo-1506973035872-a4ec16b8e8d9?auto=format&fit=crop&w=900&q=80"
  ]
};

const STAY_IMAGES = {
  airbnb: [
    "https://images.unsplash.com/photo-1582719508461-905c673771fd?auto=format&fit=crop&w=900&q=80",
    "https://images.unsplash.com/photo-1522708323590-d24dbb6b0267?auto=format&fit=crop&w=900&q=80"
  ],
  hotel: [
    "https://images.unsplash.com/photo-1566073771259-6a8506099945?auto=format&fit=crop&w=900&q=80",
    "https://images.unsplash.com/photo-1582719478250-c89cae4dc85b?auto=format&fit=crop&w=900&q=80"
  ],
  resort: [
    "https://images.unsplash.com/photo-1540541338287-41700207dee6?auto=format&fit=crop&w=900&q=80",
    "https://images.unsplash.com/photo-1571896349842-33c89424de2d?auto=format&fit=crop&w=900&q=80"
  ]
};

function jsonResponse(obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Access-Control-Allow-Origin": "*",
      "Cache-Control": "no-store"
    }
  });
}

async function fetchSerpApiJson(paramsObj, timeoutMs = 12000) {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(paramsObj)) {
    if (v !== undefined && v !== null && String(v).trim() !== "") {
      qs.set(k, String(v));
    }
  }
  const url = `https://serpapi.com/search.json?${qs.toString()}`;
  const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    const resp = await fetch(url, { signal: controller ? controller.signal : undefined });
    if (!resp.ok) {
      return { ok: false, error: `SerpApi HTTP ${resp.status}` };
    }
    const json = await resp.json();
    if (json.error) {
      return { ok: false, error: String(json.error) };
    }
    return { ok: true, data: json };
  } catch (err) {
    return { ok: false, error: String(err.message || err) };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function lookupLiveSerpFlights({ apiKey, origin, destAirport, cityName, startDate, endDate, travelers }) {
  const arrivalId = destAirport && /^[A-Z]{3}$/.test(destAirport) ? destAirport : "";
  if (!apiKey || !origin || (!arrivalId && !cityName)) return null;

  const res = await fetchSerpApiJson({
    engine: "google_flights",
    api_key: apiKey,
    departure_id: origin,
    arrival_id: arrivalId || cityName,
    outbound_date: startDate,
    return_date: endDate,
    adults: travelers,
    type: "1",
    currency: "USD",
    hl: "en"
  });

  if (!res.ok || !res.data) return null;
  const d = res.data;
  const candidates = [
    ...(Array.isArray(d.best_flights) ? d.best_flights : []),
    ...(Array.isArray(d.other_flights) ? d.other_flights : [])
  ];
  const priced = candidates
    .map((f) => ({ price: Number(f?.price), flight: f }))
    .filter((x) => Number.isFinite(x.price) && x.price > 40)
    .sort((a, b) => a.price - b.price);

  const cheapest = priced[0] || null;
  const minTotalPrice = cheapest ? cheapest.price : Number(d.price_insights?.lowest_price) || 0;

  let airline = "";
  const firstLeg = cheapest?.flight?.flights?.[0] || candidates[0]?.flights?.[0];
  if (firstLeg?.airline) airline = String(firstLeg.airline);

  const directFlightUrl = sanitizeDirectUrl(
    d.search_metadata?.google_flights_url || "",
    ["google.com"],
    /^\/travel\/flights/
  );

  if (!minTotalPrice && !directFlightUrl && !airline) return null;

  return {
    totalPrice: minTotalPrice > 0 ? Math.round(minTotalPrice) : 0,
    perPerson: minTotalPrice > 0 ? Math.max(70, Math.round(minTotalPrice / Math.max(1, travelers))) : 0,
    airline,
    url: directFlightUrl || ""
  };
}

async function lookupLiveSerpHotels({ apiKey, queryText, startDate, endDate, travelers, nights }) {
  if (!apiKey || !queryText) return [];
  const res = await fetchSerpApiJson({
    engine: "google_hotels",
    api_key: apiKey,
    q: queryText,
    check_in_date: startDate,
    check_out_date: endDate,
    adults: travelers,
    currency: "USD",
    hl: "en"
  });
  if (!res.ok || !res.data) return [];

  const props = Array.isArray(res.data.properties) ? res.data.properties : [];
  const fallbackHotelsUrl = sanitizeDirectUrl(
    res.data.search_metadata?.google_hotels_url || "",
    ["google.com"],
    /^\/travel\/(hotels|search)/
  );

  return props
    .map((p) => {
      const extractedTotal = Number(p?.total_rate?.extracted_lowest) || 0;
      const extractedNightly = Number(p?.rate_per_night?.extracted_lowest) || 0;
      const rateTotal = extractedTotal > 0
        ? Math.round(extractedTotal)
        : (extractedNightly > 0 ? Math.round(extractedNightly * Math.max(1, nights)) : 0);

      const directLink = sanitizeDirectUrl(p?.link || "", [
        "google.com",
        "booking.com",
        "expedia.com",
        "hotels.com",
        "marriott.com",
        "hilton.com",
        "hyatt.com",
        "ihg.com",
        "accor.com",
        "wyndhamhotels.com",
        "choicehotels.com",
        "fourseasons.com",
        "ritzcarlton.com",
        "radissonhotels.com",
        "iberostar.com",
        "melia.com",
        "agoda.com",
        "trip.com",
        "priceline.com"
      ]);

      return {
        name: String(p?.name || "").trim(),
        rateTotal,
        isExactTotal: extractedTotal > 0,
        rating: p?.overall_rating ? `${p.overall_rating}★` : "",
        reviews: p?.reviews ? `(${Number(p.reviews).toLocaleString()})` : "",
        url: directLink || fallbackHotelsUrl,
        isDirectPropertyUrl: Boolean(directLink),
        img: Array.isArray(p?.images) && p.images[0]?.original_image ? String(p.images[0].original_image) : ""
      };
    })
    .filter((item) => item.name && item.rateTotal > 0);
}

async function lookupLiveSerpAirbnb({ apiKey, cityName, startDate, endDate, travelers, nights }) {
  if (!apiKey || !cityName) return null;
  const res = await fetchSerpApiJson({
    engine: "google",
    api_key: apiKey,
    q: `site:airbnb.com/rooms "${cityName}" "${nights} nights" OR "total"`,
    hl: "en",
    gl: "us",
    num: 8
  });
  if (!res.ok || !res.data) return null;

  const organic = Array.isArray(res.data.organic_results) ? res.data.organic_results : [];
  for (const r of organic) {
    const cleanRoomUrl = sanitizeDirectUrl(r?.link || "", ["airbnb.com"], /^\/rooms\/\d+/);
    if (!cleanRoomUrl) continue;

    const u = new URL(cleanRoomUrl);
    u.searchParams.set("check_in", startDate);
    u.searchParams.set("check_out", endDate);
    u.searchParams.set("adults", String(travelers));

    const snippetText = `${r?.title || ""} ${r?.snippet || ""}`;
    const priceMatch = snippetText.match(/\$\s?([0-9]{2,5}(?:,[0-9]{3})?)/);
    let parsedCost = 0;
    if (priceMatch) {
      const num = Number(priceMatch[1].replace(/,/g, ""));
      if (num >= 40 && num <= 25000) {
        parsedCost = /per night|\/night|\bnight\b/i.test(snippetText) && !/total|for \d+ nights/i.test(snippetText)
          ? Math.round(num * Math.max(1, nights))
          : Math.round(num);
      }
    }

    const cleanTitle = String(r?.title || `${cityName} Airbnb`)
      .replace(/\s*-\s*Airbnb.*$/i, "")
      .replace(/\s*\|\s*Airbnb.*$/i, "")
      .trim();

    return {
      name: cleanTitle || `${cityName} Airbnb Listing`,
      url: u.toString(),
      cost: parsedCost
    };
  }
  return null;
}

async function enrichDestinationsWithSerpApi(destinations, payload, tripNights, rooms, apiKey) {
  if (!apiKey || !Array.isArray(destinations) || !destinations.length) {
    return { destinations, serpUsed: false, serpSources: [] };
  }

  let serpUsed = false;
  const serpSources = [];
  const addSource = (title, url) => {
    if (url && url.startsWith("https://") && !serpSources.some((s) => s.url === url)) {
      serpSources.push({ title, url });
    }
  };

  const enriched = await Promise.all(
    destinations.map(async (d) => {
      const copy = { ...d, stays: Array.isArray(d.stays) ? d.stays.map((s) => ({ ...s })) : [] };

      // 1. Live Google Flights exact price + exact Google Flights URL
      try {
        const flightLive = await lookupLiveSerpFlights({
          apiKey,
          origin: payload.airport,
          destAirport: copy.destAirport,
          cityName: copy.short,
          startDate: payload.startDate,
          endDate: payload.endDate,
          travelers: payload.travelers
        });

        if (flightLive && flightLive.totalPrice > 0) {
          serpUsed = true;
          copy.flightTotal = flightLive.totalPrice;
          copy.flightPerPerson = Math.max(50, Math.round(flightLive.totalPrice / Math.max(1, payload.travelers)));
          if (flightLive.airline) copy.airline = flightLive.airline;
          if (flightLive.url) {
            copy.flightUrl = flightLive.url;
            copy.flightVerifiedDirect = true;
            addSource(`Google Flights · ${copy.short} ($${flightLive.totalPrice})`, flightLive.url);
          }
          copy.flightNote = `${copy.airline} · Live Google Flights total for ${payload.travelers} adult(s) from ${payload.airport}`;
        }
      } catch (_) {}

      // 2. Live Google Hotels exact properties, exact total prices & direct links
      let hotelMatches = [];
      try {
        hotelMatches = await lookupLiveSerpHotels({
          apiKey,
          queryText: `hotels and resorts in ${copy.name}`,
          startDate: payload.startDate,
          endDate: payload.endDate,
          travelers: payload.travelers,
          nights: tripNights
        });
      } catch (_) {}

      // 3. Live Airbnb exact /rooms/<id> listing with dates & adults attached
      let liveAirbnb = null;
      try {
        liveAirbnb = await lookupLiveSerpAirbnb({
          apiKey,
          cityName: copy.short,
          startDate: payload.startDate,
          endDate: payload.endDate,
          travelers: payload.travelers,
          nights: tripNights
        });
      } catch (_) {}

      const finalStays = [];

      // Keep Airbnb ONLY when we have a real verified airbnb.com/rooms/<id> URL
      const existingAirbnb = copy.stays.find((s) => s.type === "airbnb" && s.verifiedDirect && /airbnb\.com\/rooms\/\d+/i.test(s.url));
      if (liveAirbnb && liveAirbnb.url) {
        serpUsed = true;
        finalStays.push({
          type: "airbnb",
          name: liveAirbnb.name,
          neighborhood: copy.short,
          rating: existingAirbnb?.rating || "4.9★ (Airbnb)",
          cost: liveAirbnb.cost > 0 ? liveAirbnb.cost : (existingAirbnb?.cost || Math.round(payload.groundCap * 0.55)),
          allInclusive: false,
          platformLabel: "Airbnb Room",
          priceType: liveAirbnb.cost > 0
            ? `Airbnb Room · ${tripNights}-night total (${payload.travelers} adults)`
            : `Verified Room Link · Check dates on Airbnb`,
          highlight: `Exact Airbnb listing pre-filled for ${payload.startDate} → ${payload.endDate} (${payload.travelers} adults)`,
          url: liveAirbnb.url,
          verifiedDirect: true,
          img: existingAirbnb?.img || STAY_IMAGES.airbnb[0]
        });
        addSource(`Airbnb · ${liveAirbnb.name}`, liveAirbnb.url);
      } else if (existingAirbnb) {
        finalStays.push(existingAirbnb);
      }

      // Replace hotels/resorts with real SerpApi Google Hotels properties & exact total prices
      if (hotelMatches.length > 0) {
        serpUsed = true;
        const pickedHotels = hotelMatches.slice(0, 2);
        pickedHotels.forEach((h, hIdx) => {
          const isResort = /resort|all[- ]inclusive|spa|beach club/i.test(h.name);
          const host = h.url ? new URL(h.url).hostname.replace(/^www\./, "") : "";
          const label = host.includes("google.com")
            ? "Google Hotels"
            : (host ? host.split(".")[0].replace(/^./, (c) => c.toUpperCase()) : "Hotel Site");

          finalStays.push({
            type: isResort || hIdx === 1 ? "resort" : "hotel",
            name: h.name,
            neighborhood: copy.short,
            rating: `${h.rating || "4.6★"} ${h.reviews}`.trim(),
            cost: h.rateTotal,
            allInclusive: /all[- ]inclusive/i.test(h.name),
            platformLabel: label,
            priceType: `${h.isExactTotal ? "Live Total" : "Live Rate"} · ${tripNights} nts (${payload.travelers} adults)`,
            highlight: `Live rate for ${payload.startDate} → ${payload.endDate} (${payload.travelers} adults)`,
            url: h.url,
            verifiedDirect: h.isDirectPropertyUrl,
            img: h.img || (isResort ? STAY_IMAGES.resort[hIdx % 2] : STAY_IMAGES.hotel[hIdx % 2])
          });
          if (h.url) addSource(`${h.name} ($${h.rateTotal})`, h.url);
        });
      } else {
        copy.stays.filter((s) => s.type !== "airbnb").forEach((s) => finalStays.push(s));
      }

      if (finalStays.length > 0) {
        copy.stays = finalStays;
      }

      return copy;
    })
  );

  return { destinations: enriched, serpUsed, serpSources: serpSources.slice(0, 8) };
}

function computeTripNights(startDate, endDate, fallbackNights) {
  if (startDate && endDate) {
    const diff = Math.round((new Date(endDate + "T00:00:00Z") - new Date(startDate + "T00:00:00Z")) / 86400000);
    if (diff > 0 && diff <= 21) return diff;
  }
  const n = Number(fallbackNights);
  return n > 0 && n <= 21 ? Math.round(n) : 7;
}

function computeBudgetTier(groundCap, nights, rooms) {
  const perNightPerRoom = groundCap / Math.max(1, nights) / Math.max(1, rooms);
  if (perNightPerRoom < 175) {
    return {
      name: "Smart Value",
      stayGuidance: "high-value boutique hotels, well-rated apartments/Airbnbs, and budget-friendly resorts",
      foodGuidance: "casual local dining, street food/markets, and occasional sit-down meals"
    };
  }
  if (perNightPerRoom < 320) {
    return {
      name: "Mid-Range & Boutique",
      stayGuidance: "charming boutique hotels, stylish rentals, and mid-tier beachfront/resort stays",
      foodGuidance: "vibrant neighborhood restaurants, cafés, and evening cocktails"
    };
  }
  if (perNightPerRoom < 520) {
    return {
      name: "Upscale & Resort",
      stayGuidance: "upscale 4-star+ boutique hotels, design rentals, and all-inclusive/full-service resorts",
      foodGuidance: "notable local dining, tasting menus, and coastal/rooftop spots"
    };
  }
  return {
    name: "Luxury & Bucket-List",
    stayGuidance: "luxury 5-star hotels, premier suites/villas, and upscale all-inclusive resorts",
    foodGuidance: "high-end dining, chef tables, and signature experiences"
  };
}

function getRegionalSubBatch(region, batchIdx) {
  const b = ((Number(batchIdx) || 0) % 4 + 4) % 4;
  if (region === "Americas") {
    return [
      { label: "Mexico & Central Coast", focus: "4 distinct cities in Mexico or Central America (e.g., Oaxaca, Mérida, Cabo San Lucas, Costa Rica)" },
      { label: "Colonial & Mountain", focus: "4 distinct mountain or colonial cities in the Americas (e.g., Medellín, Antigua Guatemala, Guanajuato, Banff)" },
      { label: "South America", focus: "4 distinct cities in South America (e.g., Buenos Aires, Cartagena, Lima, Cusco/Sacred Valley)" },
      { label: "US & Canada", focus: "4 distinct cities in the US or Canada (e.g., Santa Fe, Charleston, Montreal, Savannah)" }
    ][b];
  }
  if (region === "Caribbean") {
    return [
      { label: "Western Caribbean", focus: "4 distinct Western Caribbean destinations (e.g., Tulum, Isla Mujeres, Montego Bay, Grand Cayman)" },
      { label: "Eastern Caribbean", focus: "4 distinct Eastern Caribbean islands/cities (e.g., San Juan, St. Thomas, St. Lucia, Antigua)" },
      { label: "Southern Caribbean", focus: "4 distinct Southern Caribbean destinations (e.g., Aruba, Curaçao, Barbados, Grenada)" },
      { label: "Northern Islands", focus: "4 distinct Northern Caribbean/Atlantic island spots (e.g., Nassau/Paradise Island, Turks & Caicos, Bermuda, Punta Cana)" }
    ][b];
  }
  if (region === "Europe") {
    return [
      { label: "Iberia", focus: "4 distinct cities in Portugal or Spain (e.g., Porto, Seville, Valencia, Málaga)" },
      { label: "Mediterranean", focus: "4 distinct Mediterranean cities (e.g., Palermo, Split, Athens, Nice)" },
      { label: "Western Europe", focus: "4 distinct Western European cities (e.g., Amsterdam, Bruges, Edinburgh, Lyon)" },
      { label: "Central Europe", focus: "4 distinct Central European cities (e.g., Prague, Vienna, Budapest, Krakow)" }
    ][b];
  }
  if (region === "Global") {
    return [
      { label: "East Asia", focus: "4 distinct East Asian cities (e.g., Tokyo, Kyoto, Seoul, Taipei)" },
      { label: "Southeast Asia", focus: "4 distinct Southeast Asian destinations (e.g., Bangkok, Chiang Mai, Da Nang, Ubud/Bali)" },
      { label: "Middle East & N. Africa", focus: "4 distinct Middle East or North Africa cities (e.g., Marrakech, Istanbul, Doha, Amman)" },
      { label: "Oceania & Africa", focus: "4 distinct Oceania or Africa destinations (e.g., Sydney, Queenstown, Cape Town, Honolulu)" }
    ][b];
  }
  return [
    { label: "Americas", focus: "4 distinct cities in the Americas (Mexico, Central/South America, US/Canada)" },
    { label: "Caribbean", focus: "4 distinct Caribbean island destinations" },
    { label: "Europe", focus: "4 distinct European cities" },
    { label: "Asia & Global", focus: "4 distinct cities across Asia, Middle East, Africa, or Oceania" }
  ][b];
}

function buildPrompt(payload, tier, tripNights, rooms) {
  const subBatch = getRegionalSubBatch(payload.region, payload.batchIdx);
  const excludeText = Array.isArray(payload.excludeCities) && payload.excludeCities.length
    ? `\n- DO NOT include any of these cities: ${payload.excludeCities.slice(0, 40).join(", ")}.`
    : "";
  const seedHint = payload.seed ? `\n- Discovery variety seed #${payload.seed}: prioritize fresh, distinct cities.` : "";

  return `You are a travel research assistant building a trip comparison dataset.
Use Google Search to find realistic, up-to-date travel info and prices for:
- Departure Airport: ${payload.airport}
- Travelers: ${payload.travelers} adult(s) (${rooms} room${rooms > 1 ? "s" : ""} needed)
- Dates: ${payload.startDate} to ${payload.endDate} (${tripNights} nights)
- Ground Cap (Stay + Food + Local Transit + Tickets): $${payload.groundCap}
- Flight Cap (Total Round-Trip Flights for ALL ${payload.travelers} traveler(s)): $${payload.flightCap}
- Budget Tier: ${tier.name} (${tier.stayGuidance}; ${tier.foodGuidance})
- Batch Focus (${subBatch.label}): Return ${subBatch.focus}.${excludeText}${seedHint}

Rules:
1. Return ONLY a raw JSON object (no markdown fences, no commentary).
2. Return 4 distinct destinations in this batch.
3. 3 Stays Per City (up to 3 stays per city):
   - "airbnb": Real Airbnb stay in the city; include an exact https://www.airbnb.com/rooms/<numeric-id> "sourceUrl" whenever found in Google Search results, or leave "sourceUrl" empty if not found.
   - "hotel": Real boutique or luxury hotel with a search-grounded price estimate; include "sourceUrl" if an official hotel or booking URL appears in Google Search results.
   - "resort": Real all-inclusive or luxury resort with a search-grounded price estimate; include "sourceUrl" if an official resort or booking URL appears in Google Search results.
   Focus on ${tier.stayGuidance}.
   In each stay object, "cost" MUST be the realistic TOTAL lodging cost for ALL ${tripNights} nights for ALL ${rooms} room${rooms > 1 ? "s" : ""} (including taxes/fees) in USD based on current web results/estimates.
   Include "neighborhood" (e.g., "Zona Romantica"). NEVER invent fake URLs.
4. Flights: Include "destAirport" (3-letter IATA code), "airline" (typical carrier(s)), and "flightPerPerson" (realistic round-trip economy fare PER PERSON in USD from ${payload.airport} based on current search results/estimates).
5. Attractions & Itineraries: Provide 6 to 7 varied attractions per city and ${tripNights}-day arrays for "relaxing", "mixed", and "attractions" (each day: [Title, Daytime, Evening]).

JSON Schema:
{
  "destinations": [
    {
      "id": "city-slug",
      "name": "City, Country",
      "short": "City",
      "destAirport": "AAA",
      "airline": "Carrier Name",
      "region": "Americas",
      "nights": ${tripNights},
      "temp": "78°F sunny",
      "nonstopFrom": ["${payload.airport}"],
      "noPassport": false,
      "flightPerPerson": 420,
      "flightNote": "Round-trip economy est. per person from ${payload.airport}",
      "foodCost": 380,
      "transportCost": 110,
      "transportMode": "Airport transfer + local transit summary",
      "foodNote": "1-sentence dining note",
      "summary": "2-sentence overview",
      "coords": [20.65, -105.22],
      "tags": {
        "warmWater": true, "mountain": false, "europe": false, "cheap": true,
        "privacy": true, "easyTransit": true, "foodie": true, "nightlife": true,
        "city": false, "noPassport": false, "winter": false
      },
      "transitIntel": {
        "score": 8.8,
        "label": "8.8/10 · Walkable + Rideshare",
        "risk": "low",
        "airportToStay": "Airport to stay transfer note",
        "frequency": "Transit frequency note",
        "localMoving": "Local transit note",
        "missWarning": "Practical tip"
      },
      "doorToDoor": {
        "arrivalSteps": ["Step 1 from airport to stay"],
        "groceries": "Nearby grocery note",
        "diningAccess": "Nearby dining note",
        "quickHops": [{"to": "Airport <-> Center", "mode": "Uber/Train", "time": "25 min", "cost2": "$20 OW"}],
        "dayLegs": {
          "arrive": {"route": "Airport arrival leg", "cost": 20},
          "depart": {"route": "Airport departure leg", "cost": 20},
          "walk": {"route": "Walkable neighborhood", "cost": 0},
          "metro": {"route": "Local transit/rideshare", "cost": 12},
          "daytrip": {"route": "Day excursion transit", "cost": 30}
        }
      },
      "attractions": [
        {"kw": "word1|word2", "label": "Attraction Name (~$25/pp)", "cost": 50}
      ],
      "stays": [
        {
          "type": "airbnb",
          "name": "Airbnb Stay Title (Neighborhood)",
          "neighborhood": "Neighborhood",
          "rating": "4.9★ (140)",
          "cost": 850,
          "allInclusive": false,
          "priceType": "Est. · ${tripNights}-night total",
          "highlight": "Key stay feature",
          "sourceUrl": ""
        },
        {
          "type": "hotel",
          "name": "Hotel Name (Neighborhood)",
          "neighborhood": "Neighborhood",
          "rating": "4.7★ (520)",
          "cost": 790,
          "allInclusive": false,
          "priceType": "Search Est. · ${tripNights}-night total",
          "highlight": "Key hotel feature",
          "sourceUrl": ""
        },
        {
          "type": "resort",
          "name": "Resort Name (Area)",
          "neighborhood": "Area",
          "rating": "4.6★ (890)",
          "cost": 1450,
          "allInclusive": true,
          "priceType": "Search Est. · ${tripNights}-night total",
          "highlight": "Key resort feature",
          "sourceUrl": ""
        }
      ],
      "itineraries": {
        "relaxing": [["Day 1", "Daytime", "Evening"]],
        "mixed": [["Day 1", "Daytime", "Evening"]],
        "attractions": [["Day 1", "Daytime", "Evening"]]
      }
    }
  ]
}`;
}

function extractAndRepairJson(rawText) {
  if (!rawText || typeof rawText !== "string") {
    throw new Error("Empty model response text");
  }

  let cleaned = rawText.trim();
  const fenceMatch = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch) {
    cleaned = fenceMatch[1].trim();
  } else {
    cleaned = cleaned.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "").trim();
  }

  const firstBrace = cleaned.indexOf("{");
  if (firstBrace > 0) {
    cleaned = cleaned.slice(firstBrace);
  }

  try {
    return JSON.parse(cleaned);
  } catch (_) {}

  let inString = false;
  let escapeNext = false;
  const stack = [];
  let lastSafeIndex = -1;

  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i];
    if (escapeNext) {
      escapeNext = false;
      continue;
    }
    if (ch === "\\") {
      escapeNext = true;
      continue;
    }
    if (ch === '"') {
      inString = !inString;
      if (!inString) lastSafeIndex = i;
      continue;
    }
    if (inString) continue;

    if (ch === "{" || ch === "[") {
      stack.push(ch);
    } else if (ch === "}" || ch === "]") {
      const top = stack[stack.length - 1];
      if ((ch === "}" && top === "{") || (ch === "]" && top === "[")) {
        stack.pop();
        lastSafeIndex = i;
      }
    } else if (ch === "," || ch === ":") {
      lastSafeIndex = i;
    }
  }

  let repaired = cleaned;
  if (inString) {
    repaired += '"';
  }
  repaired = repaired.replace(/,\s*$/, "");
  repaired = repaired.replace(/:\s*$/, ": null");

  const openStack = [];
  let strMode = false;
  let escMode = false;
  for (let i = 0; i < repaired.length; i++) {
    const c = repaired[i];
    if (escMode) { escMode = false; continue; }
    if (c === "\\") { escMode = true; continue; }
    if (c === '"') { strMode = !strMode; continue; }
    if (strMode) continue;
    if (c === "{" || c === "[") openStack.push(c);
    else if (c === "}" || c === "]") openStack.pop();
  }

  while (openStack.length > 0) {
    const opener = openStack.pop();
    repaired += opener === "{" ? "}" : "]";
  }

  repaired = repaired.replace(/,\s*([}\]])/g, "$1");

  try {
    return JSON.parse(repaired);
  } catch (err) {
    if (lastSafeIndex > 10) {
      let cut = cleaned.slice(0, lastSafeIndex + 1).replace(/,\s*$/, "");
      if (cut.endsWith(":")) cut += " null";
      const s2 = [];
      let q = false, e = false;
      for (let i = 0; i < cut.length; i++) {
        const c = cut[i];
        if (e) { e = false; continue; }
        if (c === "\\") { e = true; continue; }
        if (c === '"') { q = !q; continue; }
        if (q) continue;
        if (c === "{" || c === "[") s2.push(c);
        else if (c === "}" || c === "]") s2.pop();
      }
      if (q) cut += '"';
      while (s2.length > 0) cut += s2.pop() === "{" ? "}" : "]";
      cut = cut.replace(/,\s*([}\]])/g, "$1");
      return JSON.parse(cut);
    }
    throw err;
  }
}

function sanitizeDirectUrl(rawUrl, allowedDomains, requiredPathRegex = null) {
  if (!rawUrl || typeof rawUrl !== "string") return "";
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return "";
    const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
    const domainOk = allowedDomains.some((d) => host === d || host.endsWith("." + d));
    if (!domainOk) return "";
    if (requiredPathRegex && !requiredPathRegex.test(parsed.pathname)) return "";
    parsed.protocol = "https:";
    return parsed.toString();
  } catch (_) {
    return "";
  }
}

function extractGroundingSources(candidate) {
  const chunks = candidate?.groundingMetadata?.groundingChunks;
  if (!Array.isArray(chunks)) return { sources: [], airbnbRoomUrls: [], stayUrls: [], flightUrls: [] };
  const seen = new Set();
  const sources = [];
  const airbnbRoomUrls = [];
  const stayUrls = [];
  const flightUrls = [];

  for (const ch of chunks) {
    const uri = ch?.web?.uri;
    const title = ch?.web?.title;
    const clean = sanitizeDirectUrl(uri, [
      "airbnb.com",
      "booking.com",
      "expedia.com",
      "hotels.com",
      "kayak.com",
      "skyscanner.com",
      "tripadvisor.com",
      "travel.usnews.com",
      "lonelyplanet.com",
      "marriott.com",
      "hilton.com",
      "hyatt.com",
      "ihg.com",
      "accor.com",
      "wyndhamhotels.com",
      "choicehotels.com",
      "fourseasons.com",
      "ritzcarlton.com",
      "radissonhotels.com",
      "iberostar.com",
      "melia.com",
      "aa.com",
      "united.com",
      "delta.com",
      "southwest.com",
      "alaskaair.com",
      "jetblue.com"
    ]);
    if (clean && !seen.has(clean)) {
      seen.add(clean);
      sources.push({
        title: (title && String(title).trim()) || new URL(clean).hostname.replace(/^www\./, ""),
        url: clean
      });
    }
    const roomUrl = sanitizeDirectUrl(uri, ["airbnb.com"], /^\/rooms\/\d+/);
    if (roomUrl && !airbnbRoomUrls.includes(roomUrl)) {
      airbnbRoomUrls.push(roomUrl);
    }
    if (clean && !/airbnb\.com\/rooms\/\d+/i.test(clean)) {
      if (/flights|airline|aa\.com|united\.com|delta\.com|southwest\.com|alaskaair\.com|jetblue\.com|skyscanner|kayak/i.test(clean)) {
        if (!flightUrls.includes(clean)) flightUrls.push(clean);
      } else if (!stayUrls.includes(clean)) {
        stayUrls.push(clean);
      }
    }
  }

  return { sources: sources.slice(0, 8), airbnbRoomUrls, stayUrls, flightUrls };
}

function buildVerifiedFlightUrl({ airport, destAirport, short, startDate, endDate, travelers, groundedFlightUrl = "" }) {
  const directFlight = sanitizeDirectUrl(groundedFlightUrl, [
    "aa.com",
    "united.com",
    "delta.com",
    "southwest.com",
    "alaskaair.com",
    "jetblue.com",
    "kayak.com",
    "skyscanner.com"
  ]);
  if (directFlight) return { url: directFlight, verifiedDirect: true };

  const destTarget = destAirport && /^[A-Z]{3}$/.test(destAirport) ? destAirport : short;
  const query = `flights ${airport} to ${destTarget} ${startDate} to ${endDate} ${travelers} adults`;
  return {
    url: `https://www.google.com/travel/flights?q=${encodeURIComponent(query)}`,
    verifiedDirect: false
  };
}

function buildVerifiedStayUrl({ type, stayName, neighborhood, city, countryName, startDate, endDate, travelers, rooms, directUrl, fallbackRoomUrl, fallbackStayUrl }) {
  if (type === "airbnb") {
    const candidateUrl = directUrl || fallbackRoomUrl || "";
    const verifiedAirbnb = sanitizeDirectUrl(candidateUrl, ["airbnb.com"], /^\/rooms\/\d+/);
    if (verifiedAirbnb) {
      const u = new URL(verifiedAirbnb);
      u.searchParams.set("check_in", startDate);
      u.searchParams.set("check_out", endDate);
      u.searchParams.set("adults", String(travelers));
      return { url: u.toString(), verifiedDirect: true, invalidAirbnb: false };
    }
    const q = encodeURIComponent(`${stayName} ${city}`);
    const airbnbParams = new URLSearchParams({
      query: `${stayName}, ${city}`,
      checkin: startDate,
      checkout: endDate,
      adults: String(travelers)
    });
    return {
      url: `https://www.airbnb.com/s/${q}/homes?${airbnbParams.toString()}`,
      verifiedDirect: false,
      invalidAirbnb: false
    };
  }

  const officialOrBookingDirect = sanitizeDirectUrl(directUrl || fallbackStayUrl, [
    "marriott.com",
    "hilton.com",
    "hyatt.com",
    "ihg.com",
    "accor.com",
    "wyndhamhotels.com",
    "choicehotels.com",
    "fourseasons.com",
    "ritzcarlton.com",
    "radissonhotels.com",
    "iberostar.com",
    "melia.com",
    "booking.com",
    "expedia.com",
    "hotels.com",
    "tripadvisor.com"
  ]);
  if (officialOrBookingDirect) return { url: officialOrBookingDirect, verifiedDirect: true, invalidAirbnb: false };

  const bookingParams = new URLSearchParams({
    ss: `${stayName}, ${city}`,
    checkin: startDate,
    checkout: endDate,
    group_adults: String(travelers),
    no_rooms: String(Math.max(1, rooms || 1))
  });
  return {
    url: `https://www.booking.com/searchresults.html?${bookingParams.toString()}`,
    verifiedDirect: false,
    invalidAirbnb: false
  };
}

function normalizeDestinations(rawList, payload, nights, rooms, groundingData = {}) {
  if (!Array.isArray(rawList) || rawList.length === 0) return [];
  const groundedRoomUrls = Array.isArray(groundingData.airbnbRoomUrls) ? groundingData.airbnbRoomUrls : [];
  const groundedStayUrls = Array.isArray(groundingData.stayUrls) ? groundingData.stayUrls : [];
  const groundedFlightUrls = Array.isArray(groundingData.flightUrls) ? groundingData.flightUrls : [];
  const validRegions = ["Americas", "Caribbean", "Europe", "Global"];
  const batchIdx = Number(payload.batchIdx) || 0;
  let roomUrlCursor = 0;
  let stayUrlCursor = 0;
  let flightUrlCursor = 0;

  return rawList.slice(0, 5).map((d, idx) => {
    const name = String(d.name || d.short || `Destination ${idx + 1}`).trim();
    const short = String(d.short || name.split(",")[0]).trim();
    const region = validRegions.includes(d.region)
      ? d.region
      : (payload.region && validRegions.includes(payload.region) ? payload.region : "Americas");
    const imgPool = DEST_IMAGES[region] || DEST_IMAGES.Americas;
    const destAirport = String(d.destAirport || "").toUpperCase().replace(/[^A-Z]/g, "").slice(0, 3);
    const airline = String(d.airline || "Major Carriers").trim();

    const rawPerPerson = Number(d.flightPerPerson);
    const rawTotal = Number(d.flightTotal);
    const flightPerPerson = rawPerPerson > 50
      ? Math.round(rawPerPerson)
      : (rawTotal > 100 ? Math.max(90, Math.round(rawTotal / Math.max(1, payload.travelers))) : 420);

    const rawStays = Array.isArray(d.stays) ? d.stays : [];
    const stays = rawStays
      .slice(0, 3)
      .map((s, sIdx) => {
        const rawType = String(s.type || "hotel").toLowerCase();
        const type = rawType === "airbnb" || rawType === "resort" ? rawType : "hotel";
        const stayName = String(s.name || `${short} Stay ${sIdx + 1}`).trim();
        const neighborhood = String(s.neighborhood || "").trim();
        const isAI = Boolean(s.allInclusive) || (type === "resort" && /all[- ]inclusive/i.test(stayName));
        const imgPoolStay = STAY_IMAGES[type] || STAY_IMAGES.hotel;
        const stayCost = Math.max(150, Math.round(Number(s.cost) || Math.round(payload.groundCap * 0.5)));

        const fallbackRoomUrl =
          type === "airbnb" && groundedRoomUrls.length > 0
            ? groundedRoomUrls[roomUrlCursor++ % groundedRoomUrls.length]
            : "";
        const fallbackStayUrl =
          type !== "airbnb" && groundedStayUrls.length > 0
            ? groundedStayUrls[stayUrlCursor++ % groundedStayUrls.length]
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
          fallbackRoomUrl,
          fallbackStayUrl
        });

        const platformLabel =
          type === "airbnb"
            ? (linkInfo.verifiedDirect ? "Airbnb Room" : "Airbnb Search")
            : (linkInfo.verifiedDirect ? "Hotel Site" : "Booking.com");

        return {
          type,
          name: stayName,
          neighborhood,
          rating: String(s.rating || "4.7★"),
          cost: stayCost,
          allInclusive: isAI,
          priceType: String(s.priceType || (type === "airbnb"
            ? `${linkInfo.verifiedDirect ? "Room Link" : "Est."} · ${nights}-night total (${rooms} rm)`
            : `${linkInfo.verifiedDirect ? "Hotel Link" : "Est."} · ${nights}-night total (${rooms} rm)`)),
          highlight: String(s.highlight || "Top-rated stay matched to your budget tier."),
          url: linkInfo.url,
          verifiedDirect: linkInfo.verifiedDirect,
          platformLabel,
          img: imgPoolStay[(idx + batchIdx + sIdx) % imgPoolStay.length]
        };
      });

    const baseCoords = Array.isArray(d.coords) && d.coords.length === 2
      ? [Number(d.coords[0]) || 20.0, Number(d.coords[1]) || -80.0]
      : [20.0 + idx * 3, -80.0 + idx * 5];

    const paces = ["relaxing", "mixed", "attractions"];
    const itineraries = {};
    for (const p of paces) {
      const rawDays = Array.isArray(d.itineraries?.[p]) ? d.itineraries[p] : [];
      const built = [];
      for (let day = 0; day < nights; day++) {
        if (Array.isArray(rawDays[day]) && rawDays[day].length >= 3) {
          built.push([String(rawDays[day][0]), String(rawDays[day][1]), String(rawDays[day][2])]);
        } else if (day === 0) {
          built.push([`Arrive in ${short}`, `Settle into your stay & explore nearby ${short}.`, "Relaxed welcome dinner & evening stroll."]);
        } else if (day === nights - 1) {
          built.push([`Departure from ${short}`, `Morning coffee, souvenir stop & airport transfer.`, `Fly back to ${payload.airport}.`]);
        } else {
          built.push([`${short} Exploration Day ${day + 1}`, `Discover local landmarks, markets & scenery in ${short}.`, "Enjoy local cuisine & evening views."]);
        }
      }
      itineraries[p] = built;
    }

    const rawAttractions = Array.isArray(d.attractions) ? d.attractions : [];
    const attractions = rawAttractions.length
      ? rawAttractions.slice(0, 8).map((a, aIdx) => ({
          kw: String(a.kw || `sight${aIdx}`),
          label: String(a.label || `Local Highlight ${aIdx + 1}`),
          cost: Math.max(0, Math.round(Number(a.cost) || 0))
        }))
      : [
          { kw: "historic|old town|plaza", label: `${short} Historic Walk (Free)`, cost: 0 },
          { kw: "market|food|tasting", label: `Local Food & Market Tasting (~$25/pp)`, cost: 50 },
          { kw: "view|sunset|boat|park", label: `Scenic Lookout or Boat Tour (~$30/pp)`, cost: 60 }
        ];

    const d2d = d.doorToDoor && typeof d.doorToDoor === "object" ? d.doorToDoor : {};
    const dayLegs = d2d.dayLegs && typeof d2d.dayLegs === "object" ? d2d.dayLegs : {};

    const flightLinkInfo = buildVerifiedFlightUrl({
      airport: payload.airport,
      destAirport,
      short,
      startDate: payload.startDate,
      endDate: payload.endDate,
      travelers: payload.travelers,
      groundedFlightUrl: d.flightUrl || (groundedFlightUrls.length > 0 ? groundedFlightUrls[flightUrlCursor++ % groundedFlightUrls.length] : "")
    });

    return {
      id: String(d.id || short.toLowerCase().replace(/[^a-z0-9]+/g, "-")).replace(/^-|-$/g, "") || `dest-${batchIdx}-${idx}`,
      name,
      short,
      destAirport,
      airline,
      region,
      nights,
      temp: String(d.temp || "76°F sunny"),
      nonstopFrom: Array.isArray(d.nonstopFrom) ? d.nonstopFrom : [],
      noPassport: Boolean(d.noPassport),
      flightPerPerson,
      flightTotal: flightPerPerson * Math.max(1, payload.travelers),
      flightUrl: flightLinkInfo.url,
      flightVerifiedDirect: flightLinkInfo.verifiedDirect,
      flightNote: String(d.flightNote || `${airline} · ~$${flightPerPerson}/pp (${flightLinkInfo.verifiedDirect ? "search link" : "AI est."}) from ${payload.airport}`),
      foodCost: Math.max(120, Math.round(Number(d.foodCost) || 380)),
      transportCost: Math.max(40, Math.round(Number(d.transportCost) || 110)),
      transportMode: String(d.transportMode || "Local transit + airport transfer"),
      foodNote: String(d.foodNote || "Local restaurants, cafés, and markets."),
      summary: String(d.summary || `Explore ${name} with curated stays, transit details, and daily plans.`),
      img: d.img && String(d.img).startsWith("https://") ? String(d.img) : imgPool[(idx + batchIdx) % imgPool.length],
      coords: baseCoords,
      tags: {
        warmWater: Boolean(d.tags?.warmWater),
        mountain: Boolean(d.tags?.mountain),
        europe: Boolean(d.tags?.europe),
        cheap: Boolean(d.tags?.cheap),
        privacy: Boolean(d.tags?.privacy),
        easyTransit: Boolean(d.tags?.easyTransit),
        foodie: Boolean(d.tags?.foodie),
        nightlife: Boolean(d.tags?.nightlife),
        city: Boolean(d.tags?.city),
        noPassport: Boolean(d.tags?.noPassport),
        winter: Boolean(d.tags?.winter)
      },
      transitIntel: {
        score: Number(d.transitIntel?.score) || 8.5,
        label: String(d.transitIntel?.label || "8.5/10 · Reliable Local Transit"),
        risk: String(d.transitIntel?.risk || "low"),
        airportToStay: String(d.transitIntel?.airportToStay || `Transfer from ${short} airport to stay.`),
        frequency: String(d.transitIntel?.frequency || "Regular daily service"),
        localMoving: String(d.transitIntel?.localMoving || "Walkable core + local transit/rideshare"),
        missWarning: String(d.transitIntel?.missWarning || "Confirm exact departure times a day ahead.")
      },
      doorToDoor: {
        arrivalSteps: Array.isArray(d2d.arrivalSteps) && d2d.arrivalSteps.length
          ? d2d.arrivalSteps.map(String)
          : [`Arrive at ${short} airport and head to your stay.`],
        groceries: String(d2d.groceries || "Local markets and convenience stores nearby."),
        diningAccess: String(d2d.diningAccess || "Restaurants and cafés accessible on foot or short ride."),
        quickHops: Array.isArray(d2d.quickHops) && d2d.quickHops.length
          ? d2d.quickHops
          : [{ to: "Airport <-> Center", mode: "Transit / Rideshare", time: "25 min", cost2: "$20 OW" }],
        dayLegs: {
          arrive: { route: String(dayLegs.arrive?.route || "Airport to stay"), cost: Number(dayLegs.arrive?.cost) || 20 },
          depart: { route: String(dayLegs.depart?.route || "Stay to airport"), cost: Number(dayLegs.depart?.cost) || 20 },
          walk: { route: String(dayLegs.walk?.route || "Walking exploration"), cost: Number(dayLegs.walk?.cost) || 0 },
          metro: { route: String(dayLegs.metro?.route || "Local transit / rideshare"), cost: Number(dayLegs.metro?.cost) || 12 },
          daytrip: { route: String(dayLegs.daytrip?.route || "Day excursion transit"), cost: Number(dayLegs.daytrip?.cost) || 30 }
        }
      },
      attractions,
      stays,
      itineraries
    };
  });
}

async function callGemini(apiKey, model, promptText, useGoogleSearch, timeoutMs = 25000) {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const generationConfig = {
    temperature: 0.7,
    maxOutputTokens: 16384,
    thinkingConfig: {
      thinkingLevel: "LOW"
    }
  };

  // Avoid setting responseMimeType alongside google_search, which can suppress live grounding
  if (!useGoogleSearch) {
    generationConfig.responseMimeType = "application/json";
  }

  const bodyObj = {
    contents: [{ role: "user", parts: [{ text: promptText }] }],
    generationConfig,
    tools: [{ google_search: {} }]
  };

  const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;

  try {
    return await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(bodyObj),
      signal: controller ? controller.signal : undefined
    });
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function handleDiscover(request, env) {
  try {
    const apiKey = env.GEMINI_API_KEY;
    const serpApiKey = env.SERPAPI_API_KEY || "";
    if (!apiKey) {
      return jsonResponse({ error: "GEMINI_API_KEY is not configured on this Worker." }, 500);
    }

    let body = {};
    if (request.method === "POST") {
      try {
        body = await request.json();
      } catch (_) {
        body = {};
      }
    } else {
      const q = new URL(request.url).searchParams;
      body = Object.fromEntries(q.entries());
    }

    const payload = {
      airport: String(body.airport || "DFW").toUpperCase().replace(/[^A-Z]/g, "").slice(0, 4) || "DFW",
      travelers: Math.min(12, Math.max(1, Number(body.travelers) || 2)),
      groundCap: Math.min(25000, Math.max(300, Number(body.groundCap) || 1500)),
      flightCap: Math.min(25000, Math.max(200, Number(body.flightCap) || 1800)),
      startDate: /^\d{4}-\d{2}-\d{2}$/.test(String(body.startDate || "")) ? String(body.startDate) : "2027-03-13",
      endDate: /^\d{4}-\d{2}-\d{2}$/.test(String(body.endDate || "")) ? String(body.endDate) : "2027-03-20",
      seed: Number(body.seed) || 0,
      region: String(body.region || "all"),
      excludeCities: Array.isArray(body.excludeCities) ? body.excludeCities.slice(0, 40) : [],
      batchIdx: Number(body.batchIdx) || 0,
      useSearch: body.useSearch !== false
    };

    const tripNights = computeTripNights(payload.startDate, payload.endDate, body.nights);
    const rooms = Math.max(1, Math.ceil(payload.travelers / 2));
    const tier = computeBudgetTier(payload.groundCap, tripNights, rooms);
    const promptText = buildPrompt(payload, tier, tripNights, rooms);

    const modelsToTry = [PRIMARY_MODEL, ...FALLBACK_MODELS.filter((m) => m !== PRIMARY_MODEL)];
    const attemptModes = payload.useSearch ? [true, false] : [false];
    const errors = [];
    let quotaExceeded = false;

    for (const model of modelsToTry) {
      for (const useSearch of attemptModes) {
        try {
          const resp = await callGemini(apiKey, model, promptText, useSearch);
          if (!resp.ok) {
            const errText = await resp.text();
            if (resp.status === 429 || /RESOURCE_EXHAUSTED|quota/i.test(errText)) {
              quotaExceeded = true;
            }
            errors.push(`${model}(search=${useSearch}) HTTP ${resp.status}: ${errText.slice(0, 180)}`);
            continue;
          }

          const data = await resp.json();
          const candidate = data?.candidates?.[0];
          const parts = candidate?.content?.parts || [];
          const text = parts.map((p) => p.text || "").join("\n").trim();

          const parsed = extractAndRepairJson(text);
          const grounding = useSearch ? extractGroundingSources(candidate) : { sources: [], airbnbRoomUrls: [], stayUrls: [], flightUrls: [] };
          const destinations = normalizeDestinations(
            parsed.destinations,
            payload,
            tripNights,
            rooms,
            grounding
          );

          if (!destinations.length) {
            errors.push(`${model}(search=${useSearch}) returned 0 normalized destinations`);
            continue;
          }

          const serpResult = await enrichDestinationsWithSerpApi(
            destinations,
            payload,
            tripNights,
            rooms,
            serpApiKey
          );

          const finalDestinations = serpResult.destinations;
          const combinedSources = [
            ...serpResult.serpSources,
            ...(useSearch ? grounding.sources : [])
          ].slice(0, 8);

          const hasSources = combinedSources.length > 0;
          const sourceLabel = serpResult.serpUsed
            ? (hasSources ? "Live SerpApi + Gemini + Search" : "Live SerpApi + Gemini AI")
            : (hasSources ? "Live Gemini + Google Search" : "Live Gemini AI");

          return jsonResponse({
            meta: {
              lastUpdated: new Date().toISOString().slice(0, 10),
              source: sourceLabel,
              modelUsed: model,
              grounded: hasSources || serpResult.serpUsed,
              liveInventory: serpResult.serpUsed,
              sources: combinedSources,
              budgetTier: tier.name,
              batchIdx: payload.batchIdx
            },
            destinations: finalDestinations
          });
        } catch (err) {
          errors.push(`${model}(search=${useSearch}) ${String(err.message || err).slice(0, 160)}`);
        }
      }
    }

    return jsonResponse(
      {
        error: quotaExceeded
          ? "Gemini API quota reached (429 RESOURCE_EXHAUSTED)."
          : "All live Gemini model attempts failed.",
        quotaExceeded,
        details: errors.slice(0, 4).join(" | ")
      },
      quotaExceeded ? 429 : 502
    );
  } catch (err) {
    return jsonResponse({ error: "Worker error", details: String(err.message || err) }, 500);
  }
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
