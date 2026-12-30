import {
  Component,
  type MutableRefObject,
  type ReactNode,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Canvas } from '@react-three/fiber';
import { Environment, Lightformer, PerformanceMonitor } from '@react-three/drei';
import * as THREE from 'three';
import { SoniqVinylCore } from './SoniqVinylCore';
import type { AppMode, ScrollState, ThemeMode } from '../../types/soniq';

interface SceneCanvasProps {
  theme: ThemeMode;
  appMode: AppMode;
  stageMode: boolean;
  scrollStateRef: MutableRefObject<ScrollState>;
  isPlaying: boolean;
  bpm: number;
  spatialEnabled: boolean;
  dynamicPrimaryHex: string;
  dynamicSecondaryHex: string;
  reducedMotion: boolean;
  isVisible: boolean;
}

function detectWebGL(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const canvas = document.createElement('canvas');
    return Boolean(
      window.WebGLRenderingContext &&
        (canvas.getContext('webgl2') || canvas.getContext('webgl'))
    );
  } catch {
    return false;
  }
}

function WebGLFallback({
  theme,
  isPlaying,
  opacity,
}: {
  theme: ThemeMode;
  isPlaying: boolean;
  opacity: number;
}) {
  const isLight = theme === 'light';
  return (
    <div
      aria-hidden="true"
      className="fixed inset-0 z-0 pointer-events-none overflow-hidden flex items-center justify-center transition-opacity duration-500"
      style={{ opacity }}
    >
      <div
        className="absolute inset-0 transition-opacity duration-500"
        style={{
          background: isLight
            ? 'radial-gradient(circle at 68% 36%, rgba(16,185,129,0.16), transparent 45%), radial-gradient(circle at 30% 72%, rgba(139,92,246,0.12), transparent 45%)'
            : 'radial-gradient(circle at 68% 36%, rgba(16,185,129,0.2), transparent 46%), radial-gradient(circle at 30% 72%, rgba(139,92,246,0.16), transparent 48%)',
        }}
      />
      <div
        className={`relative size-[380px] sm:size-[480px] rounded-full border border-emerald-500/20 flex items-center justify-center ${
          isPlaying ? 'fallback-vinyl-spin motion-reduce:animate-none' : ''
        }`}
        style={{
          background: isLight
            ? 'conic-gradient(from 90deg, rgba(16,185,129,0.12), rgba(255,255,255,0.45), rgba(139,92,246,0.12), rgba(16,185,129,0.12))'
            : 'conic-gradient(from 90deg, rgba(16,185,129,0.18), rgba(15,15,20,0.45), rgba(139,92,246,0.18), rgba(16,185,129,0.18))',
        }}
      >
        <div
          className="size-40 rounded-full border border-emerald-400/35 bg-linear-to-br from-emerald-500/25 via-transparent to-violet-500/25"
          style={{ backgroundColor: 'var(--bg-surface)' }}
        />
      </div>
    </div>
  );
}

interface ErrorBoundaryState {
  hasError: boolean;
}

class CanvasErrorBoundary extends Component<
  { fallback: ReactNode; children: ReactNode },
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  render() {
    if (this.state.hasError) {
      return this.props.fallback;
    }
    return this.props.children;
  }
}

