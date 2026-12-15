"""Carte des genres (onglet Explorer) : les ~2 200 genres MusicBrainz places une fois pour toutes sur une carte.

Donnees Wikidata : genre parent (P279), influences (P737), pays d'origine (P495), annee de naissance (P571), nombre de
Wikipedia (notoriete). Chaque genre rejoint un continent (mots de son nom, sinon sa filiation, sinon son pays), puis
chaque continent est dessine autour de son genre phare (spirale de tournesol par sous-familles, puis on ecarte les
points trop proches). Le resultat est garde en base (tables genre_map / genre_map_meta) et servi d'un bloc, compresse,
avec une version : l'app garde sa copie et ne la retelecharge que si la carte a change. Refaite tous les 30 jours.
"""

from __future__ import annotations

import asyncio
import gzip
import hashlib
import json
import logging
import math
import re
import time
from collections import defaultdict

from .db import pool
from .sources import sparql

log = logging.getLogger("brain.genremap")

MAP_TTL = 30 * 24 * 3600

# (id, nom affiche, couleur, genre phare) ; l'ordre est celui de l'anneau autour de la pop (voisins = proches)
CONTINENTS = [
    ("pop", "Pop", "#F46FB4", "pop"),
    ("rock", "Rock", "#E8584A", "rock"),
    ("punk", "Punk & hardcore", "#F2A03A", "punk"),
    ("metal", "Metal", "#A3A3B5", "metal"),
    ("ambient", "Ambient & expérimental", "#7C8BEB", "experimental"),
    ("electro", "Électronique", "#3FB2F5", "electronic"),
    ("hiphop", "Hip-hop", "#F5D142", "hip hop"),
    ("caribbean", "Reggae & Caraïbes", "#3DCB78", "reggae"),
    ("latin", "Musiques latines", "#FF7B54", "latin"),
    ("africa", "Afrique", "#E8B23A", "afrobeat"),
    ("soul", "Soul, R&B & funk", "#B67CF0", "soul"),
    ("jazz", "Jazz", "#D9A86C", "jazz"),
    ("blues", "Blues", "#5A8BE0", "blues"),
    ("folk", "Folk & country", "#94C95F", "folk"),
    ("europe", "Traditions d’Europe", "#5FC9C0", None),
    ("classical", "Classique", "#EADFC2", "western classical"),
    ("asia", "Asie & Orient", "#F0617F", None),
    ("other", "Hors-pistes", "#8E8E9A", None),
]
CONTINENT_IDS = [c[0] for c in CONTINENTS]

# genres dont le nom tromperait la regle des mots
OVERRIDES = {
    "punk rock": "punk", "trip hop": "electro", "new jack swing": "soul", "big band": "jazz", "desert blues": "africa",
    "western classical": "classical", "experimental": "ambient", "disco": "soul", "musique concrète": "ambient",
    "singer-songwriter": "folk", "chiptune": "electro", "reggaeton": "latin", "dembow": "caribbean",
    "afro house": "africa", "afroswing": "africa", "afro-cuban jazz": "latin", "minimalism": "classical",
    "new age": "ambient", "lo-fi": "electro", "post-rock": "rock", "emo": "punk", "gothic rock": "rock",
    "dark cabaret": "rock", "funk carioca": "latin", "funk brasileiro": "latin", "baile funk": "latin",
    "neurofunk": "electro", "liquid funk": "electro", "drumfunk": "electro", "jumpstyle": "electro",
    "hardbass": "electro", "zydeco": "folk", "danzón": "latin", "gwo ka": "caribbean", "polka": "europe",
    "city pop": "pop", "k-pop": "pop", "j-pop": "pop", "c-pop": "pop", "mandopop": "pop", "cantopop": "pop",
    "chanson française": "pop", "variété française": "pop", "schlager": "pop", "soundtrack": "other",
}

