# SONIQ — Design System & Spatial Choreography Specification

> **Version:** 1.0.0  
> **Product:** SONIQ — AI-Curated Spatial & Lossless Music Streaming Platform  
> **Stack:** React + TypeScript + Tailwind CSS v4 + Three.js (`@react-three/fiber`, `@react-three/drei`) + GSAP (`ScrollTrigger`) + Lenis + Motion (`motion/react`) + Lucide Icons

---

## 1. Aesthetic Philosophy & Visual Direction

SONIQ bridges **precision acoustic hardware** (anodized aluminum, optical glass, studio VU telemetry) with **living sound** (refractive liquid-glass vinyl, ferrofluid acoustic waves, real-time frequency response). Rather than placing a decorative 3D widget in a corner, a single persistent WebGL stage lives behind the entire narrative and continuously morphs its camera angle, scale, and acoustic wave energy as the listener scrolls through four choreographed chapters.

### Core Principles
1. **Material Contrast:** Translucent smoked or pearl glass foreground cards (`backdrop-filter: blur(24px)`) float over a refractive 3D vinyl centerpiece without muddying typography contrast.
2. **Telemetry Clarity:** All timecodes, BPM readouts, sample rates (`24-bit / 192 kHz`), and latency metrics (`< 15 ms`) render in tabular monospace (`JetBrains Mono`) so numbers never jitter during live playback or scrubbing.
3. **Dual-Polarity Studio Calibration:** Both Dark Mode (**Midnight Studio**) and Light Mode (**Alabaster Vinyl**) are first-class calibrated themes—not simple inverted hex codes. Both surfaces guarantee `>= 4.5:1` contrast for body copy and `>= 3:1` for UI icons and borders.

---

## 2. Dual-Theme Token Architecture (CSS Custom Properties)

Theme switching toggles `data-theme="dark"` / `data-theme="light"` on `<html>` with synchronized 350ms cubic-bezier surface transitions and updates 3D `<Environment>` studio lightformers and shader tint uniforms in real time.

### 2.1 Dark Mode — "Midnight Studio" (Default)
Designed for late-night listening rooms and OLED clarity with deep obsidian depth and controlled specular highlights.

| Token | Value | Usage |
| :--- | :--- | :--- |
| `--bg-canvas` | `#070709` | Primary page canvas behind WebGL stage |
| `--bg-surface` | `rgba(15, 15, 20, 0.65)` | Smoked-glass feature cards, player shell, bento tiles |
| `--bg-surface-elevated` | `rgba(22, 22, 30, 0.82)` | Floating navbar, active track row, interactive popovers |
| `--bg-pill` | `rgba(255, 255, 255, 0.06)` | Inactive mood chips and secondary controls |
| `--text-primary` | `#F4F4F6` | Headlines, track titles, primary telemetry (`> 17:1` on canvas) |
| `--text-secondary` | `#9CA3AF` | Body descriptions, artist names (`> 6.8:1` on surface) |
| `--text-muted` | `#6B7280` | Subtle labels, timestamps, metadata captions |
| `--border-hairline` | `rgba(255, 255, 255, 0.08)` | 1px crisp structural card & pill borders |
| `--border-strong` | `rgba(255, 255, 255, 0.16)` | Focused/active control outlines |
| `--shadow-card` | `0 24px 60px -15px rgba(0, 0, 0, 0.72)` | Deep ambient card grounding |
| `--spotlight-glow` | `rgba(16, 185, 129, 0.14)` | Cursor-tracking radial border & surface illumination |
| `--glass-highlight` | `inset 0 1px 0 rgba(255, 255, 255, 0.09)` | Top bevel catchlight on glass cards |

### 2.2 Light Mode — "Alabaster Vinyl"
Inspired by daylight gallery listening rooms, matte ceramic acoustics, and frosted optical acrylic.

