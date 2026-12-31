"""Download raw public data into .cache/ (skips files already there).

    .venv/bin/python scripts/fetch.py            # fetch what is missing
    .venv/bin/python scripts/fetch.py --refresh  # re-download everything

No API keys needed. Change the PERIOD constants to move the site to newer data.
"""
import csv, datetime as dt, io, json, pathlib, re, shutil, subprocess, sys, time, zipfile
import requests

YEAR_START, YEAR_END = "2025-12-01", "2026-12-01"   # crashes, 311: twelve full months
RIDE_START, RIDE_END = "2026-10-01", "2026-11-01"   # subway hourly counts: one month
# Clear summer mornings when a Landsat satellite passed over with no more than a tenth of the city under cloud, 2022 to 2026.
HEAT_DAYS = {"LC08_L2SP_013032": "20220619 20220806 20230809 20240827 20250611 20250729 20250830",
             "LC08_L2SP_014032": "20230731 20240717 20250602 20260723 20260808",
             "LC09_L2SP_013032": "20230801 20240702 20250603 20250822 20260708 20260809",
             "LC09_L2SP_014032": "20220704 20220720 20230723 20240810 20250728 20260613"}
TRASH_FROM, TRASH_TO, TRASH_YEAR = "2025 / 12", "2026 / 11", 2025      # collection: twelve full months. Where it went: the latest full year
TICKETS_YEAR, TICKETS_SET = 2026, "9mwx-gamw"            # parking tickets: the City's fiscal year, July 2025 to June 2026
TAP_FROM = 2021                                      # tap water tests: the latest five years in the file
BIKE_MONTH = "202610"                                # Citi Bike rides: a mild month, with schools and offices open
DOGS_YEAR = 2025                                     # the file calls this 2026, after the year it was made
JOBS_YEAR, RATS_FROM = 2024, "2023-12-01"            # commuting, and rat inspections: three twelve-month periods
OD_DATASET, OD_MONTH, OD_DAY = "28vm-gjqr", 10, "Wednesday"

# Census Reporter asks clients to identify themselves; keep this free of personal details.
HEADERS = {"User-Agent": "open-data-atlas-build/1.0"}

CACHE = pathlib.Path(__file__).resolve().parent.parent / ".cache"
NYC, NYS = "https://data.cityofnewyork.us/resource/", "https://data.ny.gov/resource/"
DCP = "https://services5.arcgis.com/GfwWNkhOj9bNBqoJ/arcgis/rest/services/"      # Department of City Planning
NCES = "https://nces.ed.gov/opengis/rest/services/"                              # National Center for Education Statistics
FIVE = "'36005','36047','36061','36081','36085'"                                  # the five counties
CANOPY_TREES = "https://zenodo.org/api/records/14053441/files/Trees_Centroids_Crown_Objects_2021.gdb.zip/content"
DEM_BOX, DEM_STEP, DEM_BLOCK = (-8268000, 4936000, -8204000, 5000000), 16, 1000      # web map metres; the step is about 12 metres on the ground
SEA_BOX = (-8284000, 4920000, -8188000, 5016000)                                   # wider by one block, so the sea does not stop at the city line
COUNTIES = {"005": "Bronx", "047": "Brooklyn", "061": "Manhattan", "081": "Queens", "085": "Staten Island"}
ACS_TABLES = "B01003,B19001,B19013,B03002,B25070,B25044,B08301,B15003"
# more neighborhood measures: poverty, birthplace, language, age, owning, crowding, commute time, internet
# General elections with results by election district, and the district map in use that year (City Planning's release letter).
# Ranked-choice primaries are left out: the Board publishes those only as citywide rounds.
ELECTIONS = [
    ("gov26", "2026/20261103General Election/00000500000Citywide Governor Lieutenant Governor Citywide EDLevel.csv", "26c"),
    ("mayor25", "2025/20251104General Election/00000100000Citywide Mayor Citywide EDLevel.csv", "25c"),
    ("pres24", "2024/20241105General Election/00000100000Citywide President Vice President Citywide EDLevel.csv", "24c"),
    ("gov22", "2022/20221108General Election/00000200000Citywide Governor Lieutenant Governor Citywide EDLevel.csv", "22c"),
    ("mayor21", "2021/20211102General Election/00000200000Citywide Mayor Citywide EDLevel.csv", "21d"),
    ("pres20", "2020/20201103General Election/00000100000Citywide President Vice President Citywide EDLevel.csv", "20d"),
] + [(f"prop25_{i}", f"2025/20251104General Election/0005{i:02}00000Citywide {name} Citywide EDLevel.csv", "25c") for i, name in enumerate([
    "Amendment to Allow Olympic Sports Complex In Essex County on State Forest Preserve Land",
    "Proposed Charter Amendment_ Fast Track Affordable Housing to Build More Affordable Housing Across the City",
    "Proposed Charter Amendment_ Simplify Review of Modest Housing and Infrastructure Projects",
    "Proposed Charter Amendment_ Establish an Affordable Housing Appeals Board with Council, Borough, and Citywide Representation ",
    "Proposed Charter Amendment_ Create a Digital City Map to Modernize City Operations",
    "Proposed Charter Amendment_ Move Local Elections to Presidential Election Years to Increase Voter Participation"], 1)   # the 2025 ballot proposals
] + [(f"prop26_{i}", f"2026/20261103General Election/0005{i:02}00000Citywide {name} Citywide EDLevel.csv", "26c") for i, name in enumerate([
    "Proposed Charter Amendment Speed Up Process for Granting a Revocable Consent to Use Public Space",
    "Proposed Charter Amendment Reduce City Contractor Paperwork; Require Regular Meetings of Procurement Policy Board",
    "Proposed Charter Amendment Speed Up Street Safety Projects, Disposition of Unused City Property, Office Leasing",
    "Proposed Charter Amendment Simplify Building Permitting and Move Waterfront Permitting to Department of Buildings",
    "Proposed Charter Amendment Set Contribution Targets for Rainy Day Fund to Promote Sufficient Budgetary Reserves"], 1)]   # the 2026 charter amendments
SAFETY_FROM, SAFETY_TO = "2025-10-01T00:00:00", "2026-09-30T23:59:59"   # the last twelve months the response time files had when downloaded
ACS_MORE = "C17002,B05002,C16002,B01001,B25003,B25014,B08303,B28002"
# Origins, for the map of ethnic communities: Hispanic origin, Asian groups, ancestry, language at home, and place of birth
ACS_ORIGINS = "B03001,B02018,B04006,C16001,B05006"
# Ferries to New Jersey and the Statue of Liberty: each stretch of water, by its number in OpenStreetMap, with who runs it.
FERRY_LEGS = {"NY Waterway": [110602948, 207411163, 207411168, 285554297, 285578513, 285585246, 452146009, 452146010, 452146011, 578679495, 718436922, 718436924, 1097596937, 1119734896, 1119734897, 1119734898],
              "Seastreak": [207411167, 717443319, 941482366, 1081976898, 1081976899, 1081976900, 1448293181, 1448500557, 1448500558, 1448500559],
              "Liberty Landing Ferry": [718436925], "Statue City Cruises": [44165015, 44165017, 47517719, 47518171, 195144475]}
FERRY_FROM, FERRY_TO, BEACH_YEAR = "2025-11-01", "2026-11-01", 2026      # ferry boardings: twelve full months. Beach visits: one summer
COMPLAINTS = ["Noise - Residential", "HEAT/HOT WATER", "Illegal Parking", "Rodent", "Street Condition",
              "Dirty Condition", "Illegal Dumping"]


BIRD_YEARS = "2021,2025"
EBIRD = "4fa7b334-ce0d-4e88-aaae-2e0c138d049e"      # the eBird Observation Dataset, which Cornell shares openly through GBIF


