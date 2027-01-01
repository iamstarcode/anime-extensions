# anime-extensions

Extension packages for [anime-gui](https://github.com/iamstarcode/anime-gui), using Extension API v1.

## Packages

| Extension | Version | Sources | Feeds |
| --- | --- | --- | --- |
| `animepahe` | 1.1.0 | AnimePahe (direct MP4) | Latest Releases |
| `anipm` | 0.2.0 | AniPM (HLS stream) | Trending, Top Weekly Anime, Top Weekly Movies, Popular, Newest |

Extension covers are optional; anime-gui falls back to the first letter of the title when a poster is missing or fails to load.

## Repository layout

```text
repo.json
index.json
extension-api.d.ts
animepahe/
  manifest.json
  index.js
  icon.png
anipm/
  manifest.json
  index.js
template/
  manifest.json.tmpl
  index.js.tmpl
tests/
scripts/
  build-index.py
  build.py
  validate.py
  new.py
  test.mjs
  harness.mjs
  check-extension.mjs
```

`index.json` is generated from the package folders and contains SHA-256 checksums for every file. Regenerate it after changing an extension:

```bash
python3 scripts/build-index.py
python3 scripts/build-index.py --check
```

`repo.json` + `index.json` follow anime-gui's repository format (`formatVersion: 1`).

## Developing an extension

Create a scaffolded package and its smoke test:

```bash
python3 scripts/new.py myext --name "My Ext"
```

That creates `myext/manifest.json`, `myext/index.js`, and `tests/myext.test.mjs`. Edit the package, then validate and run the Node tests (the harness mocks `registerExtension` and provides a fake `ctx`):

```bash
python3 scripts/validate.py myext
node scripts/test.mjs myext
```

`validate.py` checks the manifest rules, required source methods for declared capabilities/feeds, and registers the extension in Node. Unit tests can import `loadExtension` and `mockContext` from `scripts/harness.mjs`; use real network/browser checks in anime-gui for end-to-end behavior.

### Test in the app

Point anime-gui at the repo root, using a throwaway extension manager state directory:

```bash
ANIME_GUI_CONFIG_DIR=/tmp/anime-gui-dev \
ANIME_GUI_EXTENSIONS_DIR="$PWD" \
~/go/bin/wails dev -tags webkit2_41
```

After editing JS, use the **Reload** button on the app's Extensions page (or restart). Use the app UI to test search, feeds, episodes, links, and resolution. Avoid using the install/uninstall/update buttons while `ANIME_GUI_EXTENSIONS_DIR` points at this repo; use the app's normal config directory for installed packages.

### Build and package

```bash
python3 scripts/build.py                 # validate all packages + regenerate index.json
python3 scripts/build.py --check         # validation + index up-to-date check (CI)
python3 scripts/build.py --zip myext     # also create dist/myext-<version>.zip
```

`--zip` writes a single-package archive that can be selected with anime-gui's **Install zip** action.

## Installing

From anime-gui: open **Settings → Sources & Search**, add the repository, and choose extensions to install:

```text
iamstarcode/anime-extensions
```

This repository is public, so the in-app repository installer can fetch `repo.json`, `index.json`, and package files directly. You can also install a local package folder directly (for example `animepahe/`) or copy package folders into `~/.config/anime-gui/extensions/`. Downloading the repository as a zip or folder gives the whole collection; install one package subfolder at a time with **Install folder**.
