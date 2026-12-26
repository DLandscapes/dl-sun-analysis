"""DL Sun Analysis - makes core/js/clocktable.js: the clock of the world's land in cells of 0.05 degrees.

py -3.14 make_clocks.py "<QGIS folder>/apps"
Borders: the QGIS world map (from Natural Earth, public domain). Clocks: the IANA time zone database that QGIS brings (public domain).
A region with one named zone takes it from REGIONS; everywhere else the nearest of the country's cities in the database decides.
Offsets are those without summer time: the smaller of 15 January and 15 July of YEAR.
"""
import collections, datetime, pathlib, sqlite3, struct, sys, zoneinfo
import numpy as np

YEAR, CELL = 2027, 0.05
W, H = 7200, 3600
apps = pathlib.Path(sys.argv[1])
zones = next(apps.glob("Python3*")) / "Lib/site-packages/tzdata/zoneinfo"
zoneinfo.reset_tzpath([str(zones)])

def offset(name):
    z = zoneinfo.ZoneInfo(name)
    return min(datetime.datetime(YEAR, m, 15, 12, tzinfo=z).utcoffset().total_seconds() / 3600 for m in (1, 7))

def degrees(s):
    d = len(s.lstrip("+-")) - (4 if len(s.lstrip("+-")) > 5 else 2)
    n = s.lstrip("+-")
    return (-1 if s[0] == "-" else 1) * (int(n[:d]) + int(n[d:d + 2]) / 60)

# Countries with several clocks, region by region: "zone: regions". A split region has the longitude where its western part ends.
# After the notes in zone.tab; which American state keeps which clock, and the longitudes, from general knowledge (rough).
A = "America/"
REGIONS = {
 "US": {A + "New_York": "Connecticut|Delaware|District of Columbia|Florida|Georgia|Indiana|Kentucky|Maine|Maryland|Massachusetts|Michigan|New Hampshire|New Jersey|New York|North Carolina|Ohio|Pennsylvania|Rhode Island|South Carolina|Tennessee|Vermont|Virginia|West Virginia",
        A + "Chicago": "Alabama|Arkansas|Illinois|Iowa|Kansas|Louisiana|Minnesota|Mississippi|Missouri|Nebraska|North Dakota|Oklahoma|South Dakota|Texas|Wisconsin",
        A + "Denver": "Colorado|Idaho|Montana|New Mexico|Utah|Wyoming", A + "Phoenix": "Arizona", A + "Los_Angeles": "California|Nevada|Oregon|Washington",
        A + "Anchorage": "Alaska", "Pacific/Honolulu": "Hawaii"},
 "CA": {A + "St_Johns": "Newfoundland and Labrador", A + "Halifax": "Nova Scotia|New Brunswick|Prince Edward Island", A + "Toronto": "Ontario|Québec", A + "Winnipeg": "Manitoba",
        A + "Regina": "Saskatchewan", A + "Edmonton": "Alberta", A + "Vancouver": "British Columbia", A + "Inuvik": "Northwest Territories", A + "Whitehorse": "Yukon"},
 "AU": {"Australia/Sydney": "New South Wales|Australian Capital Territory|Jervis Bay Territory|Victoria|Tasmania", "Australia/Brisbane": "Queensland", "Australia/Adelaide": "South Australia",
        "Australia/Darwin": "Northern Territory", "Australia/Perth": "Western Australia"},
 "BR": {A + "Sao_Paulo": "Alagoas|Amapá|Bahia|Ceará|Distrito Federal|Espírito Santo|Goiás|Maranhão|Minas Gerais|Paraná|Paraíba|Pará|Pernambuco|Piauí|Rio Grande do Norte|Rio Grande do Sul|Rio de Janeiro|Santa Catarina|Sergipe|São Paulo|Tocantins",
        A + "Manaus": "Amazonas|Mato Grosso|Mato Grosso do Sul|Rondônia|Roraima", A + "Rio_Branco": "Acre"},
 "MX": {A + "Cancun": "Quintana Roo", A + "Mazatlan": "Baja California Sur|Nayarit|Sinaloa", A + "Hermosillo": "Sonora", A + "Tijuana": "Baja California", A + "Mexico_City": "*"},
 "ID": {"Asia/Makassar": "Bali|Gorontalo|Kalimantan Selatan|Kalimantan Timur|Nusa Tenggara Barat|Nusa Tenggara Timur|Sulawesi Barat|Sulawesi Selatan|Sulawesi Tengah|Sulawesi Tenggara|Sulawesi Utara",
        "Asia/Jayapura": "Maluku|Maluku Utara|Papua|Papua Barat", "Asia/Jakarta": "*"},
 "RU": {"Europe/Kaliningrad": "Kaliningrad", "Europe/Samara": "Astrakhan'|Samara|Saratov|Udmurt|Ul'yanovsk", "Asia/Yekaterinburg": "Bashkortostan|Chelyabinsk|Khanty-Mansiy|Kurgan|Orenburg|Perm'|Sverdlovsk|Tyumen'|Yamal-Nenets",
        "Asia/Omsk": "Omsk", "Asia/Krasnoyarsk": "Altay|Gorno-Altay|Kemerovo|Khakass|Krasnoyarsk|Novosibirsk|Tomsk|Tuva", "Asia/Irkutsk": "Buryat|Irkutsk", "Asia/Yakutsk": "Amur|Chita|Sakha (Yakutia)",
        "Asia/Vladivostok": "Khabarovsk|Primor'ye|Yevrey", "Asia/Magadan": "Maga Buryatdan|Sakhalin", "Asia/Kamchatka": "Chukchi Autonomous Okrug|Kamchatka", "Europe/Moscow": "*"},
 "CD": {"Africa/Kinshasa": "Bandundu|Bas-Congo|Kinshasa City|Équateur", "Africa/Lubumbashi": "*"},
 "MN": {"Asia/Hovd": "Bayan-Ölgiy|Hovd|Uvs", "Asia/Ulaanbaatar": "*"},
 "CN": {"Asia/Shanghai": "*"}, "UA": {"Europe/Kyiv": "*"},
}
SPLIT = {"Florida": (-85, A + "Chicago"), "Tennessee": (-85.4, A + "Chicago"), "Kentucky": (-86, A + "Chicago"), "Texas": (-104.9, A + "Denver"), "Nebraska": (-101, A + "Denver"), "South Dakota": (-100.7, A + "Denver"),
         "North Dakota": (-102, A + "Denver"), "Ontario": (-90, A + "Winnipeg"), "Newfoundland and Labrador": (-59.5, A + "Halifax")}