export function SceneCanvas({
  theme,
  appMode,
  stageMode,
  scrollStateRef,
  isPlaying,
  bpm,
  spatialEnabled,
  dynamicPrimaryHex,
  dynamicSecondaryHex,
  reducedMotion,
  isVisible,
}: SceneCanvasProps) {
  const webglSupported = useMemo(() => detectWebGL(), []);
  const emeraldLightRef = useRef<THREE.PointLight>(null);
  const violetLightRef = useRef<THREE.PointLight>(null);
  const isMobileViewport =
    typeof window !== 'undefined' && window.innerWidth < 768;
  const [transmissionSamples, setTransmissionSamples] = useState<2 | 4>(
    isMobileViewport ? 2 : 4
  );
  const isLight = theme === 'light';
  const backdropOpacity = appMode === 'showcase' ? 1 : stageMode ? 0.85 : 0.18;

  if (!webglSupported) {
    return (
      <WebGLFallback
        theme={theme}
        isPlaying={isPlaying}
        opacity={backdropOpacity}
      />
    );
  }

  return (
    <CanvasErrorBoundary
      fallback={
        <WebGLFallback
          theme={theme}
          isPlaying={isPlaying}
          opacity={backdropOpacity}
        />
      }
    >
      <div
        className="fixed inset-0 z-0 pointer-events-none transition-opacity duration-500"
        style={{ opacity: backdropOpacity }}
        aria-hidden="true"
      >
        {/* Ambient Studio Atmospheric Backdrop Glow */}
        <div
          className="absolute inset-0 transition-all duration-700"
          style={{
            background: isLight
              ? 'radial-gradient(circle at 72% 30%, rgba(16, 185, 129, 0.11), transparent 46%), radial-gradient(circle at 22% 70%, rgba(139, 92, 246, 0.08), transparent 46%)'
              : 'radial-gradient(circle at 72% 30%, rgba(16, 185, 129, 0.16), transparent 48%), radial-gradient(circle at 22% 70%, rgba(139, 92, 246, 0.13), transparent 50%)',
          }}
        />

        <Canvas
          dpr={isMobileViewport ? [1, 1.25] : [1, 1.5]}
          frameloop={isVisible ? 'always' : 'never'}
          camera={{ position: [0, 0.12, 6.1], fov: 42, near: 0.1, far: 100 }}
          gl={{
            antialias: true,
            alpha: true,
            powerPreference: 'high-performance',
          }}
          onCreated={({ gl }) => {
            gl.domElement.setAttribute('role', 'img');
            gl.domElement.setAttribute(
              'aria-label',
              'Interactive 3D refractive liquid-glass vinyl disc and acoustic ferrofluid core'
            );
          }}
        >
          <PerformanceMonitor
            bounds={(refreshrate) => [48, Math.max(52, refreshrate - 4)]}
            onDecline={() => setTransmissionSamples(2)}
            onIncline={() => setTransmissionSamples(4)}
            onChange={({ fps }) => {
              if (fps > 0 && fps < 50) {
                setTransmissionSamples(2);
              } else if (fps >= 55) {
                setTransmissionSamples(4);
              }
            }}
          />
          {/* Theme-Reactive Lighting Rig */}
          <ambientLight intensity={isLight ? 1.15 : 0.35} />
          <directionalLight
            position={[4, 6, 5]}
            intensity={isLight ? 2.4 : 1.7}
            color={isLight ? '#ffffff' : '#f1f5f9'}
          />
          <pointLight
            ref={emeraldLightRef}
            position={[-4.5, 2.2, 2.5]}
            intensity={isLight ? 14 : 22}
            color="#10b981"
            distance={14}
          />
          <pointLight
            ref={violetLightRef}
            position={[4.2, -2.5, 2.2]}
            intensity={isLight ? 10 : 18}
            color="#8b5cf6"
            distance={14}
          />

          {/* Self-contained Procedural Studio Environment (no external HDR fetch) */}
          <Environment resolution={256}>
            <group rotation={[-Math.PI / 3, 0, 0.5]}>
              <Lightformer
                form="rect"
                intensity={isLight ? 3.2 : 2.1}
                color="#ffffff"
                scale={[10, 4, 1]}
                position={[0, 5, -4]}
              />
              <Lightformer
                form="ring"
                intensity={isLight ? 2.4 : 3.0}
                color="#10b981"
                scale={[6, 6, 1]}
                position={[-5, 2, 2]}
              />
              <Lightformer
                form="ring"
                intensity={isLight ? 1.5 : 2.1}
                color="#06b6d4"
                scale={[7, 7, 1]}
                position={[0, 3.5, 3]}
              />
              <Lightformer
                form="rect"
                intensity={isLight ? 1.8 : 2.5}
                color="#8b5cf6"
                scale={[8, 2, 1]}
                position={[5, -3, 2]}
              />
              <Lightformer
                form="rect"
                intensity={isLight ? 2.8 : 1.1}
                color={isLight ? '#f8fafc' : '#334155'}
                scale={[12, 6, 1]}
                position={[0, -5, 0]}
              />
            </group>
          </Environment>

          <SoniqVinylCore
            theme={theme}
            appMode={appMode}
            stageMode={stageMode}
            scrollStateRef={scrollStateRef}
            isPlaying={isPlaying}
            bpm={bpm}
            spatialEnabled={spatialEnabled}
            transmissionSamples={transmissionSamples}
            dynamicPrimaryHex={dynamicPrimaryHex}
            dynamicSecondaryHex={dynamicSecondaryHex}
            emeraldLightRef={emeraldLightRef}
            violetLightRef={violetLightRef}
            reducedMotion={reducedMotion}
          />
        </Canvas>
      </div>
    </CanvasErrorBoundary>
  );
}