| Token | Value | Usage |
| :--- | :--- | :--- |
| `--bg-canvas` | `#F5F6F8` | Warm gallery off-white canvas |
| `--bg-surface` | `rgba(255, 255, 255, 0.78)` | Frosted pearl-glass cards & bento tiles |
| `--bg-surface-elevated` | `rgba(255, 255, 255, 0.92)` | Floating navbar, active player controls |
| `--bg-pill` | `rgba(15, 23, 42, 0.05)` | Inactive mood chips and secondary controls |
| `--text-primary` | `#0F172A` | Deep charcoal ink headlines & primary copy (`> 16:1` on canvas) |
| `--text-secondary` | `#475569` | Cool slate body descriptions (`> 6.2:1` on surface) |
| `--text-muted` | `#64748B` | Subtle metadata and unit captions |
| `--border-hairline` | `rgba(15, 23, 42, 0.08)` | Crisp architectural 1px borders |
| `--border-strong` | `rgba(15, 23, 42, 0.18)` | Active control outlines |
| `--shadow-card` | `0 20px 50px -12px rgba(15, 23, 42, 0.09), 0 4px 14px -2px rgba(15, 23, 42, 0.04)` | Soft diffused gallery elevation |
| `--spotlight-glow` | `rgba(16, 185, 129, 0.12)` | Cursor-tracking radial border & surface illumination |
| `--glass-highlight` | `inset 0 1px 0 rgba(255, 255, 255, 0.95)` | Bright specular top edge on pearl cards |

### 2.3 Signature Accent Palette (Theme-Adaptive)
- **Primary Interactive Accent — Electric Sonic Emerald:** `#10B981` (`--accent-emerald`), hover `#059669` (`--accent-emerald-deep`), luminous glow `rgba(16, 185, 129, 0.35)`. On Light Mode text badges, pair `#047857` (Emerald 700) for text contrast >= 4.5:1 while keeping `#10B981` for solid fills/indicators.
- **Secondary Rim Highlight — Harmonic Violet:** `#8B5CF6` (`--accent-violet`), subtle specular rim light in 3D scene and AI Mood Synthesis badges (`#6D28D9` text variant on Light Mode).

---

## 3. Typography Scale & Pairing

| Role | Family | Weights | Tracking / Line-Height | Usage |
| :--- | :--- | :--- | :--- | :--- |
| **Display / Headlines** | `Space Grotesk` | 600, 700 | `-0.035em` / `0.98–1.08` | Hero headline (`clamp(2.6rem, 5.4vw, 5.25rem)`), chapter titles, Bento KPI figures |
| **UI & Editorial Body** | `Inter` | 400, 500, 600 | `-0.01em` / `1.6` | Value propositions, feature descriptions, mood prompts, navigation |
| **Acoustic Telemetry** | `JetBrains Mono` | 400, 500, 600 | `0.02em` / `1.2`, `font-variant-numeric: tabular-nums` | Track timecodes (`01:42 / 03:48`), BPM (`88 BPM`), bitrate (`24-BIT / 192 KHZ`), latency (`11.4 MS`) |

---

## 4. Persistent 3D Scene & 4-Chapter Scroll Choreography

A single `<Canvas dpr={[1, 1.5]}>` sits at `fixed inset-0 z-0 pointer-events-none`, layered behind scrollable chapters (`relative z-10`). Scroll progress `p ∈ [0, 1]` is driven by **Lenis** smooth inertia scrolling and **GSAP ScrollTrigger**, stored in a mutable ref for zero-re-render 60fps synchronization.

### 4.1 Procedural 3D Centerpiece Architecture
1. **Refractive Liquid-Glass Vinyl Disc:**
   - Extruded beveled annulus (`innerRadius: 0.92`, `outerRadius: 2.15`, `bevelThickness: 0.018`) using `@react-three/drei`'s `MeshTransmissionMaterial` (`samples={6}`, `resolution={512}`, `ior={1.48}`, `thickness={0.45}`, `chromaticAberration={0.04}`, `anisotropy={0.25}`).
   - Procedural concentric vinyl micro-groove normal/roughness canvas texture (`512x512`, disposed on unmount) plus subtle precision metallic/emerald concentric guide rings.