def birds():
    """For each birding place and month: the number of checklists, and how many of them list each species. One small file per place, so it can pick up where it stopped."""
    from concurrent.futures import ThreadPoolExecutor
    folder = CACHE / "birds"
    folder.mkdir(exist_ok=True)

    def ask(**params):
        for wait in (2, 5, 15, 40, 0):
            try:
                r = requests.get("https://api.gbif.org/v1/occurrence/search", params={"datasetKey": EBIRD, "taxonKey": 212, "year": BIRD_YEARS, "limit": 0, **params}, headers=HEADERS, timeout=90)
                r.raise_for_status()
                return r.json()
            except requests.RequestException as e:
                if not wait or getattr(e.response, "status_code", 0) == 400:
                    raise
                time.sleep(wait)
    counts = lambda d: {c["name"]: c["count"] for f in d["facets"] for c in f["counts"]}

    def month(job):
        ids, m = job
        d = ask(locality=ids, month=m, facet="speciesKey", facetLimit=1000)
        lists, (first, last) = {}, map(int, BIRD_YEARS.split(","))
        for year in range(first, last + 1) if d["count"] > 60000 else [BIRD_YEARS]:        # GBIF pages through 10,000 checklists at most, so busy months go year by year
            step, page = 0, [1] * 1000
            while len(page) == 1000 and d["count"]:       # a full page means there may be another
                page = counts(ask(locality=ids, month=m, year=year, facet="eventId", facetLimit=1000, facetOffset=step))
                lists.update(page)
                step += 1000
        assert sum(lists.values()) == d["count"], (ids[0], m)
        return {"lists": len(lists), "records": d["count"], "species": counts(d)}

    keys = set()
    with ThreadPoolExecutor(4) as pool:
        for name, place in json.loads((pathlib.Path(__file__).parent / "bird_places.json").read_text())["places"].items():
            path = folder / (re.sub(r"[^a-z]+", "-", name.lower()).strip("-") + ".json")
            if not path.exists() or "--refresh" in sys.argv:
                path.write_text(json.dumps(list(pool.map(month, [(place["ids"], m) for m in range(1, 13)]))))
                print("birds:", name, flush=True)
            keys |= {k for m in json.loads(path.read_text()) for k in m["species"]}
        path = folder / "_species.json"
        known = json.loads(path.read_text()) if path.exists() else {}
        def named(k):
            # GBIF joins some species that eBird splits, so take the name most local records use, not the first
            rs = ask(speciesKey=k, limit=100, stateProvince="New York", decimalLatitude="40.49,40.92", decimalLongitude="-74.27,-73.69")["results"]
            names = [r.get("vernacularName") for r in rs if r.get("vernacularName")]
            return k, [max(sorted(set(names)), key=names.count, default=None), rs[0]["species"], rs[0].get("order"), rs[0].get("family")]
        known.update(pool.map(named, sorted(keys - set(known))))
        path.write_text(json.dumps(known))


def bird_photos(latins):
    """The lead photo of each bird's Wikipedia article, with who took it and its license. Only photos that anyone may reuse."""
    folder = CACHE / "bird_photos"
    folder.mkdir(exist_ok=True)
    path = folder / "_credits.json"
    known = json.loads(path.read_text()) if path.exists() else {}
    def wiki(host, **params):
        for wait in (3, 10, 30, 0):
            r = requests.get(f"https://{host}/w/api.php", params={"action": "query", "format": "json", "formatversion": 2, **params}, headers=HEADERS, timeout=60)
            if r.ok or not wait:
                r.raise_for_status()
                return r.json()["query"]
            time.sleep(wait)
    # GBIF keeps these with their European cousins, whose articles show a different-looking bird
    title = {"Anas crecca": "Green-winged teal", "Circus cyaneus": "Northern harrier"}
    todo = [n for n in latins if n not in known]
    for i in range(0, len(todo), 50):
        names = todo[i:i + 50]
        q = wiki("en.wikipedia.org", titles="|".join(title.get(n, n) for n in names), redirects=1, prop="pageimages", piprop="name", pilimit=50, pilicense="free")
        moved = {r["from"]: r["to"] for k in ("normalized", "redirects") for r in q.get(k, [])}
        pages = {p["title"]: p for p in q["pages"]}
        files = {}
        for n in names:
            t = title.get(n, n)
            while t in moved:
                t = moved[t]
            if pages.get(t, {}).get("pageimage"):
                files["File:" + pages[t]["pageimage"].replace("_", " ")] = (n, t)
        for p in wiki("commons.wikimedia.org", titles="|".join(files), prop="imageinfo", iiprop="extmetadata|url|size", iiurlwidth=500)["pages"]:
            if p["title"] in files and p.get("imageinfo"):
                n, article = files[p["title"]]
                info, meta = p["imageinfo"][0], p["imageinfo"][0]["extmetadata"]
                known[n] = {"article": article, "file": p["title"], "url": info["thumburl"], "page": info["descriptionurl"], "by": meta.get("Artist", {}).get("value", ""), "license": meta.get("LicenseShortName", {}).get("value", "")}
        path.write_text(json.dumps(known, ensure_ascii=False, indent=1))
    for n, k in known.items():
        out = folder / (n.lower().replace(" ", "-") + ".jpg")
        if not out.exists():
            for wait in (5, 20, 60, 0):
                r = requests.get(k["url"], headers=HEADERS, timeout=60)
                if r.ok or not wait:
                    break
                time.sleep(wait)
            r.raise_for_status()
            out.write_bytes(r.content)
            time.sleep(.15)


def get(name, url, **params):
    path = CACHE / name
    if path.exists() and "--refresh" not in sys.argv:
        return print(f"  have {name}")
    params = {"$" + k: v for k, v in params.items()} if "/resource/" in url else params
    for wait in (20, 60, 180, None):                 # busy public servers ask to be retried, waiting longer each time
        r = requests.get(url, params=params, headers=HEADERS, stream=True, timeout=900)
        if r.status_code not in (429, 502, 503, 504) or wait is None:
            break
        r.close()
        print(f"  busy {name}: retrying in {wait} s", flush=True)
        time.sleep(wait)
    with r:
        if r.status_code != 200:
            raise SystemExit(f"{name}: HTTP {r.status_code} {r.text[:400]}")
        tmp = path.with_suffix(".part")
        with tmp.open("wb") as f:
            for chunk in r.iter_content(1 << 20):
                f.write(chunk)
        tmp.rename(path)
    print(f"  got  {name}  {path.stat().st_size / 1e6:.1f} MB", flush=True)


GATEWAY = ["Floyd Bennett Field", "Jamaica Bay Wildlife Refuge", "Jacob Riis Park", "Fort Tilden", "Breezy Point", "Canarsie Pier",
           "Plumb Beach", "Fort Wadsworth", "Great Kills Park", "Miller Field"]


def gateway_places():
    """Where the main parts of Gateway National Recreation Area are, from the City's address search, to name them on the map."""
    path = CACHE / "gateway_places.json"
    if path.exists() and "--refresh" not in sys.argv:
        return print("  have gateway_places.json")
    out = []
    for name in GATEWAY:
        f = requests.get("https://geosearch.planninglabs.nyc/v2/search", params={"text": name, "size": 1}, headers=HEADERS, timeout=60).json()["features"]
        out.append({"name": name, "ll": f[0]["geometry"]["coordinates"] if f else None, "found": f[0]["properties"]["label"] if f else None})
        time.sleep(0.2)
    path.write_text(json.dumps(out, indent=1))
    print(f"  got  gateway_places.json  {sum(1 for x in out if x['ll'])} of {len(out)} places")


def placed(name, address):
    """Fill in missing coordinates in a downloaded list with the City's address search. Rows that have them are left alone."""
    path = CACHE / name
    rows, fixed = json.loads(path.read_text()), 0
    for r in rows:
        if not r.get("latitude"):
            hit = requests.get("https://geosearch.planninglabs.nyc/v2/search", params={"text": address(r), "size": 1}, headers=HEADERS, timeout=60).json()["features"]
            if hit:
                r["longitude"], r["latitude"] = map(str, hit[0]["geometry"]["coordinates"])
                r["placed_from"] = hit[0]["properties"]["label"]
                fixed += 1
    if fixed:
        path.write_text(json.dumps(rows))
        print(f"  placed {fixed} rows of {name} by address")


def inspected_places():
    """Where the restaurants with no location in the Health Department's file are, from the City's address search. Only a match on both house number and borough counts."""
    from concurrent.futures import ThreadPoolExecutor
    path = CACHE / "inspected_places.json"
    if path.exists() and "--refresh" not in sys.argv:
        return print("  have inspected_places.json")
    todo = {}
    for r in csv.DictReader((CACHE / "inspections.csv").open(newline="")):
        if float(r["latitude"] or 0) < 40 and r["building"].strip(" 0") and r["street"].strip():
            todo[r["camis"]] = (r["building"].strip(), " ".join(r["street"].split()), r["boro"], r["zipcode"])

    def look(item):
        camis, (number, street, boro, code) = item
        r = requests.get("https://geosearch.planninglabs.nyc/v2/search", params={"text": f"{number} {street}, {boro if boro != '0' else ''} {code}", "size": 1}, headers=HEADERS, timeout=60)
        f = (r.json().get("features") or [None])[0] if r.ok else None
        p = f and f["properties"]
        if f and p.get("housenumber", "").replace("-", "") == number.replace("-", "") and boro in ("0", p.get("borough")):
            return camis, {"ll": f["geometry"]["coordinates"], "boro": p["borough"], "found": p["label"]}
    with ThreadPoolExecutor(4) as pool:
        out = dict(x for x in pool.map(look, todo.items()) if x)
    path.write_text(json.dumps(out, indent=1))
    print(f"  got  inspected_places.json  {len(out)} of {len(todo)} placed")


