<img src="icons/icon.svg" width="96" height="96" align="right" alt="Logo de ZotGrid : six couvertures de livres sur une tuile violette, dont une plus claire">

# ZotGrid

[English](README.md) · **Français**

*Anciennement « ZoteroThumbLibrary » (ce fork) : seul le nom change. L'extension garde son identifiant : ZotGrid remplace donc la version précédente et conserve ses réglages.*

ZotGrid est une extension Zotero qui remplace le tableau de la bibliothèque par une grille défilante d'aperçus : une page de chaque PDF, la couverture de chaque EPUB, les images et les pages web enregistrées. Un bouton de la barre d'outils de la bibliothèque, ou **⇧⌘J**, bascule entre la grille et la liste de Zotero.

> **Version modifiée.** ZotGrid est une version modifiée de [ZoteroThumbLibrary, de gchapron](https://github.com/gchapron/ZoteroThumbLibrary), fondée sur sa version 0.1.10 et développée dans ce fork. La version 0.2.0, datée du 18 décembre 2026, ajoute un bouton pour masquer les titres, le zoom par pincement et par défilement, des aperçus plus nets et un style de grille plus léger. La version 0.3.0, datée du 21 décembre 2026, ajoute une interface en français, une commande de tri, le choix de la page de PDF servant d'aperçu, des cartes libellées pour les documents sans aperçu et une limite de cache réglable. La version 0.4.0, datée du 27 décembre 2026, renomme le fork en ZotGrid et ajoute un mur d'images, le choix de ce qui est écrit sous chaque carte, la navigation au clavier et à la souris, une page de réglages, une vue mémorisée pour chaque collection, un aperçu agrandi intégré, le choix du fichier servant d'aperçu, des couvertures facultatives venant d'Open Library, l'aperçu des pages web enregistrées et un cache d'aperçus plus léger et plus rapide. Les modifications sont détaillées dans [Modifications de ce fork](#modifications-de-ce-fork). L'œuvre d'origine et cette version sont toutes deux sous licence AGPL-3.0-or-later.

![La grille avec titres : la commande de tri et les options d'affichage dans la barre d'outils, des couvertures de livres, des paysages et des articles au-dessus de leur légende, la publication sous l'auteur et l'année, un document sélectionné par un anneau et un titre surligné, une page web enregistrée dessinée comme les autres aperçus, et une note affichant son texte](docs/images/grid-titles.png)

| Le mur d'images | L'aperçu agrandi |
| --- | --- |
| ![La grille sans titres, en mur : chaque rangée remplie d'un bord à l'autre par des aperçus de même hauteur](docs/images/grid-wall.png) | ![L'aperçu agrandi par-dessus la grille : la troisième page d'un PDF affichée en grand, avec son titre, le numéro de la page et les touches en dessous](docs/images/viewer.png) |

| Sans titres, en cellules carrées | La page ZotGrid des paramètres de Zotero |
| --- | --- |
| ![La grille aux titres masqués : aperçus seuls dans des cellules carrées, et documents sans aperçu affichant leur titre](docs/images/grid-minimal.png) | ![La page de réglages : affichage, aperçus, couvertures d'Open Library désactivées, le cache avec sa taille et le bouton qui le vide, et le clavier](docs/images/settings.png) |

Les captures utilisent des fichiers et des notes inventés, dans un profil Zotero jetable, avec Zotero en anglais.

Ce document est la traduction de [README.md](README.md). En cas d'écart, la version anglaise fait foi.

## Installation

Conçu pour **Zotero 9, 10 et 11**. La version 0.4.1 n'a été vérifiée que dans **Zotero 10.0.11 et Zotero 11.0 sous macOS**, sur des profils isolés avec des fichiers inventés, en français et en anglais ; Zotero 9, Windows et Linux n'ont pas été essayés avec cette version.

1. Télécharger **`ZotGrid-0.4.2.xpi`** depuis la [dernière release](https://github.com/theogonie/ZotGrid/releases/latest). Les archives ZIP et TAR du code source ne peuvent pas être installées comme extensions.
2. Dans Zotero, choisir **Outils → Extensions**.
3. Ouvrir le menu de la roue dentée, choisir **Install Plugin From File…** et sélectionner le fichier XPI.
4. Redémarrer Zotero si cela est demandé.

À partir de la version 0.4.0, Zotero trouve de lui-même les versions suivantes de ZotGrid, grâce au fichier de mise à jour joint aux releases de ce dépôt. Les versions jusqu'à la 0.3.0 n'avaient pas d'adresse de mise à jour : en venant de l'une d'elles, il faut installer la 0.4.0 une fois à la main. Les réglages sont conservés, et les aperçus sont générés une nouvelle fois, dans le nouveau format.

**Installer une nouvelle version à la main.** Installer le nouveau fichier par-dessus l'ancien, sans cliquer **Remove** avant. Dans Zotero 10.0.11, retirer une extension puis l'installer de nouveau dans la même fenêtre des extensions la fait disparaître au redémarrage suivant : le retrait reste en attente, et Zotero l'applique à la version qui vient d'être installée. Après un **Remove**, cliquer **Undo** ou fermer la fenêtre des extensions avant d'installer.

ZotGrid porte le même identifiant d'extension que le ZoteroThumbLibrary d'origine, dont les [releases](https://github.com/gchapron/ZoteroThumbLibrary/releases) contiennent l'extension d'origine sans les modifications de ce fork : installer l'un remplace l'autre et conserve vos réglages. L'extension se désactive ou se supprime depuis la fenêtre Extensions de Zotero. La désactiver garde ses aperçus sur le disque ; la supprimer les efface, sans jamais toucher aux fichiers de Zotero.

Pour construire le paquet à partir des sources, voir [Construction et tests](#construction-et-tests).

## Utilisation

### La grille

- Chaque document parent utilise sa meilleure pièce jointe ; les pièces jointes indépendantes ont leur propre carte.
- Les collections, les recherches enregistrées, les marqueurs et la recherche rapide s'appuient sur la vue filtrée et l'ordre de tri de Zotero. Zotero 10 permet de sélectionner plusieurs collections ou bibliothèques à la fois ; la grille suit toute la sélection.
- Un clic sélectionne une carte et affiche ses métadonnées. Un double-clic ou Entrée l'ouvre normalement. Le clic droit donne les actions habituelles de Zotero sur les documents.
- L'ordre se choisit avec la **commande de tri** de la barre d'outils de la grille. Elle affiche le champ et le sens du tri de la liste de documents de Zotero, et son menu change ce même tri : les colonnes visibles de la liste, puis Titre, Créateur, Date, Date d'ajout, Date de modification et Type de document quand leur colonne est masquée, et Croissant ou Décroissant. Un tri fait dans la liste se retrouve dans la grille, et inversement. Les vues à ordre fixe, comme Lectures récentes, désactivent la commande.
- Les cartes se redimensionnent avec le curseur de la barre d'outils de la grille, par un **pincement au trackpad**, ou en faisant défiler avec **⌘** ou **Ctrl** enfoncé. Le zoom gestuel garde en place la rangée située sous le pointeur ; le curseur garde le même document en haut de la zone visible. La largeur des cellules va de 80 à 400 pixels, et les changements de colonnes sont animés.
- **Liste ou grille est mémorisé pour chaque collection**, chaque bibliothèque et chaque recherche enregistrée. Un endroit jamais visité garde la vue en cours. Cela se désactive dans les réglages, pour avoir une seule vue partout comme auparavant.
- Les libellés, les infobulles et les menus de l'extension sont en **français** quand Zotero est en français, et en anglais sinon.

La vue en liste reste nécessaire pour un tri secondaire, le choix des colonnes, déplier plusieurs pièces jointes et faire les autres opérations propres au tableau. Les pièces jointes dépliées sont regroupées dans la carte de leur parent. Désactiver l'extension retire ses commandes et son moteur de rendu, et rétablit la liste d'origine.

### Ce que montrent les cartes

Le bouton **Options d'affichage** de la barre d'outils de la grille ouvre un menu :

- **Sous chaque carte** : Auteur, Année, Publication et Marqueurs, chacun coché ou non. L'auteur et l'année partagent une ligne ; la publication et les marqueurs ont chacun la leur. Sans rien de coché, une carte n'affiche que son titre.
- **Mur d'images (sans titres)** : les aperçus remplissent chaque rangée d'un bord à l'autre, à la même hauteur, comme dans une photothèque, avec un petit espace entre eux. Chacun garde ses proportions ; une rangée est coupée là où sa hauteur s'approche le plus de la taille du curseur, et la dernière rangée n'est pas étirée. Cocher cette option masque les titres. Les flèches suivent les rangées : haut et bas vont à l'image située au-dessus ou au-dessous du milieu de l'image courante.
- **Masquer les documents sans aperçu** : seuls restent les documents qui ont une image, et la barre d'outils compte les autres, comme dans « 12 documents · 3 masqués ». Un document revient dès qu'il reçoit un fichier.
- **Réglages de ZotGrid…** ouvre la page de l'extension dans les paramètres de Zotero.

Le **bouton des titres**, à côté du curseur, masque les titres et les métadonnées. La grille affiche alors les aperçus seuls dans des cellules carrées plus serrées, sans la barre d'aide ; l'infobulle de chaque carte donne toujours son titre, son auteur et son année, et un document sans aperçu affiche son titre à la place de l'image.

### Clavier et souris

- Les **flèches** déplacent la sélection, **Début** et **Fin** vont à la première et à la dernière carte, **Page précédente** et **Page suivante** avancent d'un écran. **⌘A** sélectionne les documents affichés.
- **Taper les premières lettres d'un titre** pour y aller. La casse, les accents et la ponctuation initiale sont ignorés (« et » trouve « Être et le temps »), et la même lettre tapée de nouveau parcourt les titres qui commencent par elle. La saisie est oubliée après une seconde sans touche.
- **⇧⌘J** (Ctrl+Maj+J sous Windows et Linux) bascule entre la liste et la grille, depuis l'une comme depuis l'autre. La lettre se change ou se retire dans les réglages.
- **Espace** affiche un **aperçu agrandi** du document sélectionné, par-dessus la grille : son aperçu en grand, redessiné à la taille de la fenêtre. **←** et **→** passent au document précédent et suivant, **↑** et **↓** (ou Page précédente, Page suivante, Début, Fin) parcourent les pages d'un PDF, **Entrée** ouvre le document, **Espace** ou **Échap** ferme. Une note affiche son texte, et un document sans aperçu dit pourquoi. Si vous préférez **Zotero7QuickLook** pour la barre d'espace, cochez la case correspondante dans les réglages ; son raccourci ⌘Y fonctionne depuis la grille dans les deux cas.
- **⌘-clic** ou **Maj-clic** font une sélection multiple ; on peut aussi **tracer un rectangle** à la souris depuis un endroit vide de la grille : les cartes qu'il touche sont sélectionnées. Maintenir ⌘ les bascule, Maj les ajoute ; la grille défile quand le pointeur s'approche de son bord haut ou bas.
- La touche **Suppr (⌫)** du Mac, au-dessus de Retour, applique aux entrées sélectionnées l'action de suppression normale de Zotero. Dans la bibliothèque, elle les met à la corbeille ; dans une collection, elle les retire de cette collection, y compris de toutes les collections sélectionnées dans Zotero 10. **⌘Suppr** met à la corbeille les documents d'une collection. Dans la corbeille, la confirmation de suppression définitive de Zotero s'applique. Les droits et les boîtes de confirmation de Zotero sont conservés. Maintenir la touche enfoncée ne supprime pas les entrées suivantes.
- Les touches **1 à 9** basculent le marqueur coloré correspondant sur les documents sélectionnés ; **0** retire leurs marqueurs colorés. Il faut d'abord attribuer les couleurs et les positions de raccourci dans le panneau des marqueurs de Zotero. Les touches du pavé numérique fonctionnent aussi. C'est le gestionnaire natif de Zotero qui décide de la bascule pour une sélection mixte ; Zotero 10 désactive ces raccourcis quand plusieurs bibliothèques sont sélectionnées. Les bibliothèques en lecture seule ne peuvent pas être modifiées. Les actions sur les marqueurs et la suppression utilisent l'annulation native de Zotero 10.
- Faire glisser une carte sur un marqueur du panneau des marqueurs, en bas à gauche de Zotero, attribue ce marqueur. Glisser une carte déjà sélectionnée emporte tous les documents sélectionnés ; glisser une carte non sélectionnée sélectionne d'abord ce document. Sous macOS, maintenir **⌘** en déposant retire le marqueur.
- Faire glisser des fichiers du Finder dans un espace vide de la grille les importe dans la bibliothèque courante ou dans les collections sélectionnées. Les déposer sur la carte d'un document parent les joint à ce document. Comme dans la vue en liste, un dépôt normal copie les fichiers dans Zotero ; un **⌘-dépôt** les déplace et un **⌘⌥-dépôt** crée un lien vers les originaux. Les droits habituels de Zotero, le renommage des fichiers et la récupération automatique des métadonnées s'appliquent.

### Choisir l'aperçu

Faire un clic droit sur une carte ; les entrées sont à la fin du menu des documents de Zotero, quand une seule carte est sélectionnée.

- **Fichier d'aperçu** choisit le fichier joint que montre la carte : Automatique (celui que Zotero ouvrirait lui-même), ou n'importe quel PDF, EPUB, image ou page enregistrée joint au document, désigné par son titre et son nom de fichier. **Ajouter une image de couverture…** joint au document une image de votre choix, intitulée « Couverture », et l'utilise comme aperçu : cela donne une couverture à un livre que vous n'avez que sur papier. L'image devient une pièce jointe ordinaire du document, synchronisée comme les autres.
- **Page d'aperçu** montre une autre page d'un PDF : Page suivante, Page précédente, Choisir la page… ou Revenir à la première page. La carte garde son image actuelle jusqu'à ce que la nouvelle page soit prête.

Ces deux choix sont conservés sur cet ordinateur et ne sont pas synchronisés. Ils ne modifient ni les fichiers, ni leurs annotations, ni ce que Zotero ouvre.

### Réglages

**Paramètres de Zotero → ZotGrid** réunit ce qui n'est pas dans la barre d'outils de la grille :

- **Affichage** : le mur d'images, le masquage des documents sans aperçu, liste ou grille mémorisé pour chaque collection, et ce qui est écrit sous chaque carte.
- **Aperçus** : dessiner les pages web enregistrées, préparer les aperçus quand l'ordinateur est inactif, et chercher des couvertures sur Open Library (désactivé par défaut, voir plus bas).
- **Cache** : le nombre d'aperçus conservés sur le disque, de 100 à 20 000, combien il y en a et la place qu'ils prennent, et un bouton qui vide le cache.
- **Clavier** : la lettre du raccourci liste ou grille, si la barre d'espace ouvre l'aperçu agrandi, et si elle est laissée à Zotero7QuickLook.

## Ce qui sort de votre ordinateur

Par défaut, rien : les aperçus sont fabriqués sur votre ordinateur, à partir de vos propres fichiers.

Un seul réglage change cela, et il est désactivé tant que vous ne le cochez pas : **Chercher sur Open Library la couverture des livres sans fichier**. Quand il est activé, pour un document qui a un ISBN valide et aucun fichier dont ZotGrid puisse tirer un aperçu, l'extension demande une image à l'adresse `https://covers.openlibrary.org/b/isbn/<ISBN>-L.jpg`.

- **Ce qui est envoyé** : l'ISBN, dans cette adresse. Ni titre, ni auteur, ni note, ni marqueur, ni identifiant de votre bibliothèque ; ni cookie ni adresse de provenance. Comme pour toute requête, les serveurs voient votre adresse IP.
- **Qui le reçoit** : Open Library, qui répond en redirigeant vers les serveurs d'Internet Archive où sont ses images ; les deux voient donc la requête.
- **À quel rythme** : une requête toutes les 3,5 secondes au plus, sous la limite qu'Open Library fixe pour les couvertures par ISBN. Un ISBN n'est demandé qu'une fois ; une couverture absente est retenue pendant 30 jours, et après un échec le service est laissé tranquille pendant 10 minutes.
- **Ce qui est conservé** : l'image, sous son ISBN, dans le dossier de cache de l'extension, dans le profil de Zotero. Elle n'est pas ajoutée à votre bibliothèque et n'est pas synchronisée ; vider le cache la supprime. L'aperçu agrandi nomme Open Library comme source.

Désactiver le réglage arrête aussitôt les requêtes et masque ces couvertures.

## Aperçus et limites

Les aperçus sont rendus jusqu'à **800 pixels** sur leur plus grand côté, pour que les plus grandes cellules restent nettes sur un écran 2×. Une image plus petite garde ses dimensions en pixels et n'est jamais agrandie au-delà. Les PDF, les EPUB et les images doivent être disponibles localement. Les pièces jointes manquantes ne sont pas téléchargées automatiquement.

Une carte sans aperçu dit ce qu'est le document et pourquoi il n'a pas d'aperçu, sur la carte et dans son infobulle :

- une **note** affiche le début de son texte, ou « Note vide » ;
- un document **sans fichier joint** affiche son type de document, et celui dont la seule pièce jointe est un lien web est traité de la même façon ;
- une **page web enregistrée** est dessinée comme n'importe quel autre fichier ; si le dessin des pages enregistrées est désactivé dans les réglages, sa carte porte la mention « Page web non rendue » ;
- un **document bureautique**, ou tout autre type de fichier, est nommé, par son extension quand il en a une, avec la mention « Type de fichier sans aperçu » ;
- un PDF, un EPUB ou une image porte la mention « Fichier absent de cet ordinateur », « Fichier vide », « Fichier trop volumineux » (plus de **256 Mio**), « Protégé par mot de passe », « Fichier endommagé » ou « Sans image de couverture » ;
- tout autre échec affiche « Aperçu indisponible ».

Quand les titres sont masqués, une telle carte affiche son titre, et aussi sa nature dès que la cellule fait au moins 150 pixels ; la raison reste dans l'infobulle.

Les pages web enregistrées sont dessinées à partir des fichiers enregistrés avec elles, et de rien d'autre. La page est ouverte hors de l'écran, dans un processus de contenu séparé, avec ses scripts coupés et chaque requête vers le réseau annulée ; une image de son haut est alors prise, sous la forme d'une feuille de 4 sur 5. Ce que la copie enregistrée ne contient pas (une police, une image ou une feuille de style restée sur le web) manque à l'image. Les pages sont dessinées une par une et conservées dans le cache comme tout aperçu. Le réglage **Dessiner les pages web enregistrées** désactive ce dessin. Zotero ouvre lui aussi les pages enregistrées, à sa façon : son panneau de droite prévisualise la pièce jointe sélectionnée, et il lit le texte d'une page à l'ajout du fichier, pour l'indexer. Ces deux ouvertures sont celles de Zotero, et ZotGrid ne les modifie pas ; dans les contrôles de la version 0.4.0, chacune a laissé une requête de la page atteindre le réseau, en de rares occasions (voir les notes de cette version plus bas).

La page choisie avec **Page d'aperçu** est enregistrée par pièce jointe, selon la bibliothèque et la clé du document, dans la préférence locale `extensions.zotero.libraryIconView.previewPages`. Elle n'est pas synchronisée et ne modifie ni le fichier, ni ses annotations, ni la page à laquelle Zotero l'ouvre. Un numéro de page au-delà de la fin du fichier affiche sa dernière page. À sa première ouverture dans une session, le menu peut indiquer « Page 2 » sans le nombre de pages, qui est connu une fois le PDF rendu dans cette session.

Les aperçus de PDF utilisent le PDF.js intégré à Zotero sur toutes les plateformes, macOS compris. La génération reste dans Zotero et ne lance aucun processus Quick Look, ce qui supprime l'activité répétée de processus associée au scintillement du Dock. Aucun logiciel supplémentaire n'est nécessaire. La version 0.1.9 utilise **trois moteurs de rendu indépendants, chacun avec son worker PDF.js** ; chaque worker est réutilisé d'un fichier à l'autre, et les ressources du document sont libérées après le rendu. Sur les versions de Zotero qui le permettent, les PDF de plus de 512 Kio sont lus par plages d'octets à la demande, au lieu de copier le fichier entier pour ne rendre que la première page ; le chargement en arrière-plan de PDF.js est désactivé. Les PDF plus petits sont lus en une fois, ce qui évite le surcoût des lectures par plages. Certains gros fichiers peuvent malgré tout demander la plus grande partie de leur contenu. L'ordonnanceur du moteur de rendu caché évite l'ancien délai d'une seconde par page. Quick Look n'est appelé que lorsque vous le demandez par votre plugin d'aperçu, qui est distinct.

Les couvertures d'EPUB viennent directement de l'image de couverture déclarée par le livre : métadonnées `cover-image` d'EPUB 3, métadonnées de couverture d'EPUB 2, et pages de couverture qui enveloppent une image matricielle dans du HTML ou du SVG. Elles gardent les proportions naturelles de la couverture, sans page blanche supplémentaire autour de l'illustration. Seules les ressources locales de l'archive sont lues ; le HTML du livre n'est ni ouvert ni exécuté.

L'extension ne modifie ni les fichiers joints ni les annotations. Il ne rend que les cartes proches de la zone visible, fait passer le travail en attente pour la zone affichée avant le préchargement hors écran, et abandonne pendant le défilement les demandes en file devenues inutiles. Un rendu déjà commencé se termine et est mis en cache, même si sa carte est sortie de l'écran. Les événements de défilement sont regroupés par image d'animation. Revenir loin en arrière rattache les **mêmes éléments d'image déjà chargés**, pendant que la validation des sources se fait en arrière-plan. Quatre lectures de cache simultanées se font indépendamment des nouveaux rendus de PDF : des PDF lents ne retardent donc pas les aperçus enregistrés. Les demandes pour une même pièce jointe partagent une seule tâche, y compris celles de cartes parentes différentes. La préférence de réduction des animations est respectée. Les deux barres d'outils des vignettes tiennent sur une rangée compacte de 32 pixels.

Quand le réglage **Préparer les aperçus de la collection affichée quand l'ordinateur est inactif** est activé, ce qui est le cas par défaut, les aperçus des documents de la vue courante qui ne sont pas encore à l'écran sont fabriqués d'avance, dans l'ordre de la grille, pour que le défilement les trouve prêts. Cela ne se produit qu'après deux secondes sans touche ni mouvement de souris, s'arrête au premier des deux, et ne dépasse jamais le nombre d'aperçus que garde le cache.

Les aperçus générés sont conservés dans un cache local qui survit aux redémarrages de Zotero, limité à **2 000 aperçus** par défaut. Chaque aperçu est enregistré en **WebP, en deux tailles** : la grande, jusqu'à 800 pixels, et une petite de 320 pixels au plus, que la grille utilise tant qu'aucune carte n'en montre davantage (cellules jusqu'à environ 170 points de large sur un écran 2×), si bien qu'une grille dense décode de petites images. Quand la limite est dépassée, un nettoyage différé supprime les aperçus utilisés le moins récemment ; un aperçu supprimé est régénéré s'il est revu. Si cette version de Zotero ne savait pas écrire du WebP, l'extension reviendrait au PNG.

La limite se règle dans **Paramètres de Zotero → ZotGrid**, de **100 à 20 000** aperçus ; la même page indique combien d'aperçus sont sur le disque et la place qu'ils prennent, et son bouton **Vider le cache** les supprime tous, couvertures d'Open Library comprises. La valeur est la préférence `extensions.zotero.libraryIconView.cacheLimit` : une valeur hors de la plage est ramenée à la borne la plus proche, et zéro ou un nombre négatif donne la valeur par défaut de 2 000. Un changement s'applique aussitôt : une limite plus basse supprime en quelques secondes les aperçus utilisés le moins récemment.

Le cache sur disque et les images décodées n'ont pas la même durée de vie. Les versions antérieures ne gardaient que 48 cartes détachées et créaient de nouveaux éléments d'image lors d'un retour lointain, ce qui pouvait recharger et redécoder les images du cache même sous la limite de 2 000 fichiers. La version 0.1.9 conserve jusqu'à **2 000 éléments d'image chargés**, séparément de ces 48 cartes, et verrouille un ensemble de travail d'images décodées récemment utilisées, au moyen de l'API d'images de Gecko. Ces verrous sont limités à **512 Mio de pixels RGBA estimés** et libérés à l'éviction ou à l'arrêt. Ce n'est pas un plafond sur la mémoire totale du processus : les images compressées, les surfaces mises à l'échelle et les workers PDF consomment de la mémoire en plus. Les images hors de l'ensemble verrouillé restent réutilisables, mais Gecko peut redécoder leurs pixels si la mémoire vient à manquer. Le DOM reste virtualisé, et les chaînes d'images de secours restent bornées.

Le cache sur disque se trouve dans `cache/zoteroThumbLibrary/v2`, dans le dossier de profil de Zotero, et les couvertures d'Open Library dans `cache/zoteroThumbLibrary/covers`. La version 0.4.0 change le format : les aperçus sont donc générés une nouvelle fois après la mise à jour, et le dossier `v1` des versions antérieures est supprimé au premier démarrage. Le chemin de la source, l'identifiant de la pièce jointe, la taille du fichier, sa date de modification et, pour une page de PDF autre que la première, le numéro de la page déterminent la clé de cache : les fichiers modifiés et les autres pages ont donc leurs propres aperçus, tandis que les modifications ordinaires de métadonnées les conservent. Les fichiers de cache supprimés ou endommagés sont régénérés, et une défaillance du système de fichiers fait basculer sur un cache en mémoire borné ; le disque est essayé de nouveau une minute plus tard. Supprimer l'extension de Zotero efface ce dossier ; la désactiver ou la mettre à jour ne l'efface pas. Le premier aperçu d'un fichier nouveau ou modifié demande toujours un rendu. Chaque moteur de rendu a son propre délai de 30 secondes ; un moteur en échec est réinitialisé sans interrompre les autres.

Le moteur de rendu des PDF utilise, dans son document caché dédié, un ordonnanceur non bridé et annulable ; cela évite le délai d'environ une seconde que Gecko impose aux images d'animation d'un document caché, sans changer les réglages d'affichage des pages ni la fenêtre visible de Zotero. Des essais isolés antérieurs ont généré dix PDF simples en une demi-seconde environ par ce chemin. Les numérisations complexes et les fichiers très vectoriels peuvent prendre plus de temps.

L'extension utilise des interfaces internes de Zotero et autorise l'installation sur Zotero 9, 10 et 11 : une version majeure suivante de Zotero la désactive tant qu'elle n'y a pas été essayée. Son adaptateur de collections prend en charge la sélection de plusieurs collections de Zotero 10 et conserve l'interface à collection unique de Zotero 9. Dans Zotero 11, chaque onglet de bibliothèque a sa grille. Les autres systèmes d'exploitation n'ont pas été testés, et la version 0.4.1 n'a été essayée que dans Zotero 10.0.11 et 11.0. À partir de la version 0.4.0, le manifeste désigne le fichier de mise à jour joint aux releases de ce dépôt : Zotero propose donc de lui-même les versions suivantes.

## Modifications de ce fork

La version 0.2.0 modifie la version 0.1.10 de l'extension d'origine. Toutes les modifications de l'extension ont été faites le 18 décembre 2026 ; l'historique Git les montre comme des changements au-dessus du commit `v0.1.10` d'origine.

- **Bouton des titres.** Un bouton de la barre d'outils de la grille masque les titres et les métadonnées. La mise en page passe à des cellules carrées espacées de 12 pixels, la barre d'aide est masquée, et un document sans aperçu affiche son titre sur son image de remplacement. Le choix est enregistré dans la nouvelle préférence `extensions.zotero.libraryIconView.showTitles`.
- **Zoom gestuel.** Un pincement au trackpad, ou un défilement avec ⌘ ou Ctrl enfoncé, redimensionne les cellules et garde en place la rangée sous le pointeur, y compris quand le nombre de colonnes change. Les pas de zoom sont proportionnels : un geste produit le même effet à toutes les tailles. La plage va de 80 à 400 pixels au lieu de 120 à 260, et le curseur suit les gestes.
- **Aperçus plus nets.** Les aperçus sont rendus jusqu'à 800 pixels sur leur plus grand côté au lieu de 360 × 480, ce qui garde les plus grandes cellules nettes sur un écran 2×. Ils sont régénérés une fois après la mise à jour et prennent plus d'espace disque ; voir [Aperçus et limites](#aperçus-et-limites).
- **Style de la grille.** La sélection est un anneau autour de l'aperçu, avec le titre surligné, à la place d'un cadre de carte teinté. Les aperçus sont posés juste au-dessus de leur légende, les métadonnées suivent un titre d'une ligne sans ligne vide, les ombres sont plus légères, et le curseur de taille a le même aspect en thème clair et en thème sombre.
- **Grilles denses.** La file des aperçus accepte plusieurs centaines de cartes visibles à la fois, ce que de petites cellules dans une grande fenêtre peuvent atteindre, et une grille de plus de 160 cartes montées se réorganise sans animation carte par carte.

Fichiers modifiés : `grid.js`, `grid.css`, `model.js`, `thumbnails.js`, `prefs.js`, `manifest.json`, le README et les tests du dossier `tests/`. L'apparence d'origine de la version 0.1.10 est visible dans [docs/images/ZoteroThumbLibrary.png](docs/images/ZoteroThumbLibrary.png).

Un pincement physique au trackpad ne faisait pas partie des vérifications automatisées : elles ont envoyé à la grille les événements Ctrl+molette que le moteur de Zotero produit pour un pincement.

La présente traduction française, `README.fr.md`, a été ajoutée le 21 décembre 2026.

### Version 0.3.0

La version 0.3.0 modifie la version 0.2.0 de ce fork. Toutes ses modifications ont été faites le 21 décembre 2026.

- **Interface en français.** Les libellés, les infobulles, la barre d'aide et les menus de l'extension sont en français quand la langue de Zotero est le français, et en anglais pour toutes les autres langues. Les textes sont dans le nouveau fichier `strings.js`.
- **Commande de tri.** Un bouton de la barre d'outils de la grille affiche le champ et le sens du tri de la liste de documents de Zotero, et son menu trie cette liste : la grille et la liste sont donc toujours d'accord, et le choix est enregistré avec les réglages de colonnes de Zotero. Sur un profil qui n'a pas encore de réglages de colonnes enregistrés, l'extension enregistre d'abord les deux colonnes concernées, comme le fait le menu des colonnes de Zotero, car sinon Zotero oublie le sens du tri.
- **Page d'aperçu.** Un sous-menu **Page d'aperçu**, à la fin du menu des documents de Zotero, choisit la page de PDF affichée sur une carte, avec un retour à la première page. La page est enregistrée dans la nouvelle préférence `extensions.zotero.libraryIconView.previewPages` et fait partie de la clé de cache.
- **Cartes sans aperçu.** Une note affiche son texte. Les autres cartes nomment la nature du document et la raison, comme indiqué dans [Aperçus et limites](#aperçus-et-limites). Les captures web sont libellées et ne sont pas rendues.
- **Limite du cache.** Le nombre d'aperçus en cache est la nouvelle préférence `extensions.zotero.libraryIconView.cacheLimit`, de 100 à 20 000 et de 2 000 par défaut, appliquée pendant que Zotero fonctionne.

Fichiers modifiés : `grid.js`, `grid.css`, `model.js`, `thumbnails.js`, `thumbnail-renderer.js`, `prefs.js`, `bootstrap.js`, `manifest.json`, `scripts/build.py`, le nouveau fichier `strings.js`, les deux fichiers README, les deux captures `docs/images/grid-titles.png` et `docs/images/grid-minimal.png`, et les tests du dossier `tests/`, dont les nouveaux `tests/strings.test.cjs` et `tests/grid-options.test.cjs`.

Ce que les vérifications de la version 0.3.0 ont couvert ou non : chaque point ci-dessus a été essayé dans un Zotero 10.0.11 sans fenêtre sous macOS, sur un profil jetable avec des fichiers de synthèse, en français et en anglais. Les clics droits étaient des événements de souris simulés, les menus ont été lus et actionnés par leurs éléments, car un Zotero sans fenêtre ne dessine pas les menus contextuels dans une capture, et la demande du numéro de page était la vraie boîte de dialogue de Zotero. Zotero 9 n'a pas été lancé, pas plus que Windows ou Linux.

### Version 0.4.0

La version 0.4.0 modifie la version 0.3.0 de ce fork. Toutes ses modifications ont été faites le 27 décembre 2026. Le fork est renommé **ZotGrid** et reçoit un logo (`icons/`) ; l'identifiant de l'extension et ses préférences gardent leurs noms antérieurs, si bien qu'elle remplace les versions précédentes et conserve leurs réglages.

- **Mur d'images.** Sans titres, les aperçus peuvent remplir chaque rangée d'un bord à l'autre, à la même hauteur. Les rangées sont calculées à partir des proportions des aperçus, que l'extension note à mesure qu'ils sont fabriqués et conserve dans `shapes.json`, dans son dossier de cache : la mise en page n'attend donc pas les images.
- **Ce qui est écrit sous une carte.** L'auteur, l'année, la publication et les marqueurs sont affichés ou non, chacun séparément ; le choix est la nouvelle préférence `extensions.zotero.libraryIconView.captionFields`.
- **Les documents sans aperçu** peuvent être retirés de la grille, avec leur nombre dans la barre d'outils (`hideNoPreview`).
- **Clavier et souris.** Taper le début d'un titre y conduit, Page précédente et Page suivante avancent d'un écran, un rectangle tracé depuis l'espace vide sélectionne les cartes qu'il touche, et ⇧⌘J bascule entre la liste et la grille (`shortcutKey`).
- **Liste ou grille pour chaque collection.** La vue est mémorisée pour chaque collection, bibliothèque et recherche enregistrée (`perCollection`, `viewModes`).
- **Aperçu agrandi.** La barre d'espace affiche le document sélectionné en grand par-dessus la grille, redessiné à la taille de la fenêtre, avec les pages d'un PDF (`viewer.js` ; préférences `viewer` et `quickLook`).
- **Fichier d'aperçu et image de couverture.** Un sous-menu **Fichier d'aperçu** choisit le fichier joint que montre une carte, et joint une image comme couverture (`previewFiles`).
- **Couvertures d'Open Library.** Facultatives et désactivées par défaut : pour un livre qui a un ISBN et aucun fichier, la couverture est demandée par ISBN (`covers.js`, préférence `onlineCovers`). Voir [Ce qui sort de votre ordinateur](#ce-qui-sort-de-votre-ordinateur).
- **Les pages web enregistrées** sont dessinées avec leurs scripts coupés et le réseau fermé (`snapshot.js`, préférence `snapshots`).
- **Page de réglages.** L'extension a une page dans les paramètres de Zotero (`prefs.xhtml`, `prefs-pane.js`), avec la taille du cache et un bouton qui le vide.
- **Cache.** Les aperçus sont conservés en WebP, en deux tailles, dans `cache/zoteroThumbLibrary/v2`, et ceux de la collection affichée sont fabriqués d'avance quand l'ordinateur est inactif (`prepare`). Un aperçu en cache n'est plus lu sur le disque par l'extension puis une seconde fois par l'image : seuls ses premiers octets sont lus, pour ses dimensions, et l'image est chargée depuis le fichier. Les aperçus sont encodés hors du fil principal de Zotero, les deux tailles en même temps.
- **Mises à jour.** Le manifeste désigne un fichier de mise à jour joint aux releases de ce dépôt.

Trois défauts ont été corrigés en chemin :

- **Recherche du fichier d'un document.** Pour trouver le fichier dont un document tire son aperçu, l'extension demandait à la base de données de Zotero la meilleure pièce jointe du document, comme le faisait l'extension d'origine. Pendant que Zotero enregistre un fichier qui vient d'être ajouté, cette question lui faisait charger une copie à moitié enregistrée du fichier, que son propre panneau de droite n'arrivait ensuite pas à afficher, en journalisant des erreurs. L'extension lit désormais ce que Zotero a déjà en mémoire, dans l'ordre de Zotero (un PDF d'abord, puis le fichier dont l'adresse est celle du document, puis le plus ancien), et attend l'enregistrement en cours quand la liste est en train d'être rechargée.
- **Choix enregistrés.** Les pages, les fichiers et les vues choisis sont conservés dans des préférences, en JSON ; chacune est désormais tenue sous 3 600 octets, en abandonnant les entrées les plus anciennes, parce que le moteur de Zotero avertit quand une préférence dépasse 4 Kio.
- **Supprimer l'extension** efface désormais son dossier de cache. La désactiver ou la mettre à jour le conserve.

**Mesures.** Les versions 0.3.0 et 0.4.0 ont été mesurées l'une après l'autre avec `tests/runtime/bench.js`, sur la même bibliothèque inventée de 5 000 documents (4 000 avec un PDF de texte, 750 avec une image, 250 sans fichier), dans un Zotero 10.0.11 sans fenêtre, à l'échelle 2×, sur un seul Mac. Ce sont des passages uniques sur des fichiers inventés, et ils varient d'une dizaine de pour cent d'un passage à l'autre.

| | 0.3.0 | 0.4.0 |
| --- | --- | --- |
| Un aperçu d'image sur le disque | 1 113 ko | 46 ko, les deux tailles réunies |
| Un aperçu de page de texte sur le disque | 132 ko | 98 ko, les deux tailles réunies |
| Images : premier écran, rien en cache | 972 ms | 264 ms |
| Images : aperçus fabriqués par seconde pendant le défilement | 19 | 84 |
| Images : premier écran depuis le cache | 178 ms | 35 ms |
| Images : cartes par seconde pendant le défilement, depuis le cache | 92 | 621 |
| Pages de texte : premier écran, rien en cache | 302 ms | 365 ms |
| Pages de texte : aperçus fabriqués par seconde pendant le défilement | 83 | 87 |
| Pages de texte : premier écran depuis le cache | 47 ms | 38 ms |
| Pages de texte : cartes par seconde pendant le défilement, depuis le cache | 402 | 641 |
| Grille dense (cellules de 80 pixels) : premier écran depuis le cache | 167 ms | 51 ms |
| Grille dense : cartes par seconde pendant le défilement, depuis le cache | 644 | 3 298 |
| Grille dense : images décodées en mémoire après cinq écrans | 581 Mo | 121 Mo |

Ce qui n'a pas changé : fabriquer l'aperçu d'une page de texte prend autant de temps qu'avant, de même que le premier écran d'une grille dense quand rien n'est en cache (1 063 et 1 093 ms). La liste de 5 000 documents est recalculée en 3 ms dans les deux versions : rien n'a donc été modifié de ce côté. La mémoire de l'ensemble du processus Zotero a trop varié d'un passage à l'autre pour en conclure quoi que ce soit. Une version intermédiaire encodait le WebP sur le fil principal de Zotero et fabriquait les aperçus de texte 2,4 fois plus lentement que la 0.3.0 (35 par seconde) ; les mesures l'ont montré, et l'encodage a été déplacé hors de ce fil. Nouveau en 0.4.0, sur la même bibliothèque : les rangées du mur sont calculées pour les 5 000 documents en 1 ms, le premier écran du mur vient du cache en 43 ms, et les aperçus sont fabriqués d'avance à raison de 7 à 14 par seconde quand l'ordinateur est inactif.

Fichiers modifiés : `grid.js`, `grid.css`, `model.js`, `thumbnails.js`, `thumbnail-renderer.js`, `prefs.js`, `strings.js`, `bootstrap.js`, `manifest.json`, `scripts/build.py`, les deux fichiers README, les captures du dossier `docs/images/`, et les tests `tests/model.test.cjs`, `tests/thumbnails.test.cjs`, `tests/grid-options.test.cjs` et `tests/grid-file-drop.test.cjs`. Nouveaux fichiers : `viewer.js`, `covers.js`, `snapshot.js`, `prefs.xhtml`, `prefs-pane.js`, le logo du dossier `icons/`, `tests/covers.test.cjs`, et les contrôles qui tournent dans Zotero, dans `tests/runtime/`.

**Vérifications.** Tout ce qui suit a été fait dans Zotero 10.0.11 sous macOS, démarré sans fenêtre sur des profils jetables, avec des fichiers inventés.

- Les 209 tests portables passent.
- Les 381 contrôles de `tests/runtime/checks/` passent en français et en anglais : neuf passages de suite en français et huit en anglais, et un de plus avec l'ordinateur volontairement occupé. Le contrôle de mise à jour passe dans les deux langues : la 0.3.0 est installée et utilisée, mise à jour vers la 0.4.0, puis désinstallée (24 contrôles).
- **Les événements sont fabriqués.** Les contrôles envoient à la grille des événements de touche, de molette, de pointeur et de glisser-déposer. Aucun clavier, souris ou trackpad réel n'a servi. La fenêtre de choix de fichier d'**Ajouter une image de couverture…** n'est pas pilotée : l'import qu'elle déclenche est contrôlé avec un chemin.
- **Pages enregistrées et réseau.** Deux petits serveurs sur l'ordinateur de test notent chaque connexion et chaque requête reçue. La page inventée demande une feuille de style, un script, une image, un cadre, un fetch, une balise et une connexion ouverte d'avance. Une page que seule l'extension ouvre désigne le second serveur, qui n'a rien reçu dans aucun passage. Il n'a rien reçu non plus quand l'extension a dessiné de telles pages 300 fois de suite, ni 300 fois pendant que Zotero indexait une autre page : chaque fois, l'extension a refusé toutes les requêtes de la page.
- **Ce que Zotero fait de lui-même avec une page enregistrée.** Zotero ouvre une page enregistrée en deux occasions qui lui sont propres : son panneau de droite prévisualise le fichier sélectionné, et il lit le texte d'une page qui vient d'être ajoutée dans un navigateur caché, pour l'indexer. Dans ces contrôles, une requête pour une image que la page désigne a atteint le serveur par ces ouvertures. Extension désactivée, un script qui ajoute et sélectionne des pages enregistrées l'a constaté dans 1 tour sur 40, lors de chacun de ses trois passages. Dans les contrôles complets, où l'extension est active et l'aperçu de Zotero déjà remplacé, elle est arrivée dans 2 passages sur 15 : le journal du serveur montre la requête partir du navigateur caché de l'indexation 12 ms après son démarrage, alors que l'extension ne dessinait rien. Ajouter des pages à la chaîne, isolément, ne l'a pas reproduit (300 pages extension désactivée, 220 extension active) : ce qui le déclenche n'est donc pas compris. Les contrôles remplacent ces deux ouvertures par des substituts, pour que les serveurs comptent ce que l'extension laisse sortir, et `tests/runtime/zotero-alone.js` les rétablit. Ces deux ouvertures relèvent du code de Zotero, et ZotGrid n'y prend aucune part.
- **Open Library.** Dans les contrôles, ses réponses sont fabriquées et la recherche est dirigée vers le serveur de comptage : rien n'est envoyé à openlibrary.org. Le vrai service a été interrogé deux fois à la main, pour un ISBN qu'il connaît et pour un autre qu'il ne connaît pas.
- **Non essayé :** une bibliothèque existante, un clavier, une souris ou un trackpad réels, Windows, Linux, et tout Zotero autre que le 10.0.11. Le paquet accepte Zotero 9, qui n'a pas été essayé avec cette version.

### Version 0.4.2

Le compte GitHub qui publie l'extension a changé de nom : l'adresse où l'extension cherche ses mises à jour suit. Le code de l'extension est celui de la 0.4.1.

### Version 0.4.1

Une version d'entretien : Zotero 11, les défauts trouvés par une relecture de tout le code, et des commentaires dans tout le code. Elle n'ajoute aucune fonction.

**Zotero 11.** Le paquet s'installe désormais dans Zotero 11 : `strict_max_version` vaut `11.*`, là où la 0.4.0 disait `10.0.*` et était refusée. Trois choses ont dû changer.

- **Onglets de bibliothèque.** Zotero 11 peut montrer la bibliothèque dans plusieurs onglets, chacun avec sa liste. Chaque onglet a maintenant sa grille, construite au chargement de l'onglet et retirée quand Zotero met l'onglet en sommeil. Avec la 0.4.0 forcée dans Zotero 11, seul le premier onglet avait une grille.
- **Pages enregistrées.** Le moteur de Zotero 11 ne dit plus par `E10SUtils` quel genre de processus ouvre une page ; l'extension le demande alors à `ChromeUtils`. Sans cela, aucune page enregistrée n'était dessinée.
- **Les interfaces que le moteur a retirées** (`ownerGlobal`) ne sont plus employées, et l'extension répond aux notifications de fenêtre de Zotero 11.

**Défauts corrigés.**

- **Plusieurs grilles à la fois** (deux onglets de bibliothèque dans Zotero 11, deux fenêtres dans Zotero 10). Taille, titres, grille ou liste, page d'aperçu, fichier d'aperçu et lettre du raccourci sont suivis par toutes en même temps, et un choix fait dans une grille n'est plus écrasé par une autre. Open Library est interrogé à un seul rythme pour toutes.
- **Documents sans carte.** La touche Suppr, les touches de chiffres, un glisser-déposer et le menu du document n'atteignent plus un document sélectionné dans la liste de Zotero mais sans carte dans la grille : une ligne enfant ouverte, ou un document masqué faute d'aperçu. Ces documents sont d'abord désélectionnés.
- **Pages enregistrées.** Une page n'épuise plus ses trente secondes pendant qu'elle attend derrière une autre : moins de cartes « Aperçu indisponible » dans une collection de nombreuses pages. Une page qui a échoué n'est pas retentée à chaque défilement. Fermer la fenêtre ou arrêter l'extension pendant qu'une page est dessinée ne laisse ni observateur de requêtes ni page cachée. Une page n'est pas ouverte du tout quand l'un des interrupteurs qui la tiennent à l'écart du réseau ne se relit pas.
- **Cache sur le disque.** Il est retenté une minute après une erreur, au lieu de rester coupé jusqu'au redémarrage de Zotero. Les aperçus préparés d'avance ne s'arrêtent plus quand la liste change entre-temps.
- **Couvertures d'Open Library.** Une couverture qui ne peut pas être enregistrée suspend les recherches dix minutes, au lieu d'être redemandée sans fin. Une couverture dont le fichier a été supprimé est cherchée de nouveau.
- **Arrêt après une erreur.** Chaque étape du nettoyage est tentée pour elle-même : la liste de Zotero revient, et aucun bouton ni menu ne reste.
- **Page de réglages.** Les cases de **Sous chaque carte** suivent ce que choisit le menu de la grille pendant que les réglages sont ouverts.
- **Windows.** Les chemins du cache et des couvertures sont construits avec le séparateur du système, et les textes d'aide nomment Ctrl. Windows lui-même n'a pas été essayé.
- **Petites choses.** L'infobulle du bouton de la grille suit la lettre du raccourci, et les aperçus gagnent en netteté quand la fenêtre passe sur un écran d'une autre densité.

**Connu, et laissé tel quel.**

- Les choix gardés par document (page d'aperçu, fichier d'aperçu) et par collection (grille ou liste) tiennent dans un réglage limité à environ 3 600 caractères : au-delà, les plus anciens sont abandonnés sans rien dire.
- Avec plusieurs grilles, la page de réglages compte et vide le cache par la grille de devant. Les fichiers sont supprimés pour toutes, mais les autres grilles gardent en mémoire les images qu'elles tiennent jusqu'à la prochaine lecture de leur liste.
- Les couvertures téléchargées d'Open Library ne comptent pas dans la limite du cache et ne sont jamais élaguées ; **Vider le cache** les supprime.
- Sur une très grande bibliothèque, chaque changement de la liste est encore recalculé en entier.

**Vérifications.** Tout ce qui suit a été fait dans Zotero 10.0.11 et dans Zotero 11.0 sous macOS, démarrés sans fenêtre sur des profils jetables, avec des fichiers inventés, en français et en anglais.

- Les 239 tests portables passent ; 30 sont nouveaux, et chacun a été vu en échec avant sa correction.
- Les contrôles de `tests/runtime/checks/` passent dans les deux versions et les deux langues : 392 dans Zotero 10 et 408 dans Zotero 11, où un fichier de plus porte sur les onglets de bibliothèque. Ils couvrent désormais deux onglets de bibliothèque, un onglet mis en sommeil puis réveillé, l'extension arrêtée pendant le dessin d'une page enregistrée, et les réglages fermés puis un choix fait ensuite.
- Le contrôle de mise à jour passe : la 0.4.0 est installée, puis la 0.4.1 par-dessus, et les réglages, les choix et les aperçus sont gardés.
- **Un défaut de Zotero 11 lui-même.** Un onglet de bibliothèque montré de nouveau dans l'instant même où il est mis en sommeil fait consigner à Zotero 11 `this.tree is undefined` et laisse l'onglet en chargement sans fin, avec ou sans l'extension. Une personne ne peut pas le faire à la main ; les contrôles attendent un instant entre les deux.
- **Non essayé :** Zotero 9, que le paquet accepte toujours ; Windows et Linux ; un clavier, une souris ou un trackpad réels ; une bibliothèque existante ; plusieurs écrans réels.

## Construction et tests

Le code source complet de l'extension est à la racine du dépôt. La construction se fait avec Python 3 et sa seule bibliothèque standard :

```sh
python3 scripts/build.py
```

Le script écrit dans `dist/` le fichier XPI, reproductible, `updates.json` (le fichier que Zotero lit pour apprendre qu'une nouvelle version existe) et `SHA256SUMS.txt`. Ce dossier généré est ignoré par Git ; les installateurs et les sommes de contrôle sont distribués comme fichiers joints aux releases GitHub. Le paquet ne contient que les fichiers d'exécution et la licence, avec des dates et des permissions ZIP fixes. Depuis `dist/`, lancer `shasum -a 256 -c SHA256SUMS.txt` sous macOS vérifie le paquet.

Les tests, sans dépendance, se lancent avec Node :

```sh
node --test tests/*.test.cjs
```

Les tests couvrent les limites de mise en page pour les grandes bibliothèques, la sélection, le regroupement des pièces jointes, la réouverture de la fenêtre, le regroupement des événements de défilement, l'ancrage du zoom, la réutilisation de 2 000 éléments d'image, les limites et la libération des verrous d'images décodées, la réduction des animations, le glisser natif des documents, le dépôt de fichiers entrants et la délégation à l'import natif, les raccourcis de marqueurs colorés, la gestion de la touche Suppr et la continuité de la sélection, la transmission des raccourcis QuickLook, l'extraction des couvertures d'EPUB, le partage des tâches par pièce jointe, l'invalidation selon le fichier source, la limite de 2 000 fichiers sur disque, la récupération du cache, l'indépendance des lectures de cache pendant un rendu de PDF bloqué, la concurrence des moteurs de rendu et l'isolation des pannes par worker, les lectures par plages et leur annulation, la priorité à la zone visible, le défilement rapide, l'ordonnancement du moteur de rendu caché, les textes français et anglais, la commande de tri, la page d'aperçu et sa clé de cache, les libellés des cartes sans aperçu, la limite du cache, les rangées du mur d'images, ce qui est écrit sous une carte, la saisie d'un titre, la sélection au rectangle, les vues et les fichiers d'aperçu enregistrés et leur taille bornée, la validation des ISBN, la réserve de couvertures en ligne et son rythme, les deux tailles d'aperçu, les aperçus fabriqués d'avance et la recherche en mémoire du fichier d'un document.

La version actuelle comprend 239 tests portables, tous réussis. Ceux ajoutés en 0.4.0 couvrent les rangées du mur (rangées pleines, dernière rangée, bibliothèque de 100 000 documents, rangée à une hauteur donnée), les déplacements aux flèches dans la grille et dans le mur, les cartes touchées par un rectangle, les lignes de légende et les hauteurs de rangée, la saisie d'un titre avec accents et lettres répétées, les choix enregistrés et leur taille bornée, les ISBN valides et invalides, la réserve de couvertures (une requête à la fois, rythme, absences retenues, pause après un échec, rien d'envoyé tant que le réglage est désactivé), les petits et grands aperçus et leurs clés de cache, leur encodage hors du fil principal, les aperçus fabriqués d'avance et leur arrêt à la première touche, l'ordre des fichiers d'un document lu en mémoire, et l'attente d'un enregistrement en cours sans interroger la base de données. Ceux ajoutés en 0.3.0 couvrent le choix de la langue et ses règles de pluriel, la correspondance des textes français et anglais, le menu de tri, le tri par la liste de Zotero sur un profil avec et sans réglages de colonnes enregistrés, les vues à ordre fixe, le menu et la demande du numéro de page, les pages enregistrées et la page dans la clé de cache, les pages au-delà de la fin d'un fichier, la raison enregistrée pour chaque cas d'aperçu absent, le texte d'une carte de note, et les bornes de la limite du cache et son changement à chaud. Ceux ajoutés en 0.2.0 couvrent la mise en page sans légendes, les pas de zoom pour le pincement et pour le défilement avec modificateur, l'ancrage au pointeur à travers les changements de colonnes et au retour, les limites de taille, le bouton des titres et sa préférence enregistrée, les légendes et les infobulles des cartes, la taille d'aperçu de 800 pixels et la clé de cache, et la mise en file pour les grilles denses. Les tests de compatibilité couvrent les contextes à plusieurs collections, la détection de rafraîchissement au repos, les changements de collection pendant une suppression ou un import de fichiers, l'annulation du glisser natif et les droits sur les marqueurs. Les tests de dépôt de fichiers couvrent le ciblage natif des lignes, les modificateurs d'import, les glisser refusés ou internes, les changements de contexte, la gestion des erreurs et le nettoyage des écouteurs. Des vérifications antérieures dans un vrai Zotero ont exercé les événements de glisser des cartes sur le panneau natif des marqueurs, la sélection multiple, le retrait par ⌘-dépôt, la bascule des marqueurs colorés numérotés, l'ancrage de la sélection par plage et la protection des raccourcis en lecture seule.

La version 0.4.0 ajoute des contrôles qui tournent dans un vrai Zotero, dans `tests/runtime/`. Ils demandent que Zotero soit installé (trouvé dans `/Applications` sous macOS, ou désigné avec `--zotero`) et seulement la bibliothèque standard de Python :

```sh
python3 tests/runtime/run.py                   # tous les contrôles, dans la langue du système
python3 tests/runtime/run.py --locale en-US    # en anglais ; --locale fr pour le français
python3 tests/runtime/run.py 03 07             # les contrôles dont le nom de fichier commence ainsi
python3 tests/runtime/run.py --from old.xpi    # mise à jour depuis un paquet antérieur, puis désinstallation
python3 tests/runtime/run.py --bench 5000      # mesures sur une bibliothèque inventée
python3 tests/runtime/run.py --captures docs/images   # les images de ce README
python3 tests/runtime/run.py --script tests/runtime/zotero-alone.js   # ce que Zotero fait de lui-même
```

Chaque passage construit le paquet, démarre Zotero sans fenêtre sur un profil et un dossier de données créés pour l'occasion dans un dossier temporaire, y installe le paquet, évalue les fichiers de `tests/runtime/checks/` par le port de débogage de Zotero, puis ferme Zotero. Aucune bibliothèque existante n'est lue ni modifiée. Les fichiers sont inventés par `fixtures.py`, et le profil est tenu hors du réseau ; deux petits serveurs sur cet ordinateur comptent ce que les pages enregistrées et la recherche de couvertures auraient demandé. La version actuelle passe 381 contrôles répartis en 11 fichiers dans chaque langue, et 24 pour le contrôle de mise à jour. Dans ces contrôles, l'aperçu que Zotero donne du fichier sélectionné et sa lecture du texte d'une page enregistrée sont remplacés par des substituts (voir Version 0.4.0) ; quand un contrôle échoue, le lanceur affiche ce que les deux serveurs ont reçu, avec l'heure de chaque ligne et ce que Zotero et l'extension ouvraient à ce moment.

`tests/file-drop-runtime-result.json` consigne les vérifications du paquet 0.1.10 dans Zotero 10.0.4 : imports dans une collection vide, octets enregistrés identiques et sources préservées, apparition des nouvelles cartes, pièces jointes déposées sur des cartes parentes, déplacement par ⌘, lien par ⌘⌥, et refus des cibles non prises en charge et des bibliothèques en lecture seule. `tests/runtime-file-drop.js` envoie des événements simulés de glisser de fichiers natifs dans un profil jetable protégé ; il n'automatise pas un geste du Finder. L'import de plusieurs fichiers n'a pas été testé en exécution, car le transfert construit par Gecko a refusé un second fichier natif. L'affichage de l'avertissement de lecture seule était neutralisé, tandis que la vérification native des droits restait active.

`tests/preview-performance-runtime-result.json` consigne les vérifications du paquet 0.1.7 par rapport à la 0.1.6, dans un Zotero 10.0.4 sans interface sous macOS. La génération de 96 petits PDF de synthèse distincts a pris **326,5 ms**, contre **5 450,2 ms** auparavant. Après le parcours de 220 pièces jointes, le retour en haut a affiché immédiatement les images décodées en cache, avec **zéro lecture de PNG par l'extension et zéro rendu de PDF**. Les aperçus en cache se sont aussi résolus pendant qu'un nouveau rendu de PDF était volontairement bloqué. Ce sont des mesures de temps sur des données de synthèse, pas une promesse pour des numérisations complexes ou des fichiers très vectoriels ; la vérification a porté sur le DOM réel et le moteur PDF.js, sans revue visuelle sur captures d'écran.

Ces compteurs antérieurs ne mesuraient ni les chargements d'images par le navigateur ni l'éviction des surfaces décodées. La sonde de non-régression de la 0.1.9, `tests/runtime-preview-rich.js`, compte aussi les créations d'éléments d'image, les événements de chargement d'image et les appels explicites de décodage, et applique une pression sur la mémoire après le parcours de 480 PDF contenant images et vecteurs. Elle compare séparément un et trois moteurs de rendu, ainsi que les lectures de la source pour un gros PDF de plusieurs pages. Les jeux d'essai peuvent être régénérés avec `tests/make-preview-runtime-fixtures.py` ; toutes les sondes d'intégration exigent un profil isolé, uniquement de synthèse, et ne doivent pas être lancées sur une bibliothèque personnelle.

`tests/preview-rich-runtime-result.json` consigne le résultat du paquet 0.1.9 : même élément d'image et pixels de canevas identiques après retour en arrière et pression sur la mémoire, sans nouveau chargement d'image, événement de décodage ou rendu de PDF. Les 480 verrous d'image conservés ont tous été libérés à l'arrêt. Le rendu de 96 PDF contenant images et vecteurs a pris **2,004 s avec trois moteurs contre 2,358 s avec un seul** ; la 0.1.8 prenait 2,394 s. Un PDF de 76,98 Mo n'a demandé que **6,33 Mo de lectures de la source**, en 19 ms contre 53 ms auparavant. Ce sont des mesures de synthèse sur une seule machine. L'ensemble de travail de 480 images tient dans le budget de pixels décodés ; le test n'implique pas que 2 000 images de taille maximale restent toutes verrouillées en même temps.

`tests/zotero10-runtime-result.json` consigne les vérifications de la 0.1.6 dans Zotero 10.0.4 : plusieurs collections et bibliothèques sélectionnées, attribution native de marqueurs avec annulation et rétablissement, annulation de la suppression et de la mise à la corbeille, aperçus de PDF et d'EPUB, réutilisation du cache, continuité du zoom, nettoyage du cycle de vie et redémarrage à froid. La copie de test de QuickLook, distincte, était limitée à Zotero 9 ; son intégration n'était donc pas activée dans le profil Zotero 10, et la transmission des raccourcis reste couverte par les tests portables.

Les fichiers `tests/runtime-zotero10-*.js` contiennent des vérifications d'intégration pour le banc de développement jetable et protégé, et pour ses jeux d'essai de synthèse. Ce ne sont pas des tests autonomes, et ils ne doivent pas être lancés sur une bibliothèque personnelle.

`tests/delete-runtime-result.json` consigne les vérifications de la touche Suppr de la 0.1.5 dans un profil Zotero jetable : confirmation native et annulation, sélection multiple, corbeille de la bibliothèque, retrait de la collection ou ⌘Suppr, protection contre la répétition et gestion de la lecture seule.

`tests/runtime-results.json` conserve la vérification des versions précédentes dans un vrai Zotero, avec un profil jetable et des fichiers de synthèse. Les vérifications comprenaient un PNG de première page décodé en **360 × 466**, la sélection native, le filtrage par collection, la recherche et les états vides, le changement de vue, le nettoyage à la désactivation et à la réactivation, la réouverture de la fenêtre principale et un redémarrage à froid de l'application. Ces vérifications en exécution ont inspecté le DOM réel et l'état de l'application ; aucune revue visuelle sur captures d'écran n'a été faite. Une vraie bibliothèque de 100 000 PDF n'a pas été chargée ; les limites pour les grandes bibliothèques ont été vérifiées par les tests portables du modèle.

## Publier une release

1. Fixer la version voulue dans `manifest.json`, mettre à jour le README, puis lancer les tests et la construction ci-dessus. La construction écrit `ZotGrid-<version>.xpi`, `updates.json` et `SHA256SUMS.txt` dans `dist/`.
2. Vérifier l'installateur dans un profil Zotero jetable : `python3 tests/runtime/run.py` en français et en anglais, et `--from` avec le paquet de la release précédente.
3. Commiter et pousser les sources, puis créer un tag Git correspondant à la version du manifeste (par exemple `v0.4.0`) sur ce commit précis.
4. Créer une release GitHub pour ce tag, ajouter les notes de version et joindre le XPI généré, `updates.json` et `SHA256SUMS.txt`. Vérifier les fichiers joints avant de publier. Zotero lit `updates.json` dans la dernière release, à l'adresse que désigne le manifeste : une release sans ce fichier arrêterait les mises à jour.

Le tag conserve les sources de la release ; ses fichiers joints fournissent le paquet installable. Les fichiers générés restent hors des commits.

## Références pour le développement

Ces pages sont en anglais.

- [Développement de plugins Zotero](https://www.zotero.org/support/dev/client_coding/plugin_development)
- [Migration des plugins vers Zotero 10](https://www.zotero.org/support/dev/zotero_10_for_developers)
- [Cycle de vie des plugins Zotero et points d'accroche du lecteur](https://www.zotero.org/support/dev/zotero_7_for_developers)
- [Code source de Zotero](https://github.com/zotero/zotero)
- [Code source du lecteur de Zotero](https://github.com/zotero/reader)
- [Spécification EPUB 3.3](https://www.w3.org/TR/epub-33/)

Licence : **AGPL-3.0-or-later**. Voir [LICENSE](LICENSE). Ce fork est une version modifiée de [gchapron/ZoteroThumbLibrary](https://github.com/gchapron/ZoteroThumbLibrary) ; il est distribué sous la même licence, avec son code source complet dans ce dépôt.