2. **Ferrofluid Acoustic Core:**
   - High-detail `IcosahedronGeometry(0.72, 5)` positioned inside the vinyl spindle cavity.
   - Custom GLSL vertex & fragment shader (`ShaderMaterial`) computing multi-octave acoustic wave displacement along vertex normals driven by `uTime`, `uScrollIntensity`, `uAudioEnergy` (live Web Audio FFT amplitude + BPM pulse), and `uThemeMix` (`0` = Midnight Studio, `1` = Alabaster Vinyl).
   - Fragment shader renders liquid-chrome Fresnel reflections accented with Electric Sonic Emerald (`#10B981`) and Harmonic Violet (`#8B5CF6`) rim interference.
3. **Environment & Lighting:**
   - Procedural `<Environment resolution={256}>` with studio `<Lightformer>` strips (zero external HDR network fetches).
   - Theme-reactive key directional light, emerald point rim light, and violet fill rim light.

### 4.2 4-Chapter Timeline Keyframes

| Chapter | Scroll Range | 3D Camera & Centerpiece State | Foreground UI Narrative |
| :--- | :--- | :--- | :--- |
| **1. Hero** | `0.00 – 0.25` | Vinyl floats prominently on right (`x: +1.55` desktop / `y: +0.55` mobile), subtle mouse-tilt parallax, slow hypnotic rotation (`0.22 rad/s`). | 7-word headline (*"Feel Every Frequency in Pure Spatial Depth"*), 2-line value prop, magnetic *"Launch Live Player"* CTA on left. |
| **2. Spatial Engine** | `0.25 – 0.50` | Camera orbits into an angled macro view (`z: 3.9`), mesh glides left (`x: -1.65`), steeper disc tilt exposing refractive grooves, ferrofluid ripples intensify. | 3 smoked/pearl glass feature cards (*AI Mood Synthesis*, *Lossless 24-Bit Engine*, *Adaptive Soundstage*) slide in sequentially on right with animated signal beams. |
| **3. Live Music Sandbox** | `0.50 – 0.80` | Centerpiece transitions to centered ambient backdrop (`x: 0, z: -1.1`). Spins `3.8x` faster and pulses ferrofluid GLSL waves in real time while a track plays. | No-login **Spatial Music Player & Mood Sandbox**: 3 playable Web Audio synthesized tracks, scrubbable timeline, live FFT spectrum visualizer, Spatial 3D Audio toggle, and live AI Mood Prompt queue reorderer. |
| **4. Impact Bento & CTA** | `0.80 – 1.00` | Centerpiece settles gracefully at bottom-center (`y: -1.35`), framing the lower viewport with calm rotational poise. | Asymmetric 4-tile Bento Grid (24-bit FLAC metrics, `<15ms` cross-device handoff, interactive Neural Stem Separation meters, offline caching) + high-contrast final CTA bar. |

---

## 5. Tactile Micro-Interactions & Performance Guardrails

- **Cursor-Tracking Radial Spotlight Borders:** Cards track pointer coordinates (`--mouse-x`, `--mouse-y`) via CSS variables updated on `onPointerMove` (zero React state re-renders) to illuminate a radial border & surface sheen matching both Dark and Light themes.
- **Kinetic Masked Text Reveals:** Chapter headings reveal vertically from `overflow-hidden` masks via GSAP ScrollTrigger (`power3.out`), degrading gracefully to immediate visibility under `prefers-reduced-motion: reduce`.
- **Top Edge Progress Bar:** 2px Electric Sonic Emerald (`#10B981`) bar fixed at the top edge tracking exact normalized scroll progress.
- **GPU & Accessibility Guardrails:**
  - Single WebGL `<Canvas>` with `dpr={[1, 1.5]}` and no heavy multi-pass bloom post-processing.
  - Automatic render pause when `document.hidden` is true (`frameloop` toggle).
  - Reactive `matchMedia('(prefers-reduced-motion: reduce)')` listener that disables Lenis smooth inertia, scroll parallax, and continuous spin.
  - WebGL capability check + React `ErrorBoundary` rendering a rich CSS acoustic-ring gradient fallback if WebGL is unavailable.
  - All interactive controls meet `>= 44px` touch target sizing on mobile and expose semantic ARIA roles, labels, and visible focus rings (`focus-visible:ring-2`).