# mot du nom -> continent ; le DERNIER mot qui parle l'emporte (« blues rock » = rock, « pop punk » = punk)
WORDS = {
    "rock": "rock", "grunge": "rock", "shoegaze": "rock", "britpop": "rock", "rockabilly": "rock", "psychedelia": "rock",
    "wave": "rock", "krautrock": "rock", "glam": "rock", "surf": "rock",
    "punk": "punk", "hardcore": "punk", "screamo": "punk", "oi!": "punk", "crust": "punk", "powerviolence": "punk",
    "metal": "metal", "grindcore": "metal", "metalcore": "metal", "deathcore": "metal", "djent": "metal",
    "sludge": "metal", "doom": "metal", "mathcore": "metal", "thrash": "metal",
    "house": "electro", "techno": "electro", "trance": "electro", "dubstep": "electro", "breakbeat": "electro",
    "breaks": "electro", "garage": "electro", "jungle": "electro", "edm": "electro", "electro": "electro",
    "electronic": "electro", "electronica": "electro", "idm": "electro", "bass": "electro", "hardstyle": "electro",
    "gabber": "electro", "rave": "electro", "nightcore": "electro", "footwork": "electro", "juke": "electro",
    "dance": "electro", "eurodance": "electro", "downtempo": "electro", "chillout": "electro", "lounge": "electro",
    "glitch": "electro", "electroclash": "electro", "bassline": "electro", "hyperpop": "pop", "step": "electro",
    "ambient": "ambient", "drone": "ambient", "noise": "ambient", "industrial": "ambient", "experimental": "ambient",
    "avant-garde": "ambient", "lowercase": "ambient", "plunderphonics": "ambient", "sound": "ambient",
    "hop": "hiphop", "rap": "hiphop", "trap": "hiphop", "drill": "hiphop", "grime": "hiphop", "phonk": "hiphop",
    "crunk": "hiphop", "bap": "hiphop", "horrorcore": "hiphop", "turntablism": "hiphop", "bounce": "hiphop",
    "pop": "pop", "idol": "pop", "chanson": "pop", "ballad": "pop", "yé-yé": "pop", "cabaret": "pop",
    "soul": "soul", "funk": "soul", "r&b": "soul", "rnb": "soul", "gospel": "soul", "disco": "soul",
    "doo-wop": "soul", "motown": "soul", "boogie": "soul", "spiritual": "soul",
    "jazz": "jazz", "bop": "jazz", "bebop": "jazz", "swing": "jazz", "ragtime": "jazz", "dixieland": "jazz",
    "blues": "blues", "boogie-woogie": "blues",
    "folk": "folk", "country": "folk", "bluegrass": "folk", "americana": "folk", "songwriter": "folk",
    "celtic": "folk", "shanty": "folk", "yodeling": "folk", "western": "folk", "honky": "folk",
    "classical": "classical", "opera": "classical", "baroque": "classical", "symphony": "classical",
    "concerto": "classical", "sonata": "classical", "oratorio": "classical", "chamber": "classical",
    "choral": "classical", "cantata": "classical", "mass": "classical", "requiem": "classical", "fugue": "classical",
    "madrigal": "classical", "motet": "classical", "medieval": "classical", "renaissance": "classical",
    "impressionism": "classical", "serialism": "classical", "operetta": "classical", "lied": "classical",
    "romanticism": "classical", "march": "classical", "waltz": "classical", "suite": "classical",
    "latin": "latin", "samba": "latin", "cumbia": "latin", "salsa": "latin", "bossa": "latin", "tango": "latin",
    "bachata": "latin", "merengue": "latin", "mpb": "latin", "forró": "latin", "sertanejo": "latin",
    "pagode": "latin", "axé": "latin", "corrido": "latin", "corridos": "latin", "banda": "latin",
    "mariachi": "latin", "norteño": "latin", "ranchera": "latin", "bolero": "latin", "mambo": "latin",
    "son": "latin", "trova": "latin", "vallenato": "latin", "brasileiro": "latin", "guaracha": "latin",
    "champeta": "latin", "choro": "latin", "frevo": "latin", "tropicália": "latin", "huayno": "latin",
    "reggae": "caribbean", "ska": "caribbean", "dub": "caribbean", "dancehall": "caribbean", "calypso": "caribbean",
    "soca": "caribbean", "zouk": "caribbean", "kompa": "caribbean", "rocksteady": "caribbean", "mento": "caribbean",
    "konpa": "caribbean", "bouyon": "caribbean", "biguine": "caribbean", "ragga": "caribbean", "lovers": "caribbean",
    "afrobeat": "africa", "afrobeats": "africa", "highlife": "africa", "soukous": "africa", "mbalax": "africa",
    "gnawa": "africa", "amapiano": "africa", "kwaito": "africa", "jùjú": "africa", "juju": "africa",
    "raï": "africa", "rai": "africa", "maloya": "africa", "séga": "africa", "makossa": "africa", "taarab": "africa",
    "benga": "africa", "coupé-décalé": "africa", "ndombolo": "africa", "mbaqanga": "africa", "chaabi": "africa",
    "gqom": "africa", "bongo": "africa", "fuji": "africa", "apala": "africa", "rumba": "africa",
    "gamelan": "asia", "raga": "asia", "carnatic": "asia", "hindustani": "asia", "qawwali": "asia", "ghazal": "asia",
    "enka": "asia", "noh": "asia", "gagaku": "asia", "kabuki": "asia", "dangdut": "asia", "bhangra": "asia",
    "filmi": "asia", "kayōkyoku": "asia", "trot": "asia", "pansori": "asia", "mugham": "asia", "maqam": "asia",
    "arabesk": "asia", "dabke": "asia", "khaleeji": "asia", "sufi": "asia", "bhajan": "asia", "kirtan": "asia",
    "thumri": "asia", "dhrupad": "asia", "min'yō": "asia", "luk": "asia", "mor": "asia", "guoyue": "asia",
    "flamenco": "europe", "fado": "europe", "rebetiko": "europe", "klezmer": "europe", "tarantella": "europe",
    "mazurka": "europe", "joik": "europe", "sevdalinka": "europe", "chalga": "europe", "manele": "europe",
    "laiko": "europe", "schottische": "europe", "krakowiak": "europe", "kujawiak": "europe", "doina": "europe",
    "klapa": "europe", "musette": "europe", "canzone": "europe", "csárdás": "europe", "fandango": "europe",
    "jota": "europe", "sardana": "europe", "rembetiko": "europe", "polska": "europe", "hambo": "europe",
    "soundtrack": "other", "musical": "other", "spoken": "other", "comedy": "other", "audio": "other",
    "sermon": "other", "lullaby": "other", "beatboxing": "other", "jingle": "other", "children's": "other",
    "christmas": "other", "poetry": "other", "asmr": "other", "field": "other", "meditation": "other",
}
SUFFIXES = [("core", "metal"), ("wave", "electro"), ("step", "electro"), ("hop", "hiphop"), ("pop", "pop"),
            ("rock", "rock"), ("metal", "metal"), ("punk", "punk"), ("jazz", "jazz"), ("house", "electro"),
            ("funk", "soul"), ("folk", "folk"), ("gaze", "rock"), ("billy", "rock")]
