"""
BreakRadar Daily AI Travel Updater
----------------------------------
Runs automatically via GitHub Actions every morning.
1. Refreshes flight estimates and swaps in 1 fresh top-rated stay for the oldest
   existing destination in data/trips.json.
2. Discovers 1 brand-new destination (not already in the catalog) using live
   Google Search grounding via the Gemini API, fetches a photo URL, validates
   the entire JSON structure, and saves the updated catalog.

Required Environment Variable:
  GEMINI_API_KEY       - Free/low-cost API key from https://aistudio.google.com/

Optional Environment Variable:
  UNSPLASH_ACCESS_KEY  - Free API key from https://unsplash.com/developers
                         (If omitted, curated regional travel photos are used.)
"""

import datetime
import json
import os
import re
import sys
from typing import Any, Dict, List, Optional

import requests
from google import genai
from google.genai import types

# Path to the live JSON database read by index.html
DATA_PATH = os.path.join("data", "trips.json")

# Supported departure airports matching the dropdown in index.html
DEFAULT_AIRPORTS = ["ORD", "DFW", "JFK", "LAX", "ATL", "MIA", "DEN", "SEA"]

# Model to use (fast, low-cost, supports live Google Search grounding)
MODEL_NAME = "gemini-2.5-flash"

# Curated fallback photos by region in case UNSPLASH_ACCESS_KEY is not set
FALLBACK_PHOTOS = {
    "Americas": [
        "https://images.unsplash.com/photo-1518659526054-190340b32735?auto=format&fit=crop&w=900&q=80",
        "https://images.unsplash.com/photo-1519046904884-53103b34b206?auto=format&fit=crop&w=900&q=80",
        "https://images.unsplash.com/photo-1501785888041-af3ef285b470?auto=format&fit=crop&w=900&q=80",
        "https://images.unsplash.com/photo-1599420186946-7b6fb4e297f0?auto=format&fit=crop&w=900&q=80",
    ],
    "Caribbean": [
        "https://images.unsplash.com/photo-1589394815804-964ed0be2eb5?auto=format&fit=crop&w=900&q=80",
        "https://images.unsplash.com/photo-1580237541049-2d715a09486e?auto=format&fit=crop&w=900&q=80",
        "https://images.unsplash.com/photo-1540541338287-41700207dee6?auto=format&fit=crop&w=900&q=80",
        "https://images.unsplash.com/photo-1507525428034-b723cf961d3e?auto=format&fit=crop&w=900&q=80",
    ],
    "Europe": [
        "https://images.unsplash.com/photo-1555881400-74d7acaacd8b?auto=format&fit=crop&w=900&q=80",
        "https://images.unsplash.com/photo-1555993539-1732b0258235?auto=format&fit=crop&w=900&q=80",
        "https://images.unsplash.com/photo-1523906834658-6e24ef2386f9?auto=format&fit=crop&w=900&q=80",
        "https://images.unsplash.com/photo-1499856871958-5b9627545d1a?auto=format&fit=crop&w=900&q=80",
    ],
}

STAY_FALLBACK_PHOTOS = [
    "https://images.unsplash.com/photo-1582719508461-905c673771fd?auto=format&fit=crop&w=900&q=80",
    "https://images.unsplash.com/photo-1566073771259-6a8506099945?auto=format&fit=crop&w=900&q=80",
    "https://images.unsplash.com/photo-1522708323590-d24dbb6b0267?auto=format&fit=crop&w=900&q=80",
    "https://images.unsplash.com/photo-1571896349842-33c89424de2d?auto=format&fit=crop&w=900&q=80",
]


def extract_json_object(raw_text: str) -> Dict[str, Any]:
    """
    Safely extracts the first valid JSON object from an AI response,
    even if wrapped in markdown fences or accompanied by short notes.
    """
    cleaned = raw_text.strip()
    # Strip markdown code fences if present
    cleaned = re.sub(r"^```(?:json)?\s*", "", cleaned, flags=re.IGNORECASE)
    cleaned = re.sub(r"\s*```$", "", cleaned)

    # First attempt: direct JSON parse
    try:
        parsed = json.loads(cleaned)
        if isinstance(parsed, dict):
            return parsed
    except json.JSONDecodeError:
        pass

    # Second attempt: slice between the outermost { and }
    start = cleaned.find("{")
    end = cleaned.rfind("}")
    if start != -1 and end != -1 and end > start:
        return json.loads(cleaned[start : end + 1])

    raise ValueError("No valid JSON object found in model output.")


