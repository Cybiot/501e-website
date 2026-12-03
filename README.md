# Site de la communauté 501e (Squad 44)

Site officiel de la communauté RP francophone « 501st Parachute Infantry Regiment » : vitrine publique, annuaire des membres, espace membre (profil, carte), outils d'administration synchronisés avec Discord.

Cette première version couvre le **périmètre V1** des spécifications (`specifications-techniques.md`). Les batailles et les formations (V2) ne sont pas encore livrées ; l'architecture est prête à les accueillir.

## Sommaire

1. [Fonctionnalités livrées](#fonctionnalités-livrées)
2. [Architecture](#architecture)
3. [Démarrage rapide (mode démo)](#démarrage-rapide-mode-démo)
4. [Variables d'environnement](#variables-denvironnement)
5. [Créer l'application et le bot Discord](#créer-lapplication-et-le-bot-discord)
6. [Géocodage auto-hébergé](#géocodage-auto-hébergé)
7. [Tests et qualité](#tests-et-qualité)
8. [Déploiement](#déploiement)
9. [Sécurité et RGPD](#sécurité-et-rgpd)
10. [Modifier le contenu](#modifier-le-contenu)
11. [Hypothèses retenues et limites connues](#hypothèses-retenues-et-limites-connues)

## Fonctionnalités livrées

| Espace | Fonctionnalités |
| --- | --- |
| **Public** | Accueil (hero, chiffres clés animés, membres à l'honneur, « Comment ça marche », valeurs, FAQ) · La communauté (dont l'organigramme du régiment : État-major, compagnies, platoons, Camp Toccoa, membres anonymisés selon leur consentement) · Le 501st PIR (frise interactive) · Rejoindre · Liste des membres filtrable (cartes « dog tag ») · Fiche membre · Pages légales · Sitemap, robots.txt, Open Graph |
| **Membre** | Connexion Discord · Consentement RGPD granulaire et versionné · Mon profil (phrase, image recadrée 3:4 soumise à validation, avec aperçus en direct de la fiche, de la carte membre et de l'épingle, visibilité, consentements, export JSON, suppression du compte) · Carte des membres (clustering, recherche, filtres, liste par pays, 2 villes max) |
| **Events** | Page publique `/evenements` : campagnes, events à venir et passés · Fiche d'un event (date, description, image, vidéos du point de vue de l'admin et documents, tableau des scores final, participants de la 501e, place dans la campagne) · Fiche d'une campagne (statut en cours ou terminée, events dans l'ordre chronologique, carte des opérations, carte confidentielle réservée aux membres, comptes rendus, stratégie en cours, journal de campagne) |
| **Gestion des pôles** | Pages `/gestion/<pôle>` réservées aux membres du pôle et à l'état-major · **Orga event** (`/gestion/orga-event`) : création, modification et suppression des events et des campagnes, choix des participants, éditions du journal de campagne, bibliothèque d'images partagée · **Komité des médailles** : attribution, catalogue et grades · **Police militaire** (`/gestion/police-militaire`) : documents d'organisation du pôle et dossiers militaires (affaires, fil d'échanges, captures d'écran, import de fils Discord) |
| **Admin** | Tableau de bord · Attribution de médailles (idempotence, confirmation des doublons) · Promotion ou rétrogradation d'un membre (sauts de grade possibles, rôle de grade changé sur Discord) · Médailles, grades et dossiers aussi possibles pour un membre du serveur jamais connecté au site · Liste « À annoncer » (médailles et promotions détectées sur Discord) et annonce Discord avec aperçu, découpage automatique et notification `@here` optionnelle · Catalogue des médailles · Modération des images (raccourcis clavier) · Notifications et journal d'audit (filtres, export CSV) · Paramètres (rôles, salon, invitation, `@here`, grades, responsabilités, chef de chaque pôle, texte de consentement, test de l'intégration) |
| **Bot** | Trois usages seulement : **lire** les membres et leurs rôles (événements `guildMemberUpdate`, `guildMemberAdd`, `guildMemberRemove` relayés à l'API, plus resynchronisation périodique), ainsi que les fils des salons de la Police militaire à importer dans un dossier, **changer le rôle de grade** d'un membre promu ou rétrogradé depuis l'admin, et **poster** les annonces de médailles et de promotions dans le salon d'annonce configuré. Il ne touche à aucun autre rôle et n'écrit nulle part ailleurs |

## Architecture

```
apps/
  api/   API REST Node.js (Express 5, Prisma 6, PostgreSQL + PostGIS, Zod)
  web/   Front Angular 22 avec rendu serveur (SSR) — le serveur SSR sert aussi de proxy /api
  bot/   Bot Discord (discord.js 14), processus séparé
docs/    Registre des traitements RGPD
```

- **Discord est la source de vérité des rôles.** Le statut (Visiteur / Membre / Admin), le grade et les responsabilités sont recalculés à chaque connexion, par le bot en temps réel, et par une resynchronisation périodique (15 min par défaut).
- **Les permissions sont vérifiées côté serveur** sur chaque route. Le statut est relu en base à chaque requête et revérifié auprès de Discord si la copie locale a plus de 5 minutes.
- **Le bot est en lecture seule, sauf pour les grades et les annonces.** Les lectures (membres, rôles), le changement de rôle de grade et l'envoi des annonces passent par l'API REST Discord avec le jeton du bot : retry avec backoff exponentiel, respect des limites de débit, journalisation et notification admin en cas d'échec. Un garde-fou (`apps/api/src/discord/http.ts`) refuse toute autre écriture avec le jeton du bot : l'ajout ou le retrait de rôle n'est accepté que pour un rôle associé à un grade, et l'envoi vise uniquement le salon d'annonce configuré.
- **Les médailles vivent sur le site** : elles ne correspondent à aucun rôle Discord. **Les promotions** sont détectées par la synchronisation (nouveau rôle de grade plus élevé) et rejoignent la liste « À annoncer », d'où un admin publie l'annonce groupée ou écarte une promotion. Un admin peut aussi promouvoir ou rétrograder un membre depuis **Admin > Promotions et grades**, en sautant des grades (Pfc → Sgt, Lt.Col → Sgt) : le bot remplace le rôle de grade sur Discord, puis la promotion suit le même circuit (une rétrogradation n'est pas annoncée).
- **Mode démo** (`DISCORD_MODE=mock`) : connexion simulée par choix d'un compte fictif, rôles et annonces simulés en base. Permet d'utiliser tout le site sans application Discord.

Bibliothèques principales : `express`, `helmet`, `express-rate-limit`, `zod`, `@prisma/client`, `multer`, `sharp` (réencodage des images), `pino` (logs JSON), `discord.js`, `@angular/ssr`, `leaflet` et `leaflet.markercluster` (carte), `marked` (pages légales), `@fontsource/*` (polices auto-hébergées), `http-proxy-middleware`.

## Démarrage rapide (mode démo)

Prérequis : Node.js 22.22.3+ (ou 24.15+), npm 11, Docker Desktop (ou un PostgreSQL 15+ local).

> npm 10.9 (fourni avec certaines versions de Node 22) plante sur la résolution des workspaces (`Cannot read properties of null (reading 'edgesOut')`). Utilise npm 11 : `npm install -g npm@11`, ou `npx npm@11 install`.

```bash
cp .env.example .env          # valeurs de démo prêtes à l'emploi
npm install
npm run db:up                 # PostgreSQL + PostGIS dans Docker
npm run db:migrate            # crée le schéma
npm run db:seed               # 23 comptes fictifs, 20 médailles, 17 grades…
npm run dev:api               # API sur http://localhost:3000
npm run dev:web               # site sur http://localhost:4200
```

Sur la page **Connexion**, choisis un compte fictif :

| Compte | Statut |
| --- | --- |
| Capt. Winters (démo admin) | Admin |
| Pvt. Blithe (démo membre) | Membre sans consentement (affiche la modale RGPD) |
| Curieux (démo non-membre) | Connecté sans rôle membre, traité comme un visiteur |

### Tout lancer avec Docker Compose

```bash
cp .env.example .env    # puis PUBLIC_URL=http://localhost:4000 et des secrets réels
docker compose up -d --build
npm install && npm run db:seed                # données de démo (facultatif, depuis l'hôte : la base écoute sur 127.0.0.1:5432)
```

Le site est servi sur http://localhost:4000. Les migrations sont appliquées au démarrage du conteneur `api`.

Service optionnel : `docker compose --profile discord up -d bot` (bot Discord, mode `live`).

## Variables d'environnement

Toutes les variables sont documentées dans [.env.example](.env.example). Les plus importantes :

| Variable | Rôle |
| --- | --- |
| `PUBLIC_URL` | URL publique du site (OAuth, cookies `Secure`, sitemap, Open Graph) |
| `DATABASE_URL` | Connexion PostgreSQL |
| `SESSION_SECRET`, `HASH_SALT`, `INTERNAL_API_TOKEN` | Secrets (32 caractères aléatoires minimum : `openssl rand -hex 32`) |
| `DISCORD_MODE` | `mock` (démo) ou `live` |
| `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET`, `DISCORD_BOT_TOKEN`, `DISCORD_GUILD_ID` | Application et bot Discord |
| `DISCORD_MEMBER_ROLE_ID`, `DISCORD_ADMIN_ROLE_ID` | ID des rôles « 501e » (statut Membre) et « État-major » (statut Admin). Non modifiables depuis l'admin |
| `DISCORD_PRISON_ROLE_ID` | ID du rôle « Prison militaire » : le membre reste affiché sur le site comme les autres, mais n'a plus que les accès d'un visiteur (prioritaire sur les autres rôles) |
| `DISCORD_ANNOUNCE_CHANNEL_ID`, `DISCORD_INVITE_URL` | Valeurs par défaut, modifiables ensuite dans Admin > Paramètres |
| `GEOCODER` | Recherche de villes : `demo` (liste intégrée), `db` (GeoNames dans la base, recommandé) ou `photon` |
| `GEOCODER_COUNTRIES`, `GEOCODER_WORLD_CITIES` | `GEOCODER=db` : pays importés en entier (francophones par défaut) et grandes villes du reste du monde |
| `MAP_TILE_URL`, `MAP_TILE_ATTRIBUTION`, `MAP_TILE_FILTER` | Fond de carte |
| `NG_ALLOWED_HOSTS` | Hôtes supplémentaires autorisés pour le rendu serveur (l'hôte de `PUBLIC_URL` l'est déjà) |

Aucun identifiant Discord n'est codé en dur : tout passe par l'environnement ou la table `Setting`.

## Créer l'application et le bot Discord

1. Sur https://discord.com/developers/applications, crée une application.
2. **OAuth2** : ajoute la redirection `https://<ton-domaine>/api/auth/discord/callback` (en local : `http://localhost:4200/api/auth/discord/callback`). Copie le *Client ID* et le *Client Secret*.
3. **Bot** : crée le bot, copie son jeton, et active les intents privilégiés **Server Members Intent** et **Message Content Intent** (ce dernier sert uniquement à l'import de fils Discord dans les dossiers militaires : sans lui, le texte des messages importés arrive vide).
4. Invite le bot sur le serveur avec la seule permission **Gérer les rôles** :
   `https://discord.com/oauth2/authorize?client_id=<CLIENT_ID>&scope=bot&permissions=268435456`
   La lecture des membres et des rôles ne demande que l'intent ci-dessus. « Gérer les rôles » sert aux promotions : dans *Paramètres du serveur > Rôles*, place le rôle du bot **au-dessus de tous les rôles de grade** (Discord interdit à un bot de gérer un rôle placé au-dessus du sien).
5. Dans les paramètres du **salon d'annonce uniquement**, ajoute le rôle du bot avec *Voir le salon*, *Envoyer des messages* et *Intégrer des liens*. Ne lui donne aucune autre permission de gestion (membres, pseudos, messages, salons) : « Vérifier l'intégration » signale toute permission superflue et vérifie la position du rôle du bot.
   Pour l'**import dans les dossiers militaires**, ajoute aussi le rôle du bot, **sur la catégorie ou les salons de la Police militaire uniquement**, avec *Voir le salon* et *Voir les anciens messages*. Le bot ne peut importer que ce qu'il voit : ces permissions délimitent ce que la PM peut verser dans un dossier.
6. Active le mode développeur de Discord pour copier les identifiants du serveur, des rôles et du salon d'annonce.
7. Renseigne `.env` avec `DISCORD_MODE=live`, puis lance l'API, le front et le bot (`npm run dev:bot`).
8. Dans **Admin > Paramètres**, clique sur « Vérifier l'intégration » et associe grades et responsabilités à leurs rôles.

Scopes OAuth demandés : `identify` et `guilds.members.read`. Aucun e-mail n'est collecté, et le jeton utilisateur est révoqué juste après la connexion.

## Géocodage auto-hébergé

En production (`GEOCODER=db`), la recherche de villes interroge une table `City` de la base, remplie depuis [GeoNames](https://www.geonames.org/) (licence CC BY 4.0, créditée dans la politique de confidentialité). Aucune recherche ne quitte le serveur.

- Pays de `GEOCODER_COUNTRIES` importés en entier, jusqu'au plus petit village, avec noms français et codes postaux. Par défaut : France et outre-mer, Belgique, Suisse, Luxembourg, Monaco, Canada, Maroc, Algérie, Tunisie, Sénégal, Côte d'Ivoire.
- Reste du monde : villes de plus de 15 000 habitants (`GEOCODER_WORLD_CITIES=false` pour s'en passer).
- Environ 240 000 villes, **~55 Mo** dans la base (index compris). L'import télécharge ~40 Mo, traités en mémoire sans rien écrire sur le disque.

Au premier démarrage, l'API importe le référentiel toute seule si la table est vide (moins d'une minute). Pour le remettre à jour (GeoNames évolue peu, une fois par an suffit) :

```bash
npm run db:cities                                            # dev
docker compose exec api node dist/scripts/import-cities.js   # production
```

En développement, `GEOCODER=demo` utilise une liste intégrée d'environ 70 villes francophones. `GEOCODER=photon` reste possible (`docker compose --profile geocoding up -d photon`) mais demande plusieurs dizaines de Go de disque.

## Tests et qualité

```bash
npm test          # tests de l'API (Vitest + Supertest, base PostgreSQL « 501e_test »)
npm run lint      # ESLint sur tout le dépôt
npm run build     # compilation API, bot et front
```

Les tests couvrent :
- l'authentification et les permissions, y compris le connecté non-membre, la révocation à la perte du rôle et le CSRF ;
- le quota de 2 villes, y compris en ajouts simultanés et via le trigger en base ;
- l'attribution de médaille, l'idempotence, la confirmation des doublons, l'échec Discord, l'annonce et son découpage ;
- le workflow de modération, avec la suppression des métadonnées EXIF ;
- l'export et la suppression RGPD, et le bouton « Rejoindre ».

La base de test se crée avec `CREATE DATABASE "501e_test";`, ou via `TEST_DATABASE_URL`. Le pipeline CI est dans `.github/workflows/ci.yml`.

## Déploiement

1. Hébergement dans l'UE (VPS avec Docker recommandé).
2. Reverse proxy HTTPS (Caddy, Traefik ou Nginx) vers le conteneur `web:4000`. Seul ce conteneur est exposé.
3. `PUBLIC_URL=https://<domaine>` : active les cookies `Secure`, HSTS et la CSP stricte.
4. Secrets forts, `DISCORD_MODE=live`, `GEOCODER=db`.
5. Sauvegardes quotidiennes chiffrées de la base et du volume `storage`, stockées dans l'UE. Exemple :

```bash
docker compose exec -T db pg_dump -U 501e 501e | gzip | gpg --symmetric --cipher-algo AES256 > backup-$(date +%F).sql.gz.gpg
```

6. Le chiffrement au repos est assuré par le disque chiffré de l'hébergeur (LUKS ou volume chiffré).
7. **Fond de carte** : les tuiles OpenStreetMap publiques conviennent à un usage modéré ([politique d'usage](https://operations.osmfoundation.org/policies/tiles/)). Pour davantage de trafic, utilise un fournisseur européen avec clé (MapTiler, Stadia…) ou un serveur de tuiles auto-hébergé, via `MAP_TILE_URL`.

## Sécurité et RGPD

- Sessions en base avec jeton haché, cookie `HttpOnly`, `SameSite=Lax` et `Secure` en HTTPS, durée glissante de 7 jours.
- Protection CSRF par double cookie, compatible Angular.
- En-têtes de sécurité (Helmet), CSP stricte en production.
- Limitation de débit globale et par route sensible : connexion, envoi d'image, géocodage, bouton Rejoindre. La bibliothèque d'images des events est limitée par membre à 15 envois et 50 images par heure. Le quota est vérifié avant la lecture des fichiers en mémoire.
- Entrées validées par Zod. Accès à la base uniquement via Prisma.
- Images vérifiées sur leur type réel, réencodées (WebP pour les portraits et les events, PNG pour les médailles, SVG rastérisé), sans métadonnées EXIF, avec un nom aléatoire. Les images de plus de 40 mégapixels (bombes de décompression) sont refusées d'après leur en-tête, avant tout décodage. Les envois mal formés (trop de fichiers, champ inattendu) reçoivent une erreur 400.
- IP jamais stockées en clair : empreinte HMAC salée dans le journal.
- Aucune donnée confidentielle servie aux non-membres. La carte et le profil ne sont jamais rendus côté serveur.
- Dossiers militaires réservés à la Police militaire et à l'état-major. Leurs captures d'écran sont dans un stockage privé (`mp/`), servi après contrôle d'accès. Captures limitées à 10 par message et 8 Mo chacune. Import Discord : 20 imports par heure, 500 messages et 60 images (10 Mo max. chacune) par import.
- Échec d'une action Discord (rôle, annonce, import) : erreur 502 lisible, entrée `discord.error` dans le journal et notification aux admins.
- Purges automatiques : journal au-delà de 12 mois, images refusées au-delà de 30 jours, anciens membres au-delà de 30 jours, comptes inactifs au-delà de 24 mois avec avertissement admin un mois avant, dossiers militaires des comptes supprimés au-delà de 5 ans (`MILITARY_RECORD_RETENTION_YEARS`).
- Registre des traitements : [docs/rgpd-registre.md](docs/rgpd-registre.md).

### Procédure en cas de violation de données

1. **Contenir** : révoquer les secrets compromis (`SESSION_SECRET`, jetons Discord), ce qui invalide toutes les sessions.
2. **Évaluer** : consulter le journal d'audit et les logs pour identifier les données et personnes concernées.
3. **Notifier la CNIL sous 72 h** si la violation présente un risque pour les personnes (https://notifications.cnil.fr).
4. **Informer les membres concernés** via Discord si le risque est élevé.
5. **Documenter** l'incident (date, nature, mesures prises) dans un registre des violations, même sans notification.

## Modifier le contenu

- Textes des pages publiques : `apps/web/src/content/*.json`.
- Pages légales : `apps/web/src/content/legal/*.md`. Complète les éléments entre crochets avant la mise en ligne.
- Textes d'interface : `apps/web/src/app/core/i18n/fr.ts`, architecture prête pour l'ajout de l'anglais.
- Couleurs et typographies : `apps/web/src/styles/tokens.css`.
- Visuels (rubans, insignes, fonds, déclinaisons du logo) : `node apps/web/scripts/generate-assets.mjs`, sortie dans `apps/web/public/`. Attention, le script réécrit aussi `visuels/hero-parachutes.svg`, retouché à la main depuis.
- Logo officiel : source dans `assets/logo/501e.png`. Le script en tire les variantes détourées (`public/logo/`), `favicon.ico`, les icônes du manifeste, `apple-touch-icon.png` et `og-image.png`. Affichage dans le site via `apps/web/src/app/shared/insignia.component.ts`.

## Hypothèses retenues et limites connues

- **Events et campagnes** (pôle Orga event) :
  - Un event a lieu à une date et une heure données. Plusieurs events peuvent tomber le même jour.
  - Un event peut recevoir une **conclusion** : victoire majeure (vert clair), victoire mineure (vert foncé), égalité (gris), défaite mineure (rouge foncé) ou défaite majeure (rouge clair). Sur les cartes, elle s'affiche en bandeau de couleur : opaque en bas de l'image, il s'estompe jusqu'un peu avant le milieu. Les couleurs sont définies dans `EVENT_OUTCOMES` (`apps/web/src/app/core/models.ts`).
  - Un event est *standalone* ou appartient à **une seule** campagne, où il a une position (1, 2, 3…). Cette position suit l'ordre chronologique : date de l'event, puis date de création pour départager deux events à la même date. Elle ne se règle pas à la main. Supprimer une campagne garde ses events, qui deviennent standalone.
  - Une campagne n'a pas de dates : son statut est **en cours** ou **terminée**.
  - Un event peut avoir **plusieurs vidéos** (point de vue de l'admin) et **plusieurs documents**, chacun avec un titre facultatif. Ces liens, comme les comptes rendus et la stratégie de campagne, sont externes (http/https) : en dehors des images, le site ne stocke aucun fichier.
  - Une campagne peut avoir une **carte des opérations confidentielle**, en plus de la carte publique. Son adresse n'est transmise qu'aux membres. Le visiteur voit seulement qu'elle existe.
  - Le **journal de campagne** est une suite d'éditions : une image (10 Mo max., réencodée en WebP, 2400 px max., stockage dédié hors bibliothèque), un titre, une description et une date de parution. Les éditions s'affichent de la plus récente à la plus ancienne. La page Events met en avant la dernière. Supprimer une campagne supprime son journal, fichiers compris. Le journal est public.
  - Les **images** (visuel, tableau des scores, carte des opérations) se choisissent dans une **bibliothèque d'images** commune aux events et aux campagnes. Chaque image envoyée y est enregistrée : jusqu'à 10 images par envoi, 5 Mo max. chacune, réencodées en WebP (2400 px max.). Une même image peut servir plusieurs fois. Retirer une image d'un event ou d'une campagne, ou les supprimer, la laisse dans la bibliothèque. Une image n'en est supprimée que si plus rien ne l'utilise. Les images sont publiques.
  - **Visibilité** : tout est public, sauf la carte confidentielle et les documents cochés « réservé aux membres » (cochés par défaut). Ces documents ne sont servis qu'aux membres. Le visiteur voit seulement qu'un document réservé existe.
  - Les **participants** sont des membres de la 501e. Un visiteur ne voit que ceux dont le profil est public. Les participations figurent dans l'export RGPD du membre.

- **Police militaire** :
  - Un dossier militaire regroupe les **affaires** d'un membre : note, avertissement ou sanction (les félicitations n'en font plus partie), en cours ou close. Une affaire a un titre, un exposé, une date des faits et un lien facultatif vers une pièce.
  - Chaque affaire a un **fil d'échanges** : messages écrits sur le site, avec captures d'écran, ou **importés d'un fil Discord** à partir du lien d'un message. Les captures importées sont téléchargées et stockées sur le site, car les liens Discord expirent. Le bot n'importe que ce qu'il voit (voir « Créer l'application et le bot Discord »).
  - Un dossier est **conservé après la suppression du compte** : il reste rattaché à l'identifiant Discord, au pseudo et aux dates d'arrivée et de départ. Il est effacé **5 ans après la suppression du compte** (fiche d'archive, affaires, fil et captures), sauf si la personne est revenue entre-temps : sa fiche redevient alors un compte actif. L'export RGPD n'en donne qu'un résumé : nombre d'affaires en cours, et nature, titre et date des affaires closes.
  - Les documents d'organisation du pôle sont des liens externes, classés par catégorie et ordonnés à la main.
- **Prison militaire** : un membre qui a le rôle `DISCORD_PRISON_ROLE_ID` prend le statut `jailed`, prioritaire sur les autres rôles. Il reste **affiché** comme un membre (annuaire, organigramme, carte, participants), mais n'a plus que les **accès d'un visiteur** : ni espace membre, ni gestion, ni données réservées. Voir `apps/api/src/lib/member-status.ts`.
- **Membres jamais connectés** : l'état-major, le Komité des médailles et la Police militaire peuvent attribuer une médaille, changer le grade ou ouvrir le dossier d'un membre du serveur Discord qui n'a jamais utilisé le site. La liste des membres du serveur est lue sur Discord et gardée en cache une minute. Une fiche `unclaimed` est créée au moment de l'action, avec le strict minimum (identifiant, pseudo, avatar, rôles, date d'arrivée). Elle est masquée au public et ne vaut aucun consentement. À la première connexion, elle est rattachée au compte (même identifiant Discord), sans fusion.
- **Chef de pôle** : se désigne dans Admin > Paramètres > Responsabilités, parmi les membres (statut Membre ou Admin). Seul un pôle peut avoir un chef, pas une hiérarchie. Dans l'organigramme, le badge du chef devient « Responsable - <pôle> ».

- **Profil public visible par défaut**, avec la case pré-cochée dans la modale de consentement (hypothèse §15.14). Les consentements image et carte sont en opt-in.
- **Médailles cumulables par défaut**, paramétrables par médaille. Une nouvelle attribution d'une médaille déjà détenue demande une confirmation.
- **Annonce Discord** : un récapitulatif groupé (promotions, puis médailles regroupées par médaille), avec mention des membres, découpé automatiquement selon les limites de Discord. Par défaut, l'annonce commence par `@here` pour notifier le salon. L'option se désactive dans Admin > Paramètres.
- **Promotions** : seule une montée vers un grade plus élevé est annoncée. Plusieurs montées avant l'annonce n'en font qu'une (« Private → Corporal ») ; un retour au grade précédent l'annule. Le premier grade connu d'un membre (première connexion) n'est pas une promotion.
- **Instance unique de l'API** : le verrou anti double-clic et le verrou d'annonce sont en mémoire. Pour plusieurs instances, il faudrait les passer en verrous PostgreSQL.
- Les **textes d'interface** partagés sont externalisés dans `fr.ts`. Une partie des libellés des écrans d'administration et du profil reste dans les templates.
- **Cadrage des avatars ronds** : l'image personnalisée est un unique portrait 3:4. Les avatars ronds (cartes membres, en-tête, épingles de la carte) en affichent le carré du haut, décalé à 20 % (`object-position: 50% 20%`) pour garder le visage. Le recadreur matérialise cette zone par un cercle. La valeur est à garder identique à trois endroits : `AVATAR_Y` dans `apps/web/src/app/shared/image-cropper.component.ts`, `.avatar` dans `apps/web/src/styles/components.css` et `.map-pin img` dans `apps/web/src/styles/map.css`. Les avatars ronds chargent le portrait complet en 600×800 : il n'existe pas encore de vignette carrée dédiée.
- **PostGIS** est installé mais pas encore exploité en V1 : les coordonnées sont stockées en latitude et longitude arrondies.
- **Bouton « Rejoindre »** : simple lien d'invitation Discord, sans formulaire de candidature (hypothèse §15.9).
- Les **Dockerfiles** et le `docker-compose.yml` n'ont pas encore été exécutés : Docker Desktop ne démarrait pas sur le poste de développement.
