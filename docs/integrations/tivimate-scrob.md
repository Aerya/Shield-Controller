# TiviMate → Scrob

Cette intégration expérimentale suit les films et épisodes **VOD** de TiviMate depuis Shield-Controller. Elle fonctionne avec les sources configurées dans TiviMate, sans contacter le fournisseur IPTV et sans ouvrir de deuxième flux. Elle ne modifie pas les données TiviMate et ne synchronise pas Scrob vers TiviMate.

## Configuration

Sur la fiche de l’appareil connecté, cliquer sur **TiviMate / Scrob**. Le panneau reste aussi accessible depuis **Réglages → Maintenance TV → TiviMate → Scrob** :

1. Installer l’observateur, puis activer l’observation. Android 8 ou plus récent et utilisateur Android principal (0) requis. L’appareil doit déjà être connecté en ADB.
2. Saisir l’URL de la page d’accueil Scrob (sans `/api/proxy`) et la clé API du compte destinataire. Préférer HTTPS. Une URL HTTP transmet la clé en clair sur le réseau choisi.
3. Choisir l’intervalle de progression, de 1 à 30 minutes (30 par défaut), puis enregistrer et activer la synchronisation.
4. Ouvrir naturellement la rubrique Films ou Séries et lancer un contenu. L’activation pendant une vidéo ne suffit pas à identifier rétroactivement sa rubrique.
5. Actualiser le statut : dernière transmission, titre et dernière position observée. Le champ de clé reste vide ; il conserve la clé existante à l’enregistrement.

Chaque appareil a sa propre configuration Scrob. Les routes de configuration sont réservées aux administrateurs opérateurs selon les mêmes règles que la maintenance. Aucun compte, hôte privé, fournisseur ou titre particulier n’est intégré au code. Les libellés de navigation français et anglais sont reconnus ; les interfaces différentes restent indéterminées.

## Ce qui est envoyé

Le compagnon ne stocke aucune capture d'écran, aucune vidéo et aucune base d'images. Il reçoit les événements d’accessibilité de TiviMate et écrit un journal local borné (environ deux fois 4 Mio). Il n’a aucune permission réseau et n’injecte aucune touche. Son export est réservé à l’utilisateur ADB shell/root ; il n’est pas débogable. Les sous-titres, champs éditables et écrans sensibles sont exclus.

Le compagnon 0.2.0 observe toute l'utilisation de TiviMate au premier plan, en direct comme en VOD : événements d'interface et relevés textuels chaque seconde. Les changements rapides sont regroupés sans abandonner le dernier changement. Les relevés inchangés ne produisent qu'un signal de vie toutes les 30 secondes. Hors de TiviMate, seule la fenêtre active est vérifiée toutes les cinq secondes ; aucun texte des autres applications n'est parcouru.

Le serveur relève les événements toutes les cinq secondes au premier plan et espace ces lectures à 15 secondes après un passage en arrière-plan. La lecture incrémentale évite de reparcourir tout le journal à chaque relève. Une mise à jour du serveur ne met pas automatiquement à jour l'APK : utiliser le bouton d'installation, qui conserve les données si la signature correspond. Il exige une navigation VOD, une sélection et un titre concordant dans le lecteur avec une position/durée et des métriques vidéo. Les titres simplement parcourus, la TV en direct, les recherches hors contexte et les identités ambiguës sont exclus. Un numéro SxxExx ne suffit jamais à établir une lecture VOD. La rubrique peut aussi être rétablie depuis le menu TV/Films/Séries si une seule rubrique est explicitement sélectionnée. Un focus seul ne prouve pas la rubrique. Une sélection par télécommande n'est utilisée qu'avec ce contexte et un titre concordant dans le lecteur. Une erreur de lecture ponctuelle conserve le contexte, mais impose une nouvelle observation au premier plan avant tout envoi.

Scrob est interrogé pour identifier le média. Seule une correspondance exacte et unique du titre normalisé est acceptée. Une série nécessite aussi ses identifiants externes et l’épisode exact. Les variantes de titre non reconnues et les homonymes ne sont pas envoyés automatiquement. La source IPTV exacte n’est pas déduite d’une IP ; elle n’est pas nécessaire à l’identification canonique du média.

Le webhook `/api/proxy/webhooks/kodi` reçoit `source: tivimate`, un identifiant unique de session et les positions réellement observées. Démarrage et première position sont envoyés immédiatement. Les nouvelles positions sont ensuite limitées par l’intervalle choisi. Une pause/reprise constatée dans le lecteur est envoyée immédiatement. Un nouveau contenu confirmé, le retour identifié à une fiche VOD sans audio ou le passage explicite à la TV ferme la session précédente.

