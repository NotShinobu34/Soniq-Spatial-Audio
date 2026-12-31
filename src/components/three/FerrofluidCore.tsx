import { useEffect, useMemo, useRef, type MutableRefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { FrequencyBands } from '../../lib/audioEngine';

interface FerrofluidCoreProps {
  themeMixTarget: number;
  isPlaying: boolean;
  bpm: number;
  spatialEnabled: boolean;
  dynamicPrimaryHex: string;
  dynamicSecondaryHex: string;
  audioBandsRef: MutableRefObject<FrequencyBands>;
  scrollIntensityRef: MutableRefObject<number>;
  reducedMotion: boolean;
}

const VERTEX_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uBass;
  uniform float uAudioEnergy;
  uniform float uScrollIntensity;
  uniform float uMotionScale;
  uniform float uIsPlaying;

  varying vec3 vNormalWorld;
  varying vec3 vViewDir;
  varying float vDisplacement;

  float acousticWave(vec3 p, float t, float bass, float energy, float scrollAmp, float playingMix) {
    float kickPulse = pow(clamp(bass, 0.0, 1.0), 1.12);
    float activeAmp = 0.08 + kickPulse * 0.24 + energy * 0.065 + scrollAmp * 0.085;
    float amp = mix(0.08, activeAmp, playingMix) * uMotionScale;
    float w1 = sin(p.x * 3.8 + t * 2.1) * cos(p.y * 3.4 - t * 1.7);
    float w2 = sin(p.z * 4.6 + t * 2.6) * sin(p.x * 2.9 + p.y * 2.4 + t * 1.4);
    float w3 = cos(length(p.xy) * 5.5 - t * 3.2) * 0.55;
    return (w1 * 0.5 + w2 * 0.35 + w3 * 0.35) * amp;
  }

  void main() {
    vec3 pos = position;
    vec3 nrm = normalize(normal);

    float d = acousticWave(pos, uTime, uBass, uAudioEnergy, uScrollIntensity, uIsPlaying);
    vec3 displaced = pos + nrm * d;

    // Finite-difference normal perturbation for crisp liquid-chrome reflections
    float eps = 0.04;
    vec3 tangent = normalize(cross(nrm, abs(nrm.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0)));
    vec3 bitangent = normalize(cross(nrm, tangent));

    float dT = acousticWave(pos + tangent * eps, uTime, uBass, uAudioEnergy, uScrollIntensity, uIsPlaying);
    float dB = acousticWave(pos + bitangent * eps, uTime, uBass, uAudioEnergy, uScrollIntensity, uIsPlaying);

    vec3 displacedT = (pos + tangent * eps) + nrm * dT;
    vec3 displacedB = (pos + bitangent * eps) + nrm * dB;
    vec3 perturbedNormal = normalize(cross(displacedT - displaced, displacedB - displaced));
    vec3 blendedNormal = normalize(mix(nrm, perturbedNormal, 0.72));

    vec4 worldPos = modelMatrix * vec4(displaced, 1.0);
    vNormalWorld = normalize(mat3(modelMatrix) * blendedNormal);
    vViewDir = normalize(cameraPosition - worldPos.xyz);
    vDisplacement = d;

    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`;

const FRAGMENT_SHADER = /* glsl */ `
  uniform float uThemeMix;
  uniform float uBass;
  uniform float uTreble;
  uniform float uAudioEnergy;
  uniform float uSpatialActive;
  uniform vec3 uRimColorA;
  uniform vec3 uRimColorB;

  varying vec3 vNormalWorld;
  varying vec3 vViewDir;
  varying float vDisplacement;

  void main() {
    vec3 N = normalize(vNormalWorld);
    vec3 V = normalize(vViewDir);
    vec3 R = reflect(-V, N);

    float fresnel = pow(1.0 - max(dot(N, V), 0.0), 2.8);

    // Studio key & rim directional highlights
    vec3 keyDir = normalize(vec3(0.65, 0.85, 0.7));
    vec3 rimDirA = normalize(vec3(-0.85, 0.35, -0.5));
    vec3 rimDirB = normalize(vec3(0.8, -0.55, -0.4));

    float keySpec = pow(max(dot(R, keyDir), 0.0), 36.0);
    float softSpec = pow(max(dot(N, keyDir), 0.0), 4.0);
    float rimEmerald = pow(max(dot(N, rimDirA), 0.0), 2.2) * (0.55 + fresnel * 0.9);
    float rimViolet = pow(max(dot(N, rimDirB), 0.0), 2.4) * (0.45 + fresnel * 0.85);

    // Horizon studio reflection band for liquid-chrome feel
    float horizon = smoothstep(-0.35, 0.55, R.y);

    vec3 darkBase = mix(vec3(0.035, 0.04, 0.055), vec3(0.14, 0.16, 0.21), horizon);
    vec3 lightBase = mix(vec3(0.58, 0.63, 0.72), vec3(0.95, 0.96, 0.99), horizon);
    vec3 chromeBase = mix(darkBase, lightBase, uThemeMix);

    vec3 rimA = uRimColorA;
    vec3 rimB = uRimColorB;

    float trebleBoost = clamp(uTreble, 0.0, 1.0);
    float crestGlow = smoothstep(0.015, 0.09, vDisplacement) * (0.4 + uBass * 0.75 + uAudioEnergy * 0.45);
    vec3 color = chromeBase;
    color += vec3(1.0) * keySpec * mix(0.9, 0.75, uThemeMix);
    color += vec3(0.75, 0.82, 0.9) * softSpec * mix(0.18, 0.25, uThemeMix);
    color += rimA * (rimEmerald * (0.65 + trebleBoost * 1.45 + uAudioEnergy * 0.35) + crestGlow * 0.65);
    color += rimB * (rimViolet * (0.5 + trebleBoost * 1.25 + uSpatialActive * 0.35));
    color += mix(rimA, rimB, 0.35) * fresnel * (0.32 + trebleBoost * 0.6 + uAudioEnergy * 0.25);

    gl_FragColor = vec4(color, 1.0);
  }
`;

export function FerrofluidCore({
  themeMixTarget,
  isPlaying,
  bpm,
  spatialEnabled,
  dynamicPrimaryHex,
  dynamicSecondaryHex,
  audioBandsRef,
  scrollIntensityRef,
  reducedMotion,
}: FerrofluidCoreProps) {
  const materialRef = useRef<THREE.ShaderMaterial>(null);
  const meshRef = useRef<THREE.Mesh>(null);
  const targetColorA = useMemo(() => new THREE.Color('#10b981'), []);
  const targetColorB = useMemo(() => new THREE.Color('#8b5cf6'), []);

  useEffect(() => {
    targetColorA.set(dynamicPrimaryHex);
  }, [dynamicPrimaryHex, targetColorA]);

  useEffect(() => {
    targetColorB.set(dynamicSecondaryHex);
  }, [dynamicSecondaryHex, targetColorB]);

  const geometry = useMemo(() => new THREE.IcosahedronGeometry(0.72, 5), []);

  const uniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uBass: { value: 0 },
      uTreble: { value: 0 },
      uAudioEnergy: { value: 0.1 },
      uScrollIntensity: { value: 0 },
      uThemeMix: { value: themeMixTarget },
      uMotionScale: { value: reducedMotion ? 0.15 : 1.0 },
      uIsPlaying: { value: isPlaying ? 1.0 : 0.0 },
      uSpatialActive: { value: spatialEnabled ? 1.0 : 0.0 },
      uRimColorA: { value: new THREE.Color(dynamicPrimaryHex) },
      uRimColorB: { value: new THREE.Color(dynamicSecondaryHex) },
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  useEffect(() => {
    return () => {
      geometry.dispose();
      materialRef.current?.dispose();
    };
  }, [geometry]);

  useFrame((_, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    const mat = materialRef.current;
    if (!mat) return;

    const bands = audioBandsRef.current;
    const speedBoost = isPlaying ? 1.0 + (bpm / 120) * 0.95 : 0.35;
    if (!reducedMotion) {
      mat.uniforms.uTime.value += dt * speedBoost;
    }

    mat.uniforms.uIsPlaying.value = THREE.MathUtils.lerp(
      mat.uniforms.uIsPlaying.value,
      isPlaying ? 1.0 : 0.0,
      0.12
    );
    mat.uniforms.uBass.value = THREE.MathUtils.lerp(
      mat.uniforms.uBass.value,
      isPlaying ? bands.bass : 0,
      0.28
    );
    mat.uniforms.uTreble.value = THREE.MathUtils.lerp(
      mat.uniforms.uTreble.value,
      isPlaying ? bands.treble : 0,
      0.24
    );
    mat.uniforms.uAudioEnergy.value = THREE.MathUtils.lerp(
      mat.uniforms.uAudioEnergy.value,
      isPlaying ? bands.energy : 0,
      0.18
    );
    mat.uniforms.uScrollIntensity.value = THREE.MathUtils.lerp(
      mat.uniforms.uScrollIntensity.value,
      scrollIntensityRef.current,
      0.12
    );
    mat.uniforms.uThemeMix.value = THREE.MathUtils.lerp(
      mat.uniforms.uThemeMix.value,
      themeMixTarget,
      0.08
    );
    mat.uniforms.uMotionScale.value = THREE.MathUtils.lerp(
      mat.uniforms.uMotionScale.value,
      reducedMotion ? 0.12 : 1.0,
      0.1
    );
    mat.uniforms.uSpatialActive.value = THREE.MathUtils.lerp(
      mat.uniforms.uSpatialActive.value,
      spatialEnabled ? 1.0 : 0.0,
      0.1
    );
    (mat.uniforms.uRimColorA.value as THREE.Color).lerp(targetColorA, 0.08);
    (mat.uniforms.uRimColorB.value as THREE.Color).lerp(targetColorB, 0.08);

    if (meshRef.current) {
      const kickScale =
        !isPlaying || reducedMotion
          ? 1.0
          : 1.0 + mat.uniforms.uBass.value * 0.11;
      meshRef.current.scale.setScalar(kickScale);

      if (!reducedMotion) {
        if (isPlaying) {
          meshRef.current.rotation.y += dt * (0.55 + bands.mid * 0.45);
          meshRef.current.rotation.x += dt * (0.2 + bands.treble * 0.18);
        } else {
          meshRef.current.rotation.y += dt * 0.12;
        }
      }
    }
  });

  return (
    <mesh ref={meshRef} geometry={geometry}>
      <shaderMaterial
        ref={materialRef}
        vertexShader={VERTEX_SHADER}
        fragmentShader={FRAGMENT_SHADER}
        uniforms={uniforms}
      />
    </mesh>
  );
}
