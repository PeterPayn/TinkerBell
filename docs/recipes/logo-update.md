# Recipe: update the TinkerBell logo

Goal: The owner brings a new badge picture (usually from ChatGPT). Every logo file in the repo comes from it with one script. Do not edit icon files by hand.

## What the logo is

- One badge: black fairy on a cream disc inside a gold ring. Dark and Light use the same artwork (owner rule, 2026-11-23). The soft gold glow around the big logo is CSS (`.w-logo` in `ui/themes/*.css`), not part of the picture.
- The source only has to bring the fairy. `tools/logo/build.py` fits the ring in the source as a circle, keeps the fairy at the same place and size relative to that ring, and redraws disc and ring as an exact, centered circle. So a slightly oval or off-center ring in the source is fine.
- The current source is `tools/logo/source.png`.

## What a good source looks like

- Square PNG, about 1024 px or more, see-through corners.
- A gold ring (warm yellow), a cream disc, a black fairy with no other colours inside the disc. Sparkles are fine.
- The fairy stays clear of the ring.
- A prompt that works: "Flat logo badge: a black fairy silhouette with a wand and small sparkles on a cream disc (#F9EEDA), inside a thin gold ring (#FCBF2A). Square PNG, transparent background outside the circle, no shadow, no text."

## Steps

1. Save the new picture as `tools/logo/source.png` (replace the old one).
2. Run `python3 -I tools/logo/build.py`. It prints the ring it found and writes all files below.
3. Look at `/tmp/tb-logo-sheet.png` (the badge at 24, 38, 64, 84 and 192 px on dark and light). Check that the fairy is whole, the ring is even, and nothing of the old ring shows. If the fairy came out grey or patchy, the source has a non-cream disc or a coloured fairy: ask the owner for a cleaner picture.
4. `npm run build --prefix ui`, then retake the onboarding shots (`docs/recipes/marketing.md`, step 4); they show the logo. Look at them.
5. Commit the source, the script's outputs and the new shots on the session branch.

## Files the script writes

| File | What |
| --- | --- |
| `ui/src/assets/tinkerbell-large.png` | 512 px, badge at 96 %, see-through. Welcome, About, Unlock. |
| `ui/src/assets/tinkerbell.png` | 96 px, badge at 96 %. Title bar and window buttons (shown at 24 to 38 px). |
| `crates/tinkerbell-app/icons/icon.png`, `icon.ico` | Exe icon (ico: 16 to 256 px). The tray uses the same icon. |
| `phone/icon-512.png`, `icon-192.png`, `icon.svg` | Phone home-screen and browser icons: badge at 77 % on the dark background `#17181A`. |
| `phone/logo.png` | 256 px, badge at 96 %, see-through. Phone header, menu, tour and About. |
| `android-app/.../mipmap-*/ic_launcher*.png` | Android launcher: square and round at 77 % on dark; adaptive foreground at 58 %, see-through (its background is the colour resource `ic_launcher_background`). |
| `android-app/.../drawable*/splash.png` | Android splash: dark, badge at 23 % of the shorter side. |
| `android-app/ios/.../AppIcon-512@2x.png`, `Splash.imageset/*.png` | iOS: 1024 px icon at 77 % on dark, no alpha (iOS rounds it); splash as on Android. |

## Not covered by the script

- The Spark icon (`ui/src/assets/spark.png`, `crates/tinkerbell-app/icons/spark.*`) and the PeterPain studio logo are separate pictures.
- The Play Store listing icon is uploaded by the owner in the Play Console: `phone/icon-512.png` is the right file.
- A new Android icon reaches phones only with the next app build.