SUFFIX_EXCEPT = {"hardcore": "punk", "nightcore": "electro", "horrorcore": "hiphop"}

# repli par pays d'origine (ISO 3166-1)
AFRICA = set("DZ AO BJ BW BF BI CM CV CF TD KM CD CG CI DJ EG GQ ER SZ ET GA GM GH GN GW KE LS LR LY MG MW ML MR MU "
             "MA MZ NA NE NG RW ST SN SC SL SO ZA SS SD TZ TG TN UG ZM ZW RE".split())
LATIN = set("AR BO BR CL CO CR EC SV GT HN MX NI PA PY PE UY VE".split())
EUROPE = set("AL AD AT BY BE BA BG HR CY CZ DK EE FI FR DE GR HU IS IE IT LV LI LT LU MT MD MC ME NL MK NO PL PT RO RU "
             "SM RS SK SI ES SE CH UA GB VA FO".split())
CARIBBEAN = set("JM TT HT CU DO PR BB BS GP MQ LC VC GD DM KN AG BZ SR GY CW AW".split())
ASIA = set("JP KR KP CN TW HK MO MN IN PK BD LK NP BT MV AF IR IQ SY LB JO IL PS SA YE OM AE QA BH KW TR AZ AM GE "
           "KZ UZ TM KG TJ TH VN LA KH MM MY SG ID PH BN TL".split())

