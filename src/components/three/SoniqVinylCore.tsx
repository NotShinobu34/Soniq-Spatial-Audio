import {
  useEffect,
  useMemo,
  useRef,
  type ComponentRef,
  type MutableRefObject,
  type RefObject,
} from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { MeshTransmissionMaterial } from '@react-three/drei';
import * as THREE from 'three';
import { audioEngine, type FrequencyBands } from '../../lib/audioEngine';
import { FerrofluidCore } from './FerrofluidCore';
import type { AppMode, ScrollState, ThemeMode } from '../../types/soniq';

interface SoniqVinylCoreProps {
  theme: ThemeMode;
  appMode: AppMode;
  stageMode: boolean;
  scrollStateRef: MutableRefObject<ScrollState>;
  isPlaying: boolean;
  bpm: number;
  spatialEnabled: boolean;
  transmissionSamples: number;
  dynamicPrimaryHex: string;
  dynamicSecondaryHex: string;
  emeraldLightRef: RefObject<THREE.PointLight | null>;
  violetLightRef: RefObject<THREE.PointLight | null>;
  reducedMotion: boolean;
}

/**
 * Generates a concentric vinyl micro-groove normal/bump canvas texture once.
 */
function createVinylGrooveTexture(): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    const cx = size / 2;
    const cy = size / 2;
    ctx.fillStyle = '#8080ff';
    ctx.fillRect(0, 0, size, size);

    for (let r = 80; r < 252; r += 2) {
      const wave = Math.sin(r * 0.9) * 38;
      const shade = Math.round(128 + wave);
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.strokeStyle = `rgb(${shade}, ${shade}, 245)`;
      ctx.lineWidth = 1.25;
      ctx.stroke();
    }
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.needsUpdate = true;
  return texture;
}

