# SONIQ — 3D Spatial Audio Showcase & Web Music Player

SONIQ pairs an interactive WebGL showcase—featuring an audio-reactive liquid-glass vinyl and ferrofluid core—with a full-featured web music player backed by real Web Audio DSP, Audius streaming, local audio import, and synchronized lyrics.

---

## Key Features

### Playback & Web Audio Engine (`src/lib/audioEngine.ts`)
- **Persistent Dual-Deck Architecture:** A singleton `SpatialAudioEngine` owns both `<audio>` decks (`crossOrigin="anonymous"`), the Web Audio `AudioContext`, `MediaElementAudioSourceNode` connections, 5-band EQ filters, optional spatial send, gain staging, and stereo `AnalyserNode`. Navigating between Home, Search, Library, Lyrics, Queue, and 3D Stage never recreates media elements or resets timestamps.
- **Explicit State Machine:** Tracks native media lifecycle events (`idle`, `resolving-source`, `loading-metadata`, `buffering`, `playing`, `paused`, `seeking`, `ended`, `error`) with distinct `loadTrack`, `pause`, `resume`, `seek`, and `replayCurrentTrack` operations.
- **Zero Autoplay & Safe Recovery:** Playback starts only on explicit user action. The active track and timestamp are saved to `localStorage` (`soniq-playback-recovery`) so a reload offers a non-autoplaying **Resume** banner rather than auto-starting audio.
- **5-Band Parametric EQ & Neutral Defaults:** Includes `BiquadFilterNode` filters (`60Hz`, `230Hz`, `910Hz`, `3.6kHz`, `14kHz`) defaulting to **Flat (0 dB)** with presets (`Flat`, `Bass Boost`, `Vocal Clarity`, `Late Night Lo-Fi`, `Spatial Club`), headroom gain scaling, and isolated spatial delay routing (`spatialEnabled = false` by default).
- **Automix Crossfade (3s):** Optional 3-second gain crossfade and next-track metadata preloading between decks.
- **Zero-Allocation FFT Reactive Uniforms:** `getFrequencyBands()` computes normalized `bass`, `mid`, `treble`, and `energy` (`0.0–1.0`) directly from `Uint8Array` FFT bins for 60 FPS shader updates inside `useFrame` without React re-renders.

### Streaming, Search & Local Library (`src/lib/searchProviders.ts`, `src/lib/musicService.ts`, `server/ytMusicBackend.ts`)
- **Primary YouTube Music Catalog (`youtubei.js` InnerTube):** Backend endpoints (`/api/music/suggestions`, `/api/music/search`, `/api/music/entity`) hosted via Vercel Serverless Functions (`api/music/*.ts`) and local Vite dev/preview middleware (`vite.config.ts`) query YouTube Music with `retrieve_player: false`, region-aware locale routing (`IN`/`US`), LRU caching, timeouts, and continuation-cursor pagination.
- **Modular Search Providers & Multilingual Ranking:** Combines **YouTube Music** (primary) and **Audius Open Audio** (`audiusProviderAdapter`, secondary) alongside the user's local library. Preserves Tamil, Hindi, English, and regional Unicode scripts (`NFKC`), tolerates romanized transliteration variations, classifies `original` vs `remix` / `cover` / `live` / `lyric-video` versions, supports Artist/Album/Playlist drill-down, and powers real remote autocomplete suggestions.
- **Official Playback Without Scraping (`src/lib/youtubePlayer.ts`):** YouTube Music search results play full-length via the official **YouTube IFrame Player API** (`YouTubeMiniViewport`, persistent visible embed) while **Audius** MP3 streams and local audio files run through the Web Audio `SpatialAudioEngine` + `AnalyserNode` + 5-band parametric EQ.
- **Local Audio Import:** Import `.mp3`, `.wav`, `.flac`, `.ogg`, `.aac`, or `.m4a` files from disk via `URL.createObjectURL` with browser codec validation (`HTMLAudioElement.canPlayType`).
- **Truthful Quality Labels:** Displays actual delivered formats (`YT MUSIC`, `MP3 STREAM`, `LOSSLESS · FLAC/WAV`, `LOCAL AUDIO`, or `DEMO TRACK`) rather than labeling compressed streams as lossless.

### Synced & Plain Lyrics (`src/lib/lyricsService.ts`)
- **Metadata-Accurate Lookup:** Strips noisy release suffixes (`(Official Video)`, `(Remastered)`, etc.) and queries **LRCLIB** (`/api/get` with album and whole-second duration, plus scored `/api/search` candidate matching), falling back to `https://clashgram.org/v1/lyrics` (`X-Client-ID`).
- **Synced vs. Plain Distinction (`src/components/player/KaraokeLyricsList.tsx`):** Supports `[mm:ss.xx]`, `[mm:ss.xxx]`, multi-timestamp lines, and `[offset:]` tags. Clearly distinguishes `synced` karaoke highlighting (driven via `requestAnimationFrame`), `plain` lyrics, `instrumental`, `empty`, and retryable `error` states. Clicking any synced lyric line seeks playback directly to that timestamp.

