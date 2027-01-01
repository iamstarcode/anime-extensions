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
scripts/build-index.py
```

`index.json` is generated from the package folders and contains SHA-256 checksums for every file. Regenerate it after changing an extension:

```bash
python3 scripts/build-index.py
python3 scripts/build-index.py --check
```

`repo.json` + `index.json` follow anime-gui's repository format (`formatVersion: 1`).

## Installing

From anime-gui: open **Settings → Sources & Search** and add the repository URL:

```text
iamstarcode/anime-extensions
```

This repository is currently private, so the in-app unauthenticated installer cannot fetch it. For local development, install a package folder directly (for example `animepahe/`) or copy package folders into `~/.config/anime-gui/extensions/`.
