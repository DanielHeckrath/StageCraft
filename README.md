# StageCraft — Offline Theater Rehearsal Planner

**StageCraft** is a 100% offline-capable web application for theater directors, stage managers, and actors to plan rehearsals, design animated stage blocking, track lighting/voice cues, and take rehearsal notes.

## Running Offline

### Option 1: Open Directly in Any Browser
Double-click `index.html` (or open via `file://`). Everything runs locally with zero external dependencies, saving automatically to your browser's IndexedDB. Use **Folder & Files → Export Project Folder (.zip)** and **Import Project (.zip)** (or **Import Folder from Disk…**) to move your production between devices.

### Option 2: Local Web Server (Enables PWA + Live Folder Auto-Sync)
Run a local server from this directory:

```bash
python3 -m http.server 8080
```

Then open `http://localhost:8080` in Chrome or Edge to:
- Install StageCraft as an offline desktop/tablet web app (via the Service Worker).
- Use **Folder & Files → Link Local Folder (Auto-Sync)…** to save and read your production directly as portable files inside a folder on disk:
  - `project.json` — Production title & stage dimensions/grid configuration
  - `cast.json` — Actors, character colors, and availability dates
  - `schedule.json` — Planned rehearsal sessions, stage targets, and scene progress
  - `scenes/<sceneId>.json` — Individual scene blocking, beats, props, and cues
  - `notes/index.json` & `notes/<noteId>.md` — Rehearsal notes in Markdown

### Option 3: Syncing via Google Drive (Shared or Personal Folders)
Use **Folder & Files → Connect Google Drive Folder…** to select a Google Drive folder (from **My Drive**, **Shared with me**, or by pasting a shared folder link):
- Requires a Google OAuth 2.0 Web Client ID (enter it once in the Google Drive dialog; StageCraft automatically displays your current origin to add to *Authorized JavaScript origins* in Google Cloud Console).
- **Read-Only Access Detection**: If you only have view/read-only access to the selected Google Drive folder or its files, StageCraft automatically switches into **Read-Only Mode** across Blocking, Script, Rehearsals, and Notepad with all editing controls disabled.
- Google's sign-in script is loaded lazily only when you click **Sign In with Google**, so offline startup remains completely self-contained.

### Option 4: Hosting on GitHub Pages
StageCraft uses relative asset paths (`./`), a `.nojekyll` marker, and a subpath-scoped PWA manifest and Service Worker so it works automatically at `https://<username>.github.io/<repo>/`.

1. Push this repository to GitHub (on the `main` branch).
2. In your GitHub repository, go to **Settings → Pages**.
3. Under **Build and deployment → Source**, choose **GitHub Actions** (recommended — uses `.github/workflows/deploy-pages.yml` automatically on every push to `main`).
   - Alternatively, you can choose **Deploy from a branch** (`main` / `/ (root)`), which is also supported via `.nojekyll`.
4. Once deployed, open `https://<username>.github.io/<repo>/` on desktop or mobile (it caches offline automatically via the Service Worker).

## Key Features
- **Blocking Planner**: Editable stage dimensions (`m` / `ft`), 9 stage zones (`UL`, `UC`, `UR`, `CL`, `C`, `CR`, `DL`, `DC`, `DR`), uniquely colored characters with independent **walking direction** arrows and **looking direction** sight cones, editable fixed props (6 shapes + resize/rotate handles), 24 mobile prop icons, beat-level **Voice Cues** & **Light Cues**, and smooth animated transitions between beats.
- **Read-Only Single-Scene Mode**: Lock the Blocking view to a single scene (`?mode=readonly&scene=<id>` or via the **Read-Only Scene** button) to inspect cues and play beat animations safely during rehearsal without accidental edits.
- **Rehearsal Planner**: Manage cast & character assignments, import Nuudle availability polls, track per-stage scene targets & rehearsal progress (Table Read, Staged Reading / Blocking, Scene Polishing / Run-through, Dress Rehearsal), inspect per-scene readiness, auto-suggest rehearsal schedules, and print rehearsal schedules.
- **Rehearsal Notepad**: Full-tab searchable Markdown/checklist notepad plus a Quick Notes slide-over drawer accessible while blocking.
