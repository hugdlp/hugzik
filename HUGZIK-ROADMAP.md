# hugzik : liste de courses et feuille de route

Objectif : un Spotify dont la **découverte** est bien meilleure. Le lecteur existe déjà (musike) ; tout le travail
est dans trois choses : **savoir ce que tu écoutes**, **savoir comment la musique est reliée**, et **le montrer bien**.

On ne réinvente rien : on prend des briques ouvertes, on les branche, on fait notre tambouille.

> Recherche du 07/12/2026. Les points marqués *à vérifier* viennent de docs ou de mémoire, pas d'un essai.

---

## 1. Liste de courses

### À prendre tel quel

| Brique | Ce qu'elle apporte | Coût |
|---|---|---|
| **musike** (notre base) | Lecteur, recherche YouTube Music, artistes, albums, genres YTM, radio YTM, paroles, historique + `stats.json`, import Spotify (Exportify) | déjà là |
| **ListenBrainz** (MetaBrainz, gratuit, ouvert) | Scrobbling ; recos collaboratives (« des gens comme toi écoutent ») ; playlists hebdo *Weekly Jams* / *Weekly Exploration* (que de l'inédit pour toi) ; **LB Radio** à prompt (`artist:(X)`, `tag:(shoegaze)`) avec 3 niveaux *easy / medium / hard* ; artistes et morceaux similaires (labs) ; correspondance nom → identifiant MusicBrainz | gratuit, compte par utilisateur ; LB Radio exige maintenant un jeton *(à vérifier)* |
| **troi** (le moteur de playlists de ListenBrainz, Python, sur PyPI) | Le code exact qui fabrique leurs playlists : on peut le faire tourner chez nous et le modifier | gratuit |
| **MusicBrainz** (API + dumps) | La colonne vertébrale : identifiants stables, genres et tags, **relations** (membres, side-projects, producteurs, labels) | gratuit, 1 requête/s par IP |
| **Last.fm API** | `artist.getSimilar`, `track.getSimilar`, `tag.getTopArtists`, `tag.getSimilar` : très bon sur le « qui ressemble à qui » et les tags communautaires | clé gratuite ; limites non chiffrées publiquement |
| **Discogs API** | ~600 *styles* (le vocabulaire des diggers), labels, crédits, pays, années : idéal pour la découverte « crate digging » | gratuit avec jeton |
| **Wikidata** (SPARQL) | Scènes, villes, mouvements, « originaire de », labels : pour les rebonds « même scène / même ville » | gratuit |
| **YouTube Music** (via musike / youtubei.js) | « Les fans aiment aussi », *related*, moods & genres de YTM : déjà accessible, rien à ajouter | déjà là |

### À copier (l'idée, pas le code)

| Projet | Ce qu'on lui pique |
|---|---|
| **Explo** (Go, MIT) | Le pipeline « Discover Weekly » : chaque mardi, récupérer *Weekly Exploration* de ListenBrainz et en faire une playlist |
| **AudioMuse-AI** | Analyse du son (pas des métadonnées) ; recherche en texte libre (« pluvieux et lent ») via CLAP ; **« Song Paths »** : un chemin de morceaux entre deux titres |
| **bliss-rs** | 20 descripteurs sonores (tempo, timbre, intensité) par morceau, léger, tourne sur un Pi : « plus de morceaux qui sonnent comme ça » |
| **Essentia / Discogs-EffNet** | Un modèle qui écoute un morceau et sort des probabilités sur **400 styles Discogs** + un vecteur de 1280 dimensions. Licence non commerciale *(à vérifier, ok pour nous)* |
| **Crate** | Radios par genre, chemins entre artistes ou genres |
| **Swing Music** | Les « Daily Mixes » : regrouper ton écoute en grappes cohérentes |
| **Aoede / Digarr** | Des recos **expliquées** (« parce que… ») ; un mood en entrée |
| **Every Noise at Once** | La carte des genres comme interface (le site est figé depuis 2023, l'idée reste la meilleure) |
| **Rate Your Music** | Le modèle mental : **l'album d'abord**, des genres très fins avec une hiérarchie, des descripteurs, des notes ½ à 5, des classements par année / genre |

### À éviter

- **Scraper Rate Your Music** : pas d'API, bannissement d'IP, conditions d'utilisation. On recrée l'esprit avec MusicBrainz + Discogs + nos propres notes.
- **API Spotify pour la reco** : recommandations, artistes liés et caractéristiques audio sont fermés aux nouvelles apps depuis fin 2024 *(de mémoire, à vérifier)*. On ne s'en sert que pour importer ton historique.
- **Un modèle de reco maison dès le départ** : ListenBrainz fait déjà le filtrage collaboratif sur des millions d'écoutes. On ajoute nos couches par-dessus.

---

## 2. Architecture visée

```
iPhone (native/)
   ├── /api/*   ─> VPS Traefik ─> tunnel ─> Pi : musike (flux, recherche, YouTube)   ← seul à parler à YouTube
   └── /brain/* ─> VPS : hugzik-brain (Python)                                         ← ne parle jamais à YouTube
                        comptes, écoutes, notes, graphe, recos, daylist
                        ListenBrainz · MusicBrainz · Last.fm · Discogs · Wikidata
                        Postgres (déjà sur le VPS, base dédiée)
```

- **musike reste le « streamer »**, presque intact (merges upstream faciles).
- **hugzik-brain** est notre service à nous : Python parce que troi, les clients MusicBrainz et les outils de
  clustering et d'embeddings y sont. Il tourne sur le VPS (ces API ne bloquent pas les IP de datacenter).
- **Clé de voûte : l'identifiant.** Chaque titre YouTube est relié à un identifiant MusicBrainz (*recording* et
  *artist*). Sans ça, pas de recos, pas de graphe. ListenBrainz a une API de correspondance nom → MBID.

---

## 3. Feuille de route

Chaque brique se livre seule et sert tout de suite. Durées pour un MVP, en jours de dev.

### Brique 0 : la base (fait le 07/12)
Fork de musike, serveur sur le Pi, HTTPS par le VPS, jeton, app Expo (recherche, lecteur, file, radio, écran verrouillé).

### Brique 1 : les données, sans elles rien ne marche (2-3 j) — faite le 07/12/2026 (sauf playlists Exportify)
- **Comptes** : un profil par pote (pseudo + jeton) dans hugzik-brain. musike garde une bibliothèque unique pour l'instant.
- **Écoutes** : l'app envoie `lancé / fini / passé (à quel moment) / aimé`. **Le skip est le meilleur signal négatif**, Spotify vit dessus.
- **Import Spotify** : l'historique étendu (paramètres de confidentialité Spotify, fichiers JSON) → des années d'écoute dès le jour 1. Plus les playlists via Exportify (musike le fait déjà).
- **Correspondance** YouTube → MusicBrainz pour chaque titre écouté.
- **Scrobbling** vers ListenBrainz avec le compte LB de chacun → leurs recos se mettent à tourner pour nous.

### Brique 2 : « Pour toi », le gros gain pour peu d'effort (2 j) — faite le 07/12/2026
- Page d'accueil : *Weekly Exploration* et *Weekly Jams* de ListenBrainz, recos collaboratives, artistes similaires de ce que tu écoutes.
- **Radio à prompt avec curseur de découverte** : LB Radio `easy / medium / hard` = « que du connu » → « que de l'inconnu ». C'est le bouton anti-bulle que Spotify n'a pas.
- Page artiste enrichie : similaires (ListenBrainz + Last.fm + YouTube Music fusionnés), tags.

### Brique 3 : découverte façon Rate Your Music (5-7 j) — faite le 07/12/2026 (sans Discogs : canon Wikidata + MusicBrainz)
- **Encyclopédie des genres** : hiérarchie MusicBrainz + styles Discogs, une page par genre avec ses albums clés, ses artistes et ses sous-genres. Navigation de genre en genre.
- **L'album d'abord** : fiches album (année, label, pays, styles, crédits), écoute de l'album entier.
- **Notes ½ à 5 entre potes** et classements « top de l'année / du genre / des potes ». Notre RYM privé.
- **Filtres de digger** : année, décennie, pays, label, popularité (« moins de 10 000 auditeurs »).
- **Terriers de lapin expliqués** : « même batteur que… », « même label », « même scène / ville », « produit par… » (relations MusicBrainz + Wikidata). Chaque reco dit **pourquoi**.

### Brique 4 : daylist et mixes (3-4 j) — faite le 07/12/2026 (nom par gabarit, sans LLM)
- **Mixes** : grappes de ton écoute (tags + similarité d'artistes), 4 à 6 mixes « façon Daily Mix ».
- **Daylist** : ton historique découpé par moment (jour × heure) ; pour le créneau en cours, les tags dominants → une playlist renouvelée toutes les ~4 h, avec un nom généré (« lundi soir shoegaze brumeux »).
- Le nom vient d'un LLM *(option ; sinon un gabarit)*.

### Brique 5 : comprendre le son (bonus, 4-5 j) — faite le 07/12/2026 (bliss sur le Pi, ~30 s par titre ; recherche texte CLAP pas faite)
- Analyse des titres déjà en cache sur le Pi : **bliss-rs** (léger) puis **Discogs-EffNet** si le Pi suit.
- « Plus comme ça » par le son, **chemin entre deux morceaux**, recherche en texte libre (CLAP, façon AudioMuse).
- Ça répare ce que les métadonnées ratent : les artistes sans tags, la musique très récente.

### Brique 6 : fiabilité et ouverture aux potes (2-3 j) — faite le 07/12/2026 (watchdog + ntfy, jetons perso, fil ; builds des potes a lancer)
- **Watchdog** : un titre test toutes les X minutes ; s'il échoue, mise à jour de yt-dlp (musike sait déjà le faire : `POST /api/system/ytdlp`) ; alerte Discord / ntfy si ça ne suffit pas.
- Distribution iOS ad hoc (compte Apple déjà payé), APK Android, `/connexion?t=` pour le web.
- Fil des potes : « ce que tes potes découvrent », albums notés récemment.

---

## 4. Ordre conseillé et pourquoi

1. **Brique 1** d'abord : une reco sans historique est mauvaise, quel que soit le code. L'import Spotify rend tout utile dès le premier jour.
2. **Brique 2** : 80 % de l'effet « waouh » pour 2 jours, presque tout est déjà calculé par ListenBrainz.
3. **Brique 3** : c'est là que hugzik devient meilleur que Spotify. C'est aussi la plus longue.
4. Daylist, son, potes : ensuite, selon l'envie.

## 5. Questions ouvertes

- Comptes ListenBrainz : un par pote (meilleures recos) ou un compte hugzik commun (plus simple, recos mélangées) ?
- Postgres du VPS (déjà là) ou SQLite dans hugzik-brain (plus simple à déplacer) ?
- Le Pi 5 tient-il Discogs-EffNet sur un catalogue qui grossit ? À mesurer avant la brique 5.
- LLM pour nommer la daylist : API payante ou modèle local ?

## Sources

- [troi (PyPI)](https://pypi.org/project/troi/) · [troi docs](https://troi.readthedocs.io/) · [LB Radio](https://troi.readthedocs.io/en/latest/lb_radio.html) · [ListenBrainz API](https://listenbrainz.readthedocs.io/en/latest/users/api/misc.html) · [recos hebdo LB](https://community.metabrainz.org/t/our-weekly-recommendations-are-now-live/646950)
- [Explo](https://github.com/LumePart/Explo/blob/main/README.md) · [AudioMuse-AI](https://github.com/NeptuneHub/AudioMuse-AI) · [blissify-rs](https://github.com/polochon-street/blissify-rs) · [Crate](https://peerpush.com/p/crate) · [Digarr](https://github.com/iuliandita/digarr)
- [Modèles Essentia](https://essentia.upf.edu/models.html) · [effnet-discogs](https://replicate.com/mtg/effnet-discogs)
- [MusicBrainz API](https://musicbrainz.org/doc/MusicBrainz_API) · [Last.fm artist.getSimilar](https://www.last.fm/api/show/artist.getSimilar) · [Last.fm tag.getTopArtists](https://www.last.fm/api/show/tag.getTopArtists)
- [rymscraper (risque de bannissement)](https://www.github.com/dbeley/rymscraper) · [Every Noise at Once](https://wikiwand.com/en/articles/Every_Noise_at_Once)
