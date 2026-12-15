"""Download raw public data into .cache/ (skips files already there).

    .venv/bin/python scripts/fetch.py            # fetch what is missing
    .venv/bin/python scripts/fetch.py --refresh  # re-download everything

No API keys needed. Change the PERIOD constants to move the site to newer data.
"""
import datetime as dt, json, pathlib, sys
import requests

YEAR_START, YEAR_END = "2025-12-01", "2026-12-01"   # crashes, 311: twelve full months
RIDE_START, RIDE_END = "2026-10-01", "2026-11-01"   # subway hourly counts: one month
OD_DATASET, OD_MONTH, OD_DAY = "28vm-gjqr", 10, "Wednesday"

# Census Reporter asks clients to identify themselves; keep this free of personal details.
HEADERS = {"User-Agent": "open-data-atlas-build/1.0"}

CACHE = pathlib.Path(__file__).resolve().parent.parent / ".cache"
NYC, NYS = "https://data.cityofnewyork.us/resource/", "https://data.ny.gov/resource/"
DCP = "https://services5.arcgis.com/GfwWNkhOj9bNBqoJ/arcgis/rest/services/"      # Department of City Planning
COUNTIES = {"005": "Bronx", "047": "Brooklyn", "061": "Manhattan", "081": "Queens", "085": "Staten Island"}
ACS_TABLES = "B01003,B19001,B19013,B03002,B25070,B25044,B08301,B15003"
COMPLAINTS = ["Noise - Residential", "HEAT/HOT WATER", "Illegal Parking", "Rodent", "Street Condition",
              "Dirty Condition", "Illegal Dumping"]


def get(name, url, **params):
    path = CACHE / name
    if path.exists() and "--refresh" not in sys.argv:
        return print(f"  have {name}")
    params = {"$" + k: v for k, v in params.items()} if "/resource/" in url else params
    with requests.get(url, params=params, headers=HEADERS, stream=True, timeout=900) as r:
        if r.status_code != 200:
            raise SystemExit(f"{name}: HTTP {r.status_code} {r.text[:400]}")
        tmp = path.with_suffix(".part")
        with tmp.open("wb") as f:
            for chunk in r.iter_content(1 << 20):
                f.write(chunk)
        tmp.rename(path)
    print(f"  got  {name}  {path.stat().st_size / 1e6:.1f} MB", flush=True)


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


def main():
    CACHE.mkdir(exist_ok=True)
    get("nta.geojson", NYC + "9nt8-h7nd.geojson", limit=500)
    get("tracts.geojson", NYC + "63ge-mke6.geojson", limit=5000)
    get("evac.geojson", NYC + "epne-qv9x.geojson", limit=50)
    get("stations.json", NYS + "39hk-dx4f.json", limit=1000)
    get("gtfs_subway.zip", "https://rrgtfsfeeds.s3.amazonaws.com/gtfs_subway.zip")
    for fips in COUNTIES:
        get(f"acs_{fips}.json", "https://api.censusreporter.org/1.0/data/show/latest",
            table_ids=ACS_TABLES, geo_ids=f"140|05000US36{fips}")
        get(f"pov_{fips}.json", "https://api.censusreporter.org/1.0/data/show/latest",
            table_ids="C17002", geo_ids=f"140|05000US36{fips}")
    get("acs_city.json", "https://api.censusreporter.org/1.0/data/show/latest",
        table_ids=ACS_TABLES, geo_ids="16000US3651000")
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
    get("od.csv", NYS + OD_DATASET + ".csv", limit=500000,
        select="origin_station_complex_id as o,destination_station_complex_id as d,sum(estimated_average_ridership) as n",
        where=f"month={OD_MONTH} and day_of_week='{OD_DAY}'", group="o,d")
    # for the 2027-2031 Streets Plan maps (see scripts/streets_plan.py)
    get("centerline.geojson", NYC + "inkn-q76z.geojson", limit=200000,
        select="the_geom,physicalid,full_street_name,rw_type,truck_route_type,boroughcode")
    get("walkpark.geojson", NYC + "99ii-hwh9.geojson", limit=10)
    get("parks.geojson", NYC + "enfh-gkve.geojson", limit=5000, where="retired=false",
        select="gispropnum,signname,name311,typecategory,acres,waterfront,jurisdiction,multipolygon")
    get("schoolyards.geojson", NYC + "bbtf-6p3c.geojson", limit=2000)     # open to everyone outside school hours
    get("nycha.geojson", NYC + "phvi-damg.geojson", limit=1000)
    get("trucks.geojson", NYC + "jjja-shxy.geojson", limit=50000, select="the_geom,street,routetype")
    (CACHE / "periods.json").write_text(json.dumps(dict(
        year=[YEAR_START, YEAR_END], ride=[RIDE_START, RIDE_END], od=[OD_MONTH, OD_DAY, "2026"])))


if __name__ == "__main__":
    main()