GOLDEN = math.pi * (3 - math.sqrt(5))


def _words(name: str) -> list[str]:
    return [w for w in re.split(r"[\s/]+", name.lower()) if w]


def _by_name(name: str) -> str | None:
    n = name.lower()
    if n in OVERRIDES:
        return OVERRIDES[n]
    words = _words(n)
    for w in reversed(words):
        for part in (w, *reversed(w.split("-"))):
            if part in SUFFIX_EXCEPT:
                return SUFFIX_EXCEPT[part]
            if part in WORDS:
                return WORDS[part]
            if part.startswith("afro") and len(part) > 4:
                return "africa"
            for suf, c in SUFFIXES:
                if part.endswith(suf) and len(part) > len(suf) + 2:
                    return c
    return None


def _by_country(codes: list[str]) -> str | None:
    for code in codes:
        for group, c in ((AFRICA, "africa"), (CARIBBEAN, "caribbean"), (LATIN, "latin"), (ASIA, "asia"), (EUROPE, "europe")):
            if code in group:
                return c
    return None


def assign(genres: dict[str, dict], parents: dict[str, set[str]], influences: dict[str, set[str]]) -> dict[str, str]:
    """Continent de chaque genre : son nom, sinon sa filiation (parents, puis enfants et influences), sinon son pays."""
    anchors = {a: c for c, _, _, a in CONTINENTS if a}
    out: dict[str, str] = {}
    for m, g in genres.items():
        c = anchors.get(g["name"]) or _by_name(g["name"])
        if c:
            out[m] = c
    kids: dict[str, set[str]] = defaultdict(set)
    for m, ps in parents.items():
        for p in ps:
            kids[p].add(m)
    for _ in range(8):  # filiation : vote des voisins deja places (parents 3, enfants et influences 1)
        changed = False
        for m in genres:
            if m in out:
                continue
            votes: dict[str, float] = defaultdict(float)
            for p in parents.get(m, ()):
                if p in out:
                    votes[out[p]] += 3 + genres.get(p, {}).get("links", 0) / 100
            for k in kids.get(m, ()):
                if k in out:
                    votes[out[k]] += 1
            for i in influences.get(m, ()):
                if i in out:
                    votes[out[i]] += 1
            if votes:
                out[m] = max(votes.items(), key=lambda kv: kv[1])[0]
                changed = True
        if not changed:
            break
    for m, g in genres.items():
        if m not in out:
            out[m] = _by_country(g["countries"]) or "other"
    return out


def _spiral(members: list[str], weight: dict[str, float], spacing: float, rotate: float) -> dict[str, tuple[float, float]]:
    """Places autour de (0, 0) : les plus lourds au centre, surface de chacun proportionnelle a son poids."""
    pos, acc = {}, 0.0
    for i, m in enumerate(members):
        w = weight[m]
        r = spacing * math.sqrt(acc + w / 2)
        a = rotate + i * GOLDEN
        pos[m] = (r * math.cos(a), r * math.sin(a))
        acc += w
    return pos