def fetch_unsplash_photo(query: str, fallback_url: str) -> str:
    """
    Fetches a landscape photo URL from the Unsplash API if UNSPLASH_ACCESS_KEY
    is configured; otherwise returns a curated fallback photo URL.
    """
    api_key = os.environ.get("UNSPLASH_ACCESS_KEY", "").strip()
    if not api_key:
        return fallback_url

    try:
        resp = requests.get(
            "https://api.unsplash.com/search/photos",
            params={"query": query, "orientation": "landscape", "per_page": 1},
            headers={"Authorization": f"Client-ID {api_key}"},
            timeout=10,
        )
        resp.raise_for_status()
        results = resp.json().get("results", [])
        if results and results[0].get("urls", {}).get("regular"):
            return results[0]["urls"]["regular"]
    except Exception as exc:
        print(f"[Warn] Unsplash lookup failed for '{query}': {exc}")

    return fallback_url


def call_gemini_json(client: genai.Client, prompt: str, max_attempts: int = 2) -> Dict[str, Any]:
    """
    Calls Gemini with live Google Search grounding and parses a JSON response,
    retrying once if the output needs cleanup.
    """
    last_err: Optional[Exception] = None
    for attempt in range(1, max_attempts + 1):
        try:
            response = client.models.generate_content(
                model=MODEL_NAME,
                contents=prompt,
                config=types.GenerateContentConfig(
                    tools=[types.Tool(google_search=types.GoogleSearch())],
                    temperature=0.3,
                ),
            )
            if not response.text:
                raise ValueError("Empty response text from Gemini.")
            return extract_json_object(response.text)
        except Exception as exc:
            last_err = exc
            print(f"[Warn] Gemini call attempt {attempt} failed: {exc}")

    raise RuntimeError(f"Gemini JSON generation failed after {max_attempts} attempts: {last_err}")


