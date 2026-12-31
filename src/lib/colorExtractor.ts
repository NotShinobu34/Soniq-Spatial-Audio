export interface DynamicAccent {
  primaryHex: string;
  secondaryHex: string;
}

const accentCache = new Map<string, DynamicAccent>();
let sharedCanvas: HTMLCanvasElement | null = null;
let sharedCtx: CanvasRenderingContext2D | null = null;

function getOffscreenContext(): CanvasRenderingContext2D | null {
  if (typeof document === 'undefined') return null;
  if (!sharedCanvas) {
    sharedCanvas = document.createElement('canvas');
    sharedCanvas.width = 16;
    sharedCanvas.height = 16;
    sharedCtx = sharedCanvas.getContext('2d', { willReadFrequently: true });
  }
  return sharedCtx;
}

function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (n: number) =>
    Math.max(0, Math.min(255, Math.round(n)))
      .toString(16)
      .padStart(2, '0');
  return `#${clamp(r)}${clamp(g)}${clamp(b)}`;
}

export function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '').trim();
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    return [r, g, b];
  }
  if (clean.length === 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) {
      return [r, g, b];
    }
  }
  return [16, 185, 129];
}

const LOCAL_ARTWORK_SCHEME_RE = /^(?:blob:|file:|filesystem:|data:)/i;

/**
 * Samples the dominant vibrant colors from track artwork using an offscreen 16x16 canvas.
 * F04: when `allowExternal` is false, non-local artwork URLs are never fetched.
 */
export function extractDominantAccent(
  artworkUrl: string | undefined,
  fallbackPrimary: string,
  fallbackSecondary: string,
  allowExternal = true
): Promise<DynamicAccent> {
  if (!artworkUrl || typeof window === 'undefined') {
    return Promise.resolve({
      primaryHex: fallbackPrimary,
      secondaryHex: fallbackSecondary,
    });
  }

  const trimmed = artworkUrl.trim();
  if (!allowExternal && !LOCAL_ARTWORK_SCHEME_RE.test(trimmed)) {
    return Promise.resolve({
      primaryHex: fallbackPrimary,
      secondaryHex: fallbackSecondary,
    });
  }

  const cached = accentCache.get(artworkUrl);
  if (cached) {
    return Promise.resolve(cached);
  }

  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';

    img.onload = () => {
      try {
        const ctx = getOffscreenContext();
        if (!ctx) {
          resolve({
            primaryHex: fallbackPrimary,
            secondaryHex: fallbackSecondary,
          });
          return;
        }

        ctx.clearRect(0, 0, 16, 16);
        ctx.drawImage(img, 0, 0, 16, 16);
        const { data } = ctx.getImageData(0, 0, 16, 16);

        let bestScore = -1;
        let bestRgb: [number, number, number] | null = null;
        let secondScore = -1;
        let secondRgb: [number, number, number] | null = null;

        for (let i = 0; i < data.length; i += 4) {
          const a = data[i + 3];
          if (a < 128) continue;

          const r = data[i];
          const g = data[i + 1];
          const b = data[i + 2];

          const max = Math.max(r, g, b);
          const min = Math.min(r, g, b);
          // Skip near-black and near-white pixels
          if (max < 42 || min > 224) continue;

          const delta = max - min;
          const sat = max === 0 ? 0 : delta / max;
          const lum = (max + min) / 510;
          const lumWeight = Math.max(0.15, 1 - Math.abs(lum - 0.54) * 1.45);
          const score = sat * sat * lumWeight + delta / 510;

          if (score > bestScore) {
            bestScore = score;
            bestRgb = [r, g, b];
          }
        }

        if (bestRgb) {
          for (let i = 0; i < data.length; i += 4) {
            const a = data[i + 3];
            if (a < 128) continue;
            const r = data[i];
            const g = data[i + 1];
            const b = data[i + 2];
            const max = Math.max(r, g, b);
            const min = Math.min(r, g, b);
            if (max < 42 || min > 224) continue;

            const dist =
              Math.abs(r - bestRgb[0]) +
              Math.abs(g - bestRgb[1]) +
              Math.abs(b - bestRgb[2]);
            if (dist < 110) continue;

            const sat = max === 0 ? 0 : (max - min) / max;
            const score = sat + (max - min) / 510;
            if (score > secondScore) {
              secondScore = score;
              secondRgb = [r, g, b];
            }
          }
        }

        const primaryHex = bestRgb
          ? rgbToHex(bestRgb[0], bestRgb[1], bestRgb[2])
          : fallbackPrimary;
        const secondaryHex = secondRgb
          ? rgbToHex(secondRgb[0], secondRgb[1], secondRgb[2])
          : fallbackSecondary;

        const result: DynamicAccent = { primaryHex, secondaryHex };
        accentCache.set(artworkUrl, result);
        resolve(result);
      } catch {
        resolve({
          primaryHex: fallbackPrimary,
          secondaryHex: fallbackSecondary,
        });
      }
    };

    img.onerror = () => {
      resolve({
        primaryHex: fallbackPrimary,
        secondaryHex: fallbackSecondary,
      });
    };

    img.src = artworkUrl;
  });
}