def precinct_places():
    """Each precinct station's address, from the NYPD's list, placed on the map by the City's address search."""
    import html, re
    path = CACHE / "precinct_places.json"
    if path.exists() and "--refresh" not in sys.argv:
        return print("  have precinct_places.json")
    page = (CACHE / "precinct_list.html").read_text(errors="replace")
    rows = re.findall(r'precincts/([a-z0-9-]+)-precinct\.page">([^<]+)</a></td>\s*<td[^>]*>([^<]*)</td>\s*<td data-label="Address">([^<]+)</td>', page)
    assert len(rows) >= 77, len(rows)
    out = []
    for slug, name, phone, address in rows:
        name, address = html.unescape(name).strip(), html.unescape(address).strip()
        n = int(re.match(r"\d+", slug)[0]) if slug[0].isdigit() else {"central-park": 22, "midtown-south": 14, "midtown-north": 18}[slug]
        boro = "Manhattan" if n < 40 else "Bronx" if n < 60 else "Brooklyn" if n < 100 else "Queens" if n < 120 else "Staten Island"
        look = re.sub(r"^(\d+)-(\d)\b", r"\1-0\2", address.replace(" 1/2", ""))     # "64-2 Catalpa" is 64-02; "19 1/2 Pitt" is found as 19
        r = requests.get("https://geosearch.planninglabs.nyc/v2/search", params={"text": f"{look}, {boro}", "size": 1}, headers=HEADERS, timeout=60).json()
        f = (r.get("features") or [None])[0]
        out.append({"p": n, "name": name, "slug": slug, "phone": phone.strip(), "at": address, "boro": boro,
                    "ll": f and f["geometry"]["coordinates"], "found": f and f["properties"].get("label")})
        time.sleep(0.2)
    path.write_text(json.dumps(out, indent=1))
    print(f"  got  precinct_places.json  {len(out)} stations")


def get_museum(name, url):
    """The State Museum's server leaves out part of its certificate chain. curl can fill the gap and still check it; Python cannot."""
    path = CACHE / name
    if path.exists() and "--refresh" not in sys.argv:
        return print(f"  have {name}")
    tmp = path.with_suffix(".part")
    subprocess.run(["curl", "-sSfL", "-A", HEADERS["User-Agent"], "-o", str(tmp), url], check=True)
    tmp.rename(path)
    print(f"  got  {name}  {path.stat().st_size / 1e6:.1f} MB", flush=True)


class Remote(io.RawIOBase):
    """A file on a server, read a piece at a time, so a small part of a large archive can be taken without the rest."""

    def __init__(self, url):
        self.url, self.at = url, 0
        self.size = int(requests.head(url, headers=HEADERS, allow_redirects=True, timeout=60).headers["Content-Length"])

    def seekable(self): return True
    def readable(self): return True
    def tell(self): return self.at

    def seek(self, to, whence=0):
        self.at = to + (0, self.at, self.size)[whence]
        return self.at

    def readinto(self, buf):
        end = min(self.size, self.at + len(buf))
        if self.at >= end:
            return 0
        for wait in (2, 5, 15, 30, 60, None):
            try:
                r = requests.get(self.url, headers=HEADERS | {"Range": f"bytes={self.at}-{end - 1}"}, timeout=120)
                if r.status_code == 206 and len(r.content) == end - self.at:
                    break
                why = f"HTTP {r.status_code}, {len(r.content)} bytes"
            except requests.RequestException as e:
                why = e
            if wait is None:
                raise OSError(f"{self.url}: {why}")
            time.sleep(wait)
        buf[:end - self.at] = r.content
        self.at = end
        return len(r.content)


def get_art_places():
    """Find each street address in the hand-picked list of art places. Rows that already give a position are left alone."""
    path = CACHE / "art_places.json"
    rows = [r["at"] for r in csv.DictReader((CACHE.parent / "scripts/art_places.csv").open(), delimiter="|", quoting=csv.QUOTE_NONE)]
    todo = [a for a in rows if not re.fullmatch(r"[-\d.]+,[-\d.]+", a)]
    have = json.loads(path.read_text()) if path.exists() and "--refresh" not in sys.argv else {}
    for a in todo:
        if a not in have:
            r = requests.get("https://geosearch.planninglabs.nyc/v2/search", params={"text": a, "size": 1}, headers=HEADERS, timeout=60)
            r.raise_for_status()
            hit = r.json()["features"][0]
            have[a] = {"label": hit["properties"]["label"], "ll": hit["geometry"]["coordinates"]}
            time.sleep(.2)
    path.write_text(json.dumps(have, indent=1))
    print(f"  art  {len(todo)} addresses")


def get_canopy_trees():
    """The tree points from The Nature Conservancy's 2021 laser scan: about 45 MB of a 2 GB archive. The crown outlines are skipped."""
    path = CACHE / "canopy_trees.gdb"
    if path.exists() and "--refresh" not in sys.argv:
        return print(f"  have {path.name}")
    tmp = CACHE / "canopy_trees.part"
    for old in (tmp, path):
        shutil.rmtree(old, ignore_errors=True)
    tmp.mkdir()
    with zipfile.ZipFile(io.BufferedReader(Remote(CANOPY_TREES), 4 << 20)) as zf:
        for i in zf.infolist():
            name = i.filename.rsplit("/", 1)[-1]
            if name and not name.startswith(("a0000000a", "a0000000b")):        # the two layers of crown shapes
                (tmp / name).write_bytes(zf.read(i))
    tmp.rename(path)
    print(f"  got  {path.name}", flush=True)


def get_zoning(layer, field):
    """City Planning serves its zoning boundaries 2,000 at a time. Join the pages into one file."""
    path = CACHE / f"{layer}.geojson"
    if path.exists() and "--refresh" not in sys.argv:
        return print(f"  have {path.name}")
    url, feats = f"{DCP}{layer}/FeatureServer/0", []
    info = requests.get(url, params={"f": "json"}, headers=HEADERS, timeout=120).json()
    while True:
        r = requests.get(url + "/query", headers=HEADERS, timeout=300, params=dict(where="1=1", outFields=field, outSR=4326, f="geojson",
                         orderByFields="OBJECTID", resultOffset=len(feats), resultRecordCount=1000))
        page = r.json()
        if "features" not in page:
            raise SystemExit(f"{layer}: {str(page)[:400]}")
        if not page["features"]:
            break
        feats += page["features"]
    total = requests.get(url + "/query", params=dict(where="1=1", returnCountOnly="true", f="json"), headers=HEADERS, timeout=120).json()["count"]
    if len(feats) != total:
        raise SystemExit(f"{layer}: got {len(feats)} of {total} shapes")
    edited = dt.datetime.fromtimestamp(info["editingInfo"]["dataLastEditDate"] / 1000, dt.timezone.utc).date().isoformat()
    path.write_text(json.dumps({"type": "FeatureCollection", "edited": edited, "features": feats}))
    print(f"  got  {path.name}  {path.stat().st_size / 1e6:.1f} MB", flush=True)


SHEDS_ON = "2026-12-22"                    # the day of the City's list of sidewalk sheds

ENERGY_YEAR = 2025                         # the latest year of energy reports


def energy():
    """Yearly energy reports from owners of large buildings."""
    get("energy.csv", NYC + "5zyy-y8am.csv", limit=100000, where=f"report_year={ENERGY_YEAR}", select="property_id,nyc_building_identification,address_1,largest_property_use_type,"
        "energy_star_score,site_eui_kbtu_ft,site_energy_use_kbtu,electricity_use_grid_purchase,natural_gas_use_kbtu,district_steam_use_kbtu,fuel_oil_1_use_kbtu,fuel_oil_2_use_kbtu,"
        "fuel_oil_4_use_kbtu,fuel_oil_5_6_use_kbtu,total_location_based_ghg,property_gfa_calculated,multifamily_housing_total,alert_energy_meter_has_less,estimated_values_energy")


def sheds():
    """Sidewalk sheds: the City's daily list of those with a permit, then the other work permits, job types, and facade reports for the same buildings."""
    get("sheds.csv", "https://nycdob.github.io/ActiveShedPermits/data/Active_Sheds2.csv")
    get("shed_permits.csv", NYC + "rbx6-tga4.csv", limit=200000, select="bin,bbl,job_filing_number,work_type,job_description,issued_date",
        where="work_type not in('Sidewalk Shed','Construction Fence','Supported Scaffold','Suspended Scaffold','Sign','Antenna','Solar','Curb Cut')"
              f" and expired_date>='{SHEDS_ON}' and permit_status!='Signed-off'")
    get("shed_jobs.csv", NYC + "w9ak-ipjd.csv", limit=200000, select="job_filing_number,job_type",
        where="job_type in('New Building','Full Demolition','ALT-CO - New Building with Existing Elements to Remain') and first_permit_date is not null")
    get("shed_old_jobs.csv", NYC + "ipu4-2q9a.csv", limit=50000, select="bin__,job_type",
        where="job_type in('NB','A1','DM') and permit_type in('NB','AL','DM') and permit_status='ISSUED' and expiration_date like '%/2027'")
    get("shed_facades.csv", NYC + "xubg-57si.csv", limit=100000, select="bin,cycle,current_status,filing_status,filing_date,submitted_on", where="cycle in('9','10')")


