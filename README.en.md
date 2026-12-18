# <img src="assets/branding/shield-controller-logo.png" width="42" alt=""> Shield Controller

[Français](README.md) · [User guide](docs/guide.en.md) · [Changelog](CHANGELOG.md)

Control your NVIDIA Shield or Android TV from a browser. Paste a URL from your computer, drag and drop an APK to install it, or choose which app opens when you press Home.

[![Shield screen preview and remote control](assets/screenshots/remote-control-en.webp)](docs/guide.en.md)

## Start with Docker

On a Linux **amd64** server on the same network as your TV, download [compose.yaml](https://raw.githubusercontent.com/Aerya/Shield-Controller/main/compose.yaml) and run this command in the same folder. You can also paste the file into Dockge.

```sh
docker compose up -d
```

Open `http://SERVER_IP:8123`. **The supplied configuration grants administrator access to anyone who can reach the page.** Keep it on your local network and set up accounts under **Settings → Users**.

## Connect your Shield

1. On the TV, open **Settings → Device Preferences → About**. Press **Build** 7 times to enable developer options.
2. In developer options, enable **Network debugging** and note the Shield’s IP address.
3. In your browser, select **manually add**, enter `SHIELD_IP:5555` and approve the connection on the TV.

Open **View / Control** to try the remote. Over HTTP, the preview displays periodically refreshed images.

## On the device card

- **Applications / APK** and **Files** let you manage apps and transfer files.
- **Settings and tweaks** and **Optimization** let you [change the launcher, map remote buttons and restore settings](docs/guide.en.md#settings-and-tweaks).
- **TiviMate / Scrob** lets you [track on-demand movies and episodes](docs/integrations/tivimate-scrob.md) (guide in French). This experimental feature relies on visible playback positions and excludes live TV.

[Screenshots and advanced features](docs/guide.en.md) · [Privacy](PRIVACY.md) · [Credits](docs/guide.en.md#credits--license) · [GPL-3.0-only](LICENSE)