def validate_and_normalize_destination(
    dest: Dict[str, Any], airports: List[str], today: str, index_seed: int
) -> Dict[str, Any]:
    """
    Strictly validates and normalizes a newly discovered destination so it
    always renders cleanly in index.html without breaking charts, maps, or tabs.
    """
    required_top = [
        "id", "name", "short", "region", "nights", "temp",
        "flightsPerPerson", "foodCost", "transportCost", "transportMode",
        "foodNote", "summary", "coords", "tags", "transitIntel",
        "doorToDoor", "attractions", "stays", "itineraries",
    ]
    missing = [k for k in required_top if k not in dest]
    if missing:
        raise ValueError(f"New destination missing required keys: {missing}")

    # Normalize ID to lowercase slug
    dest["id"] = re.sub(r"[^a-z0-9]+", "", str(dest["id"]).lower())[:24]
    if not dest["id"]:
        raise ValueError("Destination 'id' is empty after normalization.")

    # Validate region
    if dest["region"] not in ("Americas", "Caribbean", "Europe"):
        dest["region"] = "Americas"

    # Validate nights and numeric costs
    dest["nights"] = 6 if dest["region"] == "Europe" else 7
    dest["foodCost"] = max(150, int(round(float(dest["foodCost"]))))
    dest["transportCost"] = max(40, int(round(float(dest["transportCost"]))))
    dest["noPassport"] = bool(dest.get("noPassport", False))
    dest["lastUpdated"] = today

    # Ensure every supported airport has a positive integer per-person fare
    raw_flights = dest.get("flightsPerPerson", {})
    valid_vals = [int(round(float(v))) for v in raw_flights.values() if isinstance(v, (int, float)) and v > 50]
    avg_fare = int(round(sum(valid_vals) / len(valid_vals))) if valid_vals else 420
    normalized_flights = {}
    for code in airports:
        val = raw_flights.get(code, avg_fare)
        normalized_flights[code] = max(120, int(round(float(val))))
    dest["flightsPerPerson"] = normalized_flights

    # Validate nonstop list
    nonstop = dest.get("nonstopFrom", [])
    dest["nonstopFrom"] = [c for c in nonstop if c in airports] if isinstance(nonstop, list) else []

    # Validate coordinates [lat, lng]
    coords = dest.get("coords")
    if not (isinstance(coords, list) and len(coords) == 2):
        raise ValueError("Invalid coords format; expected [lat, lng].")
    dest["coords"] = [round(float(coords[0]), 4), round(float(coords[1]), 4)]

    # Fetch destination photo (Unsplash API or regional fallback)
    region_pool = FALLBACK_PHOTOS.get(dest["region"], FALLBACK_PHOTOS["Americas"])
    fallback_dest_img = region_pool[index_seed % len(region_pool)]
    dest["img"] = fetch_unsplash_photo(f"{dest['short']} travel landscape", fallback_dest_img)

    # Validate stays (require at least 2 real properties)
    stays = dest.get("stays", [])
    if not isinstance(stays, list) or len(stays) < 2:
        raise ValueError("Need at least 2 stays for a destination.")
    clean_stays = []
    for idx, s in enumerate(stays[:3]):
        stay_type = s.get("type", "hotel").lower()
        if stay_type not in ("airbnb", "hotel", "resort"):
            stay_type = "hotel"
        stay_name = str(s.get("name", f"{dest['short']} Boutique Stay")).strip()
        stay_cost = max(200, int(round(float(s.get("cost", 750)))))
        # Build reliable live-search URL so links never 404
        if stay_type == "airbnb":
            safe_url = f"https://www.airbnb.com/s/{requests.utils.quote(dest['name'])}/homes"
        elif stay_type == "resort":
            safe_url = f"https://www.expedia.com/Hotel-Search?destination={requests.utils.quote(stay_name + ' ' + dest['short'])}"
        else:
            safe_url = f"https://www.google.com/travel/hotels?q={requests.utils.quote(stay_name + ' ' + dest['short'])}"
        clean_stays.append({
            "type": stay_type,
            "name": stay_name,
            "rating": str(s.get("rating", "4.7★")),
            "cost": stay_cost,
            "priceType": str(s.get("priceType", f"Est. {dest['nights']}-night total w/ tax")),
            "highlight": str(s.get("highlight", "Top-rated centrally located stay.")),
            "url": safe_url,
            "img": STAY_FALLBACK_PHOTOS[(index_seed + idx) % len(STAY_FALLBACK_PHOTOS)],
        })
    dest["stays"] = clean_stays

    # Validate itineraries (relaxing, mixed, attractions)
    itins = dest.get("itineraries", {})
    for pace in ("relaxing", "mixed", "attractions"):
        days = itins.get(pace, [])
        if not isinstance(days, list) or len(days) < 5:
            raise ValueError(f"Itinerary '{pace}' must contain at least 5 day entries.")
        itins[pace] = [
            [str(d[0]), str(d[1]), str(d[2])]
            for d in days[: dest["nights"]]
            if isinstance(d, list) and len(d) >= 3
        ]
    dest["itineraries"] = itins

    # Ensure attractions list has valid regex keywords
    clean_attractions = []
    for a in dest.get("attractions", []):
        if isinstance(a, dict) and a.get("kw") and a.get("label"):
            try:
                re.compile(str(a["kw"]))
                clean_attractions.append({
                    "kw": str(a["kw"]),
                    "label": str(a["label"]),
                    "cost": max(0, int(round(float(a.get("cost", 0))))),
                })
            except re.error:
                continue
    dest["attractions"] = clean_attractions

    return dest


