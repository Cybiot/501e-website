# Registre des activités de traitement — Site 501st PIR

> Article 30 du RGPD. À compléter par le responsable de traitement (éléments entre crochets) et à tenir à jour à chaque évolution du site.

**Responsable de traitement** : [Nom de l'association ou du responsable], [adresse], [contact].
**Référent données personnelles** : [Nom], [contact].
**Date de création** : 2026-09-30. **Dernière mise à jour** : 2026-11-20.

## Sous-traitants et destinataires

| Destinataire | Rôle | Localisation | Garanties |
| --- | --- | --- | --- |
| [Hébergeur] | Hébergement du site, de la base et des images | Union européenne | [DPA / contrat] |
| Discord Inc. | Authentification OAuth2, lecture des membres et des rôles, annonces (médailles, promotions), lecture des fils de la Police militaire importés dans les dossiers | États-Unis | Clauses contractuelles types / Data Privacy Framework (à vérifier) |
| Fondation OpenStreetMap (ou fournisseur configuré) | Tuiles du fond de carte, chargées par le navigateur des membres sur la page Carte | Royaume-Uni / UE | Politique d'usage des tuiles |
| Référentiel de villes GeoNames (dans la base du site) | Géocodage des villes | Même serveur que le site | Aucun transfert : seul le fichier public GeoNames est téléchargé, aucune recherche n'est envoyée |

## Traitements

### T1 — Authentification et statut de membre

| Rubrique | Contenu |
| --- | --- |
| Finalité | Permettre la connexion via Discord et calculer le statut (visiteur, membre, admin, prison militaire) à partir des rôles. Un membre en prison militaire reste affiché sur le site, mais n'a que les accès d'un visiteur |
| Base légale | Intérêt légitime (fonctionnement de la communauté) |
| Personnes | Utilisateurs se connectant avec Discord |
| Données | Identifiant Discord, pseudo, URL d'avatar, rôles sur le serveur, date d'arrivée sur le serveur, dates de connexion |
| Durée | Tant que la personne est membre ; 30 jours après la perte du rôle ; 30 jours d'inactivité pour un connecté jamais membre ; 24 mois d'inactivité |
| Sécurité | Sessions hachées, cookies HttpOnly/Secure/SameSite, révocation immédiate du jeton OAuth, contrôle d'accès serveur |

### T2 — Annuaire et fiches membres

| Rubrique | Contenu |
| --- | --- |
| Finalité | Présenter les membres (grade, médailles, responsabilités, phrase) |
| Base légale | Intérêt légitime pour l'affichage aux membres ; consentement pour la visibilité publique (retirable à tout moment) |
| Données | Pseudo, avatar ou image approuvée, grade et historique des promotions, responsabilités, médailles et motifs, phrase personnalisée, ancienneté |
| Destinataires | Public si le profil est public ; sinon membres connectés uniquement |
| Organigramme | Public. Les membres jamais connectés, ceux au profil masqué et ceux sans consentement y figurent en « Membre anonyme » : seuls le grade, la fonction et la place dans la hiérarchie sont montrés (ni nom, ni avatar, ni médailles, ni pôles) |
| Durée | Identique à T1 |

### T3 — Image personnalisée

| Rubrique | Contenu |
| --- | --- |
| Finalité | Personnaliser la carte membre, après modération |
| Base légale | Consentement |
| Données | Image réencodée sans métadonnées, statut de modération, motif de refus |
| Durée | Jusqu'au remplacement, au retrait du consentement ou à la suppression du compte ; images refusées supprimées sous 30 jours |

### T4 — Carte des membres

| Rubrique | Contenu |
| --- | --- |
| Finalité | Favoriser le lien social entre membres |
| Base légale | Consentement explicite et séparé (opt-in) |
| Données | 2 villes au maximum : libellé, pays, coordonnées arrondies à environ 1 km puis décalées de ±2 km |
| Destinataires | Membres connectés uniquement |
| Durée | Jusqu'à suppression par le membre, retrait du consentement (effet immédiat) ou suppression du compte |

### T5 — Décorations et annonces Discord

| Rubrique | Contenu |
| --- | --- |
| Finalité | Attribuer des médailles et les annoncer sur le serveur Discord |
| Base légale | Intérêt légitime |
| Données | Membre, médaille, motif (200 caractères maximum), auteur, dates ; mention Discord dans l'annonce |
| Durée | Identique au compte du membre |

### T6 — Journal d'audit et notifications administrateurs

| Rubrique | Contenu |
| --- | --- |
| Finalité | Sécurité, traçabilité des actions d'administration, suivi du recrutement |
| Base légale | Intérêt légitime |
| Données | Acteur, action, cible, détails, empreinte salée de l'IP (jamais l'IP en clair) ; notification « Rejoindre » anonyme, avec l'ID Discord seulement si la personne est connectée |
| Destinataires | Administrateurs |
| Durée | 12 mois ; anonymisation de l'acteur en cas de suppression de compte |