def layout_continent(members: list[str], root: str, genres: dict[str, dict], parents: dict[str, set[str]]):
    """Positions locales (autour de 0, 0) : chaque sous-famille en spirale autour de son genre parent."""
    inside = set(members)
    links = {m: genres[m]["links"] for m in members}
    kids: dict[str, list[str]] = defaultdict(list)
    order = sorted(members, key=lambda m: -links[m])
    # arbre : parcours en largeur depuis le genre phare, les parents les plus connus d'abord
    parent: dict[str, str | None] = {root: None}
    queue = [root]
    child_of: dict[str, list[str]] = defaultdict(list)
    for m in order:
        for p in parents.get(m, ()):
            if p in inside and p != m:
                child_of[p].append(m)
    while queue:
        n = queue.pop(0)
        for k in sorted(child_of.get(n, ()), key=lambda m: -links[m]):
            if k not in parent:
                parent[k] = n
                queue.append(k)
    for m in order:
        if m not in parent:
            parent[m] = root
    for m in order:
        if parent[m] is not None:
            kids[parent[m]].append(m)
    weight: dict[str, float] = {}

    def w(n: str) -> float:
        if n not in weight:
            weight[n] = 1 + sum(w(k) for k in kids.get(n, ()))
        return weight[n]

    w(root)
    pos = {root: (0.0, 0.0)}
    stack = [root]
    while stack:
        n = stack.pop()
        ks = sorted(kids.get(n, ()), key=lambda k: -w(k))
        if not ks:
            continue
        # place de la famille autour de son parent ; la racine laisse un trou pour son nom
        sub = _spiral(ks, {k: w(k) for k in ks}, 15.0, int(n[:6], 16) % 628 / 100)
        cx, cy = pos[n]
        hole = 30.0 if n == root else 9.0
        for k, (x, y) in sub.items():
            d = math.hypot(x, y) or 1.0
            pos[k] = (cx + x + hole * x / d, cy + y + hole * y / d)
            stack.append(k)
    return pos, parent