UPKEEP_FROM, UPKEEP_ON = "2024-01-01", "2026-12-29"      # housing violations found since the first date and still open on the second


def trash():
    """What the Sanitation Department collects in each district, where each kind goes first, and where trash ends up."""
    get("trash_tons.csv", NYC + "ebb7-mvp5.csv", limit=5000, order="month,communitydistrict", where=f"month>='{TRASH_FROM}' and month<='{TRASH_TO}'")
    get("trash_vendors.csv", NYC + "fpv2-r9br.csv", limit=100, select="districtcode,ref_curb_pri,ref_curb_sec,pap_curb_pri,mgp_curb_pri,org_curb_pri")
    get("trash_stops.csv", NYC + "mf9g-zhbw.csv", limit=100, select="name,label,address,city,state,swm_facility_id,point")
    get("trash_ends.csv", NYC + "ufxk-pq9j.csv", limit=100, select="name,unique_id,type,borough_city,state,latitude,longitude")
    get("trash_received.csv", NYC + "6r9j-qrwz.csv", limit=1000, where=f"calendar_year='{TRASH_YEAR}'")
    get("trash_routes.csv", NYC + "99xv-he3n.csv", limit=1000, where=f"calendar_year='{TRASH_YEAR}'")


def dogs():
    """Dogs with a license that was active at some point in the year, and fenced dog runs in parks."""
    get("dogs.csv", NYC + "nu7n-tubp.csv", limit=300000, order=":id", where=f"extract_year='{DOGS_YEAR + 1}'", select="animalname,animalgender,animalbirth,breedname,zipcode,licenseissueddate,licenseexpireddate")
    get("dog_runs.geojson", NYC + "hxx3-bwgv.geojson", limit=1000)


def honors():
    """Streets, corners, and parks that the City Council named after someone or something, with why."""
    # The open data files cut every biography at 254 characters, so this reads the layers behind the City's own public map.
    base = "https://services6.arcgis.com/yG5s3afENB5iO9fj/arcgis/rest/services/survey123_{}_results/FeatureServer/0/query"
    for name, layer, pages in (("corners", "84951e642e3a49998a9cfba407142ac5", 4), ("streets", "da9c3d28841f484e8cd88f960513d183", 3)):
        for i in range(pages):
            get(f"honors_{name}_{i}.geojson", base.format(layer), where="1=1", outFields="enactment_date,new_name,present_name,limits,biographical_information",
                orderByFields="objectid", resultOffset=1000 * i, resultRecordCount=1000, outSR=4326, f="geojson")


def landmarks():
    """Protected buildings, the districts and sites they belong to, and landmark interiors."""
    get("landmark_buildings.csv", NYC + "gpmc-yuvp.csv", limit=60000, order="bin", select="bin,bbl,des_addres,date_combo,arch_build,style_prim,build_type,build_nme,hist_dist,lm_orig,lm_new")
    get("landmark_districts.geojson", NYC + "skyk-mpzq.geojson", limit=1000)
    get("landmark_sites.geojson", NYC + "buis-pvji.geojson", limit=5000)
    get("landmark_scenic.geojson", NYC + "qexa-qpj6.geojson", limit=100)
    get("landmark_records.csv", NYC + "ncre-qhxs.csv", limit=100000, order="lp_number,bin_number", select="lp_number,lm_name,lm_type,most_curre,status,last_actio,desdate,bin_number,latitude,longitude", where="lm_type='Interior Landmark'")


def tickets():
    """Parking tickets by block and kind, and by block and hour. The City's street network turns its street codes into places."""
    from concurrent.futures import ThreadPoolExecutor
    # Cameras write V and M tickets. Most are for driving, and the rest do not say which block they came from.
    placed = "issuing_agency not in('V','M') and street_code1!='0' and street_code2!='0' and street_code3!='0'"
    block = "violation_county as b,street_code1 as s1,street_code2 as s2,street_code3 as s3"
    get("tickets_kinds.csv", NYC + TICKETS_SET + ".csv", limit=5000000, select=block + ",violation_code as v,count(*) as n", where=placed, group="b,s1,s2,s3,v")
    get("tickets_hours.csv", NYC + TICKETS_SET + ".csv", limit=5000000, select=block + ",substring(violation_time,1,2) as h,substring(violation_time,5,1) as p,count(*) as n", where=placed, group="b,s1,s2,s3,h,p")
    get("tickets_times.csv", NYC + TICKETS_SET + ".csv", limit=500000, select="issuing_agency as a,violation_code as v,substring(violation_time,1,2) as h,substring(violation_time,5,1) as p,date_extract_dow(issue_date) as d,count(*) as n", group="a,v,h,p,d")
    get("ticket_codes.csv", NYC + "ncbg-6agr.csv", limit=1000)
    path = CACHE / "lion.json"
    if path.exists() and "--refresh" not in sys.argv:
        return print("  have lion.json")
    url = DCP + "LION/FeatureServer/0/query"
    n = requests.get(url, params={"where": "1=1", "returnCountOnly": "true", "f": "json"}, headers=HEADERS, timeout=60).json()["count"]

    def page(at):
        for wait in (3, 10, 30, 0):
            r = requests.get(url, params={"where": "1=1", "outFields": "Street,StreetCode,SAFStreetCode,FeatureTyp,SegmentID,NodeIDFrom,NodeIDTo,LBoro,RBoro", "orderByFields": "OBJECTID", "resultOffset": at, "resultRecordCount": 2000, "outSR": 4326, "geometryPrecision": 6, "f": "json"}, headers=HEADERS, timeout=120)
            if r.ok and "features" in r.json():
                return [[*x["attributes"].values(), x.get("geometry", {}).get("paths", [])] for x in r.json()["features"]]
            if not wait:
                raise SystemExit(f"lion: HTTP {r.status_code} {r.text[:200]}")
            time.sleep(wait)
    with ThreadPoolExecutor(6) as pool:
        out = [x for p in pool.map(page, range(0, n, 2000)) for x in p]
    assert len(out) == n, (len(out), n)
    path.write_text(json.dumps(out))
    print(f"  got  lion.json  {path.stat().st_size / 1e6:.1f} MB")


def tap():
    """Lead in tap water: tests that residents asked for."""
    get("tap.csv", NYC + "k5us-nav4.csv", limit=200000, order="kit_id", where=f"date_collected>='{TAP_FROM}-01-01'")


def outdoor():
    """Restaurants with a license for tables on the sidewalk or in the roadway."""
    get("outdoor.csv", NYC + "fpeh-f7ci.csv", limit=20000, order=":id", select="business_legal_name,assumed_name_s,street,borough,postcode,license_type,license_status,license_issue_date,license_expiration_date,latitude,longitude,bin,bbl")


def upkeep():
    """Hazardous housing violations that are still open, every building the housing department inspects, and the companies registered as owners."""
    for year in range(int(UPKEEP_FROM[:4]), int(UPKEEP_ON[:4]) + 1):
        for kind in "BC":
            get(f"upkeep_{year}{kind}.csv", NYC + "wvxf-dwi5.csv", limit=600000, order="violationid", select="violationid,buildingid,ordernumber,inspectiondate",
                where=f"violationstatus='Open' and class='{kind}' and inspectiondate between '{year}-01-01' and '{min(str(year) + '-12-31', UPKEEP_ON)}'")
    get("upkeep_buildings.csv", NYC + "kj4p-ruqc.csv", limit=500000, order="buildingid", where="recordstatus='Active' and lifecycle='Building'",
        select="buildingid,bin,boroid,block,lot,housenumber,streetname,managementprogram,legalclassa,legalclassb,registrationid")
    # Company names only. The same list names individual people, which this site has no reason to repeat.
    get("upkeep_owners.csv", NYC + "feu5-w2e2.csv", limit=500000, order="registrationcontactid", select="registrationid,type,corporationname",
        where="type in('CorporateOwner','Agent') and corporationname is not null")


def response():
    """How long firefighters, ambulances, and police took to arrive, by precinct and hour of the day."""
    for name, data, where in (("fire_times.csv", "8m42-w767", "incident_classification_group='Structural Fires'"),
                              ("ems_times.csv", "76xm-jjuj", "initial_severity_level_code in ('1','2','3')")):     # the City's "life-threatening" calls
        get(name, NYC + f"{data}.csv", limit=1000000, select="policeprecinct,date_extract_hh(incident_datetime) as hour,incident_response_seconds_qy,count(*) as n",
            where=f"{where} AND valid_incident_rspns_time_indc='Y' AND incident_datetime between '{SAFETY_FROM}' and '{SAFETY_TO}'",
            group="policeprecinct,hour,incident_response_seconds_qy", order="policeprecinct,hour,incident_response_seconds_qy")
    for name, data in (("police_times_old.csv", "d6zx-ckhd"), ("police_times_new.csv", "n2zq-pubd")):     # past years, and this year
        get(name, NYC + f"{data}.csv", limit=1000000, order="cad_evnt_id", select="cad_evnt_id,nypd_pct_cd,typ_desc,add_ts,arrivd_ts",
            where=f"cip_jobs='Critical' AND add_ts between '{SAFETY_FROM}' and '{SAFETY_TO}'")


