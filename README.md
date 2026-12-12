# alessiogallucci.github.io

Personal site of Alessio Gallucci, live at **https://alessiogallucci.github.io**.

| Page | What it is |
|---|---|
| [Home / About](https://alessiogallucci.github.io/) | who I am and what I'm building |
| [Sky Chess Battles dashboard](https://alessiogallucci.github.io/sky-chess-battles/) | Elo table, algorithm tutorials, research notes, top videos |
| [Projects](https://alessiogallucci.github.io/projects/) | side projects |
| [Education](https://alessiogallucci.github.io/education/) | studies |

## Layout

```
_config.yml        site settings (title, author, social links)
_data/             navigation.yml (top menu), ui-text.yml (theme strings)
_pages/            about, projects, education, 404, sitemap, terms
_layouts/ _includes/ _sass/ assets/   theme code (academicpages / Minimal Mistakes)
images/            avatar, favicons
sky-chess-battles/ GENERATED static dashboard, do not edit by hand
```

The site is built by GitHub Pages from the `master` branch (Jekyll). The theme is [academicpages](https://github.com/academicpages/academicpages.github.io), itself based on [Minimal Mistakes](https://mmistakes.github.io/minimal-mistakes/) (MIT, see `LICENSE`).

## The dashboard (`sky-chess-battles/`)

This folder is generated from the [sky-chess-battles](https://github.com/AlessioGallucci/sky-chess-battles) repo. Do not edit it here: change the generator there and rebuild.

```bash
# in the sky-chess-battles repo
uv run --group dev python scripts/build_site.py \
  --out ../alessiogallucci.github.io/sky-chess-battles --media out/media
```

Then commit and push to `master` here. Pull first: several agents push to this repo, and generated HTML conflicts are resolved by resetting to `origin/master` and rebuilding.

## Run locally

```bash
bundle install
bundle exec jekyll serve   # http://localhost:4000
```

## Editing content

- Text: edit the files in `_pages/` (front matter sets URL and title).
- Menu: edit `_data/navigation.yml`.
- Author box, social links, avatar: `author:` section of `_config.yml`.
- Rebuilding the theme JS (rarely): `npm install && npm run build:js`.
