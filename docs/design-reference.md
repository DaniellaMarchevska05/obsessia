# Catalog redesign reference

The reader rejected the initial reading-room design and selected **AniList / Lezhin: covers, compact navigation, clear shelves**. This is a catalog application, so the accepted direction takes precedence over marketing-page recipes such as full-screen heroes and slogans.

## Observed references

Inspected live on 2026-12-04 in Chromium at 1440px:

- [AniList manga search](https://anilist.co/search/manga): compact top navigation, a concise filter row, poster-led shelves, and titles beneath covers. The page shows actual manga immediately instead of opening with product positioning. Borrow the hierarchy and browsing density, not its ratings, catalog data, branding or exact styling.
- [Lezhin](https://www.lezhinus.com/en): tightly spaced artwork shelves, distinct content groupings, small navigation, and clear links into larger lists. Its promotional overlays and sales mechanisms are not relevant to Obsessia.
- [MangaDex](https://mangadex.org/): title-focused discovery with visible metadata and useful catalog navigation. Useful as a comparison for information density; the selected direction favors AniList/Lezhin's top navigation and shelves.

Reference screenshots are local inspection artifacts in the ignored `.runtime/` directory. No reference-site images, catalog data or branding are bundled into the application.

## Initial audit

- A 240px numbered sidebar, serif slogan and repeated editorial copy consume the first screen before readers reach a title.
- The first cover starts at **y=556.7px** on a 1440px-wide viewport and **y=710.7px** at 390px. Measured from the running app with actual catalog data.
- Warm paper styling and oversized headings suggest a literary landing page rather than manga discovery.
- One undifferentiated grid hides the product's first-class BL and hidden-gem capabilities behind filters.
- Repeated `unknown` labels compete with title metadata while the actual content settings need one clear explanation.
- Decorative numbering, arrows and reading-room phrases add visual weight without improving navigation.

## Approved direction

- **Product:** Manga, manhwa and manhua discovery and personal tracking for readers, with first-class BL discovery.
- **Character:** Direct, cover-dense, reader-focused.
- **World:** Catalog shelves and reading communities; neutral chrome around colorful cover art.
- **Moments:** Actual recent catalog additions and dedicated BL/hidden-gem shelves.
- **Signature:** BL remains a visible browsing category, independent of content permission settings.

Use a compact top bar, one sans-serif family, neutral light surfaces and a restrained red accent. Keep titles readable, card spacing consistent and controls close to their results. Shelf labels must describe the data actually fetched; do not invent popularity, freshness dates, recommendation percentages or social proof. Preserve source attribution and all auth, input, content and session protections.

First-visit correction: new web visitors include unrated titles while known adult content stays off. Missing classification is disclosed without blocking the whole catalog. Saved exclusions remain authoritative; an intentionally restricted empty catalog explains the active filters. The earlier redesign's default-hidden unknown policy is superseded by this correction. Extra shelves use bounded existing catalog endpoints and must cancel/ignore obsolete responses when permissions or sessions change.

## Validation

Verify the redesign at 1440, 1024, 768 and 390px, including anonymous restricted state, permitted real catalog, title modal, library, collections and discovery. Check shelf navigation, loading/error/empty states, keyboard access, horizontal overflow, and session/content-control regressions. Record measured results after the implementation is frozen.

The audit process draws on [Unslop by Damir Sokolovsky](https://heydamir.design/unslop), CC BY 4.0, adapted to the user's catalog-specific reference direction. No skill text or reference-site assets are copied into the product.

## Observed redesign results

On the running app with real MangaUpdates data, first-cover positions are **254px at 1440, 1024 and 768px widths**, and **308px at 390px**. No document-level horizontal overflow was observed at these widths. The desktop home has seven posters per shelf; mobile shelves expose a partial next poster as a scrolling cue.

A fresh anonymous browser displayed one content-choice panel, zero extra shelves and zero covers under the default restrictions. Known missing-cover records remain accessible through View all; the home preview prioritizes records with supplied cover URLs while retaining each group's provider order. The hidden-gem preview omits the recent titles already displayed; full filtered results remain unchanged.

Production build and **48 desktop/mobile Playwright tests passed with no skips**, including the real fixture-API lifecycle, original session/privacy regressions, new shelf requests/navigation/retry/content-boundary checks, cover prioritization and restricted empty-state behavior. Provider fixtures in automated tests remain explicitly synthetic. Independent review and remote CI are recorded in the associated PR.