Scrob peut répercuter ces événements à ses autres intégrations activées. Il applique sa règle de visionnage terminé (actuellement 90 % sur ce webhook). Le connecteur ne fabrique pas d’événement « terminé » et ne transforme pas le temps écoulé en progression.

## Limites importantes

- Lorsque TiviMate masque ses commandes, la position peut ne plus être accessible. L'intervalle d'envoi de 30 minutes ne crée alors aucune nouvelle progression ; il ne désactive pas l'observation entre deux envois. L’activité audio globale ne prouve ni le titre ni la position.
- Une avance rapide augmente la position ; elle ne prouve pas que toutes les minutes ont été regardées.
- L’absence de fin observée ne permet pas de marquer automatiquement le contenu vu. Un épisode suivant peut être reconnu sans nouveau clic si le lecteur expose explicitement le prochain numéro de la même série VOD déjà confirmée. Les enchaînements sans ces indices restent non identifiés.
- Une perte de connexion, un écran superposé ou un changement d’application n’est pas interprété comme une fin de lecture. Scrob peut faire expirer sa session courante indépendamment.
- Les événements de plus de deux minutes servent uniquement à reconstituer le contexte, sans être rejoués comme des lectures actuelles. L’import d’un historique sauvegardé est un projet distinct.
- Après une réponse d’écriture incertaine (panne réseau, arrêt brutal), l’envoi est suspendu pour éviter un doublon. Vérifier Scrob avant de réinitialiser manuellement `pending` et la session dans le fichier d’état, serveur arrêté. Aucun nouvel essai automatique d’une écriture potentiellement déjà reçue.
- Cette première version a été essayée avec TiviMate 5.1.0 sur Android TV 11. Les tests simulés couvrent TV/films/épisodes, mais ne garantissent pas toutes les interfaces et tous les firmwares.

## Stockage et arrêt

Configuration, clé API et état résident dans `DATA_ROOT/tivimate`, avec permissions privées côté POSIX. Ne pas publier ces fichiers ni les journaux Android. Les secrets ne sont jamais renvoyés par l’API de configuration. Le service intégré reprend les configurations activées au démarrage du serveur.

Désactiver séparément la synchronisation et l’observation depuis le panneau. Cela préserve les autres services d’accessibilité. La désinstallation du compagnon efface son journal Android ; conserver une copie privée avant une analyse.

## Compilation et pilote

`bash scripts/build-tivimate-companion.sh` utilise un JDK et le SDK Android. Définir `ANDROID_HOME` et `TIVIMATE_SIGNING_DIR` (hors dépôt). Les versions par défaut sont plateforme 37.0 / build-tools 36.0.0, modifiables par `ANDROID_PLATFORM` et `ANDROID_BUILD_TOOLS`. Conserver la clé de signature pour les futures mises à jour. Après reconstruction, actualiser `APK_SHA256` dans `Bridge.ts`.

Le build produit aussi `dist/tivimate-worker.js` pour tester le même moteur dans une installation existante : `DATA_ROOT` et `TIVIMATE_ADB_PATH` sont nécessaires. Ce pilote est exclusif au service intégré : ne jamais les exécuter simultanément sur le même état. Il ne configure pas son propre démarrage automatique. Arrêter le pilote avant de déployer le serveur contenant cette fonctionnalité.

### Retour dans TiviMate

Un passage en arrière-plan conserve le contexte VOD déjà observé, sans envoyer de progression. Au retour, le suivi reprend sur une nouvelle observation du lecteur correspondant au titre sélectionné ou à l’épisode suivant confirmé. Une sélection d’épisode dans la rubrique déjà connue reste utilisable sans recliquer sur Séries. La TV explicite, les titres discordants et un contexte âgé de plus de six heures restent exclus. Une réinitialisation de l’observateur ou une lacune du journal exige une nouvelle identification VOD.

Le panneau distingue désormais l’arrière-plan, le contexte VOD manquant et l’attente d’une nouvelle position visible. L’ancienne position affichée conserve sa date ; elle ne représente pas une progression actuelle calculée.

Le panneau propose un lien vers [Scrob Arvio](https://github.com/Aerya/scrob-arvio). Affichez ponctuellement la barre de progression dans TiviMate pour rendre la position lisible par le service d’accessibilité. L’intervalle de suivi ne déclenche pas cet affichage et ne reconstitue pas les positions masquées.
