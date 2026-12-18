# <img src="assets/branding/shield-controller-logo.png" width="42" alt=""> Shield Controller

[English](README.en.md) · [Guide complet](docs/guide.fr.md) · [Historique](CHANGELOG.fr.md)

Pilotez votre NVIDIA Shield ou votre Android TV depuis un navigateur. Collez une URL avec le clavier du PC, installez un APK par glisser-déposer ou changez l’application qui s’ouvre avec le bouton Home.

[![Télécommande et aperçu de la Shield](assets/screenshots/remote-control-fr.webp)](docs/guide.fr.md)

## Démarrer avec Docker

Sur un serveur Linux **amd64** du même réseau que la TV, téléchargez [compose.yaml](https://raw.githubusercontent.com/Aerya/Shield-Controller/main/compose.yaml) et lancez cette commande dans son dossier. Vous pouvez aussi coller le fichier dans Dockge.

```sh
docker compose up -d
```

Ouvrez `http://IP_DU_SERVEUR:8123`. **Le fichier fourni donne les droits administrateur à toute personne qui accède à cette page.** Gardez le service sur votre réseau local et configurez les comptes dans **Paramètres → Utilisateurs**.

## Connecter la Shield

1. Sur la TV, ouvrez **Paramètres → Préférences de l’appareil → À propos**. Appuyez 7 fois sur **Build** pour activer les options développeur.
2. Dans ces options, activez le **débogage réseau**. Notez l’adresse IP de la Shield.
3. Dans le navigateur, cliquez sur **Ajouter manuellement**, saisissez `IP_SHIELD:5555` et autorisez la connexion sur la TV.

Cliquez sur **Voir / Piloter** pour essayer la télécommande. En HTTP, l’aperçu se rafraîchit par images successives.

## Depuis la fiche de la TV

- **Applications / APK** et **Fichiers** pour gérer vos applis et transférer des fichiers.
- **Réglages** et **Optimisation** pour [changer de lanceur, personnaliser les touches et restaurer vos réglages](docs/guide.fr.md#réglages).
- **TiviMate / Scrob** pour [suivre les films et séries en VOD](docs/integrations/tivimate-scrob.md). Ce suivi expérimental dépend des positions visibles dans le lecteur. La TV en direct est exclue.

[Captures et fonctions avancées](docs/guide.fr.md) · [Confidentialité](PRIVACY.md) · [Crédits](docs/guide.fr.md#crédits-et-licence) · [GPL-3.0-only](LICENSE)