SALES_KINDS = {"one": ("01",), "two": ("02", "03"), "condo": ("04", "12", "13", "15"), "coop": ("09", "10", "17")}     # the City's building categories, by number
SALES_FROM, SALES_TO = "2025-12-01", "2026-11-30"                # the latest year on record


def sales():
    """Home sales since 2016, and what is needed to place the newest ones, which come without coordinates."""
    kinds = " or ".join(f"starts_with(building_class_category,'{c}')" for v in SALES_KINDS.values() for c in v)
    cols = "borough,building_class_category as c,block,lot,address,gross_square_feet as sqft,year_built,sale_price,sale_date"
    for y in range(2016, 2026):
        get(f"sales_{y}.csv", NYC + "w2pb-icbu.csv", limit=300000, order=":id", select=cols + ",latitude,longitude", where=f"sale_date between '{y}-01-01' and '{y}-12-31' and sale_price>=50000 and ({kinds})")
    get("sales_new.csv", NYC + "usep-8jbt.csv", limit=300000, order=":id", select=cols, where=f"sale_date>='2026-01-01' and sale_price>=50000 and ({kinds})")
    get("sales_lots.csv", NYC + "64uk-42ks.csv", limit=1500000, order="bbl", select="bbl,latitude,longitude")
    get("sales_units.csv", NYC + "eguu-7ie3.csv", limit=1500000, order=":id", select="unit_bbl,condo_key")
    get("sales_condos.csv", NYC + "p8u6-a6it.csv", limit=100000, order=":id", select="condo_key,condo_base_bbl,condo_billing_bbl")
    for a, b in ((2016, 2020), (2021, 2026)):                    # consumer prices around New York, to compare old prices with new ones
        get(f"prices_{a}.json", "https://api.bls.gov/publicAPI/v2/timeseries/data/CUURS12ASA0", startyear=a, endyear=b)


NIGHTS = [dt.date(2026, 9, 11) + dt.timedelta(7 * i) for i in range(11) if i != 7]        # ten ordinary Fridays from September through November: no Labor Day, Halloween, or Thanksgiving
NOISE_FROM, NOISE_TO = "2025-12-01", "2026-12-01"


def night():
    """Places licensed to serve drinks, subway riders on weekend nights, and noise complaints about bars."""
    get("night_places.csv", NYS + "9s3h-dpkz.csv", limit=50000, order="licensepermitid", select="class,legalname,dba,actualaddressofpremises as address,premisescounty as county,originalissuedate as since,georeference",
        where="premisescounty in ('New York','Kings','Queens','Bronx','Richmond') and type='1'")
    for d in NIGHTS:
        get(f"night_rides_{d}.csv", NYS + "5wq4-mkjj.csv", limit=100000, select="station_complex_id,transit_timestamp as t,sum(ridership) as n", group="station_complex_id,t",
            where=f"transit_timestamp between '{d}T18:00:00' and '{d + dt.timedelta(2)}T04:59:59'")
    get("night_noise.csv", NYC + "erm2-nwe9.csv", limit=200000, order="created_date", select="created_date,latitude,longitude,descriptor",
        where=f"complaint_type='Noise - Commercial' and location_type='Club/Bar/Restaurant' and created_date>='{NOISE_FROM}' and created_date<'{NOISE_TO}'")


