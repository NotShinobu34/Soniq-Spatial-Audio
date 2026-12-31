import { Component, useEffect, useMemo, useRef, type ReactNode } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Environment, Lightformer } from '@react-three/drei';
import * as THREE from 'three';
import { audioEngine } from '../../lib/audioEngine';
import type { ThemeMode } from '../../types/soniq';

interface SpatialWaveformProps {
  theme: ThemeMode;
  isPlaying: boolean;
  isMuted: boolean;
  spatialEnabled: boolean;
  reducedMotion: boolean;
  lockSectionId?: string;
}

const RIBBON_LEN = 7.4;
const RIBBON_SEG_X = 88;
const RIBBON_SEG_Y = 30;
const CONTOUR_COUNT = 10;
const STREAK_COUNT = 26;

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function dampFactor(lambda: number, dt: number): number {
  return 1 - Math.exp(-lambda * dt);
}

const RIBBON_VERT = /* glsl */ `
  uniform float uTime;
  uniform float uBass;
  uniform float uMid;
  uniform float uTreble;
  uniform float uLiveMix;

  varying vec2 vUv;
  varying float vCrest;
  varying float vDepth;

  void main() {
    vUv = uv;
    float u = uv.x;          // 0 = speaker mouth -> 1 = far open tail
    float v = uv.y * 2.0 - 1.0; // -1 .. +1 across ribbon width

    // Flared acoustic envelope emerging from speaker cone
    float widthFlare = mix(0.32, 1.48, pow(u, 0.72));
    float envX = smoothstep(0.0, 0.08, u) * (1.0 - smoothstep(0.76, 1.0, u));
    float amp = mix(0.36, 0.42 + uBass * 0.56 + uMid * 0.24, uLiveMix);

    float w1 = sin(u * 9.5 - uTime * 2.1 + v * 1.4);
    float w2 = cos(u * 15.0 - uTime * 1.55 - v * 2.8) * (0.38 + uTreble * 0.32 * uLiveMix);
    float w3 = sin(u * 5.2 + v * 3.4 - uTime * 1.15) * 0.32;

    float waveY = (w1 * 0.58 + w2 + w3) * amp * envX;
    float waveZ = cos(u * 7.2 - uTime * 1.3 + v * 1.1) * (0.14 + uMid * 0.16 * uLiveMix) * envX;

    vec3 p = position;
    p.x = u * ${RIBBON_LEN.toFixed(1)};
    p.y = waveY + v * 0.42 * widthFlare * (0.65 + 0.35 * sin(u * 4.5 - uTime * 0.9));
    p.z = v * 0.95 * widthFlare + waveZ;

    vCrest = clamp((waveY / max(0.01, amp)) * 0.5 + 0.5, 0.0, 1.0);
    vDepth = uv.y;

    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  }
`;

const RIBBON_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uTreble;
  uniform float uLightMix;
  uniform float uOpacity;

  varying vec2 vUv;
  varying float vCrest;
  varying float vDepth;

  void main() {
    float u = vUv.x;
    float fadeX = smoothstep(0.0, 0.07, u) * (1.0 - smoothstep(0.74, 1.0, u));
    float fadeY = smoothstep(0.0, 0.12, vUv.y) * smoothstep(1.0, 0.88, vUv.y);

    // Fine glowing silk/mesh contour grid lines across ribbon
    float gridV = abs(fract(vUv.y * 14.0 - 0.5) - 0.5) / max(0.001, fwidth(vUv.y * 14.0));
    float lineV = 1.0 - min(gridV, 1.0);
    float gridU = abs(fract(vUv.x * 26.0 - uTime * 0.45) - 0.5) / max(0.001, fwidth(vUv.x * 26.0));
    float lineU = (1.0 - min(gridU, 1.0)) * 0.32;

    float contour = max(lineV * 0.85, lineU);

    vec3 cyanDeep = vec3(0.133, 0.827, 0.933);   // #22d3ee
    vec3 iceBlue = vec3(0.490, 0.827, 0.988);    // #7dd3fc
    vec3 iceWhite = vec3(0.878, 0.949, 0.996);   // #e0f2fe
    vec3 darkInk = vec3(0.031, 0.569, 0.698);

    vec3 baseCol = mix(cyanDeep, iceBlue, vCrest * 0.8 + (1.0 - u) * 0.25);
    baseCol = mix(baseCol, iceWhite, smoothstep(0.55, 0.98, vCrest) * 0.72 + lineV * 0.38);
    vec3 color = mix(baseCol, mix(darkInk, cyanDeep, vCrest), uLightMix * 0.65);

    float alpha = (0.14 + contour * (0.48 + uTreble * 0.2)) * fadeX * fadeY * uOpacity;
    gl_FragColor = vec4(color * (1.05 + uTreble * 0.25), alpha);
  }
