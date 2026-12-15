import { useEffect, useState } from 'react';
import { Disc3 } from 'lucide-react';

interface TrackArtworkProps {
  gradient: string;
  artworkUrl?: string;
  title: string;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  isActive?: boolean;
  isPlaying?: boolean;
  className?: string;
}

const SIZE_CLASSES = {
  xs: 'size-10 rounded-lg',
  sm: 'size-12 rounded-xl',
  md: 'size-14 rounded-xl',
  lg: 'w-full aspect-square rounded-2xl',
  xl: 'size-36 sm:size-44 rounded-2xl',
} as const;

export function TrackArtwork({
  gradient,
  artworkUrl,
  title,
  size = 'sm',
  isActive = false,
  isPlaying = false,
  className = '',
}: TrackArtworkProps) {
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    setImgError(false);
  }, [artworkUrl]);

  const showImage = Boolean(artworkUrl && !imgError);

  return (
    <div
      className={`relative overflow-hidden shrink-0 border flex items-center justify-center shadow-sm ${SIZE_CLASSES[size]} ${className}`}
      style={{
        background: gradient,
        borderColor: 'var(--border-hairline)',
      }}
      aria-label={showImage ? undefined : `${title} artwork`}
    >
      {showImage ? (
        <img
          src={artworkUrl}
          alt={`${title} cover art`}
          loading="lazy"
          crossOrigin="anonymous"
          onError={() => setImgError(true)}
          className="w-full h-full object-cover"
        />
      ) : (
        <div
          aria-hidden="true"
          className={`w-[68%] h-[68%] rounded-full border border-white/25 bg-black/20 flex items-center justify-center backdrop-blur-[2px] ${
            isActive && isPlaying
              ? 'fallback-vinyl-spin motion-reduce:animate-none'
              : ''
          }`}
        >
          <Disc3 className="w-[46%] h-[46%] text-white/85" aria-hidden="true" />
        </div>
      )}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-linear-to-b from-white/20 via-transparent to-black/25"
      />
    </div>
  );
}