cities = collections.defaultdict(list)
for line in (zones / "zone.tab").read_text(encoding="utf-8").splitlines():
    if line[0] != "#":
        code, at, name = line.split("\t")[:3]
        k = max(at.rfind("+"), at.rfind("-"))
        cities[code].append((degrees(at[:k]), degrees(at[k:]), offset(name)))
everyone = [c for v in cities.values() for c in v]

def cover(blob):
    """The cells whose middle lies in a GeoPackage multipolygon: (rows, columns), by even-odd crossings."""
    p = 8 + {0: 0, 1: 32, 2: 48, 3: 48, 4: 64}[(blob[3] >> 1) & 7] + 9
    cross = collections.defaultdict(list)
    for _ in range(struct.unpack_from("<I", blob, p - 4)[0]):
        rings, p = struct.unpack_from("<I", blob, p + 5)[0], p + 9
        for _ in range(rings):
            n = struct.unpack_from("<I", blob, p)[0]
            q = np.frombuffer(blob, "<f8", 2 * n, p + 4).reshape(-1, 2); p += 4 + 16 * n
            x, y = (q[:, 0] + 180) / CELL - 0.5, (90 - q[:, 1]) / CELL - 0.5
            for x0, y0, x1, y1 in zip(x[:-1], y[:-1], x[1:], y[1:]):
                a, b = sorted((y0, y1))
                for r in range(int(np.ceil(a)), int(np.ceil(b))): cross[r].append(x0 + (x1 - x0) * (r - y0) / (y1 - y0))
    rows, cols = [], []
    for r, xs in cross.items():
        xs.sort()
        for a, b in zip(xs[::2], xs[1::2]):
            c = np.arange(max(0, int(np.ceil(a))), min(W - 1, int(np.floor(b))) + 1)
            cols.append(c); rows.append(np.full(len(c), r))
    return (np.concatenate(rows), np.concatenate(cols)) if rows else (np.empty(0, int),) * 2