def main():
    CACHE.mkdir(exist_ok=True)
    get("nta.geojson", NYC + "9nt8-h7nd.geojson", limit=500)
    get("tracts.geojson", NYC + "63ge-mke6.geojson", limit=5000)
    get("evac.geojson", NYC + "epne-qv9x.geojson", limit=50)
    get("stations.json", NYS + "39hk-dx4f.json", limit=1000)
    get("gtfs_subway.zip", "https://rrgtfsfeeds.s3.amazonaws.com/gtfs_subway.zip")
    for fips in COUNTIES:
        get(f"acs_{fips}.json", "https://api.censusreporter.org/1.0/data/show/acs2024_5yr",
            table_ids=ACS_TABLES, geo_ids=f"140|05000US36{fips}")
        get(f"pov_{fips}.json", "https://api.censusreporter.org/1.0/data/show/acs2024_5yr",
            table_ids="C17002", geo_ids=f"140|05000US36{fips}")
    get("acs_city.json", "https://api.censusreporter.org/1.0/data/show/acs2024_5yr",
        table_ids=ACS_TABLES, geo_ids="16000US3651000")
    for fips in COUNTIES:
        get(f"acsmore_{fips}.json", "https://api.censusreporter.org/1.0/data/show/acs2024_5yr",
            table_ids=ACS_MORE, geo_ids=f"140|05000US36{fips}")
    for fips in ("005", "047", "061", "081", "085"):
        for table in ACS_ORIGINS.split(","):
            get(f"origins_{table}_{fips}.json", "https://api.censusreporter.org/1.0/data/show/acs2024_5yr", table_ids=table, geo_ids=f"140|05000US36{fips}")
    get("acsmore_city.json", "https://api.censusreporter.org/1.0/data/show/acs2024_5yr",
        table_ids=ACS_MORE, geo_ids="16000US3651000")
    day, end = (dt.date.fromisoformat(d) for d in (RIDE_START, RIDE_END))
    while day < end:   # one request per day: the same query over a whole month times out
        get(f"hourly_{day}.csv", NYS + "5wq4-mkjj.csv", limit=20000,
            select="station_complex_id,date_extract_hh(transit_timestamp) as hour,sum(ridership) as rides",
            where=f"transit_timestamp between '{day}T00:00:00' and '{day}T23:59:59'", group="station_complex_id,hour")
        day += dt.timedelta(1)
    get("crashes.csv", NYC + "h9gi-nx95.csv", limit=300000,
        select="crash_date,crash_time,latitude,longitude,number_of_persons_injured as inj,number_of_persons_killed as killed,"
               "number_of_pedestrians_injured as ped_i,number_of_pedestrians_killed as ped_k,"
               "number_of_cyclist_injured as cyc_i,number_of_cyclist_killed as cyc_k",
        where=f"crash_date>='{YEAR_START}' and crash_date<'{YEAR_END}' and (number_of_persons_injured>0 or number_of_persons_killed>0)")
    types = ",".join(f"'{c}'" for c in COMPLAINTS)
    get("c311.csv", NYC + "erm2-nwe9.csv", limit=2000000,
        select="complaint_type,round(latitude,4) as lat,round(longitude,4) as lon,count(*) as n",
        where=f"created_date>='{YEAR_START}' and created_date<'{YEAR_END}' and complaint_type in ({types})",
        group="complaint_type,lat,lon")
    get("trees.csv", NYC + "hn5i-inap.csv", limit=1500000, select="geometry,dbh,genusspecies",
        where="tpstructure='Full' and tpcondition!='Dead'")
    get_canopy_trees()                                           # Central Park is missing from the City's list
    get("pluto.csv", NYC + "64uk-42ks.csv", limit=1500000,
        select="latitude,longitude,yearbuilt,numbldgs,unitsres,numfloors,landuse")
    get("buildings.csv", NYC + "5zhs-2jue.csv", limit=2000000,   # about a million outlines, so this one is slow
        select="the_geom,construction_year,feature_code,name,bin", order="objectid")
    # which lot each building stands on, and how many homes each lot has
    get("building_lots.csv", NYC + "5zhs-2jue.csv", limit=2000000, select="bin,mappluto_bbl,height_roof", where="feature_code='2100'", order="objectid")
    get("lot_homes.csv", NYC + "64uk-42ks.csv", limit=1500000, select="bbl,latitude,longitude,unitsres", where="unitsres>0")
    for layer, field in (("nyzd", "ZONEDIST"), ("nyco", "OVERLAY"), ("nysp", "SDNAME")):     # zoning districts, shop overlays, special districts
        get_zoning(layer, field)
    get("zone_limits.csv", NYC + "64uk-42ks.csv", limit=50000, where="zonedist2 is null and zonedist1 is not null",
        select="zonedist1,residfar,commfar,mnffar,count(*) as n", group="zonedist1,residfar,commfar,mnffar")
    # lead pipes, new housing, restrooms, and political districts
    get("lead.csv", NYC + "jqfp-uff7.csv", limit=2000000, select="tbbl,material,record_ty")
    get("housing.csv", NYC + "br6q-ssj3.csv", limit=500000, where="job_status not like '9%'",
        select="job_type,job_status,compltyear,permityear,classaprop,classanet,addressnum,addressst,nta2020,latitude,longitude")
    get("restrooms.json", NYC + "i7jb-7jku.json", limit=5000)
    for f in (f"{BIKE_MONTH}-citibike-tripdata.zip", f"JC-{BIKE_MONTH}-citibike-tripdata.zip"):           # New York and New Jersey, about 320 MB
        get(f, "https://s3.amazonaws.com/tripdata/" + f)
    get("fountains.json", NYC + "qnv7-p7a2.json", limit=20000, select="fountainty,position,propertyna,fountainco,featuresta,the_geom")
    for name, data in (("council", "872g-cjhh"), ("community", "5crt-au7u"), ("assembly", "5yfv-9hkp"), ("senate", "afns-vxeu"), ("congress", "j3u5-usz2")):
        get(f"district_{name}.geojson", f"{NYC}{data}.geojson", limit=500)
    # who holds each office today: the Council's own page, Open States (public domain), and the congress-legislators project (public domain)
    get("council_page.html", "https://council.nyc.gov/districts/")
    for key, path, maps in ELECTIONS:
        get(f"votes_{key}.csv", "https://www.vote.nyc/sites/default/files/pdf/election_results/" + path)
        get(f"nyed_{maps}.zip", f"https://s-media.nyc.gov/agencies/dcp/assets/files/zip/data-tools/bytes/election-districts/nyed_{maps}.zip")
    get("state_legislators.csv", "https://data.openstates.org/people/current/ny.csv")
    get("congress.json", "https://unitedstates.github.io/congress-legislators/legislators-current.json")
    # weekday bus speeds between major stops, by hour, for the same month as the subway counts; and the shape of every route
    year, month, _ = RIDE_START.split("-")
    get("bus_speeds.csv", NYS + "kufs-yh3x.csv", limit=1000000,
        select="route_id,direction,route_type,timepoint_stop_id as a,next_timepoint_stop_id as b,hour_of_day as h,min(timepoint_stop_name) as a_name,min(next_timepoint_stop_name) as b_name,"
               "avg(timepoint_stop_longitude) as ax,avg(timepoint_stop_latitude) as ay,avg(next_timepoint_stop_longitude) as bx,avg(next_timepoint_stop_latitude) as by,"
               "sum(road_distance*bus_trip_count) as miles,sum(average_travel_time*bus_trip_count) as minutes,sum(bus_trip_count) as trips",
        where=f"year={int(year)} and month={int(month)} and day_of_week not in('Saturday','Sunday') and route_type in('Local','Limited','SBS')",
        group="route_id,direction,route_type,a,b,h")
    for boro in ("m", "b", "bx", "q", "si", "busco"):
        get(f"gtfs_{boro}.zip", f"https://rrgtfsfeeds.s3.amazonaws.com/gtfs_{boro}.zip")
    # the land itself: bare-earth elevation in metres, and the State Museum's geologic maps
    x0, y0, x1, y1 = DEM_BOX
    side = DEM_BLOCK * DEM_STEP                                           # the server refuses very large pictures, so ask for blocks
    for row, y in enumerate(range(y0, y1, side)):
        for col, x in enumerate(range(x0, x1, side)):
            get(f"dem_{row}_{col}.tif", "https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer/exportImage",
                bbox=f"{x},{y},{x + side},{y + side}", bboxSR=3857, imageSR=3857, size=f"{DEM_BLOCK},{DEM_BLOCK}", format="tiff", pixelType="F32",
                interpolation="RSP_BilinearInterpolation", f="image")
    # the land under the water: NOAA's harbor and coast survey, on the same grid, and the City's outlines of its waters
    x0, y0, x1, y1 = SEA_BOX
    for row, y in enumerate(range(y0, y1, side)):
        for col, x in enumerate(range(x0, x1, side)):
            get(f"sea_{row}_{col}.tif", "https://gis.ngdc.noaa.gov/arcgis/rest/services/DEM_mosaics/DEM_all/ImageServer/exportImage",
                bbox=f"{x},{y},{x + side},{y + side}", bboxSR=3857, imageSR=3857, size=f"{DEM_BLOCK},{DEM_BLOCK}", format="tiff", pixelType="F32",
                interpolation="RSP_BilinearInterpolation", f="image")
    get("water.geojson", NYC + "pjs3-c3z5.geojson", limit=20000)
    get_museum("surficial.zip", "https://www.nysm.nysed.gov/sites/default/files/LowerHudson_Surficial_0.zip")
    get_museum("bedrock.zip", "https://www.nysm.nysed.gov/sites/default/files/LowerHudson_Bedrock.shp_.zip")
    get_museum("bedrock_legend.zip", "https://www.nysm.nysed.gov/sites/default/files/Bedrock_Master_Legend_0.zip")
    get("od.csv", NYS + OD_DATASET + ".csv", limit=500000,
        select="origin_station_complex_id as o,destination_station_complex_id as d,sum(estimated_average_ridership) as n",
        where=f"month={OD_MONTH} and day_of_week='{OD_DAY}'", group="o,d")
    # for the 2027-2031 Streets Plan maps (see scripts/streets_plan.py)
    get("centerline.geojson", NYC + "inkn-q76z.geojson", limit=200000,
        select="the_geom,physicalid,full_street_name,rw_type,truck_route_type,boroughcode")
    # the street map: widths and lanes on every street, sidewalk outlines traced from aerial photos, bike routes, bus lanes
    get("streets.geojson", NYC + "inkn-q76z.geojson", limit=300000, order="physicalid", where="rw_type='1' AND status='2'",
        select="the_geom,physicalid,stname_label,boroughcode,streetwidth,number_travel_lanes,number_park_lanes,trafdir,posted_speed")
    get("sidewalks.geojson", NYC + "52n9-sdep.geojson", limit=100000, order="source_id", select="the_geom")
    get("bike_routes.geojson", NYC + "mzxg-pwib.geojson", limit=100000, order="segmentid", where="status='Current'",
        select="the_geom,street,ft_facilit,tf_facilit,instdate")
    get("bus_lanes.geojson", NYC + "ycrg-ses3.geojson", limit=20000, select="the_geom,street,facility,lane_type,hours,days,sbs_route1,year1")
    get("walkpark.geojson", NYC + "99ii-hwh9.geojson", limit=10)
    get("parks.geojson", NYC + "enfh-gkve.geojson", limit=5000, where="retired=false",
        select="gispropnum,signname,name311,typecategory,acres,waterfront,jurisdiction,multipolygon")
    get("schoolyards.geojson", NYC + "bbtf-6p3c.geojson", limit=2000)     # open to everyone outside school hours
    # schools: public and charter from the federal list, private from the State's count, which has no addresses, so those come from the City's list
    # food stores licensed by the State, which inspects every one
    get("food_stores.json", "https://data.ny.gov/resource/9a8c-vfzj.json", limit=50000, order="license_number",
        where="county in ('KINGS','QUEENS','NEW YORK','BRONX','RICHMOND') AND operation_type='Store'")
    # museums: Wikidata and OpenStreetMap, which each miss some, and the City's Cultural Institutions Group
    get("museums_wikidata.json", "https://query.wikidata.org/sparql", query=(CACHE.parent / "scripts/queries/museums.rq").read_text(), format="json")
    # the water's edge: launches, beaches, fishing spots, walkways that owners must keep open, ferries, and marinas
    for name, view in (("water_launches", "pxkn-awzt"), ("water_beaches", "ijwa-mn2v"), ("water_fishing", "mvte-j9h9"), ("water_walks", "388s-pnvc"), ("water_walk_shapes", "bug9-xeqp")):
        get(name + ".json", NYC + view + ".json", limit=2000)
    get("ferry_boardings.json", NYC + "t5n6-gx8c.json", select="stop,sum(boardings) as n", where=f"date >= '{FERRY_FROM}' AND date < '{FERRY_TO}'", group="stop")
    get("beach_visits.json", NYC + "fxgv-ba35.json", select="beach,sum(attendance) as n", where=f"date >= '{BEACH_YEAR}-01-01' AND date <= '{BEACH_YEAR}-12-31'", group="beach")
    get("gtfs_ferry.zip", "http://nycferry.connexionz.net/rtt/public/utility/gtfs.aspx")
    get("gtfs_siferry.zip", "http://www.nyc.gov/html/dot/downloads/misc/siferry-gtfs.zip")
    get("ferry_osm.json", "https://overpass-api.de/api/interpreter",
        data=f"[out:json][timeout:120];way(id:{','.join(str(i) for v in FERRY_LEGS.values() for i in v)});out body geom;")
    get("water_osm.json", "https://overpass-api.de/api/interpreter",
        data='[out:json][timeout:120];area["wikidata"="Q60"]->.c;(nwr["leisure"="marina"]["name"](area.c);way["natural"="beach"]["name"](area.c);way(id:56469108,421695239,129700421,129700430,372701952,608663280,237393267,889019981,1257997467);relation(id:2389631,16066428););out body geom;')
    birds()                                                      # sightings by place and month, 2021 to 2025
    listed = pathlib.Path(__file__).parent.parent / "data" / "birds.json"          # written by build.py birds, which decides which birds are listed
    if listed.exists():
        bird_photos([b["latin"] for b in json.loads(listed.read_text())["birds"]])
    # public and affordable housing: NYCHA, the City's plans since 2014, and the NYU Furman Center's list of subsidized lots
    get("hpd_affordable.csv", NYC + "hg8x-zxpr.csv", limit=50000)
    get("nycha_book.csv", NYC + "evjd-dqpz.csv", limit=1000)
    for name, part in (("subsidized_programs", "subsidy"), ("subsidized_lots", "bbl")):
        get(name + ".csv", f"https://www.furmancenter.org/files/CoreData/FC_SHD_{part}_analysis_2026-05-05.csv")
    # bridges and tunnels: the federal inventories, and the shapes of the ones with names
    get("nbi_ny.txt", "https://www.fhwa.dot.gov/bridge/nbi/2025/delimited/NY25.txt")
    get("nti.xlsx", "https://www.fhwa.dot.gov/bridge/inspection/tunnel/inventory/download/2026NTI.xlsx")
    box, named = "(40.48,-74.27,40.93,-73.68)", '~"Bridge|Crossing|Tunnel|Tubes"'
    get("crossings_osm.json", "https://overpass-api.de/api/interpreter", data="[out:json][timeout:120];(" + "".join(f"{q}{box};" for q in (
        'way["bridge:name"]', 'way["tunnel:name"]', f'nwr["man_made"="bridge"]["name"{named}]', *(f'way["{k}"]["{b}"]["name"{named}]' for k in ("highway", "railway") for b in ("bridge", "tunnel")), 'way["railway"]["name"="Cobble Hill Tunnel"]')) + ");out body geom;")
    get("tubes_osm.json", "https://overpass-api.de/api/interpreter", data='[out:json][timeout:120];way["railway"~"^(subway|rail)$"]["tunnel"](40.66,-74.03,40.84,-73.91);out geom;')
    get("museums_osm.json", "https://overpass-api.de/api/interpreter",
        data='[out:json][timeout:120];area["wikidata"="Q60"]->.c;nwr["tourism"="museum"](area.c);out center tags;')
    get("cig.json", NYC + "ka27-qx5k.json", limit=2000, order="fiscal_year_fy DESC")
    # the National Park Service: the boundary of every unit in and around the city
    get("nps.geojson", "https://services1.arcgis.com/fBc8EJBxQRMcHlei/arcgis/rest/services/NPS_Land_Resources_Division_Boundary_and_Tract_Data_Service/FeatureServer/2/query",
        where="STATE LIKE '%NY%'", outFields="UNIT_CODE,UNIT_NAME,UNIT_TYPE,STATE", outSR=4326, f="geojson")
    gateway_places()
    # state parks: the Office of Parks, Recreation and Historic Preservation's boundary file, as the DEC serves it
    get("state_parks.geojson", "https://gisservices.dec.ny.gov/arcgis/rest/services/hvnrm/hvnrm_scenic_and_recreation/MapServer/4/query",
        geometry="-74.26,40.49,-73.69,40.92", geometryType="esriGeometryEnvelope", inSR=4326, spatialRel="esriSpatialRelIntersects",
        outFields="NAME,CATEGORY,DESCRIPT,ORIG,URL,TOT_ACRE", outSR=4326, f="geojson")
    # utilities: power plants, transmission lines, gas pipelines, who serves where, the water tunnels, and buildings on steam
    eia, box = "https://services2.arcgis.com/FiaPA4ga0iQKduv3/arcgis/rest/services/", dict(geometry="-74.27,40.48,-73.68,40.93", geometryType="esriGeometryEnvelope", inSR=4326, outSR=4326, f="geojson")
    get("power_plants.geojson", eia + "Power_Plants_in_the_US/FeatureServer/0/query", where="State='New York'", outFields="*", **box)
    get("gas_pipelines.geojson", eia + "Natural_Gas_Interstate_and_Intrastate_Pipelines_1/FeatureServer/0/query", where="1=1", outFields="TYPEPIPE,Operator,Status", **box)
    get("power_osm.json", "https://overpass-api.de/api/interpreter",
        data='[out:json][timeout:120][bbox:40.48,-74.27,40.93,-73.68];(nwr["power"="substation"];way["power"~"^(line|cable)$"];);out geom tags;')
    get("gas_territories.geojson", NYS + "i7nm-ih89.geojson", limit=100)
    get("electric_territories.geojson", NYS + "awza-4vgu.geojson", limit=100)
    water = "https://services9.arcgis.com/jzHsRPm3d1aMJuBp/ArcGIS/rest/services/NYC_H2O_WaterSystemMap3/FeatureServer/"
    get("water_tunnels.geojson", water + "2/query", where="1=1", outFields="OBJECTID,Name", outSR=4326, f="geojson")
    get("water_reservoirs.geojson", water + "8/query", where="1=1", outFields="NAME,WATERSHED,Capacity,YearCompleted", outSR=4326, f="geojson")
    get("water_sites.json", "https://overpass-api.de/api/interpreter",
        data='[out:json][timeout:80][bbox:40.8,-74.0,41.2,-73.6];way["name"~"^(Hillview Reservoir|Jerome Park Reservoir|Catskill-Delaware Ultraviolet Light Disinfection Facility)$"];out center tags;')
    for file, address in (("place_steam60.json", "514 East 60 Street, Manhattan"), ("place_newtown.json", "329 Greenpoint Avenue, Brooklyn"), ("place_croton.json", "3701 Jerome Avenue, Bronx")):
        get(file, "https://geosearch.planninglabs.nyc/v2/search", text=address, size=1)
    get("steam_buildings.json", NYC + "5zyy-y8am.json", limit=20000, select="property_id,property_name,address_1,report_year,year_ending,district_steam_use_kbtu,property_gfa_calculated,latitude,longitude",
        where="district_steam_use_kbtu not in ('Not Available','0')", order="property_id")
    # art
    get("art_outdoor.json", NYC + "2pg3-gcaa.json", limit=5000)
    get("art_transit.json", NYS + "4y8j-9pkd.json", limit=5000)
    get("rail_stations.json", NYS + "wxmd-5cpm.json", limit=1000)
    get("film_locations.xml", "https://data.cityofnewyork.us/api/views/qb3k-n8mm/files/m5Hfppz7O56-Rq4pMkLBVgzeb6GUjRoGQHwOWZ0Rebo")
    get("masterpieces.json", "https://query.wikidata.org/sparql", query=(CACHE.parent / "scripts/queries/masterpieces.rq").read_text(), format="json")
    get_art_places()

    # pollution: modeled air quality, contaminated land, water quality, and Superfund sites
    blob = requests.get("https://data.cityofnewyork.us/api/views/q68s-8qxv.json", headers=HEADERS, timeout=60).json()["blobId"]
    get("nyccas.zip", f"https://data.cityofnewyork.us/api/views/q68s-8qxv/files/{blob}", filename="nyccas.zip")
    get("remediation.json", NYS + "c6ci-rzpg.json", limit=50000, order="program_number,ou",
        select="program_number,program_type,program_facility_name,siteclass,address1,locality,county,latitude,longitude,ou,project_name,project_completion_date",
        where="county in ('Bronx','Kings','New York','Queens','Richmond')")
    get("cso_outfalls.json", NYC + "8rjn-kpsh.json", limit=5000, order="unitid", select="unitid,outfall_ty,of_size,receiving_,location,latitude,longitude,ownership",
        where="outfall_ty='CSO'")                             # where sewers carry rain and sewage together, and overflow in storms
    box = dict(geometry="-74.26,40.49,-73.69,40.92", geometryType="esriGeometryEnvelope", inSR=4326, outSR=4326, spatialRel="esriSpatialRelIntersects", f="geojson")
    get("superfund.geojson", "https://services.arcgis.com/cJ9YHowT8TU7DUyn/arcgis/rest/services/FAC_Superfund_Site_Boundaries_EPA_Public/FeatureServer/0/query",
        outFields="EPA_ID,SITE_NAME,SITE_FEATURE_NAME,NPL_STATUS_CODE,CITY_NAME,STATE_CODE,URL_ALIAS_TXT", where="STATE_CODE='NY'", **box)
    get("boroughs_water.geojson", DCP + "NYC_Borough_Boundary_Water_Included/FeatureServer/0/query", where="1=1", outFields="BoroName", outSR=4326, f="geojson")
    for layer, kind in ((2, "lakes"), (3, "estuaries"), (4, "streams"), (5, "shorelines")):
        get(f"waters_{kind}.geojson", f"https://services6.arcgis.com/DZHaqZm9cxOD4CWM/arcgis/rest/services/Waterbody_Inventory_List/FeatureServer/{layer}/query",
            outFields="WIN,WATERBODY,CLASS,WATERBODY_CATEGORY,CYCLE_LAST_ASSESSED,FACTSHEET", where="1=1", **box)
    # police and fire: stations, the areas each serves, and how long help took to arrive in the last twelve months of data
    get("safety_stations.json", NYC + "ji82-xba5.json", limit=1000, order="uid", select="uid,facname,address,boro,factype,opname,latitude,longitude",
        where="factype in ('POLICE STATION','FIREHOUSE','AMBULANCE STATION','EMERGENCY MEDICAL STATION','EMERGENCY MEDICL STN')")
    # hospitals licensed by the State, and which run an emergency department or a certified stroke or psychiatric emergency program
    FIVE = "county in ('Bronx','Kings','New York','Queens','Richmond')"
    get("hospitals.json", NYS.replace("data.ny.gov", "health.data.ny.gov") + "vn5v-hh5r.json", limit=1000, order="fac_id",
        select="fac_id,facility_name,description,address1,county,latitude,longitude,operator_name,ownership_type,fac_phone",
        where=f"{FIVE} AND description in ('Hospital','Off-Campus Emergency Department')")
    placed("hospitals.json", lambda r: f"{r['address1']}, {r['county'].replace('Kings', 'Brooklyn').replace('New York', 'Manhattan').replace('Richmond', 'Staten Island')}")
    get("hospital_services.json", NYS.replace("data.ny.gov", "health.data.ny.gov") + "2g9y-7kqm.json", limit=5000, order="fac_id,attribute_value",
        select="fac_id,attribute_type,attribute_value,measure_value",
        where=f"{FIVE} AND (attribute_value in ('Emergency Department','Comprehensive Stroke Center','Thrombectomy Capable Stroke Center','Primary Stroke Center','Comprehensive Psychiatric Emergency Program') OR attribute_type='Bed')")
    get("precincts.geojson", NYC + "y76i-bdw7.geojson", limit=200)
    get("precinct_list.html", "https://www.nyc.gov/site/nypd/bureaus/patrol/precincts-landing.page")     # station addresses and phones
    precinct_places()
    get("fire_companies.geojson", NYC + "bst7-5464.geojson", limit=1000)
    response()
    get("libraries.json", NYC + "ji82-xba5.json", limit=1000, order="uid", select="uid,facname,address,boro,opname,latitude,longitude",
        where="facsubgrp='PUBLIC LIBRARIES' AND opname like '%Library'")
    # bookstores, as mapped by OpenStreetMap volunteers inside the city line (Q60 is New York City on Wikidata)
    get("bookstores.json", "https://overpass-api.de/api/interpreter",
        data='[out:json][timeout:120];area["wikidata"="Q60"]->.c;nwr["shop"="books"](area.c);out center tags;')
    get("farmers_markets.json", NYC + "8vwk-6iz2.json", limit=5000)
    get("schools_public.json", NCES + "K12_School_Locations/EDGE_ADMINDATA_PUBLICSCH_2425/MapServer/1/query", where=f"CNTY IN ({FIVE})", returnGeometry="false", f="json",
        outFields="NCESSCH,LEA_NAME,SCH_NAME,LSTREET1,CHARTER_TEXT,VIRTUAL,GSLO,GSHI,SCHOOL_TYPE_TEXT,SY_STATUS_TEXT,PK,KG,G01,G02,G03,G04,G05,G06,G07,G08,G09,G10,G11,G12,G13,UG,TOTAL,LATCOD,LONCOD")
    get("schools_private.xlsx", "https://www.p12.nysed.gov/irs/statistics/nonpublic/enrollment-by-grade-nonpublic-2025-26.xlsx")
    get("schools_private_at.json", NCES + "K12_School_Locations/EDGE_GEOCODE_PRIVATESCH_2324/MapServer/0/query", where="STATE='NY' AND CBSA='35620'", returnGeometry="false", f="json", outFields="NAME,STREET,CITY,LAT,LON")
    get("schools_city.json", NYC + "ji82-xba5.json", limit=10000, order="uid", select="uid,facname,address,boro,schooldist,latitude,longitude,facsubgrp,factype",
        where="facgroup in ('SCHOOLS (K-12)','HIGHER EDUCATION')")
    get("colleges.json", NCES + "Postsecondary_School_Locations/EDGE_GEOCODE_POSTSECONDARYSCH_2526/MapServer/0/query", where=f"CNTY IN ({FIVE})", returnGeometry="false", f="json", outFields="UNITID,NAME,STREET,LAT,LON")
    get("colleges.zip", "https://nces.ed.gov/ipeds/datacenter/data/HD2024.zip")
    # Every inspection of every restaurant in business, one row for each violation. The violations are left out, so most rows repeat.
    get("inspections.csv", NYC + "43nn-pn8j.csv", limit=1000000, group="camis,dba,boro,building,street,zipcode,cuisine_description,inspection_date,action,score,grade,inspection_type,latitude,longitude,bin",
        select="camis,dba,boro,building,street,zipcode,cuisine_description,inspection_date,action,score,grade,inspection_type,latitude,longitude,bin,max(record_date) as record_date", order="camis,inspection_date")
    inspected_places()
    # Michelin Guide restaurants with addresses, collected monthly by a volunteer project. This year's stars are in scripts/restaurants/awards.csv.
    get("michelin.csv", "https://raw.githubusercontent.com/ngshiheng/michelin-my-maps/main/data/michelin_my_maps.csv")
    get("nycha.geojson", NYC + "phvi-damg.geojson", limit=1000)
    get("trucks.geojson", NYC + "jjja-shxy.geojson", limit=50000, select="the_geom,street,routetype")
    # The timelapse: researched dates of older buildings, buildings since torn down, and what volunteers and librarians traced from old maps.
    get("landmark_dates.csv", NYC + "gpmc-yuvp.csv", limit=60000, select="bin,date_low,date_high,altered,build_type")
    get("buildings_gone.csv", NYC + "9xsq-wn7d.csv", limit=200000, select="construction_year,demolition_year,feature_code,bin,last_status_type,the_geom")
    # The library's own download page is gone, so this comes from its web archive.
    get("atlas_buildings.zip", "https://wayback.archive-it.org/23478/20241118143457id_/http://s3.amazonaws.com/spacetime-nypl-org/datasets/building-inspector/building-inspector.zip")
    ohm, box, lines_ = "https://overpass-api.openhistoricalmap.org/api/interpreter", "(40.49,-74.26,40.92,-73.70)", '["railway"~"^(subway|rail|light_rail|tram)$"]["start_date"]'
    get("growth_rail.json", ohm, data=f'[out:json][timeout:90];(way{lines_}(40.49,-74.06,40.92,-73.70);way{lines_}(40.49,-74.26,40.65,-74.05););out tags geom;')
    get("growth_limits.json", ohm, data="[out:json][timeout:90];relation(id:2780387,2780386);out geom;")
    get("growth_shore.json", ohm, data=f'[out:json][timeout:90];(way["natural"="water"]["end_date"]{box};relation["natural"="water"]["start_date"]["end_date"]{box};);out geom;')
    # Where rain floods: four scenarios modeled by the City.
    get("stormwater.zip", "https://data.cityofnewyork.us/api/views/9i7c-xyvv/files/6ce7b252-a38c-47ae-a823-680f443227e5?download=true")
    # Jobs by the block they are in, and how many people from each home block work in each. The "aux" files hold people who cross a state line.
    for name in ("ny/wac/ny_wac_S000_JT00", "ny/od/ny_od_main_JT00", "ny/od/ny_od_aux_JT00", "nj/od/nj_od_aux_JT00"):
        get(f"jobs_{name.split('/')[-1]}.csv.gz", f"https://lehd.ces.census.gov/data/lodes/LODES8/{name}_{JOBS_YEAR}.csv.gz")
    get("census_blocks.csv", NYC + "wmsu-5muw.csv", limit=50000, select="geoid,the_geom")
    # Rat inspections. Only first visits count toward rates: later ones go back to places that already failed.
    get("rats.csv", NYC + "p937-wjvj.csv", limit=2000000, select="inspection_date,inspection_type,result,bbl,house_number,street_name,borough,latitude,longitude,nta",
        where=f"inspection_date>='{RATS_FROM}' and latitude>40", order="job_id,inspection_date")
    # Surface temperature from space: each pass, cut to the city, with the flags that mark clouds. Then the Health Department's heat risk by ZIP code.
    for scene, days in HEAT_DAYS.items():
        for day in days.split():
            get(f"heat_{scene}_{day}_02_T1.tif", "https://planetarycomputer.microsoft.com/api/data/v1/item/bbox/-74.26,40.49,-73.69,40.92/1140x860.tif?collection=landsat-c2-l2"
                f"&item={scene}_{day}_02_T1&assets=lwir11&assets=qa_pixel&asset_as_band=true&unscale=false&resampling=nearest")
    get("heat_risk.csv", NYC + "4mhf-duep.csv", limit=500)
    get("zips.geojson", NYC + "pri4-ifjk.geojson", limit=500)
    sheds()
    energy()
    upkeep()
    trash()
    dogs()
    honors()
    landmarks()
    tickets()
    tap()
    outdoor()
    sales()
    night()
    (CACHE / "periods.json").write_text(json.dumps(dict(
        year=[YEAR_START, YEAR_END], ride=[RIDE_START, RIDE_END], od=[OD_MONTH, OD_DAY, "2026"])))


if __name__ == "__main__":
    main()