`;

const FLOOR_FRAG = /* glsl */ `
  uniform float uBass;
  uniform float uLightMix;
  uniform float uOpacity;
  uniform vec2 uCenter;

  varying vec2 vUv;

  void main() {
    vec2 p = vUv - uCenter;
    // Elongated soft mirror reflection beneath speaker mouth & flowing wave ribbon
    vec2 stretched = vec2(p.x * 1.15, p.y * 3.1);
    float d = length(stretched);
    float pool = smoothstep(0.62, 0.02, d);

    vec3 darkGlow = mix(vec3(0.08, 0.45, 0.58), vec3(0.49, 0.83, 0.99), smoothstep(0.45, 0.0, d));
    vec3 col = darkGlow * (0.38 + uBass * 0.45);
    float alpha = pool * mix(0.32, 0.16, uLightMix) * uOpacity;
    gl_FragColor = vec4(col, alpha);
  }
`;

const FLOOR_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

function SpeakerWaveScene({
  theme,
  isPlaying,
  isMuted,
  reducedMotion,
}: {
  theme: ThemeMode;
  isPlaying: boolean;
  isMuted: boolean;
  reducedMotion: boolean;
}) {
  const { camera, size } = useThree();
  const assemblyRef = useRef<THREE.Group>(null);
  const coneGroupRef = useRef<THREE.Group>(null);
  const speakerGlowMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const ribbonMatRef = useRef<THREE.ShaderMaterial>(null);
  const floorMatRef = useRef<THREE.ShaderMaterial>(null);
  const streakRefs = useRef<(THREE.Mesh | null)[]>([]);
  const contourLinesRef = useRef<(THREE.Line | null)[]>([]);

  const targetScrollRef = useRef(0);
  const smoothScrollRef = useRef(0);
  const phaseRef = useRef(0);
  const bandsRef = useRef({ bass: 0, mid: 0, treble: 0 });
  const lightMixRef = useRef(theme === 'light' ? 1 : 0);

  const stateRef = useRef({
    isLight: theme === 'light',
    isPlaying,
    isMuted,
    reducedMotion,
  });

  useEffect(() => {
    stateRef.current.isLight = theme === 'light';
    stateRef.current.isPlaying = isPlaying;
    stateRef.current.isMuted = isMuted;
    stateRef.current.reducedMotion = reducedMotion;
  }, [isMuted, isPlaying, reducedMotion, theme]);

  useEffect(() => {
    const computeProgress = () => {
      const scrollable = Math.max(
        1,
        document.documentElement.scrollHeight - window.innerHeight
      );
      return clamp(window.scrollY / scrollable, 0, 1);
    };
    targetScrollRef.current = computeProgress();
    smoothScrollRef.current = targetScrollRef.current;

    const onScroll = () => {
      targetScrollRef.current = computeProgress();
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
    };
  }, []);

  // Concave woofer cone geometry (obsidian speaker driver cone)
  const coneGeo = useMemo(() => {
    const pts = [
      new THREE.Vector2(0.02, -0.22),
      new THREE.Vector2(0.28, -0.2),
      new THREE.Vector2(0.54, -0.11),
      new THREE.Vector2(0.86, 0.04),
      new THREE.Vector2(1.04, 0.16),
      new THREE.Vector2(1.09, 0.12),
    ];
    return new THREE.LatheGeometry(pts, 64);
  }, []);

  // Flowing multi-layered acoustic ribbon geometry
  const ribbonGeo = useMemo(
    () => new THREE.PlaneGeometry(RIBBON_LEN, 2.2, RIBBON_SEG_X, RIBBON_SEG_Y),
    []
  );

  // Pre-allocated 3D contour Line objects emitted from the speaker mouth
  const contourLines = useMemo(() => {
    const palette = ['#e0f2fe', '#7dd3fc', '#22d3ee', '#bae6fd'];
    return Array.from({ length: CONTOUR_COUNT }, (_, idx) => {
      const geo = new THREE.BufferGeometry();
      const positions = new Float32Array((RIBBON_SEG_X + 1) * 3);
      geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      const mat = new THREE.LineBasicMaterial({
        color: palette[idx % palette.length],
        transparent: true,
        opacity: idx === 0 || idx === CONTOUR_COUNT - 1 ? 0.55 : 0.72,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      return new THREE.Line(geo, mat);
    });
  }, []);

  const ribbonUniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uBass: { value: 0 },
      uMid: { value: 0 },
      uTreble: { value: 0 },
      uLiveMix: { value: 0 },
      uLightMix: { value: theme === 'light' ? 1 : 0 },
      uOpacity: { value: 0.92 },
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  const floorUniforms = useMemo(
    () => ({
      uBass: { value: 0 },
      uLightMix: { value: theme === 'light' ? 1 : 0 },
      uOpacity: { value: 0.95 },
      uCenter: { value: new THREE.Vector2(0.5, 0.5) },
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  // Pre-computed vertical background equalizer streak positions
  const streaks = useMemo(() => {
    return Array.from({ length: STREAK_COUNT }, (_, i) => {
      const u = i / (STREAK_COUNT - 1);
      return {
        x: lerp(-1.2, 7.6, u),
        z: -2.0 - Math.sin(u * Math.PI) * 1.1,
        baseH: 0.7 + Math.sin(i * 1.9 + 0.4) * 0.55 + Math.cos(i * 0.7) * 0.25,
        bin: Math.min(56, Math.floor(u * 48)),
        color: i % 3 === 0 ? '#e0f2fe' : i % 2 === 0 ? '#7dd3fc' : '#22d3ee',
      };
    });
  }, []);

  useEffect(() => {
    return () => {
      coneGeo.dispose();
      ribbonGeo.dispose();
      contourLines.forEach((line) => {
        line.geometry.dispose();
        (line.material as THREE.Material).dispose();
      });
    };
  }, [coneGeo, contourLines, ribbonGeo]);

  useFrame((_, rawDelta) => {
    const dt = Math.min(0.05, Math.max(0.001, rawDelta));
    const { isLight, isPlaying, isMuted, reducedMotion } = stateRef.current;
    const isMobile = size.width < 768;

    // Smooth scroll progress damping
    if (reducedMotion) {
      smoothScrollRef.current = targetScrollRef.current;
    } else {
      smoothScrollRef.current = lerp(
        smoothScrollRef.current,
        targetScrollRef.current,
        dampFactor(7.2, dt)
      );
    }
    const p = clamp(smoothScrollRef.current, 0, 1);

    // Live audio frequency reads (zero allocations)
    const liveActive = isPlaying && !isMuted;
    const rawBands = audioEngine.getFrequencyBands();
    const fft = audioEngine.getByteFrequencyData();
    const sm = bandsRef.current;
    sm.bass = lerp(sm.bass, liveActive ? rawBands.bass : 0, dampFactor(rawBands.bass > sm.bass ? 16 : 6.5, dt));
    sm.mid = lerp(sm.mid, liveActive ? rawBands.mid : 0, dampFactor(rawBands.mid > sm.mid ? 12 : 6, dt));
    sm.treble = lerp(sm.treble, liveActive ? rawBands.treble : 0, dampFactor(rawBands.treble > sm.treble ? 16 : 7, dt));
    lightMixRef.current = lerp(lightMixRef.current, isLight ? 1 : 0, dampFactor(6, dt));

    if (!reducedMotion) {
      phaseRef.current += dt * (liveActive ? 1.15 + sm.bass * 0.55 + sm.mid * 0.65 : 0.72);
    }
    const t = phaseRef.current;

    // --- Scroll Choreography: Hero (right) -> Features (left, wide & locked zoom, subtle tilt ONLY) ---
    const glideT = smoothstep(0.0, 0.35, p);

    // Hero framing: right/center-right alongside hero headline
    const heroX = isMobile ? -1.45 : -0.5;
    const heroY = isMobile ? -0.55 : -0.15;
    // Lower features framing: glided cleanly left, full speaker + ribbon + reflection visible & unclipped
    const lockedX = isMobile ? -1.75 : -3.2;
    const lockedY = -0.1;

    const targetX = lerp(heroX, lockedX, glideT);
    const targetY = lerp(heroY, lockedY, glideT) + (reducedMotion ? 0 : Math.sin(t * 0.5) * 0.06);

    // Subtle 3D tilt only (max ~10° — NO 90° rotation flip!)
    const targetRotY = lerp(-0.18, 0.14, glideT);
    const targetRotX = lerp(0.11, 0.16, glideT);
    const targetRotZ = Math.sin(glideT * Math.PI) * -0.04;

    if (assemblyRef.current) {
      assemblyRef.current.position.set(targetX, targetY, 0);
      assemblyRef.current.rotation.set(targetRotX, targetRotY, targetRotZ);
      const scaleVal = isMobile ? 0.62 : lerp(0.88, 0.94, glideT);
      assemblyRef.current.scale.setScalar(scaleVal);
    }

    // Wide, comfortable camera zoom distance — completely LOCKED from p = 0.35 -> 1.00
    const camZ = isMobile ? lerp(9.4, 9.0, glideT) : lerp(8.4, 7.9, glideT);
    const camY = lerp(0.95, 1.05, glideT);
    const camX = lerp(0.55, 0.15, glideT);
    camera.position.set(camX, camY, camZ);
    camera.lookAt(lerp(1.4, -0.35, glideT), -0.35, 0);

    // Speaker cone bass excursion pulse
    if (coneGroupRef.current) {
      const excursion = liveActive ? sm.bass * 0.19 : Math.sin(t * 1.1) * 0.015;
      coneGroupRef.current.position.x = excursion;
    }

    if (speakerGlowMatRef.current) {
      speakerGlowMatRef.current.opacity = liveActive
        ? clamp(0.28 + sm.bass * 0.62, 0, 0.95)
        : 0.24 + Math.sin(t * 1.2) * 0.06;
    }

    // Subtle footer fade-out (only near very bottom)
    const opacityTarget =
      lerp(0.96, 0.72, smoothstep(0.32, 0.7, p)) * (1 - smoothstep(0.92, 1.0, p) * 0.35);

    if (ribbonMatRef.current) {
      ribbonMatRef.current.uniforms.uTime.value = t;
      ribbonMatRef.current.uniforms.uBass.value = sm.bass;
      ribbonMatRef.current.uniforms.uMid.value = sm.mid;
      ribbonMatRef.current.uniforms.uTreble.value = sm.treble;
      ribbonMatRef.current.uniforms.uLiveMix.value = lerp(
        ribbonMatRef.current.uniforms.uLiveMix.value,
        liveActive ? 1 : 0,
        dampFactor(6, dt)
      );
      ribbonMatRef.current.uniforms.uLightMix.value = lightMixRef.current;
      ribbonMatRef.current.uniforms.uOpacity.value = opacityTarget;
    }

    if (floorMatRef.current) {
      floorMatRef.current.uniforms.uBass.value = liveActive ? sm.bass : 0.1;
      floorMatRef.current.uniforms.uLightMix.value = lightMixRef.current;
      floorMatRef.current.uniforms.uOpacity.value = opacityTarget;
    }

    // Update crisp glowing 3D contour strands along the ribbon in real time (zero GC)
    const amp = liveActive ? 0.42 + sm.bass * 0.56 + sm.mid * 0.24 : 0.36;
    for (let c = 0; c < CONTOUR_COUNT; c++) {
      const lineObj = contourLinesRef.current[c];
      if (!lineObj) continue;
      const vUv = c / (CONTOUR_COUNT - 1);
      const v = vUv * 2 - 1;
      const posAttr = lineObj.geometry.getAttribute('position') as THREE.BufferAttribute;
      const arr = posAttr.array as Float32Array;

      for (let i = 0; i <= RIBBON_SEG_X; i++) {
        const u = i / RIBBON_SEG_X;
        const bin = Math.min(58, Math.floor(u * 48));
        const fftVal = liveActive ? fft[bin] / 255 : 0;
        const widthFlare = lerp(0.32, 1.48, Math.pow(u, 0.72));
        const envX = smoothstep(0.0, 0.08, u) * (1 - smoothstep(0.76, 1.0, u));

        const w1 = Math.sin(u * 9.5 - t * 2.1 + v * 1.4);
        const w2 = Math.cos(u * 15.0 - t * 1.55 - v * 2.8) * (0.38 + (liveActive ? sm.treble * 0.32 : 0));
        const w3 = Math.sin(u * 5.2 + v * 3.4 - t * 1.15) * 0.32;

        const waveY = (w1 * 0.58 + w2 + w3) * (amp + fftVal * 0.22) * envX;
        const waveZ = Math.cos(u * 7.2 - t * 1.3 + v * 1.1) * (0.14 + (liveActive ? sm.mid * 0.16 : 0)) * envX;

        const idx = i * 3;
        arr[idx] = u * RIBBON_LEN;
        arr[idx + 1] = waveY + v * 0.42 * widthFlare * (0.65 + 0.35 * Math.sin(u * 4.5 - t * 0.9));
        arr[idx + 2] = v * 0.95 * widthFlare + waveZ;
      }
      posAttr.needsUpdate = true;

      const mat = lineObj.material as THREE.LineBasicMaterial;
      mat.opacity =
        opacityTarget *
        (c === 0 || c === CONTOUR_COUNT - 1 ? 0.48 : 0.7) *
        (lightMixRef.current > 0.5 ? 0.55 : 1);
    }

    // Animate faint vertical background frequency light streaks
    for (let i = 0; i < STREAK_COUNT; i++) {
      const mesh = streakRefs.current[i];
      if (!mesh) continue;
      const st = streaks[i];
      const liveLevel = liveActive ? fft[st.bin] / 255 : 0;
      const idleBreath = 0.55 + 0.45 * Math.sin(t * 1.1 + i * 0.65);
      const scaleY = liveActive
        ? Math.max(0.25, st.baseH * (0.45 + liveLevel * 2.2))
        : Math.max(0.25, st.baseH * idleBreath);
      mesh.scale.y = lerp(mesh.scale.y, scaleY, dampFactor(12, dt));
      const m = mesh.material as THREE.MeshBasicMaterial;
      m.opacity =
        opacityTarget *
        (liveActive ? 0.1 + liveLevel * 0.24 : 0.08 + idleBreath * 0.05) *
        (lightMixRef.current > 0.5 ? 0.55 : 1);
    }
  });

  const isLight = theme === 'light';

  return (
    <>
      {/* Studio Specular Lighting Rig */}
      <ambientLight intensity={isLight ? 0.95 : 0.28} />
      <directionalLight position={[-4, 5, 6]} intensity={isLight ? 2.2 : 2.1} color="#e0f2fe" />
      <directionalLight position={[5, 3, 2]} intensity={isLight ? 1.1 : 1.4} color="#7dd3fc" />
      <pointLight position={[0.4, 0.2, 2.2]} intensity={isLight ? 10 : 18} color="#22d3ee" distance={10} />
      <pointLight position={[3.8, -0.4, 1.8]} intensity={isLight ? 7 : 12} color="#7dd3fc" distance={12} />

      <Environment resolution={128}>
        <Lightformer form="rect" intensity={3.4} color="#e0f2fe" scale={[10, 3, 1]} position={[0, 4, 4]} rotation={[Math.PI / 3, 0, 0]} />
        <Lightformer form="ring" intensity={2.8} color="#22d3ee" scale={[5, 5, 1]} position={[-4, 1, 2]} />
        <Lightformer form="rect" intensity={2.2} color="#7dd3fc" scale={[8, 2, 1]} position={[4, -2, 3]} />
      </Environment>

      {/* Main Scroll-Choreographed Speaker Driver + Flowing Wave Ribbon + Floor */}
      <group ref={assemblyRef}>
        {/* Sleek Obsidian & Polished Chrome Circular Speaker Driver (left wave origin) */}
        <group position={[0, 0, 0]} rotation={[0, 0.18, 0]}>
          {/* Outer Obsidian Metallic Housing */}
          <mesh rotation={[0, 0, Math.PI / 2]} position={[-0.42, 0, 0]}>
            <cylinderGeometry args={[1.18, 1.06, 0.72, 64]} />
            <meshStandardMaterial
              color={isLight ? '#1e293b' : '#0b0f17'}
              metalness={0.86}
              roughness={0.26}
            />
          </mesh>

          {/* Polished Chrome Outer Trim Ring (crisp specular rim highlights) */}
          <mesh rotation={[0, Math.PI / 2, 0]} position={[-0.04, 0, 0]}>
            <torusGeometry args={[1.13, 0.068, 24, 96]} />
            <meshStandardMaterial
              color="#dce7f5"
              metalness={0.98}
              roughness={0.11}
            />
          </mesh>

          {/* Matte Dark Rubber Surround */}
          <mesh rotation={[0, Math.PI / 2, 0]} position={[-0.03, 0, 0]}>
            <torusGeometry args={[0.98, 0.075, 20, 72]} />
            <meshStandardMaterial
              color="#07090f"
              metalness={0.2}
              roughness={0.78}
            />
          </mesh>

          {/* Animated Bass-Reactive Speaker Cone & Dust Cap */}
          <group ref={coneGroupRef}>
            <mesh geometry={coneGeo} rotation={[0, 0, -Math.PI / 2]} position={[-0.22, 0, 0]}>
              <meshStandardMaterial
                color="#111827"
                metalness={0.72}
                roughness={0.34}
                side={THREE.DoubleSide}
              />
            </mesh>

            {/* Center Polished Obsidian Dust Cap */}
            <mesh position={[-0.02, 0, 0]} scale={[0.55, 1, 1]}>
              <sphereGeometry args={[0.31, 40, 32]} />
              <meshStandardMaterial
                color="#0f172a"
                metalness={0.9}
                roughness={0.16}
              />
            </mesh>

            {/* Inner Glowing Cyan Acoustic Ring */}
            <mesh rotation={[0, Math.PI / 2, 0]} position={[-0.03, 0, 0]}>
              <torusGeometry args={[0.35, 0.014, 16, 64]} />
              <meshBasicMaterial
                ref={speakerGlowMatRef}
                color="#22d3ee"
                transparent
                opacity={0.35}
                blending={THREE.AdditiveBlending}
                depthWrite={false}
              />
            </mesh>
          </group>
        </group>

        {/* Flowing Silk/Mesh Acoustic Wave Ribbon Emitting from Speaker Cone */}
        <mesh geometry={ribbonGeo} position={[0.02, 0, 0]}>
          <shaderMaterial
            ref={ribbonMatRef}
            vertexShader={RIBBON_VERT}
            fragmentShader={RIBBON_FRAG}
            uniforms={ribbonUniforms}
            transparent
            depthWrite={false}
            side={THREE.DoubleSide}
            blending={isLight ? THREE.NormalBlending : THREE.AdditiveBlending}
          />
        </mesh>

        {/* Fine Glowing 3D Cyan-White Contour Strands */}
        {contourLines.map((line, i) => (
          <primitive
            key={`contour-${i}`}
            object={line}
            ref={(el: THREE.Line | null) => {
              contourLinesRef.current[i] = el;
            }}
            position={[0.02, 0, 0]}
          />
        ))}

        {/* Subtle Dark Glossy Reflective Ground Plane Mirroring the Cyan Glow */}
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[2.6, -1.52, 0]}>
          <planeGeometry args={[12.5, 5.2]} />
          <meshStandardMaterial
            color={isLight ? '#e2e8f0' : '#05070c'}
            metalness={0.92}
            roughness={0.14}
            transparent
            opacity={isLight ? 0.25 : 0.65}
          />
        </mesh>
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[2.6, -1.5, 0]}>
          <planeGeometry args={[12.5, 5.2]} />
          <shaderMaterial
            ref={floorMatRef}
            vertexShader={FLOOR_VERT}
            fragmentShader={FLOOR_FRAG}
            uniforms={floorUniforms}
            transparent
            depthWrite={false}
            blending={THREE.AdditiveBlending}
          />
        </mesh>

        {/* Faint Vertical Background Equalizer / Frequency Light Streaks */}
        {streaks.map((st, i) => (
          <mesh
            key={`streak-${i}`}
            ref={(el) => {
              streakRefs.current[i] = el;
            }}
            position={[st.x, -0.15, st.z]}
          >
            <planeGeometry args={[0.045, 2.2]} />
            <meshBasicMaterial
              color={st.color}
              transparent
              opacity={0.1}
              blending={THREE.AdditiveBlending}
              depthWrite={false}
            />
          </mesh>
        ))}
      </group>
    </>
  );
}

class WaveformErrorBoundary extends Component<
  { fallback: ReactNode; children: ReactNode },
  { hasError: boolean }
> {
  state = { hasError: false };
  static getDerivedStateFromError() {
    return { hasError: true };
  }
  render() {
    return this.state.hasError ? this.props.fallback : this.props.children;
  }
}

export function SpatialWaveform({
  theme,
  isPlaying,
  isMuted,
  reducedMotion,
}: SpatialWaveformProps) {
  const isMobileViewport =
    typeof window !== 'undefined' && window.innerWidth < 768;

  const fallback = (
    <div
      aria-hidden="true"
      className="soniq-waveform-bg"
      style={{
        background:
          theme === 'light'
            ? 'radial-gradient(circle at 28% 50%, rgba(34,211,238,0.14), transparent 55%)'
            : 'radial-gradient(circle at 28% 50%, rgba(34,211,238,0.18), transparent 55%)',
      }}
    />
  );

  return (
    <WaveformErrorBoundary fallback={fallback}>
      <div className="soniq-waveform-bg" aria-hidden="true">
        <Canvas
          dpr={isMobileViewport ? [1, 1.25] : [1, 1.5]}
          camera={{ position: [0.55, 0.95, 8.4], fov: 38, near: 0.1, far: 60 }}
          gl={{
            antialias: true,
            alpha: true,
            powerPreference: 'high-performance',
          }}
        >
          <SpeakerWaveScene
            theme={theme}
            isPlaying={isPlaying}
            isMuted={isMuted}
            reducedMotion={reducedMotion}
          />
        </Canvas>
      </div>
    </WaveformErrorBoundary>
  );
}
