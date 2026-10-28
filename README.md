# AstraViewer

Generator of space scenery (planets, stars, black holes, asteroid fields, skyboxes) and composed views, driven by
prompts or manual settings, with image and 3D model exports.

Describe what you want ("a violet gas giant with turbulent bands and thin icy rings"): an AI picks the parameters,
and procedural shaders render the result in your browser. Every object can then be fine-tuned with sliders, saved
to your library, and exported as a high-resolution PNG or as a 3D scene for Blender or Unreal.

## Installation

AstraViewer runs in your browser, on your own computer. There are two ways to install it.

### Option 1: Windows desktop app

A single `AstraViewer.exe`, with nothing else to install. Prebuilt executables are not published yet, so build it
once from the sources (Node.js needed for the build only):

1. Install [Node.js](https://nodejs.org) 24 or later, and [Git](https://git-scm.com).
2. In a terminal:

   ```sh
   git clone https://github.com/HugoHumbert/AstraViewer.git
   cd AstraViewer
   npm install
   npm run build:exe
   ```

3. Run `release\AstraViewer.exe` (you can copy it anywhere, for example to your desktop).

The first time, Windows SmartScreen shows "Windows protected your PC" because the executable is not signed: click
"More info", then "Run anyway".

Once it is running:

- the app opens in your browser;
- an icon in the notification area (next to the clock) shows that it is running: click it to open the app,
  right-click → Quit to stop it;
- running the executable again simply reopens the page; a newer build replaces the running one;
- your creations are stored in `Documents\AstraViewer\library`; you can pick another folder at the bottom of the
  library column ("Creations folder" → "Change…"), and move your creations there or leave them where they are;
- the server only accepts connections from your own computer;
- log file: `%LOCALAPPDATA%\AstraViewer\astraviewer.log`.

To update: `git pull`, `npm install`, `npm run build:exe` (the running executable is stopped and replaced).

### Option 2: from the sources (any system)

1. Install [Node.js](https://nodejs.org) 24 or later, and [Git](https://git-scm.com).
2. In a terminal:

   ```sh
   git clone https://github.com/HugoHumbert/AstraViewer.git
   cd AstraViewer
   npm install
   npm run dev
   ```

3. Open <http://localhost:5173>. From a phone on the same network: `http://<your-computer's-ip>:5173`.

The API runs on <http://localhost:5174> (library and AI calls). Saved objects go to `library/<type>/` in the
project folder, or to the folder chosen in the app.

## Setting up the AI

The prompt needs an AI. Choose one of the three tabs at the top of the Prompt panel (only one is used at a time).
Without any AI, the sliders and the "Random" button still work.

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
  atmosphere, and up to 5 nearby moons (each one a full planet you can edit).
- **Stars**: animated surface, corona and lens effects, colour from temperature.
- **Black holes**: gravitational lensing of the background, accretion disc.
- **Asteroid fields**: a scene you fly through (drag to look, WASD/ZQSD to move).
- **Skyboxes**: Milky Way, nebulae, galaxies, stars.
- **Views**: compose a shot by prompt ("the skybox Toto, and on the right the planet Tata filling much of the
  screen"); type `@` to insert the name of a saved object.

The quality adapts to your graphics card (selector in the header), from a small laptop to a high-end desktop.

## Exports

| Type | Format | Contents |
|---|---|---|
| Planet | PNG 1080p / 4K | the view, 8K textures and 2× supersampling |
| Planet | GLB 4K / 8K | sphere + textures (colour, normals, roughness, emission), clouds, rings. 1 unit = 1 planet radius |
| Star | PNG 1080p / 4K | the view (surface, corona, lens effects) |
| Star | GLB | emissive sphere, 4K texture |
| Black hole | PNG 1080p / 4K | the view, lensing included (cannot be exported in 3D) |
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

The interface is in English and French (system language by default, selector at the top right). To add a
language, see [src/i18n/index.ts](src/i18n/index.ts).

## Guest demo

`npm run demo` opens the app to invited guests from your computer (personal links, daily prompt quota, Cloudflare
tunnel, local AI only). Guide (in French): [docs/demo.md](docs/demo.md).

## Development

```sh
npm run dev        # interface on :5173 + API on :5174
npm test           # unit tests (Vitest)
npm run test:e2e   # end-to-end tests in Edge (Playwright)
npm run check      # TypeScript + all tests
npm run build:exe  # Windows desktop app (release/AstraViewer.exe)
```

How it works: an object is a **parameter sheet**. Each type's schema ([shared/planet.ts](shared/planet.ts), …) is
used for the manual sliders, for the format imposed on the AI, and to validate sheets. The AI does not draw: it
chooses values. Rendering is computed from the sheet by procedural shaders, baked into equirectangular textures
([src/render/planet/](src/render/planet/)): what the viewer shows is what gets exported.

Project notes and technical decisions (in French): [CLAUDE.md](CLAUDE.md).
