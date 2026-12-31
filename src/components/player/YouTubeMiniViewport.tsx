import { useEffect, useRef } from 'react';
import { ExternalLink, Youtube } from 'lucide-react';
import type { Track } from '../../types/soniq';
import { youtubePlayerBridge } from '../../lib/youtubePlayer';

interface YouTubeMiniViewportProps {
  activeTrack: Track | null;
  visible: boolean;
}

export const YOUTUBE_MIN_COMPLIANT_PX = 200;

/**
 * Compliant visible official YouTube IFrame container.
 *
 * Phase 14.6 compliance fix: resized from 212x119 (below YouTube's official
 * 200x200 minimum) to responsive >= 280x200 on mobile and 480x270 on desktop
 * so native player controls and YouTube branding remain fully visible and
 * unobstructed without off-screen or hidden playback.
 */
export function YouTubeMiniViewport({
  activeTrack,
  visible,
}: YouTubeMiniViewportProps) {
  const hostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    youtubePlayerBridge.attachContainer(hostRef.current);
    const onVisibility = () => {
      // Never permit hidden/background YouTube playback; never auto-resume on return.
      if (document.hidden) {
        youtubePlayerBridge.pause();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  useEffect(() => {
    if (!visible && activeTrack?.provider === 'youtube') {
      youtubePlayerBridge.pause();
    }
  }, [visible, activeTrack?.provider]);

  const isYtActive = Boolean(
    visible &&
      (activeTrack?.provider === 'youtube' || activeTrack?.provider === 'ytmusic')
  );
  const label =
    activeTrack?.provider === 'youtube' ? 'YouTube Player' : 'YT Music Player';

  return (
    <aside
      aria-label="Official YouTube player viewport"
      aria-hidden={!isYtActive}
      className={`fixed right-2 sm:right-5 bottom-[96px] sm:bottom-[92px] z-30 w-[280px] sm:w-[356px] md:w-[400px] lg:w-[480px] rounded-xl border overflow-hidden shadow-2xl transition-opacity duration-200 ${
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
          <span>{label}</span>
        </span>
        {activeTrack?.permalinkUrl && (
          <a
            href={activeTrack.permalinkUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 hover:underline"
            style={{ color: 'var(--accent-dynamic)' }}
          >
            <span>Watch on YouTube</span>
            <ExternalLink className="size-2.5" aria-hidden="true" />
          </a>
        )}
      </div>
      <div
        ref={hostRef}
        data-youtube-viewport="true"
        className="w-[280px] h-[200px] sm:w-[356px] sm:h-[200px] md:w-[400px] md:h-[225px] lg:w-[480px] lg:h-[270px] bg-black"
      />
    </aside>
  );
}
