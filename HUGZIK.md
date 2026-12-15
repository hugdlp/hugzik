# hugzik

Fork de [musike](https://github.com/Ernani1234/musike) (MIT) : on garde son serveur (recherche YouTube Music,
artistes, albums, radio, paroles, flux, mise a jour de yt-dlp) et on ajoute :

- `native/` : app native Expo SDK 58 (iOS d'abord) qui consomme l'API du serveur ;
- `infra/` : le serveur sur un Raspberry Pi 5 a la maison, expose en HTTPS par le VPS ;
- plus tard : reco facon Rate Your Music, mix et daylist facon Spotify, watchdog yt-dlp.

Recuperer les correctifs de musike : `git fetch upstream && git merge upstream/main`.
Les changements du fork dans `server/` restent petits et marques `hugzik` pour que ces merges passent.

## Architecture

```
iPhone (native/)  ──HTTPS──>  hugzik.skaterider.ovh
                               VPS : Traefik -> hugzik-gateway (sshd isole)      <- ne parle jamais a YouTube
                                        ^ tunnel SSH sortant (rien d'ouvert sur la box)
                               VPS : /brain/* -> hugzik-brain (brain/)           <- comptes, likes, ecoutes, ListenBrainz
                               Pi 5 : hugzik-musike (server/ de ce depot)        <- seule brique qui parle a YouTube
```

- Depuis l'IP du VPS, YouTube refuse 9 lectures sur 10 (« not a bot », test du 05/12/2026) : le serveur
  tourne sur le Pi, avec l'IP de la box.
- `MUSIKE_DIRECT_AUDIO=first` : client VISIONOS en direct, ~150 ms, fichier entier et saut OK (10/10 le 07/12/2026).
- Changements du fork dans `server/` : jeton `MUSIKE_TOKEN` sur `/api/*` (en-tete Bearer ou `?t=`).
- Demarrage rapide (07/12/2026) : `/api/prepare` en mode direct = URL VISIONOS + 256 Ko du debut du fichier en memoire
  (10 min, `stream.ts` `audioHead`), plus de yt-dlp (7-10 s de processeur) sauf `?full=1` ; une requete Range qui commence
  dans ce debut part de la memoire, la suite est demandee a googlevideo en parallele. Jeton perso deja connu : revalide
  en fond. App : la playlist native ne porte que le titre en cours + 2 suivants (`player.tsx`), 3 suivants prepares.

## Cerveau (brain/)

FastAPI + Postgres (base `hugzik` du Postgres de Skate Rider, role `hugzik` sans acces a `skaterider_db`).
Migrations SQL `brain/migrations/NNN_*.sql`, appliquees au demarrage.

- Inviter un pote : `.\scripts\invite.ps1 julie` (ou `-Reset` pour un nouveau lien) -> lien
  `https://hugzik.skaterider.ovh/brain/invite#token=...` a lui envoyer (bouton « Ouvrir dans l'app hugzik »).
- Comptes : un jeton par pote, l'admin le cree (`BRAIN_ADMIN_TOKEN` dans `/home/sites/hugzik/.env`) :
  `curl -X POST -H "x-admin-token: ..." -H "content-type: application/json" -d '{"name":"pote"}' https://hugzik.skaterider.ovh/brain/admin/users`
  -> lien `hugzik://connexion?token=...` a ouvrir sur le telephone. Jeton perdu : `POST /brain/admin/users/<nom>/token`.
- `/brain/likes`, `/brain/recent`, `/brain/listens` (fini / passe + position), `/brain/now-playing`.
- ListenBrainz : chaque pote colle son jeton dans Reglages ; ecoute envoyee si moitie du titre ou 4 min.
  Correspondance YouTube -> MusicBrainz en tache de fond (lookup LB, il faut au moins un pote relie).
- Import Spotify : page `https://hugzik.skaterider.ovh/brain/import` (zip « historique de streaming etendu »), sans doublons.
- Decouverte (brique 2) : `/brain/for-you` (Daily / Weekly Jams, Weekly Exploration, recos collaboratives ListenBrainz,
  tes artistes ; cache 6 h, `?refresh=true`), `/brain/radio?prompt=&mode=easy|medium|hard` (LB Radio : `artist:(X)`,
  `tag:(x)`, `stats:<pseudo>`, `recs:<pseudo>`), `/brain/similar-artists?name=` (labs ListenBrainz).
  Les morceaux MusicBrainz deviennent des titres YouTube par la recherche de musike sur le Pi, via le tunnel
  (`hugzik-gateway:4180`, `BRAIN_MUSIKE_TOKEN`) : table `resolutions` (titre + artiste, reprises ecartees).
- Relier ListenBrainz envoie l'historique (import Spotify compris) en `import` : c'est ce qui lance les recos LB.
- Exploration (brique 3, facon Rate Your Music) : `/brain/genres` (2 230 genres MusicBrainz + tes genres),
  `/brain/genres/<mbid>` (Wikidata : description, genres parents / enfants, canon trie par nombre d'articles Wikipedia ;
  « plus profond » = recherche MusicBrainz par tag ; auditeurs ListenBrainz -> pepites < 500),
  `/brain/albums/<mbid>` (fiche MusicBrainz + terriers Wikidata : membres ailleurs, producteur, meme label a la meme
  epoque, meme genre la meme annee ; chaque album dit pourquoi), `/brain/albums/<mbid>/youtube` (album YouTube Music
  trouve par musike), notes en demi-etoiles `PUT /brain/albums/<mbid>/rating`, `/brain/charts?who=&decade=&genre=`.
  Cache `web_cache` (genres 30 j, pages 7 j). MusicBrainz : 1 requete / s et souvent sature (503 « global ») ->
  premiere ouverture lente (jusqu'a ~1 min), ensuite instantane.
- Mixes et daylist (brique 4) : `/brain/mixes` et `/brain/daylist?tz=` (`status` building -> ready, construits en tache
  de fond, cache par jour / par moment). Genres des artistes : recherche MusicBrainz groupee (8 artistes par requete,
  table `artist_tags`, tags filtres sur la liste des genres, homonyme = celui qui a le plus de votes). Mixes : k-moyennes
  sur les genres de tes artistes (12 derniers mois + likes), 2 titres connus pour 1 nouveau (artistes voisins labs LB +
  top titres LB, jeton LB requis). Daylist : jour x moment (matin 5-11 h, apres-midi, soir 17-22 h, nuit), genres qui
  distinguent le creneau -> nom « shoegaze dream pop lundi soir » (gabarit, pas de LLM).
- Son (brique 5) : `sound/` tourne sur le Pi (`hugzik-sound`, 2 CPU max) : prend du travail sur `/brain/sound/todo`
  (titres demandes, puis likes, puis ecoutes), recupere l'audio par musike (cache local si deja joue), ffmpeg -> WAV
  mono 22 kHz, `bliss-analyze` (Rust, bliss-audio 0.14 + Symphonia) -> vecteur, renvoye sur `/brain/sound/vectors`
  (`x-sound-token` = `SOUND_TOKEN` du Pi = `BRAIN_SOUND_TOKEN` du VPS). Une pause de 6 s entre deux titres.
  App : `/brain/sound/similar/<id>` (« Meme son », 2 titres max par artiste) et `/brain/sound/path?start=&end=`
  (« Chemin vers… » : interpolation entre les deux vecteurs, titre le plus proche a chaque etape).
- musike (fork) : la page artiste renvoie aussi `related` (« Fans might also like » de YouTube Music).
- Docs de l'API : `/brain/docs`.

## Deployer

1. Pi : `cd infra/pi`, `ssh-keygen -t ed25519 -f ./tunnel_key -N ""`, `.env` (`HUGZIK_TOKEN`, `VPS_HOST`,
   `VPS_PORT`), `docker compose up -d --build`.
2. DNS : A `hugzik.skaterider.ovh` -> IP du VPS.
3. VPS : `infra/vps/docker-compose.yml` et `brain/` dans `/home/sites/hugzik/`, `.env` avec la cle publique du tunnel,
   `BRAIN_DB_PASSWORD`, `BRAIN_ADMIN_TOKEN`, `BRAIN_BUILD=./brain`, puis `docker compose up -d --build`.
4. `curl https://hugzik.skaterider.ovh/api/health`

## App native

```powershell
cd native; npm install; copy .env.example .env   # URL + jeton
npx eas-cli@latest build --platform ios --profile development   # une fois
npx expo start --dev-client
```

> Usage perso et entre potes : la recuperation des flux YouTube va a l'encontre de leurs conditions d'utilisation.

Lecteur (`native/src/lib/player.tsx` + `playback.ts`) : l'affichage (titre surligne, mini lecteur, lecteur, widget
de l'ecran verrouille) vient d'un seul store, ecrit par un observateur qui relit les proprietes du lecteur natif
(`currentIndex`, `playing`, `isBuffering`, `currentTime`) a chaque evenement, apres chaque commande, chaque seconde et
au retour au premier plan. On ne se fie jamais au contenu des evenements d'expo-audio : en retard apres un changement
de file, et absents sur iOS pour une pause de l'ecran verrouille, une coupure reseau ou un flux en echec. `playing`
est l'intention (bouton pause, egaliseur) ; `buffering` = veut jouer mais rien ne sort. Les ecrans lisent
`usePlayback(selecteur)` / `useProgress()` et ne se redessinent que sur ce qu'ils lisent. Le widget n'est repousse
(`updateLockScreenMetadata`) qu'au changement de titre : l'appel vide et recree le widget, la pochette clignoterait.

## Brique 6 : fiabilite et potes

- **Watchdog** (`sound/watchdog.py`, service `watchdog` du Pi, meme image que `sound`) : toutes les 15 min,
  musike cherche un titre et en sert 256 Ko ; l'adresse publique et le cerveau doivent repondre. Si la musique ne
  sort plus : nouvel essai 1 min apres, puis mise a jour de yt-dlp par musike (`POST /api/system/ytdlp`, stable puis
  nightly), puis alerte. Une alerte par panne, une au retour ; yt-dlp mis a jour d'avance une fois par jour.
  Alertes : `ALERT_URL` dans `infra/pi/.env` (sujet ntfy `https://ntfy.sh/<sujet>` ou webhook Discord). S'abonner :
  app ntfy -> « + » -> le sujet (il est dans le `.env` du Pi : `grep ALERT_URL ~/hugzik/infra/pi/.env`).
- **Jetons perso pour la musique** : musike accepte, en plus de `MUSIKE_TOKEN`, tout jeton que le cerveau reconnait
  (`MUSIKE_AUTH_URL` = `/brain/me`, reponse gardee 10 min). L'app des potes n'embarque donc aucun jeton maitre :
  elle ecoute avec le jeton de l'invitation. Supprimer un compte coupe la musique en 10 min au plus.
- **Fil des potes** : `GET /brain/friends/feed` (decouvertes de la semaine, titres en boucle, likes, albums notes ;
  jamais les siens), ecran `native/src/app/friends.tsx` (icone deux personnes sur l'accueil).
- **Distribuer l'app** (profil `preview` d'`eas.json` : URL publique, aucun jeton, APK pour Android) :
  1. iPhone des potes : `npx eas-cli@latest device:create` (dans `native/`) -> lien a leur envoyer, ils installent
     le profil qui donne l'UDID ; puis `npx eas-cli@latest build --platform ios --profile preview`
     (refaire le build apres chaque nouvel iPhone enregistre).
  2. Android : `npx eas-cli@latest build --platform android --profile preview` -> lien de l'APK.
  3. Chaque pote : `.\scripts\invite.ps1 <nom>` puis il ouvre le lien d'invitation sur son telephone.

## Accueil facon Spotify (goûts, Daily Mix, mix par artiste et par genre)

- `brain/brain/home.py`, table `taste_artists` (migration 007). Les artistes choisis dans l'écran « Choisis des
  artistes que tu aimes » (`native/src/app/taste.tsx`, ouvert une fois d'office quand l'historique est mince, puis via
  « Modifier » sous « Tes artistes ») comptent comme ~10 écoutes chacun dans `mixes._artist_weights`.
- `GET /brain/home` : cartes seulement (Daily Mix = grappes de genres, un mix par artiste préféré + ses voisins labs
  ListenBrainz, un mix par genre dominant, mix personnalisés, « Tes artistes » avec photos YouTube Music via le Pi).
  Servi périmé pendant la reconstruction (12 h, ou format plus ancien sans `personal`), `status: building` la toute
  première fois.
- `GET /brain/home/mixes/{id}` : les titres, construits à l'ouverture (6-14 s à froid) et préparés en fond juste
  après l'accueil, un mix à la fois. Titres « connus » : tes écoutes, sinon les classiques ListenBrainz de l'artiste.
- `GET/PUT /brain/taste`, `GET /brain/taste/suggestions?seed=` (sans seed : portes d'entrée ; avec : similaires).
- Radio Connu / Mélange / Inconnu : relatif à toi (`home.radio_for`) : Connu = classiques de l'artiste puis tes
  artistes, Inconnu = aucun artiste de tes écoutes ni de tes choix, Mélange = alterné. La radio d'un artiste ou d'un
  genre s'ouvre comme un mix (`native/src/app/radio.tsx`, `GET /brain/radio/mix?prompt=&mode=`, gardée 6 h, moins de
  10 titres = échec non gardé) : on voit les titres avant de lancer.
- « Sorties récentes » sur l'accueil : sorties ListenBrainz des 30 derniers jours (`fresh-releases`, gardées 6 h),
  un de tes artistes, un proche (voisins des mix par artiste), une découverte dans tes genres.
  Écoute : album YouTube Music (recherche sans les « feat. »), sinon titre par titre depuis la tracklist
  MusicBrainz (`GET /brain/albums/{mbid}/tracks`, gardé 7 j). Une sortie absente de YouTube reste muette.
- Invitation : la page `/brain/invite#token=` affiche un QR du lien `hugzik://connexion` (POST `/brain/invite/qr`,
  segno) ; l'appareil photo de l'iPhone l'ouvre dans l'app déjà connectée, sans module caméra dans l'app.

## Mix : accueil en trois blocs (avec la recherche), tous les mix dans l'onglet Mix

- Accueil (`native/src/app/index.tsx`, `components/for-you.tsx`) : champ de recherche sous la salutation
  (`components/search-panel.tsx` ; dès 2 lettres, genres, artistes et titres à la place de l'accueil), puis un bloc
  reprise (dernière file et position, « Écoutés récemment »), « Tout de suite » (tuiles : likes, daylist, mix Connu,
  Daily Mix), un bloc nouveautés (sorties récentes, mix Inconnu). Mix sans pochette ni photo :
  `assets/images/mix-placeholder.png` (provisoire, carré, à remplacer sous le même nom).
- Onglet Mix (`app/mixes.tsx`, `mix-sections.tsx`, `era-mixes.tsx`) : mix personnalisés avec Connu / Mélange /
  Inconnu (même réglage que les radios ; Mélange ajoute daylist et Daily Mix), mix par artiste, mix par genre, mix
  par année (une par décennie, change chaque semaine, plus l'année en cours) et par pays (ceux des genres que tu as
  explorés sur la carte).
- Mix personnalisés (`brain/brain/personal.py`, ids `p-…`, dans `home.personal` par famille) : Connu = En boucle
  (30 derniers jours), Tes likes mélangés, Tes classiques, Redécouvertes (beaucoup écouté puis plus rien depuis
  90 j) ; Mélange = Tes recos (radio `recs:` ListenBrainz mêlée à tes titres), Même son que tes likes (vecteurs bliss) ;
  Inconnu = Découvertes (voisins labs jamais écoutés), Sorties fraîches (2 titres par sortie du mois d'inconnus),
  Terriers (radios « hard » de tes genres), Hors de ta bulle (genres des artistes proches absents des tiens).
  Une carte n'est proposée que si elle aura de quoi se remplir ; un mix vide n'est jamais gardé (`EmptyMix`).
- ListenBrainz limite les radios : les radios de genre d'un mix partent une à une, `_lb_get` attend et réessaie sur
  429. Il renvoie aussi parfois 502 ou une page anti-robots : traité comme une panne passagère (on ne contourne pas).
- Recherche de genres (`GET /brain/genres/search?q=`, `explore.genre_search`) : nom MusicBrainz, autres noms
  Wikidata (P8052, en/fr/ja/pt/es/de, gardés 30 j) et quelques surnoms (`NICKNAMES` : « J-Funk » → future funk,
  city pop). Comparaison sans accents, espaces ni tirets.

## Explorer : la carte des genres

- Cerveau (`brain/brain/genremap.py`, migration 008) : les ~2 230 genres MusicBrainz, avec Wikidata (parent P279,
  influences P737, pays P495, année P571, nombre de Wikipédia = notoriété). Continent par les mots du nom (le dernier
  mot qui parle gagne : « blues rock » = rock), sinon la filiation, sinon le pays ; « Hors-pistes » pour le reste.
  Dans un continent : arbre en branches (chaque sous-famille part en presqu'île, les feuilles en grappe autour de leur
  parent ; beaucoup de genres à plat = îlots par pays, sinon par décennie), puis on écarte les points. Continents
  placés par forces (attirés par les liens entre leurs genres, la pop au centre). Côtes et lignes de relief : densité
  des genres sur une grille, carrés qui marchent (`relief`), envoyées dans `continents[].land`. Calcul ~0,5 s, gardé en base (`genre_map`, `genre_map_meta`), refait tous
  les 30 jours, servi d'un bloc compressé (~390 Ko, `GET /brain/explore/map?v=` → `{same: true}` si l'app a déjà
  cette version). L'app garde sa copie (AsyncStorage `hugzik.genreMap`) : hors ligne, la carte reste.
- Brouillard (`GET /brain/explore/map/me`) : genres de tes écoutes (étiquettes calculées par l'accueil, `home.tags`),
  de tes notes, et genres ouverts ou écoutés (`genre_visits`, `POST /brain/explore/map/visit/{mbid}`, envoyé par la
  page genre et le bouton Écouter de la carte).
- App (`native/src/app/explore.tsx`, `components/genre-map.tsx`) : Skia + Gesture Handler. Tout est dessiné dans une
  image Skia en coordonnées de carte, refaite seulement au changement de niveau de zoom (demi-octave), de zone
  visible (demi-écran) ou de filtre ; le geste ne fait que la transformer. Noms par niveau de zoom, sans
  chevauchement ; chemins courbes vers le parent de près. Curseur des époques (▶ fait défiler 1900 → aujourd'hui) et
  « Mix de l'année » ; fiche du genre (pays → mix du pays, parent, sous-genres, Écouter, Ouvrir la page).
- Mix d'une année / d'un pays (`brain/brain/eras.py`) : prompts radio `year:1987` / `country:FR` de
  `/brain/radio/mix`, triés ensuite en Connu / Mélange / Inconnu comme une radio. Année : albums MusicBrainz de
  l'année (tes artistes, tes genres, des genres en vogue à l'époque hors des tiens), classés par auditeurs
  ListenBrainz, puis leurs titres les plus écoutés. Pays : radios des genres nés dans ce pays (explorés d'abord).
  « Classements » : bouton trophée en haut.
