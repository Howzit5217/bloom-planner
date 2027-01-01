# Bloom Planner

A warm little planner for Pikmin Bloom that answers one question every day:
**am I on pace to hit my goal level by my goal date?**

Log each evening (the day's steps and flowers, or what the game shows still to go, plus the
level's quest and whether you leveled up) and Bloom Planner works out the rest: how far ahead
or behind you are, how many steps and flowers today needs, how long that takes on foot or by
bike, and when each level should land, with your local weather built in. Missed a day? Fill it
in later. Reached the goal? It asks for the next one, and at the top level the goal is your own
steps and flowers by a date.

Behind it all, a field of grass and flowers under a sky that follows the real sunrise, sunset and
weather where you play (worked out on the phone, with current weather from Open-Meteo); without a
location, a clear day from 6:30 to 18:30.

It speaks the same ten languages as Pikmin Bloom, plans for walking only if you don't bike, and
grades every goal with a flower: white for an easy plan, then yellow, red, and blue for the hardest.

> Unofficial fan-made planner. Not affiliated with or endorsed by Scopely or Nintendo.

## Download

**Download page: https://howzitstudio.com/apps/bloom-planner/**

### Android

1. Open the [latest release](https://github.com/Howzit5217/bloom-planner/releases/latest) on your phone.
2. Download `BloomPlanner-vX.Y.Z.apk` and open it.
3. If Android asks, allow your browser to install apps ("Install unknown apps"), then tap **Install**.

**Updates:** the app checks this repository every few hours (Settings → Updates). When a new version
is published it shows a "Version X is ready" card on Home: tap **Update now**, the app downloads it and
opens Android's installer, and **Install** finishes it (the first time, Android asks to allow Bloom
Planner to install apps). Android never lets an app from outside the Play Store update without that
one tap.
Your log is kept. Corrected level data (`src/data/bloom-levels.json`) is picked up automatically,
without reinstalling.

### Web app (iPhone and computers)

The same app runs on the web, with nothing to download. It runs only from the home screen (or as
an installed app on a computer); in a browser tab it shows how to add it:

1. Open **https://howzitstudio.com/bloom-planner/app/** in **Chrome** on Android or **Safari** on
   iPhone. A link opened inside another app (a message, an email) shows that app's built-in browser,
   which has no Add to Home Screen: open the address in Chrome or Safari instead.
2. iPhone: tap **Share**, then **Add to Home Screen**. Computer: **Install** (Chrome, Edge) or
   **Add to Dock** (Safari).
3. Open it from the new icon: full screen, its own icon, no browser bars.

Only from the icon, so the log lives in one place (Safari keeps a home-screen app's data apart from
the browser's). Everything works except evening reminders, which only the Android app can send.
`npx expo start` (development) skips the home-screen check.

**Moved from howzit5217.github.io:** the web app used to live at
https://howzit5217.github.io/bloom-planner/app/. Open the old icon and tap **Move Your Log** on Home: it
copies the log and opens the new address. On iPhone, add the new address to the Home Screen, open it
from its icon and tap **Bring Your Log** on its first page to paste the log in. The old address shows the
same build and stays up, so an old icon keeps working until its log has moved.

## How the math works

The planner follows the game's actual leveling rules:

- **Flowers never carry over.** Each level needs its full flower quota planted *while at that level*.
- **Steps carry over only up to level 100.** Levels 3 to 100 ask you to "Walk a total of X steps",
  a lifetime total, so extra steps count toward the next level. From **level 101** the task is
  "Walk X steps" at that level, and extra steps are lost when you level up. Players on the
  official Pikmin Bloom support forum confirmed this (January 2026), and it matches the game.
- Because surplus resets, the simple average ("remaining ÷ days") isn't enough when steps and flowers
  finish at different times, for example when winter slows your planting. The plan finds the smallest
  pace that still gets you there on time, and tells you how much extra that costs.
- **Rideable days** come from 10 years of [Open-Meteo](https://open-meteo.com) weather history for
  your town: a day counts if there's little rain or snow, it's not too cold or hot, it's not too windy,
  and there's enough daylight. Pick *Fair weather*, *Normal* or *All weather* in Settings, or set
  each month by hand.
- **Heat and the forecast.** Set the feels-like temperature (humidity and wind included) that's too hot
  to walk far, and to ride. The next 16 days come from the Open-Meteo forecast: a day of
  bad weather counts for less (some walking still happens; more with indoor walking), and one with next
  to no good hours gets no riding flowers. Further out, each month's share of
  such days comes from the weather history. The good days carry the rest of the plan.
- **Each forecast day goes by its hours.** An hour counts by its own rain, snow or storm (how hard and how
  likely), wind and feels-like temperature, and a day is as good as its best six hours of daylight (eight
  with *Fair weather*, four with *All weather*). So a shower, a hot afternoon or a gusty morning takes only
  its share, a day that's bad all through still counts out, and a day of severe weather asks for no
  flowers at all. (The weather history has only daily totals, so the months keep their daily rules.)
- **The same weather as Skydial.** The app makes Skydial's own Open-Meteo request (plus a few fields and
  days), every half hour, and shows its icon, high and chance of rain as they come.
- **Ahead/behind** compares where you are with where the original plan put you, in days of the plan's
  own schedule.

The engine is pure TypeScript in [`src/engine`](src/engine) with unit tests in
[`src/engine/__tests__`](src/engine/__tests__).

## Level data

[`src/data/bloom-levels.json`](src/data/bloom-levels.json) covers every level from 1 to 130. Each entry
is what you do **at level N-1** to **reach level N**.

| Levels | Source |
|---|---|
| 1-100 | [Pikmin wiki](https://www.pikminwiki.com/Level), checked row by row (steps, lifetime totals, flowers, tasks) |
| 101-109 | Pikmin wiki |
| 111 | Checked in the game: at Lv 110 the profile reads *Walk 479,200 steps / Plant 294,900 flowers* |
| 113-123 | Pikmin wiki, moved down one row (see below) |
| 110, 112, 124-130 | Estimates from the growth pattern |

The wiki's rows from 110 on were added by players recording what their profile showed **at** that
level, which is the requirement for the **next** level. The wiki's own column note says the opposite
("the requirements to go from the previous level to this one"). This file shifts those rows to the
level they unlock. A single growth model, `floor100(base × 1.0009875^(L−101))`, reproduces every
observed 101+ value (all 21 flower values exactly, all step values within 100). That model fills the
levels nobody has published yet.

If your game shows something different, tap the level in the **Levels** tab and enter what the game
says. Corrections are stored on your phone and never change the bundled file. To fix the shared data
for everyone, edit `bloom-levels.json`, raise its `"version"`, and open a pull request. Installed apps
download it automatically.

## Privacy

- Your log stays on your device (SQLite in the Android app, the browser's own storage on the web).
  There's no account, server or analytics.
- What you type in the place search, and the name and coordinates of the place you pick, go to
  Open-Meteo, to find the place and its weather. With "use current location", your phone's own maps
  service turns the coordinates into a place name.
- Screenshots are read on your device and never sent. The web app gets its text reader (Tesseract) from
  jsDelivr the first time you read one, and jsDelivr sees your internet address as any website does.
- With Delete Screenshots After Logging on (Android 12 on, off until you turn it on), the screenshot a day is
  logged from is deleted. It uses Android's media management permission, which you allow in Android's own
  settings, and only ever deletes the screenshot that was just read.
- The update check downloads two public files from this GitHub repository. Nothing about you is sent.

## Development

Requires Node 20+.

```bash
npm install
npx expo start          # open in Expo Go (Android or iPhone)
npm test                # unit tests (engine, translations, layouts)
npm run typecheck
npm run lint
npm run build:web       # the web version, into dist/ (served under /bloom-planner/app)
```

Built with Expo SDK 58, React Native, TypeScript, expo-router, Reanimated 4, Skia (all charts and
animations), expo-sqlite, zustand and date-fns. The web version runs on react-native-web, with Skia's
CanvasKit; every push to `main` publishes it to GitHub Pages ([pages workflow](.github/workflows/pages.yml)).
The old download page there ([`docs/`](docs)) sends people on to howzitstudio.com.

Translations live in [`src/i18n`](src/i18n): the English text is the key, and a test checks every
language has every string with the same placeholders.

### Publishing a new version

Versions are `MAJOR.MINOR.PATCH`. Test builds add a beta number: `1.1.0:b3` is the third beta built on
1.1.0 (it ranks above 1.1.0, so the next release raises the version). Beta builds take GitHub
**pre-releases**; everyone else, and the download page, only ever see full releases.

```powershell
# A release: bumps app.json and package.json, builds on GitHub Actions, signs, publishes.
powershell -ExecutionPolicy Bypass -File tools\release.ps1 -Version 1.2.0 -NotesFile notes.txt

# A beta for your own devices, as a pre-release (-Install puts it on every device adb lists).
powershell -ExecutionPolicy Bypass -File tools\beta.ps1 [-Install]
```

The [Release workflow](.github/workflows/release.yml) builds the APK (`variant` input: `release` or
`beta`). With the repository secrets `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`,
`ANDROID_KEY_ALIAS` and `ANDROID_KEY_PASSWORD` it signs and publishes the release itself; without
them it leaves an unsigned APK, which the script signs locally with the release key. Every update
must be signed with the same key, or Android refuses to install it over the old version.

## Credits

- Level requirements: the Pikmin wiki community ([Pikipedia, "Level"](https://www.pikminwiki.com/Level)).
- Weather history and geocoding: [Open-Meteo](https://open-meteo.com) (CC BY 4.0).
- Fonts: Baloo 2 and Nunito (SIL Open Font License).

Pikmin Bloom is a trademark of its respective owners. This project uses no game assets.
