"""hugzik-watchdog (sur le Pi) : verifie toutes les 15 min que la musique sort, repare yt-dlp, previent sinon.

Un tour :
1. musike cherche un titre (requete tournante) et en sert les 256 premiers Ko, comme le ferait l'app ;
2. l'adresse publique repond (tunnel du Pi + VPS + Traefik), le cerveau aussi.
Si la musique ne sort plus : nouvel essai 1 min plus tard, puis mise a jour de yt-dlp par musike
(POST /api/system/ytdlp, stable puis nightly), puis alerte si ca ne suffit pas. Une alerte par panne, une au retour.
Chaque jour, yt-dlp est aussi mis a jour d'avance si musike en signale une nouvelle version.

Alertes : ALERT_URL = un sujet ntfy (https://ntfy.sh/<sujet>) ou un webhook Discord. Vide = journal seulement.
"""
import logging
import os
import time

import httpx

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(message)s")
logging.getLogger("httpx").setLevel(logging.WARNING)
log = logging.getLogger("watchdog")
MUSIKE = os.environ.get("MUSIKE_URL", "http://musike:4180").rstrip("/")
PUBLIC = os.environ.get("PUBLIC_URL", "https://hugzik.skaterider.ovh").rstrip("/")
ALERT_URL = os.environ.get("ALERT_URL", "").strip()
EVERY = float(os.environ.get("WATCHDOG_EVERY_S", "900"))
QUERIES = ["daft punk one more time", "beach house space song", "stromae alors on danse", "radiohead weird fishes",
           "air la femme d'argent", "khruangbin maria tambien", "the strokes reptilia", "aya nakamura djadja"]

musike = httpx.Client(timeout=60, headers={"authorization": f"Bearer {os.environ['MUSIKE_TOKEN']}"})
web = httpx.Client(timeout=20)


def alert(title: str, text: str, urgent: bool = False) -> None:
    log.warning("ALERTE %s : %s", title, text)
    if not ALERT_URL:
        return
    try:
        if "discord.com/api/webhooks" in ALERT_URL:
            web.post(ALERT_URL, json={"content": f"**{title}**\n{text}"}).raise_for_status()
        else:
            # publication JSON de ntfy (les accents passent, contrairement aux en-tetes)
            base, topic = ALERT_URL.rstrip("/").rsplit("/", 1)
            web.post(base, json={
                "topic": topic, "title": title, "message": text, "priority": 4 if urgent else 3,
                "tags": ["rotating_light" if urgent else "white_check_mark"],
            }).raise_for_status()
    except Exception as e:
        log.warning("alerte non envoyee : %s", e)


def check_music(turn: int) -> str | None:
    """None si un titre sort, sinon ce qui coince."""
    q = QUERIES[turn % len(QUERIES)]
    try:
        tracks = musike.get(f"{MUSIKE}/api/search", params={"q": q}).raise_for_status().json()["tracks"]
        if not tracks:
            return f"recherche vide ({q})"
        tid = tracks[0]["id"]
        size = 0
        with musike.stream("GET", f"{MUSIKE}/api/stream/{tid}/audio", headers={"range": "bytes=0-262143"}) as r:
            if r.status_code not in (200, 206):
                return f"flux {tid} : HTTP {r.status_code} {r.read()[:200].decode(errors='replace')}"
            for chunk in r.iter_bytes(1 << 15):
                size += len(chunk)
                if size >= 262144:
                    break
        return None if size >= 65536 else f"flux {tid} : {size} octets seulement"
    except Exception as e:
        return f"{type(e).__name__} : {e}"[:300]


def check_public() -> str | None:
    for url in (f"{PUBLIC}/api/health", f"{PUBLIC}/brain/health"):
        try:
            web.get(url).raise_for_status()
        except Exception as e:
            return f"{url} : {e}"[:300]
    return None


def system() -> dict:
    return musike.get(f"{MUSIKE}/api/system").raise_for_status().json()


def update_ytdlp(channel: str) -> str:
    """Lance la mise a jour par musike et attend la fin. Renvoie « ancienne -> nouvelle » ou l'erreur."""
    before = system()["ytdlp"].get("version")
    musike.post(f"{MUSIKE}/api/system/ytdlp", json={"channel": channel}).raise_for_status()
    for _ in range(60):
        time.sleep(5)
        job = system().get("job") or {}
        if job.get("status") != "running":
            break
    after = system()["ytdlp"].get("version")
    status = job.get("status", "?")
    log.info("yt-dlp %s (%s) : %s -> %s", channel, status, before, after)
    return f"{before} -> {after} ({channel}, {status})"


def repair(turn: int) -> tuple[str | None, str]:
    """Essaie de faire ressortir la musique. Renvoie (erreur restante, ce qui a ete fait)."""
    done = []
    for channel in ("stable", "nightly"):
        try:
            done.append("yt-dlp " + update_ytdlp(channel))
        except Exception as e:
            done.append(f"mise a jour {channel} impossible : {e}")
        err = check_music(turn)
        if err is None:
            return None, " ; ".join(done)
    return err, " ; ".join(done)


def main() -> None:
    log.info("hugzik-watchdog demarre (toutes les %.0f s, alertes %s)", EVERY, "oui" if ALERT_URL else "non")
    turn, music_down, public_down, last_update_check = 0, False, False, 0.0
    while True:
        turn += 1
        err = check_music(turn)
        if err:
            log.warning("musique : %s ; nouvel essai dans 1 min", err)
            time.sleep(60)
            err = check_music(turn + 1)
        if err and not music_down:
            err, done = repair(turn)
            if err:
                music_down = True
                alert("hugzik : plus de musique", f"{err}\nDeja tente : {done}", urgent=True)
            else:
                alert("hugzik : réparé tout seul", f"La musique ne sortait plus, c'est reparti apres : {done}")
        elif not err and music_down:
            music_down = False
            alert("hugzik : la musique est revenue", "Le titre test sort de nouveau.")
        elif not err:
            log.info("musique OK")

        perr = check_public()
        if perr and not public_down:
            public_down = True
            alert("hugzik : injoignable de l'exterieur", f"{perr}\n(tunnel du Pi, VPS ou cerveau)", urgent=True)
        elif not perr and public_down:
            public_down = False
            alert("hugzik : de nouveau joignable", "L'adresse publique et le cerveau repondent.")

        # une fois par jour : yt-dlp a jour d'avance
        if time.time() - last_update_check > 86400 and not music_down:
            last_update_check = time.time()
            try:
                info = system()["ytdlp"]
                if info.get("updateAvailable"):
                    log.info("nouvelle version de yt-dlp : %s", update_ytdlp(info.get("channel") or "stable"))
            except Exception as e:
                log.warning("verification de yt-dlp : %s", e)
        time.sleep(EVERY)


if __name__ == "__main__":
    main()
