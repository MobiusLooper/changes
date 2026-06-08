# Changes

Changes is a standalone GitHub Pages-ready web app for generating and playing surprising solo-piano jazz chord sequences. It is a Vite + React + TypeScript prototype with a lockable time/pitch grid, Tone.js playback, live global glissando control, and JSON copy/paste for moving sequences between browser sessions.

## Local Development

```bash
npm install
npm run dev
```

The development server prints a local URL, usually `http://localhost:5173/`.

## Build

```bash
npm run build
```

The static site is emitted to `dist/`. Vite is configured with `base: "./"` so the build works from a GitHub Pages project path such as `https://<user>.github.io/<repo>/`.

## Preview The Static Build

```bash
npm run preview
```

## Tests

```bash
npm run test
npm run build
npm run test:e2e
```

The unit tests cover the pure TypeScript generation and serialization modules. The Playwright tests run against a static Vite preview build.

## Audio Attribution

Playback uses Tone.js with the remote Salamander grand piano sample map hosted by Tone.js. The Salamander Grand Piano samples are documented by SFZ Instruments as CC-BY-3.0. When samples are still loading or unavailable, Changes falls back to a local Tone.js synth.

Sources:

- Tone.js: https://tonejs.github.io/
- Tone.js Salamander samples: https://github.com/Tonejs/audio/tree/master/salamander
- Salamander Grand Piano attribution: https://sfzinstruments.github.io/pianos/salamander/
