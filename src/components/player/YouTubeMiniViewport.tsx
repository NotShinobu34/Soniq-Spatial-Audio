import { useEffect, useRef } from 'react';
import { ExternalLink, Youtube } from 'lucide-react';
import type { Track } from '../../types/soniq';
import { youtubePlayerBridge } from '../../lib/youtubePlayer';

interface YouTubeMiniViewportProps {
  activeTrack: Track | null;
  visible: boolean;
}

/**
 * Persistent visible official YouTube IFrame container (212x119 >= 200x113 min)
 * so YouTube Music search results play full-length officially without unmounting
 * across navigation or hiding behind display:none.
 */
export function YouTubeMiniViewport({
  activeTrack,
  visible,
}: YouTubeMiniViewportProps) {
  const hostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    youtubePlayerBridge.attachContainer(hostRef.current);
  }, []);

  const isYtActive = Boolean(visible && activeTrack?.provider === 'ytmusic');

  return (
    <aside
      aria-label="Official YouTube Music player viewport"
      aria-hidden={!isYtActive}
      className={`fixed right-3 sm:right-5 bottom-[96px] sm:bottom-[92px] z-30 w-[212px] rounded-xl border overflow-hidden shadow-2xl transition-opacity duration-200 ${
        isYtActive
          ? 'opacity-100 pointer-events-auto'
          : 'opacity-0 pointer-events-none -z-50'
      }`}
      style={{
        backgroundColor: 'var(--bg-surface-elevated)',
        borderColor: 'var(--border-strong)',
      }}
    >
      <div
        className="flex items-center justify-between px-2.5 py-1.5 border-b text-[10px] font-mono-tabular"
        style={{ borderColor: 'var(--border-hairline)' }}
      >
        <span
          className="inline-flex items-center gap-1"
          style={{ color: 'var(--text-secondary)' }}
        >
          <Youtube className="size-3 text-rose-500" aria-hidden="true" />
          <span>YT Music Player</span>
        </span>
        {activeTrack?.permalinkUrl && (
          <a
            href={activeTrack.permalinkUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 hover:underline"
            style={{ color: 'var(--accent-dynamic)' }}
          >
            <span>Open</span>
            <ExternalLink className="size-2.5" aria-hidden="true" />
          </a>
        )}
      </div>
      <div ref={hostRef} className="w-[212px] h-[119px] bg-black" />
    </aside>
  );
}
