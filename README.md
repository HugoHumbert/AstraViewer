# AstraViewer

Generator of space scenery (planets, stars, black holes, galaxies, asteroid fields, skyboxes) and composed views, driven by
prompts or manual settings, with image and 3D model exports.

Describe what you want ("a violet gas giant with turbulent bands and thin icy rings"): an AI picks the parameters,
and procedural shaders render the result on your graphics card. Every object can then be fine-tuned with sliders, saved
to your library, and exported as a high-resolution PNG or as a 3D scene for Blender or Unreal.

## Installation

### Windows: the installer

1. Download `AstraViewer-Setup-<version>.exe` from the
   [latest release](https://github.com/HugoHumbert/AstraViewer-releases/releases/latest).
2. Run it. Windows SmartScreen may show "Windows protected your PC", because the app is not signed yet: click
   "More info", then "Run anyway".
3. Follow the installer (a few clicks, no administrator rights needed). It offers to also install the free local
   AI ([Ollama](https://ollama.com), about 1 GB): leave the box checked if you want to create with prompts without
   a subscription.

AstraViewer then opens in its own window, and is available from the Start menu and the desktop. It updates itself:
new versions download in the background and install when you close the app. To uninstall: Windows Settings →
Apps → AstraViewer.

- Your creations are stored in `Documents\AstraViewer\library`. You can pick another folder at the bottom of the
  library column ("Creations folder" → "Change…"), and move your creations there or leave them where they are.
- To start from an existing object without overwriting it: arrow next to "Save" → "Save a copy…" (Ctrl+Shift+S).
- Undo / redo: Ctrl+Z, Ctrl+Shift+Z or Ctrl+Y, or the arrows at the top left of the view (sliders, prompts, the
  dice). Hold C (or the "Before / after" button) to see the object as it was before the last prompt.
- The library column has a search box (by name) and a "Select" mode to delete several objects at once
  (Shift+click selects a range).
- The app only accepts connections from your own computer.
- Log file: `%APPDATA%\AstraViewer\logs\astraviewer.log`.

### Linux

From the [latest release](https://github.com/HugoHumbert/AstraViewer-releases/releases/latest):

- **Ubuntu, Debian, Linux Mint, Pop!_OS…**: download `astraviewer_<version>_amd64.deb` and open it (Software / App
  Center), or in a terminal: `sudo apt install ./astraviewer_<version>_amd64.deb`. AstraViewer then appears in the
  applications menu (`astraviewer` in a terminal).
- **Any other distribution**: download `AstraViewer-<version>-x86_64.AppImage`, make it executable
  (`chmod +x AstraViewer-*.AppImage`, or Properties → "Allow executing as a program") and run it.

Both update themselves, like on Windows. Free local AI: install [Ollama](https://ollama.com/download/linux) with
`curl -fsSL https://ollama.com/install.sh | sh`, then see "AI" below. Creations are stored in `~/Documents/AstraViewer/library`.

Not available yet for macOS: use the sources (below).

### From the sources (any system)

1. Install [Node.js](https://nodejs.org) 24 or later, and [Git](https://git-scm.com).
2. In a terminal:

   ```sh
   git clone https://github.com/HugoHumbert/AstraViewer.git
   cd AstraViewer
   npm install
   npm run dev
   ```

3. Open <http://localhost:5173> in your browser. From a phone on the same network: `http://<your-computer's-ip>:5173`.

The API runs on <http://localhost:5174> (library and AI calls). Saved objects go to `library/<type>/` in the
project folder, or to the folder chosen in the app. `npm run app` opens the same thing as a desktop app.

## Setting up the AI

The prompt needs an AI. Choose one of the three tabs at the top of the Prompt panel (only one is used at a time).
Without any AI, the sliders and the "Random" button still work (it also draws moons for planets and companions for
stars).

**Local (free)**: [Ollama](https://ollama.com/download) runs the AI on your computer.

1. Install Ollama and start it.
2. In AstraViewer, click "Install qwen3:8b" (5.2 GB download), or in a terminal: `ollama pull qwen3:8b`.

qwen3:8b is the recommended model (a recent graphics card with 8 GB or more makes it fast). Other installed Ollama
models also appear in the list.

**Claude or ChatGPT (paid, nothing to install)**: open the Claude or ChatGPT tab and paste an API key, created at
[console.anthropic.com](https://console.anthropic.com) or [platform.openai.com](https://platform.openai.com). The
key is checked, then kept on your computer (`.astra/keys.json`, or `Documents\AstraViewer\.astra\` for the
desktop app); the page only ever shows its last 4 characters. Usage is billed by Anthropic or OpenAI.

You can also put the keys in a `.env` file (copy `.env.example`): `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, and
`OLLAMA_URL` / `OLLAMA_MODEL` for Ollama. Keys set in `.env` take priority and cannot be changed from the app.

## What you can create

- **Planets**: terrain, oceans, clouds, cyclones, ice caps, city lights, craters, gas giants with storms, rings,
  atmosphere, and up to 5 nearby moons (each one a full planet you can edit). **Brush and eraser**: paint cities,
  forests or ice right onto the planet (brush icon next to their slider in Settings): left click or one finger
  paints, right click erases, middle click rotates the view, Ctrl + wheel or `[` `]` change the size, Esc or "Done"
  leaves. The slider keeps
  setting the random part; your touch-ups stay on top (eye icon to hide them, × to clear them).
- **Stars**: animated surface, solar flares (3D plasma arcs), corona and lens glow, colour from temperature;
  binary or triple systems (companion stars or black holes orbiting the centre of mass).
- **Black holes**: gravitational lensing of the background, accretion disc (tilt and pitch, rough churning relief on all
  or part of it, relativistic jets).
- **Galaxies**: spiral, barred, elliptical or irregular, seen from outside: arms, bulge, dust lanes, star-forming
  regions, individual stars.
- **Asteroid fields**: a scene you fly through (drag to look, WASD/ZQSD to move).
- **Skyboxes**: Milky Way, nebulae, galaxies, stars.
- **Views**: compose a shot by prompt ("the skybox Toto, and on the right the planet Tata filling much of the
  screen"); type `@` to insert the name of a saved object. Then fine-tune: switch to "Objects" mode (top right of
  the view) to click an object and drag it, use the wheel to push it farther or closer, or follow the arrows of its
  handle; or use the "In the image" sliders in Settings. Objects can also be added without the prompt: "+ Add" in
  "In the scene" picks one from your library (or an exported file), "Remove" takes it out.

**Photo** panel (bottom left of the view, next to "Light"): focal length, depth of field (aperture, autofocus on a
point you click in the image or a manual distance, round or polygonal bokeh), white balance, vignetting, chromatic
aberration, grain and glow; drag the focus square to move the sharpness. The settings apply to every tab and to
PNG exports (not to library thumbnails); a view can also keep its own ("Specific to this view"), saved with it.

The quality adapts to your graphics card (selector in the header), from a small laptop to a high-end desktop.

## Exports

| Type | Format | Contents |
|---|---|---|
| Planet | PNG 1080p / 4K | the view, 8K textures and 2× supersampling |
| Planet | GLB 4K / 8K | sphere + textures (colour, normals, roughness, emission), clouds, rings. 1 unit = 1 planet radius |
| Star | PNG 1080p / 4K | the view (surface, corona, glow) |
| Star | GLB | emissive sphere, 4K texture, flare arcs, companion stars |
| Black hole | PNG 1080p / 4K | the view, lensing included (cannot be exported in 3D) |
| Galaxy | PNG 1080p / 4K | the view (volumetric, cannot be exported in 3D) |
| Asteroids | PNG 1080p / 4K | the view |
| Asteroids | GLB | one block of the field (to tile), instanced rocks (EXT_mesh_gpu_instancing, Blender 3.6+) |
| View | PNG 1080p / 4K | the framed image (16:9), planet textures in high resolution |
| View | GLB | the scene: planets, stars, asteroids, camera and light (export the background as HDR) |
| Skybox | HDR 8K (.hdr) | equirectangular HDR panorama: Blender World background, Unreal HDRI Backdrop |
| Skybox | PNG 8K | tone-mapped panorama |
| Skybox | Cubemap (.zip) | 6 PNG faces, 2048 px (px, nx, py, ny, pz, nz) |
| All | JSON | the parameter sheet |

The atmosphere is a rendering effect: it is not in the GLB, but its parameters are in the glTF extras
(`astraviewer.atmosphere`) so you can recreate it in Blender or Unreal.

A JSON sheet can be imported back with the "Import" button, or by dropping it onto the view.

## Languages

The interface is in English and French (system language by default, changeable in the Settings menu, ⚙ at the top right). To add a
language, see [src/i18n/index.ts](src/i18n/index.ts).

## Guest demo

`npm run demo` opens the app to invited guests from your computer (personal links, daily prompt quota, Cloudflare
tunnel, local AI only). Guide (in French): [docs/demo.md](docs/demo.md).

## Static website (GitHub Pages)

Try it online: <https://app.astraviewer.com>.

`npm run build:static` builds a version that needs no server at all (`build/pages/`), published on GitHub Pages
by GitHub Actions on every push to `main`: the library is stored in the browser (IndexedDB), and prompts go
straight from the browser to the visitor's own AI, Ollama on their computer (started with
`OLLAMA_ORIGINS=<site address>`) or Claude / ChatGPT with their own API key, kept in their browser.
`npm run dev:static` runs it locally; `npm run test:static` tests it. Notes (in French):
[docs/notes/statique.md](docs/notes/statique.md).

## Online service (stopped, code kept)

The online service was stopped on 2026-12-03 in favour of the static website; its code is kept and tested, to
bring it back if needed. The same code also runs as an online service with accounts (sign-in with a code received by email, creations
stored online, available on every device). The AI is provided (Claude Haiku, with the server's key), with
per-account quotas: `SERVICE_PROMPTS_PER_DAY` (10) and `SERVICE_MAX_ITEMS` (50). Every response carries strict security headers (content security policy, HSTS), and requests are rate-limited per address (`RATE_LIMIT_PER_MINUTE`, `TRUST_PROXY`). It uses [Supabase](https://supabase.com) for accounts, database and
thumbnails: `SUPABASE_*` in `.env` (see [.env.example](.env.example)), tables in
[supabase/migrations/](supabase/migrations/). Notes (in French) in [docs/notes/service.md](docs/notes/service.md).

```sh
npm run db:migrate     # apply supabase/migrations/ to the database (SUPABASE_DB_URL)
npm run dev:service    # like npm run dev, with accounts and the online library
npm run test:supabase  # tests against the real (test) Supabase project
npm run dev:code -- you@example.com   # sign-in code without email, for testing
npm run build:server   # single-file server + compiled interface, as in the Docker image
npm run beta:invite -- you@example.com   # invite-only beta (SERVICE_INVITE_ONLY=1); also beta:list, beta:revoke
```

The service ships as a Docker image ([Dockerfile](Dockerfile)): no secrets inside, configuration through
environment variables, `/healthz` for the host, graceful shutdown on `SIGTERM`. GitHub Actions builds and tests it
on every push.

## Development

```sh
npm run dev        # interface on :5173 + API on :5174
npm test           # unit tests (Vitest)
npm run test:e2e   # end-to-end tests in Edge (Playwright)
npm run check      # TypeScript + all tests
npm run app        # desktop app (Electron), to try it
npm run test:app   # end-to-end test of the desktop app
npm run build:app  # Windows installer (release/AstraViewer-Setup-<version>.exe); on Linux, .deb and AppImage
npm version minor  # then git push --follow-tags: GitHub builds and publishes the installer
```

While developing, `npm run dev` reloads by itself: the page updates as soon as a file under `src/` changes,
and the API restarts when a file under `server/` changes. `npm run app` rebuilds and opens the desktop app
without installing it. The installed app only changes when a new version is published (it then updates itself).

How it works: an object is a **parameter sheet**. Each type's schema ([shared/planet.ts](shared/planet.ts), …) is
used for the manual sliders, for the format imposed on the AI, and to validate sheets. The AI does not draw: it
chooses values. Rendering is computed from the sheet by procedural shaders, baked into equirectangular textures
([src/render/planet/](src/render/planet/)): what the viewer shows is what gets exported.

Project notes and technical decisions (in French): [CLAUDE.md](CLAUDE.md), with details per topic in [docs/notes/](docs/notes/).
