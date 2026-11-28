# Lexino

Home practice for children (2–7) with speech delays. Child games + a grown-up area (progress, diagnostic card, weekly plan, guides). Supports the speech therapist; does not replace them. Interface in Kazakh, Russian and English.

## Run

```bash
npm i
npm run dev        # http://localhost:5173
npm run build      # production build in dist/ (installable PWA)
npm test           # unit tests
```

Works on phones and tablets (open the dev URL on the same Wi-Fi, or deploy `dist/` to any static host).

## Add your recordings and pictures

Drop files in `public/audio/<folder>/<name>.<mp3|wav|m4a|ogg>`. Name = card id. Missing audio is simply silent; nothing breaks.

| Folder | Names |
|---|---|
| `words/` | card id: `cat`, `dog`, `cow`, `t-shirt`, ... (see `CARDS` in `src/lib/content.ts`) |
| `sounds/` | animal / vehicle / toy sounds, by card id (`cow`, `car`, `drum`, ...) |
| `phonemes/` | vowels and syllables: `a`, `o`, `ma`, `pa`, ... (see `ECHO_LEVELS`) |
| `phrases/` | two-word phrases and sentences, by id |
| `aac/` | request cards: `want`, `drink`, `help`, ... (see `AAC_CORE`) |
| `prompts/` | `where-is`, `what-is-it`, `want-this`, `praise-1`, `praise-2`, `praise-3`; Do as I say instructions: `room-<id>` (see below); Smart mirror instructions: `mirror-window`, `mirror-fence`, `mirror-tube`, `mirror-pat`, `mirror-bite`, `mirror-brush-low`, `mirror-brush-up` (the text to record is each step's `say` in `src/lib/mirror/exercises.ts`) |

Check what is still missing: `npm run audio:check`.

Your existing files: copy `item_game/audios/*` into `public/audio/words/` (rename `t-shirt.mp3` stays as is), memory-game sounds into `public/audio/sounds/`, and images into `public/images/`. Cards without a photo show an emoji placeholder; set the card's `image` field in `content.ts` to use a file from `public/images/`.

## Languages (Қазақша · Русский · English)

The grown-up dashboard has a **ҚАЗ / РУС / ENG** switch in its top-right corner. It changes the text everywhere – the child's games and the grown-up pages – and is remembered on the device. Before anyone chooses, a Kazakh or Russian browser starts in that language; any other starts in English.

- **Interface text:** `src/i18n/ui.en.ts` (defines every key), `ui.kk.ts`, `ui.ru.ts`. A missing or extra key is a TypeScript error.
- **Content** (card words, game names, guides, the diagnostic card, Smart mirror and Do as I say instructions): `src/i18n/content.kk.ts`, `content.ru.ts`, keyed by the ids in `src/lib/`. English stays in the original tables. `npm test` checks every id has a translation.
- **Recordings per language:** put them in `public/audio/kk/<folder>/` and `public/audio/ru/<folder>/` (same folders and names as above; the plain folders are English). `sounds/` and `phonemes/` are shared by all languages. A Kazakh or Russian screen never plays an English voice – without its recording it is silent, and the grown-up reads the text.

## Smart mirror (articulation gymnastics)

Module 2 of the method («Умное зеркало»): Lexi shows a lip / tongue position, the child copies it in the front camera, and playful pictures appear around the mouth when the position is held. Exercises (mode chips): **Window** (warm-up: open wide / close), **Fence & tube** (smile ↔ lips forward, held 3 → 4 → 5 s), **Dough** (pat a wide tongue with the lips "pya-pya", then bite it gently "ta-ta"), **Brush teeth** (tongue tip left–right behind the bottom, then top teeth, 8 strokes each).

- **How it sees:** [MediaPipe Face Landmarker](https://ai.google.dev/edge/mediapipe/solutions/vision/face_landmarker) runs on the device: 478 face points + 52 expression scores (smile, pucker, jaw open…) – reliable for lips and jaw. Face models do not track the tongue, so tongue exercises also look at the colours inside the open mouth (tongue = redder than the child's own cheek, mouth cavity = dark, teeth = light). It is a helper for practice, not a clinical measurement – the grown-up's rating at the end is what counts.
- **Errorless:** a hold meter drains slowly instead of resetting, hints are gentle ("Lips forward, like a kiss 😗"), there are no "wrong" sounds, and a grown-up can always tap **Skip**.
- **No camera?** (blocked, missing, or the grown-up chooses so) – the same exercise runs with Lexi's demo, a real mirror and the grown-up's taps.
- **Files:** the model is `public/models/face_landmarker.task` (Apache-2.0, from MediaPipe); the WASM engine is served from `node_modules/@mediapipe/tasks-vision` by `vite.config.ts` – in the build it lands in `dist/mediapipe/` (~15 MB, cached after the first use, not precached).
- **Camera needs https** (or `localhost`). Testing on a phone over Wi-Fi with `npm run dev` needs an https dev URL or a deployed build.
- **Tuning:** every threshold is in `TUNING` in `src/lib/mirror/exercises.ts`. In dev builds a 🔧 button shows the live numbers over the mirror; in a deployed build turn it on with `localStorage.setItem('lexino:mirror-debug', '1')`. Tongue thresholds especially should be checked on real children and phones.

## Do as I say (3D room)

The method's Block 3 – understanding prepositions and longer instructions – as a game in a 3D room (`public/models/lexino_objects.glb`: room, table, box, basket, cat, ball, apple). The child hears an instruction and carries a thing with a finger.

- **Levels (mode chips), as in the method:** **In · On · Under** (3А) · **Behind · Over · Many** (3Б: behind / in front of, "hold it over", and number – "the apples") · **Two steps** (3В: "Put the apple in the basket, and the cat on the table").
- **Real 3D dragging:** things land on the surface under the finger – floor, table top, box top, into the basket. Moving a thing onto the box's front puts it *right behind* the box, hidden by it (a faded see-through copy shows it while carried); its top means "on". The basket is a container: moving onto it means "in". Placements are judged in 3D, never by overlap on the screen.
- **A camera per instruction:** low for "under" (the space under the table is open), high for "in", a raised front view for "behind / in front of", a side view for "over" – framed to fit any screen shape. The starting row never blocks the low views.
- **Errorless:** a wrong drop glides back with a soft sound; after 2 tries (or a long pause) the other things step away and the place glows; from 3, the thing shows the move.
- **Geometry, rules and the instruction list** are pure code in `src/lib/room/` (unit-tested, incl. "every goal is reachable from its own camera"); the 3D scene is `src/games/room/RoomScene.ts`. Furniture positions there must match the model's sizes if the model changes.
- **Voice:** record `prompts/room-<id>` for each instruction (ids in `src/lib/room/trials.ts`; `npm run audio:check` lists them). Until then the text is shown and the grown-up reads it.

## Accounts & cloud (optional)

Without setup the app runs in **local mode** (data stays in the browser). To turn on accounts:

1. Create a Supabase project.
2. Run `supabase/schema.sql` in the SQL editor.
3. Create `.env`:
   ```
   VITE_SUPABASE_URL=...
   VITE_SUPABASE_ANON_KEY=...
   ```
4. Parent signs up, adds a child and gets an **invite code**; the logoped signs up as a logoped and links the child with that code. Logoped accounts never log play events.

Events are queued offline and synced idempotently.

### Branded confirmation email

Supabase sends its own plain email until you change it in the dashboard:

1. **Authentication → Emails → Confirm signup**: set the subject to `Confirm your email for Lexino` and paste in `supabase/email-templates/confirm-signup.html`.
2. **Authentication → URL Configuration**: set **Site URL** to the deployed app address (the logo loads from `{{ .SiteURL }}/icon-192.png`, so `localhost` will show a broken image).
3. **Project Settings → Authentication → SMTP Settings**: turn on custom SMTP (e.g. Resend, Brevo, Postmark) with sender name `Lexino` and an address on your own domain such as `hello@yourdomain.com`. Without this, the inbox shows `Supabase Auth <noreply@mail.app.supabase.io>`.

## Privacy

- The microphone is **off by default** and only detects *that* the child made a sound. Nothing is recorded or stored; clarity is never judged.
- The camera (Smart mirror) is **off until a grown-up turns it on** and switches off when an exercise ends. Frames are analysed on the device and immediately dropped – never recorded, stored or uploaded. The face model and engine ship with the app, so no third-party server is contacted.
- A grown-up rates each attempt with one tap (Said it / Tried / Not yet); that feeds progress.
- The grown-up area sits behind a 1.5 s press-and-hold lock.
- Check local personal-data rules (e.g. Kazakhstan) before a public launch.

## Not included yet

Russian/Kazakh, printable card PDFs, real-Supabase testing, audio-driven lip-sync (the mascot uses hand-authored mouth shapes scaled to audio length). Guide and diagnostic wording are a draft for the logoped to review.
