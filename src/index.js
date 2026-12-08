// BreakRadar Cloudflare Worker Backend (src/index.js)
// Combines Gemini destination/itinerary planning with live SerpApi Google Flights,
// Google Hotels, and Google Vacation Rentals + Cloudflare Edge Caching.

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

function jsonResponse(obj, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Access-Control-Allow-Origin": "*",
      "Cache-Control": "no-store",
      ...extraHeaders
    }
  });
}

function sanitizeHttpsUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== "string") return "";
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return "";
    parsed.protocol = "https:";
    return parsed.toString();
  } catch (_) {
    return "";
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

// =========================================================================
// URL BUILDERS (Exact-Match Google Hotels, Google Vacation Rentals,
// Google Flights, and Date-Prefilled Airbnb Search)
// =========================================================================
function buildGoogleFlightsUrl({ airport, destAirport, short, startDate, endDate, travelers }) {
  const destTarget = destAirport && /^[A-Z]{3}$/.test(destAirport) ? destAirport : short;
  const query = `flights ${airport} to ${destTarget} ${startDate} to ${endDate} ${travelers} adults`;
  return `https://www.google.com/travel/flights?q=${encodeURIComponent(query)}`;
}

function buildGoogleHotelsExactUrl({ propertyName, cityName, startDate, endDate, travelers }) {
  const q = `${propertyName} ${cityName} ${startDate} to ${endDate} ${travelers} adults`;
  return `https://www.google.com/travel/hotels?q=${encodeURIComponent(q)}`;
}

function buildAirbnbSearchUrl({ cityName, startDate, endDate, travelers, maxNightlyPrice = 0 }) {
  const slug = encodeURIComponent(cityName);
  const params = new URLSearchParams({
    checkin: startDate,
    checkout: endDate,
    adults: String(Math.max(1, travelers))
  });
  if (maxNightlyPrice > 25) {
    params.set("price_max", String(Math.round(maxNightlyPrice)));
  }
  return `https://www.airbnb.com/s/${slug}/homes?${params.toString()}`;
}

// =========================================================================
// SERPAPI LIVE INVENTORY HELPERS
// =========================================================================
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
    const text = await resp.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch (_) {}

    if (resp.status === 429 || (json?.error && /run out of searches|quota|limit/i.test(String(json.error)))) {
      return { ok: false, quotaExceeded: true, error: String(json?.error || "SerpApi quota reached") };
    }
    if (!resp.ok || !json) {
      return { ok: false, quotaExceeded: false, error: `SerpApi HTTP ${resp.status}` };
    }
    if (json.error) {
      return { ok: false, quotaExceeded: false, error: String(json.error) };
    }
    return { ok: true, quotaExceeded: false, data: json };
  } catch (err) {
    return { ok: false, quotaExceeded: false, error: String(err.message || err) };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function lookupLiveSerpFlights({ apiKey, origin, destAirport, cityName, startDate, endDate, travelers }) {
  const arrivalId = destAirport && /^[A-Z]{3}$/.test(destAirport) ? destAirport : "";
  if (!apiKey || !origin || (!arrivalId && !cityName)) return { data: null, quotaExceeded: false };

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

  if (res.quotaExceeded) return { data: null, quotaExceeded: true };
  if (!res.ok || !res.data) return { data: null, quotaExceeded: false };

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

  if (!minTotalPrice && !directFlightUrl && !airline) {
    return { data: null, quotaExceeded: false };
  }

  return {
    quotaExceeded: false,
    data: {
      totalPrice: minTotalPrice > 0 ? Math.round(minTotalPrice) : 0,
      perPerson: minTotalPrice > 0 ? Math.max(50, Math.round(minTotalPrice / Math.max(1, travelers))) : 0,
      airline,
      url: directFlightUrl || buildGoogleFlightsUrl({
        airport: origin,
        destAirport: arrivalId,
        short: cityName,
        startDate,
        endDate,
        travelers
      })
    }
  };
}

async function lookupLiveSerpProperties({ apiKey, cityName, startDate, endDate, travelers, nights, vacationRentals = false, maxBudget = 0 }) {
  if (!apiKey || !cityName) return { items: [], quotaExceeded: false };

  const params = {
    engine: "google_hotels",
    api_key: apiKey,
    q: vacationRentals ? `vacation rentals in ${cityName}` : `hotels and resorts in ${cityName}`,
    check_in_date: startDate,
    check_out_date: endDate,
    adults: travelers,
    currency: "USD",
    hl: "en"
  };

  if (vacationRentals) {
    params.vacation_rentals = "true";
  }

  const res = await fetchSerpApiJson(params);
  if (res.quotaExceeded) return { items: [], quotaExceeded: true };
  if (!res.ok || !res.data) return { items: [], quotaExceeded: false };

  const props = Array.isArray(res.data.properties) ? res.data.properties : [];

  const parsed = props
    .map((p) => {
      const extractedTotal = Number(p?.total_rate?.extracted_lowest) || 0;
      const extractedNightly = Number(p?.rate_per_night?.extracted_lowest) || 0;
      const rateTotal = extractedTotal > 0
        ? Math.round(extractedTotal)
        : (extractedNightly > 0 ? Math.round(extractedNightly * Math.max(1, nights)) : 0);

      const name = String(p?.name || "").trim();
      const ratingNum = Number(p?.overall_rating) || 0;
      const reviewsNum = Number(p?.reviews) || 0;
      const officialUrl = sanitizeHttpsUrl(p?.link || "");

      // Option 2A: Always open Google Hotels pre-filled with exact property, dates & travelers
      const googleHotelsExactUrl = buildGoogleHotelsExactUrl({
        propertyName: name,
        cityName,
        startDate,
        endDate,
        travelers
      });

      const img = Array.isArray(p?.images) && p.images[0]?.original_image
        ? sanitizeHttpsUrl(p.images[0].original_image)
        : (Array.isArray(p?.images) && p.images[0]?.thumbnail ? sanitizeHttpsUrl(p.images[0].thumbnail) : "");

      return {
        name,
        rateTotal,
        isExactTotal: extractedTotal > 0,
        ratingNum,
        rating: ratingNum > 0 ? `${ratingNum.toFixed(1)}★` : "4.5★",
        reviews: reviewsNum > 0 ? `(${reviewsNum.toLocaleString()})` : "",
        url: googleHotelsExactUrl,
        officialUrl,
        img,
        propertyType: String(p?.type || (vacationRentals ? "vacation rental" : "hotel")).toLowerCase()
      };
    })
    .filter((item) => item.name && item.rateTotal > 0);

  // Prefer well-rated stays that fit near the user's budget first
  parsed.sort((a, b) => {
    const aFits = maxBudget > 0 && a.rateTotal <= maxBudget ? 1 : 0;
    const bFits = maxBudget > 0 && b.rateTotal <= maxBudget ? 1 : 0;
    if (aFits !== bFits) return bFits - aFits;
    if (a.ratingNum !== b.ratingNum) return b.ratingNum - a.ratingNum;
    return a.rateTotal - b.rateTotal;
  });

  return { items: parsed, quotaExceeded: false };
}

async function enrichDestinationsWithSerpApi(destinations, payload, tripNights, apiKey) {
  if (!apiKey || !Array.isArray(destinations) || !destinations.length) {
    return { destinations, serpUsed: false, serpQuotaExceeded: false, serpSources: [] };
  }

  let serpUsed = false;
  let serpQuotaExceeded = false;
  const serpSources = [];
  const addSource = (title, url) => {
    if (url && url.startsWith("https://") && !serpSources.some((s) => s.url === url)) {
      serpSources.push({ title, url });
    }
  };

  const stayBudgetTarget = Math.max(250, Math.round(payload.groundCap * 0.72));
  const enriched = [];

  for (const d of destinations) {
    const copy = { ...d, stays: Array.isArray(d.stays) ? d.stays.map((s) => ({ ...s })) : [] };
    const airbnbPrefillUrl = buildAirbnbSearchUrl({
      cityName: copy.name,
      startDate: payload.startDate,
      endDate: payload.endDate,
      travelers: payload.travelers,
      maxNightlyPrice: Math.round(stayBudgetTarget / Math.max(1, tripNights))
    });
    copy.airbnbSearchUrl = airbnbPrefillUrl;

    if (serpQuotaExceeded) {
      enriched.push(copy);
      continue;
    }

    // Run Flights + Hotels + Vacation Rentals in parallel for this city (3 SerpApi calls per city)
    const [flightRes, hotelRes, rentalRes] = await Promise.all([
      lookupLiveSerpFlights({
        apiKey,
        origin: payload.airport,
        destAirport: copy.destAirport,
        cityName: copy.short,
        startDate: payload.startDate,
        endDate: payload.endDate,
        travelers: payload.travelers
      }),
      lookupLiveSerpProperties({
        apiKey,
        cityName: copy.name,
        startDate: payload.startDate,
        endDate: payload.endDate,
        travelers: payload.travelers,
        nights: tripNights,
        vacationRentals: false,
        maxBudget: stayBudgetTarget
      }),
      lookupLiveSerpProperties({
        apiKey,
        cityName: copy.name,
        startDate: payload.startDate,
        endDate: payload.endDate,
        travelers: payload.travelers,
        nights: tripNights,
        vacationRentals: true,
        maxBudget: stayBudgetTarget
      })
    ]);

    if (flightRes.quotaExceeded || hotelRes.quotaExceeded || rentalRes.quotaExceeded) {
      serpQuotaExceeded = true;
    }

    // 1. Apply Live Google Flights
    if (flightRes.data && flightRes.data.totalPrice > 0) {
      serpUsed = true;
      copy.flightTotal = flightRes.data.totalPrice;
      copy.flightPerPerson = flightRes.data.perPerson;
      if (flightRes.data.airline) copy.airline = flightRes.data.airline;
      if (flightRes.data.url) {
        copy.flightUrl = flightRes.data.url;
        copy.flightVerifiedDirect = true;
        addSource(`Google Flights · ${copy.short} ($${flightRes.data.totalPrice})`, flightRes.data.url);
      }
      copy.flightNote = `${copy.airline} · Live Google Flights total for ${payload.travelers} adult(s) from ${payload.airport}`;
    }

    const finalStays = [];

    // 2. Apply Live Google Vacation Rental (real availability + exact total price for dates)
    if (rentalRes.items.length > 0) {
      serpUsed = true;
      const r = rentalRes.items[0];
      finalStays.push({
        type: "airbnb",
        name: r.name,
        neighborhood: copy.short,
        rating: `${r.rating} ${r.reviews}`.trim(),
        cost: r.rateTotal,
        allInclusive: false,
        platformLabel: "Google Vacation Rentals",
        priceType: `${r.isExactTotal ? "Live Total" : "Live Rate"} · ${tripNights} nts (${payload.travelers} adults)`,
        highlight: `Live available vacation rental for ${payload.startDate} → ${payload.endDate} (${payload.travelers} adults)`,
        url: r.url,
        officialUrl: r.officialUrl || "",
        airbnbSearchUrl: airbnbPrefillUrl,
        verifiedDirect: true,
        img: r.img || STAY_IMAGES.airbnb[0]
      });
      addSource(`Vacation Rental · ${r.name} ($${r.rateTotal})`, r.url);
    }

    // 3. Apply Live Google Hotels (up to 2: Boutique Hotel + Resort/Upscale)
    if (hotelRes.items.length > 0) {
      serpUsed = true;
      const pickedHotels = hotelRes.items.slice(0, 2);
      pickedHotels.forEach((h, hIdx) => {
        const isResort = /resort|all[- ]inclusive|spa|beach club/i.test(h.name);
        finalStays.push({
          type: isResort || hIdx === 1 ? "resort" : "hotel",
          name: h.name,
          neighborhood: copy.short,
          rating: `${h.rating} ${h.reviews}`.trim(),
          cost: h.rateTotal,
          allInclusive: /all[- ]inclusive/i.test(h.name),
          platformLabel: "Google Hotels",
          priceType: `${h.isExactTotal ? "Live Total" : "Live Rate"} · ${tripNights} nts (${payload.travelers} adults)`,
          highlight: `Exact Google Hotels live rate for ${payload.startDate} → ${payload.endDate} (${payload.travelers} adults)`,
          url: h.url,
          officialUrl: h.officialUrl || "",
          verifiedDirect: true,
          img: h.img || (isResort ? STAY_IMAGES.resort[hIdx % 2] : STAY_IMAGES.hotel[hIdx % 2])
        });
        addSource(`Google Hotels · ${h.name} ($${h.rateTotal})`, h.url);
      });
    }

    // 4. Optional Airbnb historical recommendation card if Airbnb is typically a strong value
    const aiAirbnb = copy.stays.find((s) => s.type === "airbnb");
    if (aiAirbnb && aiAirbnb.cost > 0 && aiAirbnb.cost <= stayBudgetTarget * 1.15) {
      finalStays.push({
        type: "airbnb",
        name: `Airbnb in ${copy.short} (Typical Value)`,
        neighborhood: aiAirbnb.neighborhood || copy.short,
        rating: "Historical Est.",
        cost: aiAirbnb.cost,
        allInclusive: false,
        platformLabel: "Airbnb Search",
        priceType: `Historical Est. · ${tripNights} nts (${payload.travelers} adults)`,
        highlight: `Airbnb is historically competitive in ${copy.short} around $${aiAirbnb.cost.toLocaleString()} — click to check live Airbnb dates.`,
        url: airbnbPrefillUrl,
        verifiedDirect: false,
        isAirbnbHistorical: true,
        img: aiAirbnb.img || STAY_IMAGES.airbnb[1]
      });
    }

    if (finalStays.length > 0) {
      copy.stays = finalStays;
    }

    enriched.push(copy);
  }

  return {
    destinations: enriched,
    serpUsed,
    serpQuotaExceeded,
    serpSources: serpSources.slice(0, 10)
  };
}

// =========================================================================
// TRIP MATH & GEMINI PROMPTING
// =========================================================================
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
      stayGuidance: "high-value boutique hotels, well-rated vacation rentals, and budget-friendly resorts",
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
      { label: "Mexico & Central Coast", focus: "4 distinct cities in Mexico or Central America (e.g., Oaxaca, Mérida, Cabo San Lucas, Puerto Vallarta)" },
      { label: "Colonial & Mountain", focus: "4 distinct mountain or colonial cities in the Americas (e.g., Medellín, Antigua Guatemala, Guanajuato, Banff)" },
      { label: "South America", focus: "4 distinct cities in South America (e.g., Buenos Aires, Cartagena, Lima, Cusco)" },
      { label: "US & Canada", focus: "4 distinct cities in the US or Canada (e.g., Santa Fe, Charleston, Montreal, Savannah)" }
    ][b];
  }
  if (region === "Caribbean") {
    return [
      { label: "Western Caribbean", focus: "4 distinct Western Caribbean destinations (e.g., Tulum, Isla Mujeres, Montego Bay, Grand Cayman)" },
      { label: "Eastern Caribbean", focus: "4 distinct Eastern Caribbean islands/cities (e.g., San Juan, St. Thomas, St. Lucia, Antigua)" },
      { label: "Southern Caribbean", focus: "4 distinct Southern Caribbean destinations (e.g., Aruba, Curaçao, Barbados, Grenada)" },
      { label: "Northern Islands", focus: "4 distinct Northern Caribbean/Atlantic spots (e.g., Nassau, Turks & Caicos, Bermuda, Punta Cana)" }
    ][b];
  }
  if (region === "Europe") {
    return [
      { label: "Iberia", focus: "4 distinct cities in Portugal or Spain (e.g., Lisbon, Porto, Seville, Valencia)" },
      { label: "Mediterranean", focus: "4 distinct Mediterranean cities (e.g., Palermo, Split, Athens, Nice)" },
      { label: "Western Europe", focus: "4 distinct Western European cities (e.g., Amsterdam, Bruges, Edinburgh, Lyon)" },
      { label: "Central Europe", focus: "4 distinct Central European cities (e.g., Prague, Vienna, Budapest, Krakow)" }
    ][b];
  }
  if (region === "Global") {
    return [
      { label: "East Asia", focus: "4 distinct East Asian cities (e.g., Tokyo, Kyoto, Seoul, Taipei)" },
      { label: "Southeast Asia", focus: "4 distinct Southeast Asian destinations (e.g., Bangkok, Chiang Mai, Da Nang, Ubud)" },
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
Find realistic, up-to-date travel info and estimates for:
- Departure Airport: ${payload.airport}
- Travelers: ${payload.travelers} adult(s) (${rooms} room${rooms > 1 ? "s" : ""} needed)
- Dates: ${payload.startDate} to ${payload.endDate} (${tripNights} nights)
- Ground Cap (Stay + Food + Local Transit + Tickets): $${payload.groundCap}
- Flight Cap (Total Round-Trip Flights for ALL ${payload.travelers} traveler(s)): $${payload.flightCap}
- Budget Tier: ${tier.name} (${tier.stayGuidance}; ${tier.foodGuidance})
- Batch Focus (${subBatch.label}): Return ${subBatch.focus}.${excludeText}${seedHint}

Rules:
1. Return ONLY a raw JSON object (no markdown fences, no commentary).
2. Return 4 distinct destinations in this batch that fit reasonably well within the flight and ground caps.
3. For each city, provide an accurate 3-letter IATA airport code ("destAirport"), typical carrier ("airline"), and realistic round-trip economy fare PER PERSON ("flightPerPerson") from ${payload.airport}.
4. Provide 3 representative stays per city ("airbnb", "hotel", "resort") where "cost" is the TOTAL lodging cost for ALL ${tripNights} nights for ALL ${payload.travelers} travelers (${rooms} room${rooms > 1 ? "s" : ""}) in USD.
5. Provide 5 to 6 varied attractions per city and ${tripNights}-day arrays for "relaxing", "mixed", and "attractions" (each day: [Title, Daytime, Evening]).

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
          "name": "Airbnb Stay (Neighborhood)",
          "neighborhood": "Neighborhood",
          "rating": "4.9★",
          "cost": 850,
          "allInclusive": false,
          "priceType": "Est. · ${tripNights}-night total",
          "highlight": "Key stay feature"
        },
        {
          "type": "hotel",
          "name": "Hotel Name (Neighborhood)",
          "neighborhood": "Neighborhood",
          "rating": "4.7★",
          "cost": 790,
          "allInclusive": false,
          "priceType": "Est. · ${tripNights}-night total",
          "highlight": "Key hotel feature"
        },
        {
          "type": "resort",
          "name": "Resort Name (Area)",
          "neighborhood": "Area",
          "rating": "4.6★",
          "cost": 1450,
          "allInclusive": true,
          "priceType": "Est. · ${tripNights}-night total",
          "highlight": "Key resort feature"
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
  if (inString) repaired += '"';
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
      let q = false;
      let e = false;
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

function normalizeDestinations(rawList, payload, nights, rooms) {
  if (!Array.isArray(rawList) || rawList.length === 0) return [];
  const validRegions = ["Americas", "Caribbean", "Europe", "Global"];
  const batchIdx = Number(payload.batchIdx) || 0;

  return rawList.slice(0, 4).map((d, idx) => {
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
    const stays = rawStays.slice(0, 3).map((s, sIdx) => {
      const rawType = String(s.type || "hotel").toLowerCase();
      const type = rawType === "airbnb" || rawType === "resort" ? rawType : "hotel";
      const stayName = String(s.name || `${short} Stay ${sIdx + 1}`).trim();
      const neighborhood = String(s.neighborhood || "").trim();
      const isAI = Boolean(s.allInclusive) || (type === "resort" && /all[- ]inclusive/i.test(stayName));
      const imgPoolStay = STAY_IMAGES[type] || STAY_IMAGES.hotel;
      const stayCost = Math.max(150, Math.round(Number(s.cost) || Math.round(payload.groundCap * 0.5)));

      const stayUrl = type === "airbnb"
        ? buildAirbnbSearchUrl({
            cityName: name,
            startDate: payload.startDate,
            endDate: payload.endDate,
            travelers: payload.travelers,
            maxNightlyPrice: Math.round(stayCost / Math.max(1, nights))
          })
        : buildGoogleHotelsExactUrl({
            propertyName: stayName,
            cityName: short,
            startDate: payload.startDate,
            endDate: payload.endDate,
            travelers: payload.travelers
          });

      return {
        type,
        name: stayName,
        neighborhood,
        rating: String(s.rating || "4.7★"),
        cost: stayCost,
        allInclusive: isAI,
        priceType: String(s.priceType || `Est. · ${nights}-night total (${rooms} rm)`),
        highlight: String(s.highlight || "Top-rated stay matched to your budget tier."),
        url: stayUrl,
        verifiedDirect: false,
        platformLabel: type === "airbnb" ? "Airbnb Search" : "Google Hotels",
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
      ? rawAttractions.slice(0, 7).map((a, aIdx) => ({
          kw: String(a.kw || `sight${aIdx}`),
          label: String(a.label || `Local Highlight ${aIdx + 1}`),
          cost: Math.max(0, Math.round(Number(a.cost) || 0))
        }))
      : [
          { kw: "historic|old town|plaza", label: `${short} Historic Walk (Free)`, cost: 0 },
          { kw: "market|food|tasting", label: "Local Food & Market Tasting (~$25/pp)", cost: 50 },
          { kw: "view|sunset|boat|park", label: "Scenic Lookout or Boat Tour (~$30/pp)", cost: 60 }
        ];

    const d2d = d.doorToDoor && typeof d.doorToDoor === "object" ? d.doorToDoor : {};
    const dayLegs = d2d.dayLegs && typeof d2d.dayLegs === "object" ? d2d.dayLegs : {};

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
      flightUrl: buildGoogleFlightsUrl({
        airport: payload.airport,
        destAirport,
        short,
        startDate: payload.startDate,
        endDate: payload.endDate,
        travelers: payload.travelers
      }),
      flightVerifiedDirect: false,
      flightNote: String(d.flightNote || `${airline} · ~$${flightPerPerson}/pp (est.) from ${payload.airport}`),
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

async function callGemini(apiKey, model, promptText, timeoutMs = 25000) {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const bodyObj = {
    contents: [{ role: "user", parts: [{ text: promptText }] }],
    generationConfig: {
      temperature: 0.7,
      maxOutputTokens: 16384,
      responseMimeType: "application/json",
      thinkingConfig: {
        thinkingLevel: "LOW"
      }
    }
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

// =========================================================================
// MAIN API HANDLER WITH CLOUDFLARE EDGE CACHE (6 HOURS)
// =========================================================================
async function handleDiscover(request, env, ctx) {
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
      forceRefresh: Boolean(body.forceRefresh)
    };

    // Edge cache key (saves SerpApi & Gemini credits on repeated searches)
    const cache = typeof caches !== "undefined" ? caches.default : null;
    const cacheKeyUrl = new URL(request.url);
    cacheKeyUrl.pathname = "/api/discover-cache-v1";
    cacheKeyUrl.search = new URLSearchParams({
      airport: payload.airport,
      travelers: String(payload.travelers),
      groundCap: String(payload.groundCap),
      flightCap: String(payload.flightCap),
      startDate: payload.startDate,
      endDate: payload.endDate,
      region: payload.region,
      batchIdx: String(payload.batchIdx),
      seed: String(payload.seed)
    }).toString();
    const cacheReq = new Request(cacheKeyUrl.toString(), { method: "GET" });

    if (cache && !payload.forceRefresh && payload.excludeCities.length === 0) {
      const cachedResp = await cache.match(cacheReq);
      if (cachedResp) {
        return cachedResp;
      }
    }

    const tripNights = computeTripNights(payload.startDate, payload.endDate, body.nights);
    const rooms = Math.max(1, Math.ceil(payload.travelers / 2));
    const tier = computeBudgetTier(payload.groundCap, tripNights, rooms);
    const promptText = buildPrompt(payload, tier, tripNights, rooms);

    const modelsToTry = [PRIMARY_MODEL, ...FALLBACK_MODELS.filter((m) => m !== PRIMARY_MODEL)];
    const errors = [];
    let quotaExceeded = false;

    for (const model of modelsToTry) {
      try {
        const resp = await callGemini(apiKey, model, promptText);
        if (!resp.ok) {
          const errText = await resp.text();
          if (resp.status === 429 || /RESOURCE_EXHAUSTED|quota/i.test(errText)) {
            quotaExceeded = true;
          }
          errors.push(`${model} HTTP ${resp.status}: ${errText.slice(0, 160)}`);
          continue;
        }

        const data = await resp.json();
        const candidate = data?.candidates?.[0];
        const parts = candidate?.content?.parts || [];
        const text = parts.map((p) => p.text || "").join("\n").trim();

        const parsed = extractAndRepairJson(text);
        const destinations = normalizeDestinations(parsed.destinations, payload, tripNights, rooms);

        if (!destinations.length) {
          errors.push(`${model} returned 0 normalized destinations`);
          continue;
        }

        const serpResult = await enrichDestinationsWithSerpApi(
          destinations,
          payload,
          tripNights,
          serpApiKey
        );

        const sourceLabel = serpResult.serpUsed
          ? "Live SerpApi (Flights + Hotels + Rentals) + Gemini"
          : (serpResult.serpQuotaExceeded
              ? "Gemini AI (SerpApi Monthly Limit Reached)"
              : "Live Gemini AI");

        const resultObj = {
          meta: {
            lastUpdated: new Date().toISOString().slice(0, 10),
            source: sourceLabel,
            modelUsed: model,
            grounded: serpResult.serpUsed,
            liveInventory: serpResult.serpUsed,
            serpQuotaExceeded: serpResult.serpQuotaExceeded,
            sources: serpResult.serpSources,
            budgetTier: tier.name,
            batchIdx: payload.batchIdx
          },
          destinations: serpResult.destinations
        };

        const response = jsonResponse(resultObj, 200, {
          "Cache-Control": "public, max-age=21600"
        });

        if (cache && payload.excludeCities.length === 0) {
          const toCache = response.clone();
          if (ctx && typeof ctx.waitUntil === "function") {
            ctx.waitUntil(cache.put(cacheReq, toCache));
          } else {
            await cache.put(cacheReq, toCache);
          }
        }

        return response;
      } catch (err) {
        errors.push(`${model} ${String(err.message || err).slice(0, 160)}`);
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
  async fetch(request, env, ctx) {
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
      return handleDiscover(request, env, ctx);
    }
    return env.ASSETS.fetch(request);
  }
};