let activeTweenRaf = 0;
let currentPrimaryRgb: [number, number, number] = [16, 185, 129];
let currentSecondaryRgb: [number, number, number] = [139, 92, 246];

/**
 * Smoothly interpolates `--accent-dynamic` CSS custom properties over 450ms.
 */
export function interpolateDynamicAccentCss(
  targetPrimaryHex: string,
  targetSecondaryHex: string,
  immediate = false
): void {
  if (typeof document === 'undefined') return;
  const rootStyle = document.documentElement.style;
  const targetA = hexToRgb(targetPrimaryHex);
  const targetB = hexToRgb(targetSecondaryHex);

  if (activeTweenRaf) {
    window.cancelAnimationFrame(activeTweenRaf);
    activeTweenRaf = 0;
  }

  const writeVars = (
    rgbA: [number, number, number],
    rgbB: [number, number, number]
  ) => {
    const hexA = rgbToHex(rgbA[0], rgbA[1], rgbA[2]);
    const hexB = rgbToHex(rgbB[0], rgbB[1], rgbB[2]);
    rootStyle.setProperty('--accent-dynamic', hexA);
    rootStyle.setProperty('--accent-dynamic-secondary', hexB);
    rootStyle.setProperty(
      '--accent-dynamic-glow',
      `rgba(${Math.round(rgbA[0])}, ${Math.round(rgbA[1])}, ${Math.round(
        rgbA[2]
      )}, 0.34)`
    );
  };

  if (immediate) {
    currentPrimaryRgb = targetA;
    currentSecondaryRgb = targetB;
    writeVars(currentPrimaryRgb, currentSecondaryRgb);
    return;
  }

  const startA = [...currentPrimaryRgb] as [number, number, number];
  const startB = [...currentSecondaryRgb] as [number, number, number];
  const startMs = performance.now();
  const durationMs = 450;

  const step = (nowMs: number) => {
    const raw = Math.min(1, (nowMs - startMs) / durationMs);
    const t = 1 - Math.pow(1 - raw, 3);

    currentPrimaryRgb = [
      startA[0] + (targetA[0] - startA[0]) * t,
      startA[1] + (targetA[1] - startA[1]) * t,
      startA[2] + (targetA[2] - startA[2]) * t,
    ];
    currentSecondaryRgb = [
      startB[0] + (targetB[0] - startB[0]) * t,
      startB[1] + (targetB[1] - startB[1]) * t,
      startB[2] + (targetB[2] - startB[2]) * t,
    ];

    writeVars(currentPrimaryRgb, currentSecondaryRgb);

    if (raw < 1) {
      activeTweenRaf = window.requestAnimationFrame(step);
    } else {
      activeTweenRaf = 0;
    }
  };

  activeTweenRaf = window.requestAnimationFrame(step);
}