def refresh_oldest_destination(
    client: genai.Client, data: Dict[str, Any], airports: List[str], today: str
) -> bool:
    """
    Job 1: Picks the oldest existing destination, refreshes per-person flight
    estimates across all 8 hubs, and discovers 1 fresh top-rated stay to keep
    lodging recommendations up to date.
    """
    destinations = data["destinations"]
    if not destinations:
        return False

    # Find destination with the oldest lastUpdated timestamp
    oldest_idx = min(
        range(len(destinations)),
        key=lambda i: destinations[i].get("lastUpdated", "2000-01-01"),
    )
    target = destinations[oldest_idx]
    existing_stay_names = [s["name"] for s in target.get("stays", [])]

    print(f"[Job 1] Refreshing existing destination: {target['name']} (last updated {target.get('lastUpdated')})")

    prompt = f"""
You are a travel researcher updating a live trip-planning database on {today}.
Use Google Search to check current typical round-trip economy flight estimates (PER PERSON in USD)
to {target['name']} for a 1-week spring trip from each of these US airports: {airports}.

Also find 1 NEW, real, highly rated (4.5★+) hotel or vacation rental in {target['name']}
that is NOT already in this list: {existing_stay_names}.

Return ONLY a valid JSON object (no markdown, no explanation) with this exact structure:
{{
  "flightsPerPerson": {{
    "ORD": 400, "DFW": 380, "JFK": 420, "LAX": 390,
    "ATL": 370, "MIA": 340, "DEN": 410, "SEA": 450
  }},
  "newStay": {{
    "type": "hotel" or "airbnb" or "resort",
    "name": "Real Property Name (Neighborhood)",
    "rating": "4.8★ (320)",
    "cost": 790,
    "priceType": "Est. {target['nights']}-night total w/ tax",
    "highlight": "Concise 1-sentence reason travelers love this stay"
  }}
}}
"""
    try:
        update = call_gemini_json(client, prompt)

        # Update flightsPerPerson safely
        raw_fl = update.get("flightsPerPerson", {})
        if isinstance(raw_fl, dict):
            for code in airports:
                if code in raw_fl and isinstance(raw_fl[code], (int, float)) and 100 <= raw_fl[code] <= 2500:
                    target["flightsPerPerson"][code] = int(round(raw_fl[code]))

        # Add fresh stay (keep top 3 stays so cards stay concise and current)
        ns = update.get("newStay")
        if isinstance(ns, dict) and ns.get("name") and ns.get("cost"):
            stay_name = str(ns["name"]).strip()
            if stay_name not in existing_stay_names:
                stay_type = str(ns.get("type", "hotel")).lower()
                if stay_type not in ("airbnb", "hotel", "resort"):
                    stay_type = "hotel"
                if stay_type == "airbnb":
                    safe_url = f"https://www.airbnb.com/s/{requests.utils.quote(target['name'])}/homes"
                elif stay_type == "resort":
                    safe_url = f"https://www.expedia.com/Hotel-Search?destination={requests.utils.quote(stay_name + ' ' + target['short'])}"
                else:
                    safe_url = f"https://www.google.com/travel/hotels?q={requests.utils.quote(stay_name + ' ' + target['short'])}"

                new_stay_obj = {
                    "type": stay_type,
                    "name": stay_name,
                    "rating": str(ns.get("rating", "4.7★")),
                    "cost": max(200, int(round(float(ns["cost"])))),
                    "priceType": str(ns.get("priceType", f"Est. {target['nights']}-night total w/ tax")),
                    "highlight": str(ns.get("highlight", "Freshly verified top-rated stay.")),
                    "url": safe_url,
                    "img": STAY_FALLBACK_PHOTOS[oldest_idx % len(STAY_FALLBACK_PHOTOS)],
                }
                # Insert as newest option and cap stays at 4 per destination
                target["stays"] = [new_stay_obj] + target["stays"][:3]
                print(f"[Job 1] Added fresh stay '{stay_name}' to {target['short']}.")

        target["lastUpdated"] = today
        return True
    except Exception as exc:
        print(f"[Warn] Job 1 refresh failed for {target['name']}: {exc}")
        return False