export function SoniqVinylCore({
  theme,
  appMode,
  stageMode,
  scrollStateRef,
  isPlaying,
  bpm,
  spatialEnabled,
  transmissionSamples,
  dynamicPrimaryHex,
  dynamicSecondaryHex,
  emeraldLightRef,
  violetLightRef,
  reducedMotion,
}: SoniqVinylCoreProps) {
  const rootGroupRef = useRef<THREE.Group>(null);
  const discSpinRef = useRef<THREE.Group>(null);
  const spatialRingRef = useRef<THREE.Mesh>(null);
  const secondaryRingRef = useRef<THREE.Mesh>(null);
  const outerHaloRingRef = useRef<THREE.Mesh>(null);
  const vinylMaterialRef =
    useRef<ComponentRef<typeof MeshTransmissionMaterial>>(null);
  const collarMaterialRef = useRef<THREE.MeshStandardMaterial>(null);
  const trackRingMatARef = useRef<THREE.MeshBasicMaterial>(null);
  const trackRingMatBRef = useRef<THREE.MeshBasicMaterial>(null);
  const spatialRingMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const secondaryRingMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const outerHaloMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const floatTimeRef = useRef(0);
  const targetColorA = useMemo(() => new THREE.Color('#10b981'), []);
  const targetColorB = useMemo(() => new THREE.Color('#8b5cf6'), []);
  const cyanAccent = useMemo(() => new THREE.Color('#06b6d4'), []);

  useEffect(() => {
    targetColorA.set(dynamicPrimaryHex);
  }, [dynamicPrimaryHex, targetColorA]);

  useEffect(() => {
    targetColorB.set(dynamicSecondaryHex);
  }, [dynamicSecondaryHex, targetColorB]);

  const audioBandsRef = useRef<FrequencyBands>({
    bass: 0,
    mid: 0,
    treble: 0,
    energy: 0,
  });
  const scrollIntensityRef = useRef(0);
  const pointerRef = useRef({ x: 0, y: 0 });
  const lookAtTarget = useMemo(() => new THREE.Vector3(0, 0, 0), []);
  const desiredGroupPos = useMemo(() => new THREE.Vector3(), []);
  const desiredCamPos = useMemo(() => new THREE.Vector3(), []);
  const grooveNormalScale = useMemo(() => new THREE.Vector2(0.32, 0.32), []);

  const { size, camera } = useThree();
  const isCompact = size.width < 1024;
  const isMobile = size.width < 640;
  const isLight = theme === 'light';
  const themeMixTarget = isLight ? 1 : 0;

  // Track pointer and touch gently globally so canvas stays pointer-events-none (skip when reducedMotion)
  useEffect(() => {
    if (reducedMotion) {
      pointerRef.current.x = 0;
      pointerRef.current.y = 0;
      return;
    }
    const updatePointer = (clientX: number, clientY: number) => {
      pointerRef.current.x = Math.max(
        -1,
        Math.min(1, (clientX / window.innerWidth) * 2 - 1)
      );
      pointerRef.current.y = Math.max(
        -1,
        Math.min(1, -(clientY / window.innerHeight) * 2 + 1)
      );
    };
    const onPointerMove = (e: PointerEvent) => {
      updatePointer(e.clientX, e.clientY);
    };
    const onTouchMove = (e: TouchEvent) => {
      const touch = e.touches[0];
      if (touch) updatePointer(touch.clientX, touch.clientY);
    };
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('touchmove', onTouchMove, { passive: true });
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('touchmove', onTouchMove);
    };
  }, [reducedMotion]);

  // Procedural beveled vinyl disc geometry (annulus with inner spindle cutout)
  const vinylGeometry = useMemo(() => {
    const outerRadius = 2.12;
    const innerRadius = 0.94;
    const shape = new THREE.Shape();
    shape.absarc(0, 0, outerRadius, 0, Math.PI * 2, false);

    const hole = new THREE.Path();
    hole.absarc(0, 0, innerRadius, 0, Math.PI * 2, true);
    shape.holes.push(hole);

    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: 0.055,
      bevelEnabled: true,
      bevelThickness: 0.018,
      bevelSize: 0.018,
      bevelSegments: 4,
      curveSegments: 80,
    });
    geo.center();
    return geo;
  }, []);

  const grooveNormalMap = useMemo(() => createVinylGrooveTexture(), []);

  useEffect(() => {
    return () => {
      vinylGeometry.dispose();
      grooveNormalMap.dispose();
    };
  }, [vinylGeometry, grooveNormalMap]);

  useFrame((_, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    const group = rootGroupRef.current;
    if (!group) return;

    // Zero-allocation read from native Web Audio AnalyserNode
    const rawBands = audioEngine.getFrequencyBands();
    const smoothed = audioBandsRef.current;
    smoothed.bass = THREE.MathUtils.lerp(
      smoothed.bass,
      rawBands.bass,
      rawBands.bass > smoothed.bass ? 0.34 : 0.14
    );
    smoothed.mid = THREE.MathUtils.lerp(
      smoothed.mid,
      rawBands.mid,
      rawBands.mid > smoothed.mid ? 0.25 : 0.12
    );
    smoothed.treble = THREE.MathUtils.lerp(
      smoothed.treble,
      rawBands.treble,
      rawBands.treble > smoothed.treble ? 0.32 : 0.14
    );
    smoothed.energy = THREE.MathUtils.lerp(smoothed.energy, rawBands.energy, 0.2);

    const p = THREE.MathUtils.clamp(scrollStateRef.current.progress, 0, 1);

    // Chapter choreography keyframes across normalized scroll [0 -> 1]
    // On compact screens (< 1024px) Hero places the 3D sphere cleanly below the headline area
    let targetX = isCompact ? 0 : 1.72;
    let targetY = isCompact ? -1.48 : 0.04;
    let targetZ = isCompact ? -1.35 : 0;
    let targetScale = isMobile ? 0.56 : isCompact ? 0.64 : 0.98;

    let tiltX = 0.42;
    let tiltY = -0.36;
    let tiltZ = 0.12;

    let camX = 0;
    let camY = 0.12;
    let camZ = isCompact ? 7.0 : 6.15;

    let scrollWaveBoost = 0.12;

    if (appMode === 'player') {
      if (stageMode) {
        // 3D Stage Mode: featured vinyl balanced beside synced lyrics
        targetX = isCompact ? 0 : -1.25;
        targetY = isCompact ? 0.72 : 0.12;
        targetZ = isCompact ? -0.35 : 0.18;
        targetScale = isCompact ? 0.66 : 1.04;

        tiltX = 0.36;
        tiltY = isCompact ? -0.12 : 0.24;
        tiltZ = 0.08;

        camX = 0;
        camY = 0.05;
        camZ = isCompact ? 6.6 : 5.45;
        scrollWaveBoost = isPlaying ? 0.92 : 0.25;
      } else {
        // Ambient dimmed backdrop behind Spotify-style workspace
        targetX = isCompact ? 0 : 0.35;
        targetY = 0.04;
        targetZ = -0.65;
        targetScale = isCompact ? 0.72 : 1.0;

        tiltX = 0.34;
        tiltY = -0.18;
        tiltZ = 0.06;

        camX = 0;
        camY = 0.04;
        camZ = isCompact ? 6.8 : 5.8;
        scrollWaveBoost = isPlaying ? 0.75 : 0.2;
      }
    } else if (p < 0.25) {
      // Transition Ch1 -> Ch2
      const t = THREE.MathUtils.smoothstep(p, 0.08, 0.25);
      targetX = THREE.MathUtils.lerp(isCompact ? 0 : 1.72, isCompact ? 0 : -1.62, t);
      targetY = THREE.MathUtils.lerp(isCompact ? -1.48 : 0.04, isCompact ? 0.3 : -0.06, t);
      targetZ = THREE.MathUtils.lerp(isCompact ? -1.35 : 0, isCompact ? -1.2 : 0.22, t);
      targetScale = THREE.MathUtils.lerp(
        isMobile ? 0.56 : isCompact ? 0.64 : 0.98,
        isMobile ? 0.58 : isCompact ? 0.68 : 1.05,
        t
      );

      tiltX = THREE.MathUtils.lerp(0.42, 0.96, t);
      tiltY = THREE.MathUtils.lerp(-0.36, 0.54, t);
      tiltZ = THREE.MathUtils.lerp(0.12, -0.22, t);

      camX = THREE.MathUtils.lerp(0, -0.32, t);
      camY = THREE.MathUtils.lerp(0.12, -0.24, t);
      camZ = THREE.MathUtils.lerp(isCompact ? 7.0 : 6.15, isCompact ? 6.0 : 4.35, t);

      scrollWaveBoost = THREE.MathUtils.lerp(0.12, 0.88, t);
    } else if (p < 0.52) {
      // Hold macro Ch2 -> glide to Ch3 ambient backdrop
      const t = THREE.MathUtils.smoothstep(p, 0.36, 0.52);
      targetX = THREE.MathUtils.lerp(isCompact ? 0 : -1.62, 0, t);
      targetY = THREE.MathUtils.lerp(isCompact ? 0.3 : -0.06, isCompact ? 0.1 : 0.04, t);
      targetZ = THREE.MathUtils.lerp(isCompact ? -1.2 : 0.22, -1.35, t);
      targetScale = THREE.MathUtils.lerp(
        isMobile ? 0.58 : isCompact ? 0.68 : 1.05,
        isMobile ? 0.64 : isCompact ? 0.74 : 1.0,
        t
      );

      tiltX = THREE.MathUtils.lerp(0.96, 0.24, t);
      tiltY = THREE.MathUtils.lerp(0.54, 0.0, t);
      tiltZ = THREE.MathUtils.lerp(-0.22, 0.0, t);

      camX = THREE.MathUtils.lerp(-0.32, 0, t);
      camY = THREE.MathUtils.lerp(-0.24, 0, t);
      camZ = THREE.MathUtils.lerp(isCompact ? 6.0 : 4.35, isCompact ? 6.8 : 5.75, t);

      scrollWaveBoost = THREE.MathUtils.lerp(0.88, isPlaying ? 0.95 : 0.25, t);
    } else if (p < 0.8) {
      // Hold Ch3 sandbox -> glide toward Ch4 bottom-center
      const t = THREE.MathUtils.smoothstep(p, 0.68, 0.8);
      targetX = 0;
      targetY = THREE.MathUtils.lerp(isCompact ? 0.1 : 0.04, isCompact ? -1.25 : -1.38, t);
      targetZ = THREE.MathUtils.lerp(-1.35, -0.65, t);
      targetScale = THREE.MathUtils.lerp(
        isMobile ? 0.64 : isCompact ? 0.74 : 1.0,
        isMobile ? 0.62 : isCompact ? 0.72 : 0.94,
        t
      );

      tiltX = THREE.MathUtils.lerp(0.24, 0.62, t);
      tiltY = THREE.MathUtils.lerp(0.0, 0.14, t);
      tiltZ = 0;

      camX = 0;
      camY = THREE.MathUtils.lerp(0, 0.28, t);
      camZ = THREE.MathUtils.lerp(isCompact ? 6.8 : 5.75, isCompact ? 6.8 : 5.9, t);

      scrollWaveBoost = THREE.MathUtils.lerp(isPlaying ? 0.95 : 0.25, 0.3, t);
    } else {
      // Chapter 4 settled bottom-center framing Bento grid
      targetX = 0;
      targetY = isCompact ? -1.25 : -1.38;
      targetZ = -0.65;
      targetScale = isMobile ? 0.62 : isCompact ? 0.72 : 0.94;

      tiltX = 0.62;
      tiltY = 0.14;
      tiltZ = 0;

      camX = 0;
      camY = 0.28;
      camZ = isCompact ? 6.8 : 5.9;
      scrollWaveBoost = 0.3;
    }

    scrollIntensityRef.current = scrollWaveBoost;

    // Subtle floating motion (respects reduced motion)
    if (!reducedMotion) {
      floatTimeRef.current += dt;
    }
    const floatY = reducedMotion ? 0 : Math.sin(floatTimeRef.current * 0.95) * 0.095;
    const floatTilt = reducedMotion ? 0 : Math.sin(floatTimeRef.current * 0.62) * 0.035;

    // Mouse / touch parallax (disabled under reduced motion)
    const parallaxX = reducedMotion ? 0 : pointerRef.current.x * 0.2;
    const parallaxY = reducedMotion ? 0 : pointerRef.current.y * 0.15;

    desiredGroupPos.set(
      targetX + parallaxX * 0.45,
      targetY + floatY + parallaxY * 0.35,
      targetZ
    );
    group.position.lerp(desiredGroupPos, 0.075);

    const bassBreath = isPlaying && !reducedMotion ? smoothed.bass * 0.045 : 0;
    const s = THREE.MathUtils.lerp(group.scale.x, targetScale + bassBreath, 0.08);
    group.scale.setScalar(s);

    group.rotation.x = THREE.MathUtils.lerp(
      group.rotation.x,
      tiltX + floatTilt - parallaxY * 0.34,
      0.075
    );
    group.rotation.y = THREE.MathUtils.lerp(
      group.rotation.y,
      tiltY + parallaxX * 0.44,
      0.075
    );
    group.rotation.z = THREE.MathUtils.lerp(group.rotation.z, tiltZ, 0.075);

    desiredCamPos.set(camX + parallaxX * 0.22, camY + parallaxY * 0.18, camZ);
    camera.position.lerp(desiredCamPos, 0.065);
    lookAtTarget.set(
      THREE.MathUtils.lerp(lookAtTarget.x, targetX * 0.2, 0.06),
      THREE.MathUtils.lerp(lookAtTarget.y, targetY * 0.15, 0.06),
      0
    );
    camera.lookAt(lookAtTarget);

    // Subtle idle rotation + audio-reactive acceleration driven by mid frequencies
    if (discSpinRef.current && !reducedMotion) {
      if (isPlaying) {
        const baseSpin = 0.24 * (bpm / 60) * 1.45;
        const midSpinBoost = smoothed.mid * 1.55;
        discSpinRef.current.rotation.z -= dt * (baseSpin + midSpinBoost);
      } else {
        discSpinRef.current.rotation.z -= dt * 0.055;
      }
    }

    if (vinylMaterialRef.current) {
      const targetAberration =
        isPlaying && !reducedMotion ? 0.045 + smoothed.mid * 0.075 : 0.045;
      const currentAberration = vinylMaterialRef.current.chromaticAberration ?? 0.045;
      vinylMaterialRef.current.chromaticAberration = THREE.MathUtils.lerp(
        currentAberration,
        targetAberration,
        0.2
      );
    }

    // Map `treble` & dynamic album-art palette to rim-light intensity and color
    if (collarMaterialRef.current) {
      const targetCollarGlow = isPlaying
        ? 0.7 + smoothed.treble * 1.65
        : 0.45;
      collarMaterialRef.current.emissiveIntensity = THREE.MathUtils.lerp(
        collarMaterialRef.current.emissiveIntensity,
        targetCollarGlow,
        0.22
      );
      collarMaterialRef.current.color.lerp(targetColorA, 0.08);
      collarMaterialRef.current.emissive.lerp(targetColorA, 0.08);
    }

    if (trackRingMatARef.current) {
      trackRingMatARef.current.color.lerp(targetColorA, 0.08);
    }
    if (trackRingMatBRef.current) {
      trackRingMatBRef.current.color.lerp(targetColorB, 0.08);
    }
    if (spatialRingMatRef.current && spatialEnabled) {
      spatialRingMatRef.current.color.lerp(targetColorA, 0.08);
    }

    if (emeraldLightRef.current) {
      const baseEmerald = isLight ? 14 : 22;
      const targetEmerald =
        baseEmerald + (isPlaying ? smoothed.treble * (isLight ? 14 : 26) : 0);
      emeraldLightRef.current.intensity = THREE.MathUtils.lerp(
        emeraldLightRef.current.intensity,
        targetEmerald,
        0.22
      );
      emeraldLightRef.current.color.lerp(targetColorA, 0.08);
    }

    if (violetLightRef.current) {
      const baseViolet = isLight ? 10 : 18;
      const targetViolet =
        baseViolet + (isPlaying ? smoothed.treble * (isLight ? 12 : 22) : 0);
      violetLightRef.current.intensity = THREE.MathUtils.lerp(
        violetLightRef.current.intensity,
        targetViolet,
        0.22
      );
      violetLightRef.current.color.lerp(targetColorB, 0.08);
    }

    // Spatial halo rings: bass drives breathing, mid drives orbital rotation, treble lifts glow
    if (spatialRingRef.current) {
      const targetRingScale = spatialEnabled
        ? 1.0 + (isPlaying ? smoothed.bass * 0.075 + smoothed.energy * 0.045 : 0.0)
        : 0.94;
      const rs = THREE.MathUtils.lerp(
        spatialRingRef.current.scale.x,
        targetRingScale,
        0.16
      );
      spatialRingRef.current.scale.setScalar(rs);
      if (!reducedMotion) {
        spatialRingRef.current.rotation.z +=
          dt * (isPlaying ? 0.34 + smoothed.mid * 0.65 : 0.12);
      }
    }

    if (secondaryRingRef.current) {
      const targetSecScale =
        1.0 + (isPlaying ? smoothed.mid * 0.065 + smoothed.bass * 0.035 : 0);
      const secS = THREE.MathUtils.lerp(
        secondaryRingRef.current.scale.x,
        targetSecScale,
        0.14
      );
      secondaryRingRef.current.scale.setScalar(secS);
      if (!reducedMotion) {
        secondaryRingRef.current.rotation.z -=
          dt * (isPlaying ? 0.26 + smoothed.mid * 0.52 : 0.08);
        secondaryRingRef.current.rotation.x =
          -0.46 + Math.sin(floatTimeRef.current * 0.45) * 0.08;
      }
    }

    if (secondaryRingMatRef.current) {
      secondaryRingMatRef.current.color.lerp(
        spatialEnabled ? cyanAccent : targetColorB,
        0.08
      );
      const targetOp = isPlaying
        ? Math.min(0.72, 0.28 + smoothed.treble * 0.42)
        : isLight
          ? 0.2
          : 0.26;
      secondaryRingMatRef.current.opacity = THREE.MathUtils.lerp(
        secondaryRingMatRef.current.opacity,
        targetOp,
        0.15
      );
    }

    if (outerHaloRingRef.current) {
      const haloScale =
        1.0 + (isPlaying ? smoothed.bass * 0.1 + smoothed.energy * 0.04 : 0);
      const hs = THREE.MathUtils.lerp(
        outerHaloRingRef.current.scale.x,
        haloScale,
        0.12
      );
      outerHaloRingRef.current.scale.setScalar(hs);
      if (!reducedMotion) {
        outerHaloRingRef.current.rotation.z +=
          dt * (isPlaying ? 0.14 + smoothed.mid * 0.25 : 0.04);
      }
    }

    if (outerHaloMatRef.current) {
      outerHaloMatRef.current.color.lerp(targetColorB, 0.08);
      const haloOp = isPlaying
        ? Math.min(0.45, 0.14 + smoothed.treble * 0.3)
        : isLight
          ? 0.1
          : 0.15;
      outerHaloMatRef.current.opacity = THREE.MathUtils.lerp(
        outerHaloMatRef.current.opacity,
        haloOp,
        0.12
      );
    }
  });

  return (
    <group ref={rootGroupRef}>
      {/* Rotating Refractive Glass Vinyl Disc */}
      <group ref={discSpinRef}>
        <mesh geometry={vinylGeometry}>
          <MeshTransmissionMaterial
            ref={vinylMaterialRef}
            backside={false}
            samples={transmissionSamples}
            resolution={isMobile ? 256 : 512}
            transmission={isLight ? 0.92 : 0.88}
            roughness={isLight ? 0.14 : 0.18}
            thickness={0.48}
            ior={1.48}
            chromaticAberration={0.045}
            anisotropy={0.28}
            distortion={0.12}
            distortionScale={0.25}
            temporalDistortion={reducedMotion ? 0 : 0.15}
            clearcoat={1}
            clearcoatRoughness={0.08}
            normalMap={grooveNormalMap}
            normalScale={grooveNormalScale}
            attenuationColor={isLight ? '#a7f3d0' : '#065f46'}
            attenuationDistance={2.2}
            color={isLight ? '#e8eef5' : '#cbd5e1'}
          />
        </mesh>

        {/* Precision Outer Rim Ring */}
        <mesh>
          <torusGeometry args={[2.13, 0.012, 16, 120]} />
          <meshStandardMaterial
            color={isLight ? '#334155' : '#94a3b8'}
            metalness={0.92}
            roughness={0.18}
          />
        </mesh>

        {/* Inner Spindle Collar (Emerald Accent) */}
        <mesh>
          <torusGeometry args={[0.93, 0.016, 16, 96]} />
          <meshStandardMaterial
            ref={collarMaterialRef}
            color="#10b981"
            emissive="#10b981"
            emissiveIntensity={0.45}
            metalness={0.85}
            roughness={0.15}
          />
        </mesh>

        {/* Subtle Track Band Markers */}
        <mesh position={[0, 0, 0.045]}>
          <ringGeometry args={[1.38, 1.392, 96]} />
          <meshBasicMaterial
            ref={trackRingMatARef}
            color={isLight ? '#059669' : '#34d399'}
            transparent
            opacity={0.42}
            side={THREE.DoubleSide}
          />
        </mesh>
        <mesh position={[0, 0, -0.045]}>
          <ringGeometry args={[1.68, 1.692, 96]} />
          <meshBasicMaterial
            ref={trackRingMatBRef}
            color="#8b5cf6"
            transparent
            opacity={0.38}
            side={THREE.DoubleSide}
          />
        </mesh>
      </group>

      {/* Primary Spatial Orbit Field Ring (Emerald) */}
      <mesh ref={spatialRingRef} rotation={[0.18, 0.12, 0]}>
        <torusGeometry args={[2.46, 0.008, 12, 128]} />
        <meshBasicMaterial
          ref={spatialRingMatRef}
          color={spatialEnabled ? '#10b981' : '#64748b'}
          transparent
          opacity={spatialEnabled ? (isLight ? 0.35 : 0.48) : 0.16}
        />
      </mesh>

      {/* Secondary Tilted Counter-Rotating Orbital Ring (Cyan) */}
      <mesh ref={secondaryRingRef} rotation={[-0.46, 0.34, 0]}>
        <torusGeometry args={[2.76, 0.007, 12, 128]} />
        <meshBasicMaterial
          ref={secondaryRingMatRef}
          color="#06b6d4"
          transparent
          opacity={isLight ? 0.2 : 0.26}
        />
      </mesh>

      {/* Outer Ambient Harmonic Halo Ring (Violet) */}
      <mesh ref={outerHaloRingRef} rotation={[0.58, -0.28, 0]}>
        <torusGeometry args={[3.04, 0.005, 10, 128]} />
        <meshBasicMaterial
          ref={outerHaloMatRef}
          color="#8b5cf6"
          transparent
          opacity={isLight ? 0.1 : 0.15}
        />
      </mesh>

      {/* Inner GLSL Ferrofluid Acoustic Core */}
      <FerrofluidCore
        themeMixTarget={themeMixTarget}
        isPlaying={isPlaying}
        bpm={bpm}
        spatialEnabled={spatialEnabled}
        dynamicPrimaryHex={dynamicPrimaryHex}
        dynamicSecondaryHex={dynamicSecondaryHex}
        audioBandsRef={audioBandsRef}
        scrollIntensityRef={scrollIntensityRef}
        reducedMotion={reducedMotion}
      />
    </group>
  );
}