### T7 — Consentements

| Rubrique | Contenu |
| --- | --- |
| Finalité | Prouver le recueil et le retrait des consentements |
| Base légale | Obligation légale (art. 7.1 RGPD) |
| Données | Version du texte, choix (profil public, image, carte), date |
| Durée | Identique au compte |

### T8 — Fiches des membres jamais connectés

| Rubrique | Contenu |
| --- | --- |
| Finalité | Enregistrer les médailles, promotions et dossiers militaires des membres du serveur Discord qui n'ont pas encore utilisé le site |
| Base légale | Intérêt légitime (fonctionnement de la communauté). Aucun consentement présumé |
| Personnes | Membres du serveur Discord jamais connectés au site, visés par une action de l'état-major, du Komité des médailles ou de la Police militaire |
| Données | Identifiant Discord, pseudo, URL d'avatar, rôles, date d'arrivée sur le serveur, lus sur Discord. Rien d'autre (ni phrase, ni image, ni ville) |
| Destinataires | Membres connectés (grade et médailles dans l'annuaire). Jamais visible des visiteurs. Organigramme : « Membre anonyme » |
| Durée | Tant que la personne est membre du serveur ; 30 jours après la perte du rôle membre. À la première connexion, la fiche est rattachée au compte et suit T1 |

### T9 — Dossiers militaires

| Rubrique | Contenu |
| --- | --- |
| Finalité | Discipline de la communauté : suivi des avertissements et des sanctions, instruction des affaires |
| Base légale | Intérêt légitime (bon fonctionnement et sécurité de la communauté) |
| Personnes | Membres du serveur Discord concernés par une affaire, inscrits ou non sur le site ; membres de la Police militaire auteurs des messages |
| Données | Affaires (nature : note, avertissement ou sanction ; statut ; titre ; exposé ; date des faits ; lien vers une pièce), fil des échanges rédigés sur le site ou importés de Discord (auteur, texte, date, identifiants des messages Discord), captures d'écran |
| Destinataires | Police militaire et état-major uniquement. Captures dans un stockage privé, servi après contrôle d'accès |
| Durée | Conservé après la suppression du compte (départ, inactivité ou effacement), pour retrouver les sanctions d'une personne qui revient. Il reste alors rattaché au seul identifiant Discord, au pseudo et aux dates d'arrivée et de départ. Il est effacé 5 ans après la suppression du compte (purge automatique quotidienne), sauf si la personne est revenue entre-temps. Les messages d'un membre de la PM dont le compte est supprimé sont conservés sans son nom |
| Droits | Export JSON limité à un résumé (nombre d'affaires en cours ; nature, titre et date des affaires closes). Détail sur demande écrite, sous un mois, après masquage des informations concernant d'autres personnes |

### T10 — Events et campagnes

| Rubrique | Contenu |
| --- | --- |
| Finalité | Présenter les events et les campagnes de la communauté |
| Base légale | Intérêt légitime |
| Données | Participation des membres de la 501e aux events |
| Destinataires | Public pour les participants dont le profil est public ; sinon membres connectés uniquement |
| Durée | Identique au compte du membre. Les participations figurent dans l'export JSON |

## Droits des personnes

Accessibles depuis « Mon profil » : accès et portabilité (export JSON), rectification, effacement (suppression du compte), retrait des consentements, limitation (masquage du profil). Les autres demandes se font à [contact].

## Mesures de sécurité

HTTPS, en-têtes de sécurité et CSP, protection CSRF, limitation de débit, validation stricte des entrées, réencodage des images, pseudonymisation des IP, cloisonnement réseau (seul le front est exposé), sauvegardes quotidiennes chiffrées stockées dans l'UE, chiffrement du stockage au repos (disque chiffré de l'hébergeur), procédure de gestion des violations (README).