def discover_new_destination(
    client: genai.Client, data: Dict[str, Any], airports: List[str], today: str
) -> bool:
    """
    Job 2: Discovers 1 brand-new destination not already in data/trips.json
    with full flight fares, 3 stays, transit intel, door-to-door logistics,
    attractions, and 3-pace itineraries.
    """
    existing_names = [d["name"] for d in data["destinations"]]
    existing_ids = {d["id"] for d in data["destinations"]}

    # Balance regions across Americas, Caribbean, and Europe
    region_counts = {"Americas": 0, "Caribbean": 0, "Europe": 0}
    for d in data["destinations"]:
        r = d.get("region", "Americas")
        if r in region_counts:
            region_counts[r] += 1
    target_region = min(region_counts, key=region_counts.get)
    nights = 6 if target_region == "Europe" else 7

    print(f"[Job 2] Discovering 1 new destination in region: {target_region}")

    prompt = f"""
You are an expert budget-travel researcher building a daily-refreshed spring & vacation trip planner on {today}.
Use Google Search to pick 1 REAL, popular, scenic, and great-value destination in the "{target_region}" region
that is NOT already in this list: {existing_names}.

Provide realistic, search-grounded numbers for 2 adults ({nights} nights), with per-person round-trip flight estimates
from these US hubs: {airports}. Include 3 REAL, well-reviewed stays (mix of boutique hotels and vacation rentals/resorts).

Return ONLY a valid JSON object matching this exact schema (no markdown fences, no commentary):
{{
  "id": "shortslug",
  "name": "City, Country",
  "short": "City",
  "region": "{target_region}",
  "nights": {nights},
  "temp": "76°F sunny",
  "nonstopFrom": ["DFW", "MIA"],
  "noPassport": false,
  "flightsPerPerson": {{
    "ORD": 430, "DFW": 410, "JFK": 395, "LAX": 440,
    "ATL": 390, "MIA": 350, "DEN": 450, "SEA": 480
  }},
  "foodCost": 360,
  "transportCost": 120,
  "transportMode": "Short summary of airport transfer & local getting around",
  "foodNote": "1-sentence realistic note on local food & dining costs for 2 adults",
  "summary": "2-sentence vivid travel pitch explaining why travelers love this spot",
  "coords": [17.0602, -96.7254],
  "tags": {{
    "warmWater": false, "mountain": true, "europe": false, "cheap": true,
    "privacy": true, "easyTransit": true, "foodie": true, "nightlife": true,
    "city": true, "noPassport": false, "winter": false
  }},
  "transitIntel": {{
    "score": 8.5,
    "label": "8.5/10 · Short Transit Headline",
    "risk": "low",
    "airportToStay": "Airport → Center mode, price & duration",
    "frequency": "Operating hours & wait frequency",
    "localMoving": "How to get around locally (walk, Uber, metro, bus, etc.)",
    "missWarning": "1 practical warning or money-saving transit tip"
  }},
  "doorToDoor": {{
    "arrivalSteps": [
      "Step 1 from arrivals hall",
      "Step 2 to hotel/center"
    ],
    "groceries": "Nearest supermarkets & distance from center",
    "diningAccess": "Walkability & best dining strips",
    "quickHops": [
      {{"to": "Airport ↔ Center", "mode": "Uber/Train", "time": "25 min", "cost2": "$20 OW"}},
      {{"to": "Top Day Trip", "mode": "Train/Bus", "time": "45 min", "cost2": "$18 RT"}},
      {{"to": "Main Beach or Park", "mode": "Walk/Bus", "time": "15 min", "cost2": "$6 RT"}},
      {{"to": "Main Grocery", "mode": "Walk", "time": "5 min", "cost2": "$0"}}
    ],
    "dayLegs": {{
      "arrive": {{"route": "Airport transfer description", "cost": 20}},
      "depart": {{"route": "Return transfer description", "cost": 20}},
      "walk": {{"route": "Walkable center description", "cost": 0}},
      "metro": {{"route": "Local transit/Uber description", "cost": 12}},
      "daytrip": {{"route": "Day-trip transit description", "cost": 30}}
    }}
  }},
  "attractions": [
    {{"kw": "keyword1|keyword2", "label": "Top Attraction Name (~$15/pp)", "cost": 30}},
    {{"kw": "keyword3|keyword4", "label": "Second Attraction Name (~$20/pp)", "cost": 40}},
    {{"kw": "keyword5|keyword6", "label": "Third Attraction Name (~$10/pp)", "cost": 20}}
  ],
  "stays": [
    {{
      "type": "hotel",
      "name": "Real Top-Rated Hotel Name (Neighborhood)",
      "rating": "4.7★ (450)",
      "cost": 650,
      "priceType": "Est. {nights}-night total w/ tax",
      "highlight": "Why this stay is a standout value"
    }},
    {{
      "type": "airbnb",
      "name": "Real-Style Local Apartment/Loft Description (Neighborhood)",
      "rating": "4.9★ (120)",
      "cost": 820,
      "priceType": "Est. {nights}-night total (all fees incl.)",
      "highlight": "Key balcony/kitchen/location perk"
    }},
    {{
      "type": "hotel",
      "name": "Real Upscale Boutique Hotel (Neighborhood)",
      "rating": "4.8★ (600)",
      "cost": 1150,
      "priceType": "Est. {nights}-night total w/ tax",
      "highlight": "Pool, rooftop, or historic charm perk"
    }}
  ],
  "itineraries": {{
    "relaxing": [
      ["Day 1 Title", "Daytime plan", "Evening plan"]
    ],
    "mixed": [
      ["Day 1 Title", "Daytime plan", "Evening plan"]
    ],
    "attractions": [
      ["Day 1 Title", "Daytime plan", "Evening plan"]
    ]
  }}
}}
Important: Every itinerary ("relaxing", "mixed", "attractions") MUST have exactly {nights} day arrays (each with [Title, Daytime, Evening]).
"""
    try:
        raw_dest = call_gemini_json(client, prompt)
        clean_dest = validate_and_normalize_destination(
            raw_dest, airports, today, index_seed=len(data["destinations"])
        )
        if clean_dest["id"] in existing_ids:
            print(f"[Info] Discovered duplicate id '{clean_dest['id']}', skipping append.")
            return False

        # Add new destination to the front or end of the catalog
        data["destinations"].append(clean_dest)

        # Keep catalog size bounded (default max 35 destinations)
        max_dest = int(data.get("meta", {}).get("maxDestinations", 35))
        if len(data["destinations"]) > max_dest:
            # Remove the oldest destination if we exceed maxDestinations
            oldest_i = min(
                range(len(data["destinations"]) - 1),
                key=lambda i: data["destinations"][i].get("lastUpdated", "2000-01-01"),
            )
            removed = data["destinations"].pop(oldest_i)
            print(f"[Job 2] Pruned oldest destination '{removed['name']}' to stay within cap ({max_dest}).")

        print(f"[Job 2] Added brand-new destination: {clean_dest['name']} ({len(clean_dest['stays'])} stays)!")
        return True
    except Exception as exc:
        print(f"[Warn] Job 2 discovery failed: {exc}")
        return False