### 3D Stage & Dual-Theme UI (`src/components/three/`, `src/components/player/`, `DESIGN.md`)
- **Lazy-Loaded 3D Vinyl Stage:** `SceneCanvas` (`@react-three/fiber` + `@react-three/drei`) loads lazily only when viewing the Showcase or toggling **3D Stage Mode**, with adaptive DPR monitoring, `prefers-reduced-motion` support, and a CSS fallback if WebGL is unavailable.
- **Dual-Polarity Studio Calibration:** Calibrated **Midnight Studio (Dark)** and **Alabaster Vinyl (Light)** themes with offscreen `16x16` album-art dominant color extraction (`src/lib/colorExtractor.ts`).
- **Decluttered Player Workspace:** Primary navigation (**Home**, **Search**, **Your Library**), custom `localStorage` playlists, a slide-out **Play Queue** drawer, and secondary audio tools (**Equalizer**, **Spatial Orbit**, **Automix 3s**, **3D Stage Mode**, **Shuffle**, **Repeat**) grouped cleanly under a **Tools** popover in `NowPlayingBar`.

---

## Tech Stack

- **Framework:** React 19, TypeScript 5.8, Vite 6
- **Styling:** Tailwind CSS v4 (`@tailwindcss/vite`), custom CSS variables (`src/index.css`)
- **3D & Motion:** Three.js, `@react-three/fiber`, `@react-three/drei`, GSAP (`ScrollTrigger`), Lenis, Motion (`motion/react`)
- **Icons:** `lucide-react`

---

## Getting Started

### Prerequisites
- Node.js `>=22.13.0` (verified on `24.20.0`, pinned in `.nvmrc`) and `npm` (verified on `11.19.0`)

### Installation & Local Development

```bash
npm ci --no-audit --no-fund
npm run dev
```

### Verification & Production Build

```bash
npm run typecheck
npm test
npm run build
npm run preview
```

| Script | Command | Purpose |
| :--- | :--- | :--- |
| `dev` | `vite` | Start local development server with HMR |
| `typecheck` | `npm run typecheck:web && npm run typecheck:server` | Run strict TypeScript checks across `src/`, `vite.config.ts`, `server/`, and `api/music/` |
| `typecheck:web` | `tsc --project tsconfig.json --noEmit` | Strict frontend TypeScript check |
| `typecheck:server` | `tsc --project tsconfig.node.json --noEmit` | Strict Vite/server/Vercel API handler TypeScript check |
| `test` | `vitest run` | Run deterministic non-interactive automated test suite |
| `test:watch` | `vitest` | Run Vitest in watch mode during development |
| `build` | `npm run typecheck && vite build` | Type-check and generate chunked production bundle in `dist/` (without emitting `tsconfig.tsbuildinfo`) |
| `preview` | `vite preview` | Preview the production build locally |

---

## Keyboard Shortcuts

| Shortcut | Action |
| :--- | :--- |
| `Space` | Toggle Play / Pause (ignored when typing in inputs or adjusting sliders) |
| `ArrowRight` | Seek forward `5s` |
| `ArrowLeft` | Seek backward `5s` |

---

## Project Structure

```text
├── DESIGN.md                  # Visual system, Midnight Studio & Alabaster Vinyl tokens
├── index.html                 # App entry HTML & Google Fonts metadata
├── package.json               # Scripts & dependencies
├── tsconfig.json              # Strict TypeScript compiler configuration
├── vite.config.ts             # Vite + Tailwind v4 + manual rollup vendor chunks
└── src/
    ├── App.tsx                # Root state coordinator, playback recovery, shortcuts, routing
    ├── index.css              # Dual-theme tokens & utility classes
    ├── main.tsx               # React root mount
    ├── data/
    │   └── tracks.ts          # Curated demo tracks, preset playlists, genre search tiles
    ├── hooks/
    │   ├── useDocumentVisible.ts
    │   └── useReducedMotion.ts
    ├── lib/
    │   ├── audioEngine.ts     # Persistent dual-deck Web Audio engine & 5-band EQ DSP
    │   ├── colorExtractor.ts  # Offscreen 16x16 artwork accent extraction
    │   ├── lyricsService.ts   # LRCLIB + Clashgram lyrics fetcher, scorer & LRC parser
    │   └── musicService.ts    # Audius adapter, NFKC search ranking & local file importer
    ├── types/
    │   └── soniq.ts           # Core Track, Playlist, PlaybackState & Lyrics types
    └── components/
        ├── chapters/          # 4-chapter scroll showcase (Hero, Bento, Engine, Sandbox)
        ├── player/            # Web Player views (Home, Search, Playlist, Lyrics, Queue, Bar, EQ)
        ├── three/             # Lazy-loaded Three.js SceneCanvas & reactive vinyl shaders
        └── ui/                # Navbar, GlassCard & showcase controls
```

---

## Provider & Scope Notes

- **Catalog Coverage:** Online streaming relies on the open **Audius** catalog (`https://api.audius.co/v1`), which primarily hosts independent/open uploads rather than commercial major-label catalogs. When a track is unavailable on Audius, search reports a clear no-match state without silently substituting an unrelated track.
- **No Synthetic Audio Substitution:** Audio playback strictly uses real streamed media or user-imported local files—never generated oscillator/noise audio.
- **Offline / Demo Metadata:** Built-in catalog entries in `src/data/tracks.ts` resolve live streams against Audius when online and are labeled as `DEMO TRACK` when played without an external stream URL.
