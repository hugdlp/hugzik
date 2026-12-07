"""hugzik-sound (sur le Pi) : analyse le son des titres avec bliss et envoie les vecteurs au cerveau.

Boucle : le cerveau donne les titres a analyser (likes et titres ecoutes d'abord), l'audio vient de musike (meme Pi,
cache local si le titre a deja ete joue), ffmpeg le convertit en WAV mono, bliss-analyze calcule le vecteur.
Doucement : un titre a la fois, une pause entre deux telechargements pour ne pas tirer sur YouTube.
"""
import json
import logging
import os
import subprocess
import tempfile
import time

import httpx

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(message)s")
log = logging.getLogger("sound")
MUSIKE = os.environ.get("MUSIKE_URL", "http://musike:4180").rstrip("/")
MUSIKE_TOKEN = os.environ["MUSIKE_TOKEN"]
BRAIN = os.environ.get("BRAIN_URL", "https://hugzik.skaterider.ovh/brain").rstrip("/")
SOUND_TOKEN = os.environ["SOUND_TOKEN"]
PAUSE = float(os.environ.get("SOUND_PAUSE_S", "6"))
VERSION = "bliss-0.14"

brain = httpx.Client(timeout=30, headers={"x-sound-token": SOUND_TOKEN})
musike = httpx.Client(timeout=120, headers={"authorization": f"Bearer {MUSIKE_TOKEN}"})


def analyze(track_id: str) -> list[float]:
    with tempfile.TemporaryDirectory() as tmp:
        src, wav = os.path.join(tmp, "audio"), os.path.join(tmp, "audio.wav")
        with musike.stream("GET", f"{MUSIKE}/api/stream/{track_id}/audio") as r:
            r.raise_for_status()
            with open(src, "wb") as f:
                for chunk in r.iter_bytes(1 << 16):
                    f.write(chunk)
        # 22 050 Hz mono (ce qu'utilise bliss), 10 minutes au plus
        subprocess.run(
            ["nice", "-n", "10", "ffmpeg", "-v", "error", "-y", "-i", src, "-t", "600", "-ac", "1", "-ar", "22050", wav],
            check=True, timeout=300,
        )
        out = subprocess.run(["nice", "-n", "10", "bliss-analyze", wav], capture_output=True, text=True, timeout=300)
        res = json.loads(out.stdout.strip().splitlines()[-1])
        if "error" in res:
            raise RuntimeError(res["error"])
        return res["analysis"]


def main() -> None:
    log.info("hugzik-sound demarre (%s)", VERSION)
    while True:
        try:
            todo = brain.get(f"{BRAIN}/sound/todo", params={"limit": 10}).raise_for_status().json()["ids"]
        except Exception as e:
            log.warning("cerveau injoignable : %s", e)
            time.sleep(60)
            continue
        if not todo:
            time.sleep(60)
            continue
        for track_id in todo:
            t = time.time()
            try:
                vector = analyze(track_id)
                item = {"id": track_id, "vector": vector, "version": VERSION}
                log.info("%s analyse en %.1fs", track_id, time.time() - t)
            except httpx.TransportError as e:
                # coupure (musike qui redemarre, reseau) : pas un echec du titre, il reviendra dans la file
                log.warning("%s : %s ; on reessaiera", track_id, e)
                time.sleep(30)
                continue
            except Exception as e:
                item = {"id": track_id, "error": str(e)[:300], "version": VERSION}
                log.warning("%s : %s", track_id, e)
            # le DNS du Pi rate parfois une resolution : on reessaie avant de perdre l'analyse
            for attempt in range(4):
                try:
                    brain.post(f"{BRAIN}/sound/vectors", json={"items": [item]}).raise_for_status()
                    break
                except Exception as e:
                    log.warning("envoi %s (essai %d) : %s", track_id, attempt + 1, e)
                    time.sleep(5 * 2**attempt)
            time.sleep(PAUSE)


if __name__ == "__main__":
    main()