def main() -> None:
    api_key = os.environ.get("GEMINI_API_KEY", "").strip()
    if not api_key:
        print("[Error] GEMINI_API_KEY environment variable is missing.", file=sys.stderr)
        sys.exit(1)

    if not os.path.exists(DATA_PATH):
        print(f"[Error] Could not find {DATA_PATH}.", file=sys.stderr)
        sys.exit(1)

    with open(DATA_PATH, "r", encoding="utf-8") as f:
        data = json.load(f)

    today = datetime.date.today().isoformat()
    airports = data.get("meta", {}).get("airports", DEFAULT_AIRPORTS)
    client = genai.Client(api_key=api_key)

    refreshed = refresh_oldest_destination(client, data, airports, today)
    discovered = discover_new_destination(client, data, airports, today)

    if not (refreshed or discovered):
        print("[Error] Both refresh and discovery jobs failed; leaving data/trips.json untouched.", file=sys.stderr)
        sys.exit(1)

    data.setdefault("meta", {})["lastUpdated"] = today
    data["meta"]["airports"] = airports

    # Atomic-style write with indentation so Git diffs stay clean and readable
    with open(DATA_PATH, "w", encoding="utf-8") as f:
        json.dump(data, f, indent=2, ensure_ascii=False)
        f.write("\n")

    print(f"[Done] Saved {len(data['destinations'])} destinations to {DATA_PATH} (Updated: {today}).")


if __name__ == "__main__":
    main()