def relax(pos: dict[str, list[float]], size: dict[str, float], fixed: set[str], home: dict[str, tuple[float, float, float]],
          rounds: int = 60) -> None:
    """Ecarte les points trop proches (grille de voisinage) en les gardant dans leur continent."""
    gap = 12.0
    cell = 2 * max(size.values()) + gap
    for _ in range(rounds):
        grid: dict[tuple[int, int], list[str]] = defaultdict(list)
        for m, (x, y) in pos.items():
            grid[(int(x // cell), int(y // cell))].append(m)
        moved = 0.0
        for (gx, gy), ms in grid.items():
            near = [o for dx in (-1, 0, 1) for dy in (-1, 0, 1) for o in grid.get((gx + dx, gy + dy), ())]
            for a in ms:
                ax, ay = pos[a]
                for b in near:
                    if b <= a:
                        continue
                    bx, by = pos[b]
                    dx, dy = bx - ax, by - ay
                    d = math.hypot(dx, dy)
                    want = size[a] + size[b] + gap
                    if d >= want:
                        continue
                    if d < 1e-6:
                        dx, dy, d = 1.0, 0.0, 1.0
                    push = (want - d) / 2
                    ux, uy = dx / d * push, dy / d * push
                    if a not in fixed:
                        pos[a][0] -= ux
                        pos[a][1] -= uy
                    if b not in fixed:
                        pos[b][0] += ux
                        pos[b][1] += uy
                    moved += push
        for m, (cx, cy, r) in home.items():  # pas de fuite hors du continent
            x, y = pos[m]
            d = math.hypot(x - cx, y - cy)
            if d > r:
                pos[m][0] = cx + (x - cx) * r / d
                pos[m][1] = cy + (y - cy) * r / d
        if moved < 1:
            break


def compute(genres: dict[str, dict], parents: dict[str, set[str]], influences: dict[str, set[str]]) -> dict:
    """{continents, genres} : la carte entiere, a partir des genres {mbid: {name, links, year, countries}}."""
    cont = assign(genres, parents, influences)
    size = {m: 3 + 1.15 * math.log2(1 + g["links"]) for m, g in genres.items()}
    members: dict[str, list[str]] = defaultdict(list)
    for m, c in cont.items():
        members[c].append(m)
    by_name = {g["name"]: m for m, g in genres.items()}
    local, tree, radius, roots = {}, {}, {}, {}
    for cid, _, _, anchor in CONTINENTS:
        ms = members.get(cid, [])
        if not ms:
            continue
        root = by_name.get(anchor) if anchor and by_name.get(anchor) in ms else max(ms, key=lambda m: genres[m]["links"])
        roots[cid] = root
        p, par = layout_continent(ms, root, genres, parents)
        local[cid], tree[cid] = p, par
        # rayon : la surface qu'il faut a ses points une fois ecartes
        need = math.sqrt(sum((2 * size[m] + 12) ** 2 for m in ms) / math.pi) * 1.25 + 40
        radius[cid] = need
    # continents : la pop au centre, les autres en anneau dans l'ordre (voisins musicaux cote a cote)
    ring = [c for c in CONTINENT_IDS if c in radius and c != "pop"]
    gap = 70.0
    circumference = sum(radius[a] + radius[b] + gap for a, b in zip(ring, ring[1:] + ring[:1]))
    big = max(radius[c] for c in ring)
    R = max(circumference / (2 * math.pi), radius.get("pop", 0) + big + gap)
    centers: dict[str, list[float]] = {}
    if "pop" in radius:
        centers["pop"] = [0.0, 0.0]
    angle = -math.pi / 2
    for i, c in enumerate(ring):
        if i:
            prev = ring[i - 1]
            angle += 2 * math.pi * (radius[prev] + radius[c] + gap) / circumference
        centers[c] = [R * math.cos(angle), R * math.sin(angle)]
    for _ in range(200):  # aucun continent ne chevauche son voisin
        ok = True
        ids = list(centers)
        for i, a in enumerate(ids):
            for b in ids[i + 1:]:
                dx, dy = centers[b][0] - centers[a][0], centers[b][1] - centers[a][1]
                d = math.hypot(dx, dy) or 1.0
                want = radius[a] + radius[b] + gap
                if d < want:
                    ok = False
                    push = (want - d) / 2
                    if a != "pop":
                        centers[a][0] -= dx / d * push
                        centers[a][1] -= dy / d * push
                    if b != "pop":
                        centers[b][0] += dx / d * push
                        centers[b][1] += dy / d * push
        if not ok:
            continue
        break
    # toutes les positions dans le meme repere, puis on ecarte les points (racines fixes)
    pos: dict[str, list[float]] = {}
    home: dict[str, tuple[float, float, float]] = {}
    for cid, p in local.items():
        cx, cy = centers[cid]
        scale = 1.0
        far = max((math.hypot(x, y) for x, y in p.values()), default=1.0)
        if far > radius[cid] * 0.92:
            scale = radius[cid] * 0.92 / far
        for m, (x, y) in p.items():
            pos[m] = [cx + x * scale, cy + y * scale]
            home[m] = (cx, cy, radius[cid] * 0.97)
    relax(pos, size, set(roots.values()), home)
    # niveaux de zoom : le genre phare, puis les plus connus de chaque continent, puis le reste
    tier: dict[str, int] = {}
    for cid, ms in members.items():
        ranked = sorted(ms, key=lambda m: -genres[m]["links"])
        for i, m in enumerate(ranked):
            tier[m] = 0 if m == roots.get(cid) else 1 if i <= 6 else 2 if i <= max(14, len(ms) // 4) else 3
    out_c = [
        {"id": cid, "name": name, "color": color, "x": round(centers[cid][0], 1), "y": round(centers[cid][1], 1),
         "r": round(radius[cid], 1), "root": roots[cid]}
        for cid, name, color, _ in CONTINENTS if cid in centers
    ]
    out_g = []
    for m, g in sorted(genres.items(), key=lambda kv: (tier[kv[0]], -kv[1]["links"])):
        cid = cont[m]
        par = tree[cid].get(m)
        out_g.append({
            "m": m, "n": g["name"], "x": round(pos[m][0], 1), "y": round(pos[m][1], 1), "c": cid, "t": tier[m],
            "s": round(size[m], 1), "p": par, "yr": g.get("year"), "cc": g.get("countries") or [],
        })
    return {"continents": out_c, "genres": out_g}


# ---------- donnees, base et service ----------

async def _fetch() -> tuple[dict[str, dict], dict[str, set[str]], dict[str, set[str]], dict[str, str]]:
    from .explore import genre_index

    index = await genre_index()
    items = await sparql(
        """SELECT ?mb (MAX(?l) AS ?links) WHERE { ?item wdt:P8052 ?mb . OPTIONAL { ?item wikibase:sitelinks ?l } }
           GROUP BY ?mb""",
        timeout=120,
    )
    meta = await sparql(
        """SELECT ?mb (GROUP_CONCAT(DISTINCT ?code) AS ?cc) (MIN(YEAR(?d)) AS ?y) WHERE { ?item wdt:P8052 ?mb .
             OPTIONAL { ?item wdt:P495 ?c . ?c wdt:P297 ?code } OPTIONAL { ?item wdt:P571 ?d } } GROUP BY ?mb""",
        timeout=120,
    )
    par_rows = await sparql(
        "SELECT ?mb ?pmb WHERE { ?item wdt:P8052 ?mb ; wdt:P279 ?p . ?p wdt:P8052 ?pmb }", timeout=120
    )
    inf_rows = await sparql(
        "SELECT ?mb ?pmb WHERE { ?item wdt:P8052 ?mb ; wdt:P737 ?p . ?p wdt:P8052 ?pmb }", timeout=120
    )
    names = await sparql(
        """SELECT ?code ?label WHERE { ?c wdt:P297 ?code ; rdfs:label ?label . FILTER(LANG(?label) = "fr") }""",
        timeout=120,
    )
    links = {r["mb"]: int(float(r.get("links") or 0)) for r in items}
    info = {r["mb"]: r for r in meta}
    genres: dict[str, dict] = {}
    for g in index:
        m = info.get(g["mbid"], {})
        year = int(float(m["y"])) if m.get("y") else None
        genres[g["mbid"]] = {
            "name": g["name"],
            "links": links.get(g["mbid"], 0),
            "year": year if year and 500 <= year <= 2100 else None,
            "countries": sorted(set((m.get("cc") or "").split())),
        }
    parents: dict[str, set[str]] = defaultdict(set)
    for r in par_rows:
        if r["mb"] in genres and r["pmb"] in genres and r["mb"] != r["pmb"]:
            parents[r["mb"]].add(r["pmb"])
    influences: dict[str, set[str]] = defaultdict(set)
    for r in inf_rows:
        if r["mb"] in genres and r["pmb"] in genres and r["mb"] != r["pmb"]:
            influences[r["mb"]].add(r["pmb"])
    countries = {r["code"]: r["label"] for r in names if len(r["code"]) == 2}
    return genres, parents, influences, countries


_served: dict | None = None  # {version, raw (json), gz}
_building: asyncio.Task | None = None


async def rebuild() -> None:
    t0 = time.monotonic()
    genres, parents, influences, countries = await _fetch()
    data = await asyncio.to_thread(compute, genres, parents, influences)
    used = sorted({c for g in data["genres"] for c in g["cc"]})
    meta = {"continents": data["continents"], "countries": {c: countries.get(c, c) for c in used}}
    async with pool.connection() as conn:
        async with conn.transaction():
            await conn.execute("DELETE FROM genre_map")
            async with conn.cursor() as cur:
                await cur.executemany(
                    """INSERT INTO genre_map (mbid, name, continent, x, y, size, tier, parent, year, countries)
                       VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s)""",
                    [(g["m"], g["n"], g["c"], g["x"], g["y"], g["s"], g["t"], g["p"], g["yr"], g["cc"])
                     for g in data["genres"]],
                )
            await conn.execute(
                """INSERT INTO genre_map_meta (key, value, built_at) VALUES ('map', %s, now())
                   ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, built_at = now()""",
                (json.dumps(meta, ensure_ascii=False),),
            )
    global _served
    _served = None
    log.info("carte des genres : %d genres, %d continents en %.1f s", len(data["genres"]), len(data["continents"]),
             time.monotonic() - t0)


def _start_build() -> asyncio.Task:
    global _building
    if _building is None or _building.done():
        _building = asyncio.create_task(rebuild())
    return _building


async def _load() -> dict | None:
    async with pool.connection() as conn:
        meta = await (await conn.execute("SELECT value, built_at FROM genre_map_meta WHERE key = 'map'")).fetchone()
        if not meta:
            return None
        rows = await (
            await conn.execute(
                "SELECT mbid, name, continent, x, y, size, tier, parent, year, countries FROM genre_map ORDER BY tier, size DESC"
            )
        ).fetchall()
    genres = [
        {"m": r["mbid"], "n": r["name"], "x": r["x"], "y": r["y"], "c": r["continent"], "t": r["tier"], "s": r["size"],
         "p": r["parent"], "yr": r["year"], "cc": r["countries"] or []}
        for r in rows
    ]
    body = {**meta["value"], "genres": genres}
    raw = json.dumps(body, ensure_ascii=False, separators=(",", ":")).encode()
    version = hashlib.sha1(raw).hexdigest()[:12]
    raw = json.dumps({"version": version, **body}, ensure_ascii=False, separators=(",", ":")).encode()
    if (time.time() - meta["built_at"].timestamp()) > MAP_TTL:
        _start_build()  # vieille de plus d'un mois : servie quand meme, refaite en fond
    return {"version": version, "raw": raw, "gz": gzip.compress(raw, 6)}


async def served() -> dict:
    """La carte prete a envoyer ; la toute premiere fois, on la construit (une trentaine de secondes)."""
    global _served
    if _served is None:
        _served = await _load()
    if _served is None:
        await asyncio.shield(_start_build())
        _served = await _load()
    if _served is None:
        raise RuntimeError("carte des genres indisponible")
    return _served


async def warm() -> None:
    """Au demarrage : construit la carte si la base n'en a pas encore."""
    try:
        await served()
    except Exception as e:
        log.warning("carte des genres : %s", e)


async def visit(user_id: int, mbid: str) -> None:
    async with pool.connection() as conn:
        await conn.execute(
            "INSERT INTO genre_visits (user_id, mbid) VALUES (%s, %s) ON CONFLICT DO NOTHING", (user_id, mbid)
        )


async def explored(user_id: int) -> list[str]:
    """Genres sortis du brouillard : ceux de tes ecoutes et de tes notes, et ceux que tu as ouverts ou ecoutes."""
    from .explore import my_genres

    async with pool.connection() as conn:
        rows = await (await conn.execute("SELECT mbid FROM genre_visits WHERE user_id = %s", (user_id,))).fetchall()
    out = {r["mbid"] for r in rows}
    try:
        out |= {g["mbid"] for g in await my_genres(user_id, limit=400)}
    except Exception as e:
        log.warning("genres ecoutes : %s", e)
    # genres de tes artistes calcules par l'accueil (etiquettes ListenBrainz / MusicBrainz, par nom)
    from .home import _home_key, peek
    from .explore import _flat

    hit = await peek(_home_key(user_id))
    tags = {_flat(t) for t in ((hit[0] or {}).get("tags") or [])} if hit else set()
    if tags:
        m = await served()
        out |= {g["m"] for g in json.loads(m["raw"])["genres"] if _flat(g["n"]) in tags}
    return sorted(out)
