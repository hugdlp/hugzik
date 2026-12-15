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


def _trigrams(name: str) -> set[str]:
    s = f"  {name.lower()} "
    return {s[i:i + 3] for i in range(len(s) - 2)}


def _name_clusters(ms: list[str], names: dict[str, str], size: int) -> list[list[str]]:
    """Groupes d'environ `size` genres aux noms proches (trigrammes de lettres), toujours les memes."""
    tri = {m: _trigrams(names[m]) for m in ms}
    sim = lambda a, b: len(tri[a] & tri[b]) / (len(tri[a] | tri[b]) or 1)  # noqa: E731
    k = max(2, len(ms) // size)
    order = sorted(ms, key=lambda m: hashlib.md5(m.encode()).hexdigest())
    centers = order[:k]
    groups: list[list[str]] = []
    for _ in range(6):
        groups = [[] for _ in centers]
        cap = int(len(ms) / k * 1.4) + 1  # pas de groupe geant
        for m in sorted(ms, key=lambda m: -max(sim(m, c) for c in centers)):
            for i in sorted(range(k), key=lambda i: -sim(m, centers[i])):
                if len(groups[i]) < cap:
                    groups[i].append(m)
                    break
        centers = [max(g, key=lambda a: sum(sim(a, b) for b in g)) if g else c for g, c in zip(groups, centers)]
    return [g for g in groups if g]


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
    # arbre en branches : chaque sous-famille part dans sa direction (part d'angle selon sa taille) et forme une
    # presqu'ile ; les genres sans enfants se serrent en grappe autour de leur parent
    pos = {root: (0.0, 0.0)}
    stack = [(root, 0.0, 2 * math.pi)]  # (genre, direction, ouverture)
    while stack:
        n, heading, spread = stack.pop()
        ks = sorted(kids.get(n, ()), key=lambda k: -w(k))
        if not ks:
            continue
        cx, cy = pos[n]
        branches: list = [k for k in ks if w(k) > 1]
        leaves = [k for k in ks if w(k) == 1]
        # beaucoup de genres a plat : ilots par pays d'origine (sinon par decennie), places comme des branches
        islands: dict[str, list[str]] = {}
        if len(leaves) > 18:
            groups: dict[str, list[str]] = defaultdict(list)
            for k in leaves:
                g = genres[k]
                key = (g.get("countries") or [None])[0] or (f"{g['year'] // 10}0s" if g.get("year") else None)
                if key:
                    groups[key].append(k)
            for key, ms in groups.items():
                if len(ms) >= 4:
                    islands[f"isle:{n}:{key}"] = ms
            inisle = {k for ms in islands.values() for k in ms}
            leaves = [k for k in leaves if k not in inisle]
        # encore beaucoup sans pays ni date (Hors-pistes) : ilots de noms qui se ressemblent (souvent la meme langue)
        if len(leaves) > 40:
            for i, ms in enumerate(_name_clusters(leaves, {k: genres[k]["name"] for k in leaves}, 30)):
                islands[f"isle:{n}:nom{i}"] = ms
            leaves = []
        branches += list(islands)
        hole = 26.0 if n == root else 8.0
        # grappe des feuilles autour du parent
        sub = _spiral(leaves, {k: 1.0 for k in leaves}, 11.0, int(n[:6], 16) % 628 / 100)
        for k, (x, y) in sub.items():
            d = math.hypot(x, y) or 1.0
            pos[k] = (cx + x + hole * x / d, cy + y + hole * y / d)
        if not branches:
            continue
        bw = {k: len(islands[k]) if k in islands else w(k) for k in branches}
        total = sum(bw.values())
        clump = 11.0 * math.sqrt(len(leaves)) + hole
        a = heading - spread / 2
        # les ilots s'intercalent entre les branches (ordre fixe, propre au parent)
        branches.sort(key=lambda k: hashlib.md5(k.encode()).hexdigest())
        for k in branches:
            part = spread * bw[k] / total
            h = int(hashlib.md5(k.encode()).hexdigest()[:4], 16) / 0xFFFF
            ang = a + part / 2 + (h - 0.5) * part * 0.35
            a += part
            dist = clump * 0.6 + 16.0 + 9.0 * math.sqrt(bw[k]) * (1 + 0.5 * h)
            if k in islands:  # assez loin pour que les ilots voisins ne se touchent pas
                isle_r = 11.0 * math.sqrt(bw[k]) + 10.0
                ring = sum(11.0 * math.sqrt(len(islands[i])) + 18.0 for i in islands) / math.pi
                dist = max(dist, clump + isle_r * 1.1, ring) * (1 + 0.2 * h)
            px, py = cx + dist * math.cos(ang), cy + dist * math.sin(ang)
            if k in islands:
                ms = sorted(islands[k], key=lambda m: -links[m])
                for m, (x, y) in _spiral(ms, {m: 1.0 for m in ms}, 11.0, h * 6.28).items():
                    pos[m] = (px + x, py + y)
                continue
            pos[k] = (px, py)
            # la branche s'ouvre en eventail vers l'exterieur, sans repartir en arriere
            stack.append((k, ang, min(math.pi * 0.9, max(part, 1.1))))
    return pos, parent


def relax(pos: dict[str, list[float]], size: dict[str, float], fixed: set[str], home: dict[str, tuple[float, float, float]],
          rounds: int = 60) -> None:
    """Ecarte les points trop proches (grille de voisinage) en les gardant dans leur continent."""
    gap = 5.0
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


def _jitter(m: str, amount: float) -> tuple[float, float]:
    """Petit decalage fixe propre a chaque genre : casse la regularite de la spirale."""
    a = int(m[:8], 16) / 0xFFFFFFFF * 2 * math.pi
    d = int(m[9:13], 16) / 0xFFFF * amount
    return d * math.cos(a), d * math.sin(a)


# ---------- relief : cotes et courbes de niveau de chaque continent ----------

LAND_STEP = 9.0  # pas de la grille
LAND_LEVELS = (0.32, 1.25, 2.6)  # cote, puis deux lignes de relief autour des grappes de genres


def _field(points: list[tuple[float, float, float]], x0: float, y0: float, nx: int, ny: int) -> list[list[float]]:
    """Densite des genres sur la grille (une bosse gaussienne par genre, plus large pour les connus)."""
    f = [[0.0] * nx for _ in range(ny)]
    for px, py, s in points:
        sig = 15.0 + 1.6 * s
        reach = 3 * sig
        i0, i1 = max(0, int((px - reach - x0) / LAND_STEP)), min(nx - 1, int((px + reach - x0) / LAND_STEP) + 1)
        j0, j1 = max(0, int((py - reach - y0) / LAND_STEP)), min(ny - 1, int((py + reach - y0) / LAND_STEP) + 1)
        k = -1 / (2 * sig * sig)
        for j in range(j0, j1 + 1):
            dy = y0 + j * LAND_STEP - py
            row = f[j]
            for i in range(i0, i1 + 1):
                dx = x0 + i * LAND_STEP - px
                row[i] += math.exp((dx * dx + dy * dy) * k)
    return f


def _contours(f: list[list[float]], level: float, x0: float, y0: float) -> list[list[tuple[float, float]]]:
    """Carres qui marchent : les lignes ou la densite vaut `level` (fermees, la grille a un bord vide)."""
    ny, nx = len(f), len(f[0])

    def pt(i, j, a, b):  # point interpole sur l'arete (i, j) -> (a, b)
        va, vb = f[j][i], f[b][a]
        t = (level - va) / (vb - va) if vb != va else 0.5
        return (x0 + (i + (a - i) * t) * LAND_STEP, y0 + (j + (b - j) * t) * LAND_STEP)

    segs: list[tuple[tuple, tuple, tuple, tuple]] = []  # (cle arete 1, point 1, cle arete 2, point 2)
    for j in range(ny - 1):
        for i in range(nx - 1):
            c = ((f[j][i] > level) << 3) | ((f[j][i + 1] > level) << 2) | ((f[j + 1][i + 1] > level) << 1) | (f[j + 1][i] > level)
            if c in (0, 15):
                continue
            top, right = ((i, j), (i + 1, j)), ((i + 1, j), (i + 1, j + 1))
            bottom, left = ((i, j + 1), (i + 1, j + 1)), ((i, j), (i, j + 1))
            edges = {
                1: [(left, bottom)], 2: [(bottom, right)], 3: [(left, right)], 4: [(top, right)],
                5: [(left, top), (bottom, right)], 6: [(top, bottom)], 7: [(left, top)], 8: [(left, top)],
                9: [(top, bottom)], 10: [(left, bottom), (top, right)], 11: [(top, right)], 12: [(left, right)],
                13: [(bottom, right)], 14: [(left, bottom)],
            }[c]
            for e1, e2 in edges:
                segs.append((e1, pt(*e1[0], *e1[1]), e2, pt(*e2[0], *e2[1])))
    # on enchaine les segments par leurs aretes communes
    by_edge: dict[tuple, list[int]] = defaultdict(list)
    for n, (e1, _, e2, _) in enumerate(segs):
        by_edge[e1].append(n)
        by_edge[e2].append(n)
    used = [False] * len(segs)
    loops = []
    for start in range(len(segs)):
        if used[start]:
            continue
        used[start] = True
        e1, p1, e2, p2 = segs[start]
        line, edge = [p1, p2], e2
        while True:
            nxt = next((n for n in by_edge[edge] if not used[n]), None)
            if nxt is None:
                break
            used[nxt] = True
            a1, q1, a2, q2 = segs[nxt]
            if a1 == edge:
                line.append(q2)
                edge = a2
            else:
                line.append(q1)
                edge = a1
        loops.append(line)
    return loops


def _simplify(line: list[tuple[float, float]], eps: float) -> list[tuple[float, float]]:
    """Douglas-Peucker."""
    if len(line) < 3:
        return line
    (ax, ay), (bx, by) = line[0], line[-1]
    dx, dy = bx - ax, by - ay
    norm = math.hypot(dx, dy)
    best, far = 0.0, 0
    for n, (x, y) in enumerate(line[1:-1], 1):
        d = abs(dy * (x - ax) - dx * (y - ay)) / norm if norm else math.hypot(x - ax, y - ay)
        if d > best:
            best, far = d, n
    if best <= eps:
        return [line[0], line[-1]]
    return _simplify(line[: far + 1], eps)[:-1] + _simplify(line[far:], eps)


def _area(line: list[tuple[float, float]]) -> float:
    return abs(sum(x0 * y1 - x1 * y0 for (x0, y0), (x1, y1) in zip(line, line[1:] + line[:1]))) / 2


def relief(points: list[tuple[float, float, float]]) -> list[list[list[int]]]:
    """Par niveau (cote, puis relief) : les contours du continent, en [x0, y0, x1, y1, ...] entiers."""
    if not points:
        return [[] for _ in LAND_LEVELS]
    pad = 90.0
    x0, y0 = min(p[0] for p in points) - pad, min(p[1] for p in points) - pad
    nx = int((max(p[0] for p in points) + pad - x0) / LAND_STEP) + 2
    ny = int((max(p[1] for p in points) + pad - y0) / LAND_STEP) + 2
    f = _field(points, x0, y0, nx, ny)
    out = []
    for n, level in enumerate(LAND_LEVELS):
        loops = []
        for line in _contours(f, level, x0, y0):
            # petits ilots de relief : du bruit, on les laisse ; les cotes gardent tout
            if len(line) < 4 or (n and _area(line) < 900):
                continue
            pts = _simplify(line, 1.6)
            if pts[0] == pts[-1]:
                pts = pts[:-1]
            if len(pts) >= 3:
                loops.append([v for x, y in pts for v in (round(x), round(y))])
        out.append(loops)
    return out


def _label_spot(levels: list[list[list[int]]], center: list[float]) -> dict:
    """Ou ecrire le nom du continent : au-dessus de sa plus grande ile."""
    coast = levels[0] if levels else []
    if not coast:
        return {"lx": round(center[0]), "ly": round(center[1])}
    big = max(coast, key=len)
    xs, ys = big[0::2], big[1::2]
    return {"lx": round((min(xs) + max(xs)) / 2), "ly": min(ys) - 6}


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
        # on ecarte les points de chaque continent chez lui (la racine reste au centre)
        lp = {m: [x, y] for m, (x, y) in p.items()}
        for m in lp:
            if m != root:
                jx, jy = _jitter(m, 7.0)
                lp[m][0] += jx
                lp[m][1] += jy
        relax(lp, size, {root}, {})
        local[cid] = lp
        radius[cid] = max(math.hypot(x, y) + size[m] for m, (x, y) in lp.items()) + 34
    # continents : la pop au centre ; les autres s'attirent selon les liens entre leurs genres (filiation, influences)
    # et se repoussent tant qu'ils se chevauchent
    affinity: dict[tuple[str, str], float] = defaultdict(float)
    for m, ps in list(parents.items()) + list(influences.items()):
        for q in ps:
            a, b = cont.get(m), cont.get(q)
            if a and b and a != b and a in radius and b in radius:
                affinity[tuple(sorted((a, b)))] += 1
    ids = [c for c in CONTINENT_IDS if c in radius]
    ring = [c for c in ids if c != "pop"]
    R = sum(2 * radius[c] for c in ring) / (2 * math.pi)
    centers = {c: [R * math.cos(-math.pi / 2 + 2 * math.pi * i / len(ring)),
                   R * math.sin(-math.pi / 2 + 2 * math.pi * i / len(ring))] for i, c in enumerate(ring)}
    if "pop" in radius:
        centers["pop"] = [0.0, 0.0]
    top = max(affinity.values(), default=1.0)
    gap = 26.0
    for step in range(600):
        heat = 1 - step / 600
        force = {c: [0.0, 0.0] for c in ids}
        for i, a in enumerate(ids):
            for b in ids[i + 1:]:
                dx, dy = centers[b][0] - centers[a][0], centers[b][1] - centers[a][1]
                d = math.hypot(dx, dy) or 1.0
                ux, uy = dx / d, dy / d
                want = radius[a] + radius[b] + gap
                f = 0.0
                if d < want:
                    f = -(want - d) * 0.5
                else:
                    k = affinity.get((a, b) if a < b else (b, a), 0.0) / top
                    f = (d - want) * (0.02 + 0.12 * math.sqrt(k)) * heat
                force[a][0] += ux * f
                force[a][1] += uy * f
                force[b][0] -= ux * f
                force[b][1] -= uy * f
        for c in ids:
            if c == "pop":
                continue
            centers[c][0] += force[c][0] - centers[c][0] * 0.004 * heat
            centers[c][1] += force[c][1] - centers[c][1] * 0.004 * heat
    for _ in range(300):  # plus aucun chevauchement
        ok = True
        for i, a in enumerate(ids):
            for b in ids[i + 1:]:
                dx, dy = centers[b][0] - centers[a][0], centers[b][1] - centers[a][1]
                d = math.hypot(dx, dy) or 1.0
                want = radius[a] + radius[b] + gap
                if d < want:
                    ok = False
                    push = (want - d) / 2 + 0.5
                    for c, sgn in ((a, -1), (b, 1)):
                        if c != "pop":
                            centers[c][0] += sgn * dx / d * push * (2 if (a == "pop" or b == "pop") else 1)
                            centers[c][1] += sgn * dy / d * push * (2 if (a == "pop" or b == "pop") else 1)
        if ok:
            break
    pos: dict[str, list[float]] = {}
    for cid, p in local.items():
        cx, cy = centers[cid]
        for m, (x, y) in p.items():
            pos[m] = [cx + x, cy + y]
    land = {cid: relief([(pos[m][0], pos[m][1], size[m]) for m in members[cid]]) for cid in local}
    # niveaux de zoom : le genre phare, puis les plus connus de chaque continent, puis le reste
    tier: dict[str, int] = {}
    for cid, ms in members.items():
        ranked = sorted(ms, key=lambda m: -genres[m]["links"])
        for i, m in enumerate(ranked):
            tier[m] = 0 if m == roots.get(cid) else 1 if i <= 6 else 2 if i <= max(14, len(ms) // 4) else 3
    out_c = [
        {"id": cid, "name": name, "color": color, "x": round(centers[cid][0], 1), "y": round(centers[cid][1], 1),
         "r": round(radius[cid], 1), "root": roots[cid], "land": land[cid], **_label_spot(land[cid], centers[cid])}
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
