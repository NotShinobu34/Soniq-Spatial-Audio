interface EqualizerBarsProps {
  isPlaying: boolean;
  reducedMotion: boolean;
}

export function EqualizerBars({ isPlaying, reducedMotion }: EqualizerBarsProps) {
  const animate = isPlaying && !reducedMotion;

  return (
    <span
      className="inline-flex items-end justify-center gap-[2px] h-3.5 w-4"
      aria-hidden="true"
    >
      <span
        className={`w-[3px] h-full origin-bottom rounded-full ${
          animate ? 'eq-bar-1' : ''
        }`}
        style={{
          backgroundColor: 'var(--accent-emerald)',
          transform: animate ? undefined : 'scaleY(0.55)',
        }}
      />
      <span
        className={`w-[3px] h-full origin-bottom rounded-full ${
          animate ? 'eq-bar-2' : ''
        }`}
        style={{
          backgroundColor: 'var(--accent-emerald)',
          transform: animate ? undefined : 'scaleY(0.9)',
        }}
      />
      <span
        className={`w-[3px] h-full origin-bottom rounded-full ${
          animate ? 'eq-bar-3' : ''
        }`}
        style={{
          backgroundColor: 'var(--accent-emerald)',
          transform: animate ? undefined : 'scaleY(0.42)',
        }}
      />
    </span>
  );
}