def nearest(lat, lon, some):
    far = [np.sin(np.radians(lat - a) / 2) ** 2 + np.cos(np.radians(lat)) * np.cos(np.radians(a)) * np.sin(np.radians(lon - o) / 2) ** 2 for a, o, _ in some]
    return np.array([c[2] for c in some])[np.argmin(far, 0)], np.min(far, 0)

grid = np.full((H, W), np.nan)
world = sqlite3.connect(f"file:{(apps / 'qgis/resources/data/world_map.gpkg').as_posix()}?mode=ro", uri=True)
seen = collections.defaultdict(set)
for code, name, blob in world.execute("select iso_a2, name, geom from states_provinces where iso_a2 is not 'AQ'"):
    r, c = cover(blob)
    if not len(r): continue
    lat, lon = 90 - (r + 0.5) * CELL, (c + 0.5) * CELL - 180
    table = REGIONS.get(code, {})
    zone = next((z for z, names in table.items() if name in names.split("|")), next((z for z, names in table.items() if names == "*"), None))
    seen[code].add(name)
    if zone:
        v = np.full(len(r), offset(zone))
        west, other = SPLIT.get(name, (None, None))
        if name == "Sakha (Yakutia)": v[lon > 140] = offset("Asia/Vladivostok"); v[lon > 146] = offset("Asia/Srednekolymsk")
        elif other: v[lon < west] = offset(other)
        if name == "Idaho": v[lat > 45.5] = offset(A + "Los_Angeles")
    else:
        v, d = nearest(lat, lon, cities.get(code) or everyone)
        lost = d > np.sin(2500 / 6371 / 2) ** 2                             # overseas parts filed under the mother country
        if lost.any(): v[lost] = nearest(lat[lost], lon[lost], everyone)[0]
    grid[r, c] = v
for code, table in REGIONS.items():
    for name in "|".join(table.values()).split("|"):
        assert name == "*" or name in seen[code], (code, name)

for _ in range(8):                                                          # the coast: 0.4 degrees out to sea, from the land beside it
    empty = np.isnan(grid)
    for dr, dc in ((0, 1), (0, -1), (1, 0), (-1, 0)):
        beside = np.roll(grid, (dr, dc), (0, 1))
        take = empty & np.isnan(grid) & ~np.isnan(beside)
        grid[take] = beside[take]

kinds = sorted({float(v) for v in np.unique(grid) if v == v})
index = np.where(np.isnan(grid), 0, np.searchsorted(kinds, np.nan_to_num(grid)) + 1)
DIGITS = "0123456789abcdefghijklmnopqrstuvwxyz"
def b36(n):
    s = ""
    while True:
        n, d = divmod(n, 36); s = DIGITS[d] + s
        if not n: return s
lines = []
for row in index:                                                           # runs: length * (kinds + 1) + kind
    ends = np.append(np.flatnonzero(np.diff(row)) + 1, W); starts = np.append(0, ends[:-1])
    lines.append(" ".join(b36(int((e - s) * (len(kinds) + 1) + row[s])) for s, e in zip(starts, ends)))
out = pathlib.Path(__file__).parent.parent / "core/js/clocktable.js"
version = (zones / "tzdata.zi").read_text(encoding="utf-8").split("\n")[0].split()[-1]
out.write_bytes((f"// Made by tools/make_clocks.py: the clock without summer time in {YEAR}, land in cells of {CELL} degrees from the north-west.\n"
    f"// Borders: Natural Earth, as QGIS brings them. Clocks: IANA time zone database {version}.\n"
    f"export const KINDS = {[None] + kinds};\nexport const ROWS = `".replace("None", "null") + "\n".join(lines) + "`;\n").encode())
print(out, out.stat().st_size, "bytes", len(kinds), "clocks")
