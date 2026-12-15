import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import Lenis from 'lenis';
import { AnimatePresence, motion } from 'motion/react';
import {
  audioEngine,
  DEFAULT_EQ_SETTINGS,
  type EqSettings,
} from './lib/audioEngine';
import {
  extractDominantAccent,
  interpolateDynamicAccentCss,
  type DynamicAccent,
} from './lib/colorExtractor';
import {
  createTrackFromLocalFile,
  fetchSyncedLyrics,
  fetchTrendingTracks,
  resolveOfficialAudioStream,
} from './lib/musicService';
import { BentoChapter } from './components/chapters/BentoChapter';
import { EngineChapter } from './components/chapters/EngineChapter';
import { HeroChapter } from './components/chapters/HeroChapter';
import { SandboxChapter } from './components/chapters/SandboxChapter';
import { WebPlayerShell } from './components/player/WebPlayerShell';
import { SceneCanvas } from './components/three/SceneCanvas';
import { Navbar } from './components/ui/Navbar';
import { TRACKS } from './data/tracks';
import { useDocumentVisible } from './hooks/useDocumentVisible';
import { useReducedMotion } from './hooks/useReducedMotion';
import type {
  AppMode,
  MoodPromptId,
  PlaylistId,
  RepeatMode,
  ScrollState,
  ThemeMode,
  Track,
  TrackId,
} from './types/soniq';

gsap.registerPlugin(ScrollTrigger);

const LIKED_STORAGE_KEY = 'soniq-liked-tracks';
const PLAYER_STATE_STORAGE_KEY = 'soniq-player-state';
const STUDIO_TRACK_IDS = new Set<TrackId>(TRACKS.map((t) => t.id));
const DEFAULT_QUEUE_IDS: TrackId[] = TRACKS.map((t) => t.id);

interface PersistedPlayerState {
  activePlaylistId?: PlaylistId;
  queueIds?: TrackId[];
  shuffle?: boolean;
  repeat?: RepeatMode;
  automixEnabled?: boolean;
  volume?: number;
  spatialEnabled?: boolean;
  eq?: Partial<EqSettings>;
}

function readPersistedLikedIds(): Set<TrackId> {
  if (typeof window === 'undefined') {
    return new Set<TrackId>();
  }
  try {
    const raw = window.localStorage.getItem(LIKED_STORAGE_KEY);
    if (!raw) return new Set<TrackId>();
    const parsed = JSON.parse(raw) as unknown;
    if (Array.isArray(parsed)) {
      const valid = parsed.filter(
        (id): id is TrackId =>
          typeof id === 'string' && !id.startsWith('local-')
      );
      return new Set<TrackId>(valid);
    }
  } catch {
    // Ignore storage read failure
  }
  return new Set<TrackId>();
}

function readPersistedPlayerState(): PersistedPlayerState {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(PLAYER_STATE_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as PersistedPlayerState;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function getChapterFromProgress(progress: number): number {
  if (progress < 0.25) return 0;
  if (progress < 0.5) return 1;
  if (progress < 0.8) return 2;
  return 3;
}

export default function App() {
  const reducedMotion = useReducedMotion();
  const isVisible = useDocumentVisible();
  const initialPlayerState = useMemo(() => readPersistedPlayerState(), []);

  const [theme, setTheme] = useState<ThemeMode>(() => {
    if (typeof document !== 'undefined') {
      const attr = document.documentElement.getAttribute('data-theme');
      if (attr === 'light' || attr === 'dark') return attr;
    }
    return 'dark';
  });

  const [appMode, setAppMode] = useState<AppMode>('showcase');
  const [stageMode, setStageMode] = useState(false);

  const [catalogTracks, setCatalogTracks] = useState<Track[]>(() => TRACKS);
  const [trendingTracks, setTrendingTracks] = useState<Track[]>([]);
  const [localTracks, setLocalTracks] = useState<Track[]>([]);
  const [isLoadingTrending, setIsLoadingTrending] = useState(true);
  const [lyricsLoading, setLyricsLoading] = useState(false);
  const [playbackNotice, setPlaybackNotice] = useState<string | null>(null);

  const [selectedMoodId, setSelectedMoodId] =
    useState<MoodPromptId>('deep-focus');

  // Strict Zero Autoplay Rule: initial playback is always stopped with null currentTrack
  const [activeTrackId, setActiveTrackId] = useState<TrackId | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTimeSec, setCurrentTimeSec] = useState(0);

  const [activePlaylistId, setActivePlaylistId] = useState<PlaylistId>(
    () => initialPlayerState.activePlaylistId ?? 'midnight-coding'
  );
  const [queueIds, setQueueIds] = useState<TrackId[]>(() => {
    const persisted = initialPlayerState.queueIds?.filter((id) =>
      STUDIO_TRACK_IDS.has(id)
    );
    return persisted && persisted.length > 0 ? persisted : DEFAULT_QUEUE_IDS;
  });
  const [likedTrackIds, setLikedTrackIds] = useState<Set<TrackId>>(() =>
    readPersistedLikedIds()
  );

  const [spatialEnabled, setSpatialEnabled] = useState(
    () => initialPlayerState.spatialEnabled ?? true
  );
  const [shuffle, setShuffle] = useState(
    () => initialPlayerState.shuffle ?? false
  );
  const [repeat, setRepeat] = useState<RepeatMode>(
    () => initialPlayerState.repeat ?? 'all'
  );
  const [automixEnabled, setAutomixEnabled] = useState<boolean>(
    () => initialPlayerState.automixEnabled ?? true
  );
  const [volume, setVolume] = useState(() =>
    typeof initialPlayerState.volume === 'number'
      ? Math.max(0, Math.min(1, initialPlayerState.volume))
      : 0.72
  );
  const [eq, setEq] = useState<EqSettings>(() => ({
    subBass60:
      typeof initialPlayerState.eq?.subBass60 === 'number'
        ? initialPlayerState.eq.subBass60
        : DEFAULT_EQ_SETTINGS.subBass60,
    bass230:
      typeof initialPlayerState.eq?.bass230 === 'number'
        ? initialPlayerState.eq.bass230
        : DEFAULT_EQ_SETTINGS.bass230,
    mid910:
      typeof initialPlayerState.eq?.mid910 === 'number'
        ? initialPlayerState.eq.mid910
        : DEFAULT_EQ_SETTINGS.mid910,
    presence3k6:
      typeof initialPlayerState.eq?.presence3k6 === 'number'
        ? initialPlayerState.eq.presence3k6
        : DEFAULT_EQ_SETTINGS.presence3k6,
    brilliance14k:
      typeof initialPlayerState.eq?.brilliance14k === 'number'
        ? initialPlayerState.eq.brilliance14k
        : DEFAULT_EQ_SETTINGS.brilliance14k,
  }));
  const [dynamicAccent, setDynamicAccent] = useState<DynamicAccent>({
    primaryHex: '#10B981',
    secondaryHex: '#8B5CF6',
  });
  const [isMuted, setIsMuted] = useState(
    () => initialPlayerState.volume === 0
  );
  const [activeChapter, setActiveChapter] = useState(0);

  const mainRef = useRef<HTMLDivElement>(null);
  const lenisRef = useRef<Lenis | null>(null);
  const scrollProgressRef = useRef<HTMLDivElement>(null);
  const scrollStateRef = useRef<ScrollState>({
    progress: 0,
    velocity: 0,
    chapter: 0,
  });
  const objectUrlsRef = useRef<string[]>([]);
  const preloadedForTrackRef = useRef<string | null>(null);
  const crossfadedForTrackRef = useRef<string | null>(null);
  const noticeTimerRef = useRef<number | null>(null);
  const playRequestIdRef = useRef<number>(0);

  const showNotice = useCallback((msg: string) => {
    setPlaybackNotice(msg);
    if (noticeTimerRef.current !== null) {
      window.clearTimeout(noticeTimerRef.current);
    }
    noticeTimerRef.current = window.setTimeout(() => {
      setPlaybackNotice(null);
      noticeTimerRef.current = null;
    }, 4500);
  }, []);

  const tracksById = useMemo(
    () => new Map(catalogTracks.map((t) => [t.id, t])),
    [catalogTracks]
  );

  // Showcase 3-track list (prefers Audius streams when loaded, falls back to catalog preview)
  const orderedShowcaseTracks = useMemo(() => {
    const source = trendingTracks.length >= 3 ? trendingTracks : TRACKS;
    return [...source]
      .sort(
        (a, b) =>
          b.moodAffinity[selectedMoodId] - a.moodAffinity[selectedMoodId]
      )
      .slice(0, 3);
  }, [selectedMoodId, trendingTracks]);

  const activeTrack = useMemo(
    () => (activeTrackId ? tracksById.get(activeTrackId) ?? null : null),
    [activeTrackId, tracksById]
  );

  const playableTracks = useMemo(
    () => catalogTracks.filter((t) => Boolean(t.audioUrl)),
    [catalogTracks]
  );

  const canPlay = Boolean(activeTrack?.audioUrl) || playableTracks.length > 0;

  const registerTracks = useCallback((incoming: Track[]) => {
    if (incoming.length === 0) return;
    setCatalogTracks((prev) => {
      const existing = new Set(prev.map((t) => t.id));
      const additions = incoming.filter((t) => !existing.has(t.id));
      return additions.length > 0 ? [...prev, ...additions] : prev;
    });
  }, []);

  // Fetch Audius trending tracks on initial load (never autoplays)
  useEffect(() => {
    const controller = new AbortController();
    setIsLoadingTrending(true);

    fetchTrendingTracks(20, controller.signal)
      .then((fetched) => {
        if (controller.signal.aborted) return;
        if (fetched.length > 0) {
          setTrendingTracks(fetched);
          registerTracks(fetched);
          setQueueIds((prev) =>
            prev.some((id) => !STUDIO_TRACK_IDS.has(id))
              ? prev
              : fetched.map((t) => t.id)
          );
        }
      })
      .catch(() => {
        // Offline / network error: no synthetic fallback
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setIsLoadingTrending(false);
        }
      });

    return () => controller.abort();
  }, [registerTracks]);

  // Fetch millisecond-synced lyrics from LRCLIB whenever activeTrack changes
  useEffect(() => {
    if (!activeTrack) {
      setLyricsLoading(false);
      return;
    }
    if (
      activeTrack.lyricsSource === 'lrclib-synced' ||
      activeTrack.lyricsSource === 'lrclib-plain'
    ) {
      setLyricsLoading(false);
      return;
    }

    const controller = new AbortController();
    setLyricsLoading(true);
    const targetId = activeTrack.id;

    fetchSyncedLyrics(
      activeTrack.title,
      activeTrack.artist,
      activeTrack.durationSec,
      controller.signal
    )
      .then((result) => {
        if (controller.signal.aborted || result.lines.length === 0) return;
        const nextSource =
          result.source === 'none' ? 'studio' : result.source;

        setCatalogTracks((prev) =>
          prev.map((t) =>
            t.id === targetId
              ? { ...t, lyrics: result.lines, lyricsSource: nextSource }
              : t
          )
        );
        setTrendingTracks((prev) =>
          prev.map((t) =>
            t.id === targetId
              ? { ...t, lyrics: result.lines, lyricsSource: nextSource }
              : t
          )
        );
        setLocalTracks((prev) =>
          prev.map((t) =>
            t.id === targetId
              ? { ...t, lyrics: result.lines, lyricsSource: nextSource }
              : t
          )
        );
      })
      .catch(() => {
        // Ignore abort / offline error
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLyricsLoading(false);
        }
      });

    return () => controller.abort();
  }, [activeTrack]);

  // Revoke local object URLs and timers on unmount
  useEffect(() => {
    return () => {
      if (noticeTimerRef.current !== null) {
        window.clearTimeout(noticeTimerRef.current);
      }
      for (const url of objectUrlsRef.current) {
        URL.revokeObjectURL(url);
      }
      audioEngine.stop();
    };
  }, []);

  // Sync theme attribute and localStorage
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    try {
      window.localStorage.setItem('soniq-theme', theme);
    } catch {
      // ignore storage failure in private modes
    }
  }, [theme]);

  // Persist liked songs to localStorage
  useEffect(() => {
    try {
      const persistable = Array.from(likedTrackIds).filter(
        (id) => !id.startsWith('local-')
      );
      window.localStorage.setItem(
        LIKED_STORAGE_KEY,
        JSON.stringify(persistable)
      );
    } catch {
      // ignore storage failure
    }
  }, [likedTrackIds]);

  // Persist player preferences to localStorage (never auto-starts a track)
  useEffect(() => {
    try {
      const persistableQueue = queueIds.filter((id) =>
        STUDIO_TRACK_IDS.has(id)
      );
      const payload: PersistedPlayerState = {
        activePlaylistId,
        queueIds:
          persistableQueue.length > 0 ? persistableQueue : DEFAULT_QUEUE_IDS,
        shuffle,
        repeat,
        automixEnabled,
        volume,
        spatialEnabled,
        eq,
      };
      window.localStorage.setItem(
        PLAYER_STATE_STORAGE_KEY,
        JSON.stringify(payload)
      );
    } catch {
      // ignore storage failure
    }
  }, [
    activePlaylistId,
    automixEnabled,
    eq,
    queueIds,
    repeat,
    shuffle,
    spatialEnabled,
    volume,
  ]);

  // Dynamic Album-Art Accent Extraction (16x16 offscreen canvas) -> CSS + 3D rim light
  useEffect(() => {
    const fallbackA = activeTrack?.accentHex ?? '#10B981';
    const fallbackB = activeTrack?.secondaryHex ?? '#8B5CF6';

    let cancelled = false;
    extractDominantAccent(
      activeTrack?.artworkUrl,
      fallbackA,
      fallbackB
    ).then((accent) => {
      if (cancelled) return;
      setDynamicAccent(accent);
      interpolateDynamicAccentCss(
        accent.primaryHex,
        accent.secondaryHex,
        reducedMotion
      );
    });
    return () => {
      cancelled = true;
    };
  }, [
    activeTrack?.accentHex,
    activeTrack?.artworkUrl,
    activeTrack?.id,
    activeTrack?.secondaryHex,
    reducedMotion,
  ]);

  // Keep audioEngine gain, EQ & spatial settings synchronized without creating AudioContext
  useEffect(() => {
    audioEngine.setVolume(volume * 0.4);
  }, [volume]);

  useEffect(() => {
    audioEngine.setEq(eq);
  }, [eq]);

  useEffect(() => {
    audioEngine.setSpatialEnabled(spatialEnabled);
  }, [spatialEnabled]);

  const handleToggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  // Lenis + GSAP ScrollTrigger Choreography (only active in Showcase mode)
  useEffect(() => {
    if (appMode !== 'showcase') return;
    const mainEl = mainRef.current;
    if (!mainEl) return;

    const updateProgress = (progress: number, velocity = 0) => {
      const clamped = Math.max(0, Math.min(1, progress));
      scrollStateRef.current.progress = clamped;
      scrollStateRef.current.velocity = velocity;

      if (scrollProgressRef.current) {
        scrollProgressRef.current.style.transform = `scaleX(${clamped.toFixed(4)})`;
      }

      const nextChapter = getChapterFromProgress(clamped);
      if (scrollStateRef.current.chapter !== nextChapter) {
        scrollStateRef.current.chapter = nextChapter;
        setActiveChapter(nextChapter);
      }
    };

    if (reducedMotion) {
      lenisRef.current = null;
      const onNativeScroll = () => {
        const maxScroll = Math.max(
          1,
          document.documentElement.scrollHeight - window.innerHeight
        );
        updateProgress(window.scrollY / maxScroll, 0);
      };
      onNativeScroll();
      window.addEventListener('scroll', onNativeScroll, { passive: true });
      return () => window.removeEventListener('scroll', onNativeScroll);
    }

    const lenis = new Lenis({
      duration: 1.15,
      easing: (t) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
      smoothWheel: true,
    });
    lenisRef.current = lenis;

    lenis.on('scroll', () => {
      scrollStateRef.current.velocity = lenis.velocity;
      ScrollTrigger.update();
    });

    const tickLenis = (timeSec: number) => {
      lenis.raf(timeSec * 1000);
    };
    gsap.ticker.add(tickLenis);
    gsap.ticker.lagSmoothing(0);

    const trigger = ScrollTrigger.create({
      trigger: mainEl,
      start: 'top top',
      end: 'bottom bottom',
      scrub: true,
      onUpdate: (self) => {
        updateProgress(self.progress, scrollStateRef.current.velocity);
      },
    });

    ScrollTrigger.refresh();

    return () => {
      trigger.kill();
      gsap.ticker.remove(tickLenis);
      lenis.destroy();
      lenisRef.current = null;
    };
  }, [appMode, reducedMotion]);

  const getNextTrackInQueue = useCallback(
    (dir: 1 | -1): Track | null => {
      if (!activeTrack) return null;
      const streamableQueue = queueIds.filter((id) =>
        Boolean(tracksById.get(id)?.audioUrl)
      );
      if (streamableQueue.length === 0) return null;

      if (shuffle && streamableQueue.length > 1) {
        const candidates = streamableQueue.filter((id) => id !== activeTrack.id);
        const pick = candidates[Math.floor(Math.random() * candidates.length)];
        return tracksById.get(pick) ?? null;
      }

      const idx = streamableQueue.indexOf(activeTrack.id);
      const safeIdx = idx >= 0 ? idx : 0;
      const rawNext = safeIdx + dir;

      if (repeat === 'off' && (rawNext < 0 || rawNext >= streamableQueue.length)) {
        return null;
      }

      const nextIdx = (rawNext + streamableQueue.length) % streamableQueue.length;
      return tracksById.get(streamableQueue[nextIdx]) ?? null;
    },
    [activeTrack, queueIds, repeat, shuffle, tracksById]
  );

  const startTrackWithStreamResolution = useCallback(
    (track: Track) => {
      audioEngine.prepareOnUserGesture();
      setActiveTrackId(track.id);
      setCurrentTimeSec(0);
      setIsPlaying(true);

      if (track.source === 'local') {
        const started = audioEngine.start(track);
        setIsPlaying(started);
        return;
      }

      playRequestIdRef.current += 1;
      const reqId = playRequestIdRef.current;

      void resolveOfficialAudioStream(track, 2500).then(
        ({ streamUrl, isFullStream }) => {
          if (playRequestIdRef.current !== reqId) return;
          if (!streamUrl) {
            audioEngine.stop();
            setIsPlaying(false);
            showNotice(
              `No playable stream found for "${track.title}". Import local MP3/WAV/FLAC or try another song.`
            );
            return;
          }

          const resolvedTrack: Track = {
            ...track,
            audioUrl: streamUrl,
            bitrate: isFullStream
              ? 'FULL OFFICIAL STREAM'
              : 'OFFICIAL 30S PREVIEW',
          };

          setCatalogTracks((prev) =>
            prev.map((t) => (t.id === track.id ? resolvedTrack : t))
          );
          setTrendingTracks((prev) =>
            prev.map((t) => (t.id === track.id ? resolvedTrack : t))
          );

          const started = audioEngine.start(resolvedTrack);
          setIsPlaying(started);
        }
      );
    },
    [showNotice]
  );

  const advanceTrackOnEnd = useCallback(() => {
    if (!activeTrack) {
      setIsPlaying(false);
      return;
    }
    if (repeat === 'one') {
      audioEngine.seek(0);
      const ok = audioEngine.start(activeTrack);
      setIsPlaying(ok);
      setCurrentTimeSec(0);
      return;
    }
    const next = getNextTrackInQueue(1);
    if (!next) {
      setIsPlaying(false);
      audioEngine.stop();
      setCurrentTimeSec(0);
      return;
    }
    startTrackWithStreamResolution(next);
  }, [activeTrack, getNextTrackInQueue, repeat, startTrackWithStreamResolution]);

  // Sync HTMLAudioElement metadata duration, ended, and stream errors
  useEffect(() => {
    audioEngine.setOnDurationChange((realDurationSec) => {
      if (!activeTrack) return;
      const rounded = Math.max(1, Math.round(realDurationSec));
      const targetId = activeTrack.id;
      setCatalogTracks((prev) =>
        prev.map((t) =>
          t.id === targetId ? { ...t, durationSec: rounded } : t
        )
      );
      setLocalTracks((prev) =>
        prev.map((t) =>
          t.id === targetId ? { ...t, durationSec: rounded } : t
        )
      );
    });
    audioEngine.setOnEnded(advanceTrackOnEnd);
    audioEngine.setOnPlaybackError((failedTrack) => {
      setIsPlaying(false);
      showNotice(
        failedTrack?.audioUrl
          ? `Unable to stream "${failedTrack.title}" (offline or CORS blocked). Try another song or import local MP3/WAV/FLAC.`
          : 'No playable stream found for this track. Search an official song or import local MP3/WAV/FLAC.'
      );
    });

    return () => {
      audioEngine.setOnDurationChange(null);
      audioEngine.setOnEnded(null);
      audioEngine.setOnPlaybackError(null);
    };
  }, [activeTrack, advanceTrackOnEnd, showNotice]);

  // High-precision playback clock (200ms) + Automix (3s Crossfade) & pre-buffering
  useEffect(() => {
    preloadedForTrackRef.current = null;
    crossfadedForTrackRef.current = null;
  }, [activeTrack?.id]);

  useEffect(() => {
    if (!isPlaying || !activeTrack) return;

    const maybeTriggerAutomix = (elapsedSec: number): boolean => {
      if (!automixEnabled || repeat === 'one') return false;
      const remaining = activeTrack.durationSec - elapsedSec;

      if (
        remaining <= 9.0 &&
        remaining > 3.2 &&
        preloadedForTrackRef.current !== activeTrack.id
      ) {
        const upcoming = getNextTrackInQueue(1);
        if (upcoming && upcoming.id !== activeTrack.id) {
          preloadedForTrackRef.current = activeTrack.id;
          void resolveOfficialAudioStream(upcoming, 2500).then(({ streamUrl }) => {
            if (!streamUrl) return;
            const resolvedUpcoming: Track = { ...upcoming, audioUrl: streamUrl };
            setCatalogTracks((prev) =>
              prev.map((t) => (t.id === upcoming.id ? resolvedUpcoming : t))
            );
            audioEngine.preloadNext(resolvedUpcoming);
          });
        }
      }

      if (
        remaining <= 3.0 &&
        remaining > 0.15 &&
        crossfadedForTrackRef.current !== activeTrack.id
      ) {
        const upcoming = getNextTrackInQueue(1);
        if (upcoming && upcoming.id !== activeTrack.id) {
          crossfadedForTrackRef.current = activeTrack.id;
          const ok = audioEngine.crossfadeTo(upcoming, 3.0);
          if (ok) {
            setActiveTrackId(upcoming.id);
            setCurrentTimeSec(0);
            return true;
          }
        }
      }

      return false;
    };

    const id = window.setInterval(() => {
      const mediaTime = audioEngine.getPlaybackTimeSec();
      if (mediaTime !== null) {
        if (maybeTriggerAutomix(mediaTime)) return;
        setCurrentTimeSec(mediaTime);
      }
    }, 200);

    return () => window.clearInterval(id);
  }, [
    activeTrack,
    automixEnabled,
    getNextTrackInQueue,
    isPlaying,
    repeat,
  ]);

  const handleTogglePlay = useCallback(() => {
    if (!activeTrack) {
      const firstPlayable =
        playableTracks.find((t) => queueIds.includes(t.id)) ??
        playableTracks[0];
      if (!firstPlayable) {
        showNotice(
          'No live stream loaded yet. Search a song or import local MP3, WAV, or FLAC files in Your Library.'
        );
        return;
      }
      startTrackWithStreamResolution(firstPlayable);
      return;
    }

    if (isPlaying) {
      playRequestIdRef.current += 1;
      audioEngine.stop();
      setIsPlaying(false);
    } else {
      startTrackWithStreamResolution(activeTrack);
    }
  }, [
    activeTrack,
    isPlaying,
    playableTracks,
    queueIds,
    showNotice,
    startTrackWithStreamResolution,
  ]);

  const handleSelectTrack = useCallback(
    (id: TrackId, autoplay = true, customQueue?: TrackId[]) => {
      const chosen = tracksById.get(id);
      if (!chosen) return;
      if (customQueue && customQueue.length > 0) {
        setQueueIds(customQueue);
      }
      if (!chosen.audioUrl && !chosen.previewUrl && chosen.source === 'studio') {
        playRequestIdRef.current += 1;
        audioEngine.stop();
        setIsPlaying(false);
        showNotice(
          `"${chosen.title}" has no remote stream offline. Search an official song or import local MP3/WAV/FLAC.`
        );
        return;
      }
      if (autoplay) {
        startTrackWithStreamResolution(chosen);
      } else {
        setActiveTrackId(id);
        setCurrentTimeSec(0);
      }
    },
    [showNotice, startTrackWithStreamResolution, tracksById]
  );

  const handleImportLocalFiles = useCallback((files: FileList | File[]) => {
    const fileArray = Array.from(files).filter(
      (f) =>
        f.type.startsWith('audio/') ||
        /\.(mp3|wav|flac|ogg|m4a|aac)$/i.test(f.name)
    );
    if (fileArray.length === 0) return;

    const imported = fileArray.map((file) => {
      const track = createTrackFromLocalFile(file);
      if (track.audioUrl) {
        objectUrlsRef.current.push(track.audioUrl);
      }
      return track;
    });

    setLocalTracks((prev) => [...imported, ...prev]);
    setCatalogTracks((prev) => [...imported, ...prev]);

    const first = imported[0];
    const localQueue = imported.map((t) => t.id);
    setQueueIds(localQueue);
    setActiveTrackId(first.id);
    setCurrentTimeSec(0);
    const started = audioEngine.start(first);
    setIsPlaying(started);
  }, []);

  const handleStepTrack = useCallback(
    (dir: 1 | -1) => {
      if (!activeTrack) return;
      const next = getNextTrackInQueue(dir);
      if (!next) return;
      if (isPlaying) {
        startTrackWithStreamResolution(next);
      } else {
        setActiveTrackId(next.id);
        setCurrentTimeSec(0);
      }
    },
    [activeTrack, getNextTrackInQueue, isPlaying, startTrackWithStreamResolution]
  );

  const handleToggleSpatial = useCallback(() => {
    setSpatialEnabled((prev) => !prev);
  }, []);

  const handleToggleMute = useCallback(() => {
    setIsMuted((prev) => {
      const next = !prev;
      audioEngine.setMuted(next);
      return next;
    });
  }, []);

  const handleChangeVolume = useCallback(
    (nextVol: number) => {
      const clamped = Math.max(0, Math.min(1, nextVol));
      setVolume(clamped);
      if (clamped > 0 && isMuted) {
        setIsMuted(false);
        audioEngine.setMuted(false);
      } else if (clamped === 0 && !isMuted) {
        setIsMuted(true);
        audioEngine.setMuted(true);
      }
    },
    [isMuted]
  );

  const handleScrub = useCallback(
    (nextSec: number) => {
      if (!activeTrack) return;
      setCurrentTimeSec(nextSec);
      audioEngine.seek(nextSec);
    },
    [activeTrack]
  );

  const handleToggleLike = useCallback((trackId: TrackId) => {
    setLikedTrackIds((prev) => {
      const next = new Set(prev);
      if (next.has(trackId)) {
        next.delete(trackId);
      } else {
        next.add(trackId);
      }
      return next;
    });
  }, []);

  const handleToggleShuffle = useCallback(() => {
    setShuffle((prev) => !prev);
  }, []);

  const handleCycleRepeat = useCallback(() => {
    setRepeat((prev) =>
      prev === 'off' ? 'all' : prev === 'all' ? 'one' : 'off'
    );
  }, []);

  // Reorder queue by mood only (Zero Autoplay Rule: never starts playback)
  const handleSelectMood = useCallback(
    (moodId: MoodPromptId) => {
      setSelectedMoodId(moodId);
      const ranked = [...playableTracks].sort(
        (a, b) => b.moodAffinity[moodId] - a.moodAffinity[moodId]
      );
      if (ranked.length > 0) {
        setQueueIds(ranked.map((t) => t.id));
      }
    },
    [playableTracks]
  );

  const navigateToSection = useCallback(
    (sectionId: string) => {
      const target = document.getElementById(sectionId);
      if (!target) return;
      if (lenisRef.current) {
        lenisRef.current.scrollTo(target, { offset: -20 });
      } else {
        target.scrollIntoView({
          behavior: reducedMotion ? 'auto' : 'smooth',
        });
      }
    },
    [reducedMotion]
  );

  // Zero Autoplay Rule: opening Web Player never auto-starts audio
  const handleOpenWebPlayer = useCallback(() => {
    setAppMode('player');
    setStageMode(false);
  }, []);

  const handleBackToShowcase = useCallback(() => {
    setStageMode(false);
    setAppMode('showcase');
  }, []);

  return (
    <div className="relative min-h-[100dvh] selection:bg-emerald-500/30">
      {/* Skip to Main Content Link for Keyboard Accessibility */}
      <a
        href={appMode === 'player' ? '#player-main-scroll' : '#chapter-hero'}
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[60] focus:px-4 focus:py-2.5 focus:rounded-full focus:text-xs focus:font-semibold focus:text-white focus:bg-emerald-600 focus:shadow-lg"
      >
        Skip to main content
      </a>

      {/* Persistent Fixed 3D WebGL Stage */}
      <SceneCanvas
        theme={theme}
        appMode={appMode}
        stageMode={stageMode}
        scrollStateRef={scrollStateRef}
        isPlaying={isPlaying}
        bpm={activeTrack?.bpm ?? 88}
        spatialEnabled={spatialEnabled}
        dynamicPrimaryHex={dynamicAccent.primaryHex}
        dynamicSecondaryHex={dynamicAccent.secondaryHex}
        reducedMotion={reducedMotion}
        isVisible={isVisible}
      />

      <AnimatePresence mode="wait">
        {appMode === 'showcase' ? (
          <motion.div
            key="showcase"
            initial={reducedMotion ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={reducedMotion ? undefined : { opacity: 0 }}
            transition={{ duration: 0.28, ease: 'easeOut' }}
          >
            {/* Floating Glass Navbar + Top Scroll Progress Bar */}
            <Navbar
              theme={theme}
              onToggleTheme={handleToggleTheme}
              onNavigate={navigateToSection}
              onOpenWebPlayer={handleOpenWebPlayer}
              isPlaying={isPlaying}
              activeChapter={activeChapter}
              scrollProgressRef={scrollProgressRef}
            />

            {/* 4-Chapter Scrollable Narrative Foreground */}
            <main ref={mainRef} className="relative z-10">
              <HeroChapter
                onOpenWebPlayer={handleOpenWebPlayer}
                onExploreEngine={() => navigateToSection('chapter-engine')}
                reducedMotion={reducedMotion}
              />

              <EngineChapter reducedMotion={reducedMotion} />

              <SandboxChapter
                tracks={orderedShowcaseTracks}
                activeTrack={activeTrack}
                canPlay={canPlay}
                isPlaying={isPlaying}
                currentTimeSec={currentTimeSec}
                spatialEnabled={spatialEnabled}
                isMuted={isMuted}
                selectedMoodId={selectedMoodId}
                onSelectTrack={(id, autoplay) =>
                  handleSelectTrack(id, autoplay)
                }
                onTogglePlay={handleTogglePlay}
                onStepTrack={handleStepTrack}
                onScrub={handleScrub}
                onToggleSpatial={handleToggleSpatial}
                onToggleMute={handleToggleMute}
                onSelectMood={handleSelectMood}
                reducedMotion={reducedMotion}
              />

              <BentoChapter
                onOpenWebPlayer={handleOpenWebPlayer}
                reducedMotion={reducedMotion}
              />
            </main>
          </motion.div>
        ) : (
          <motion.div
            key="web-player"
            initial={reducedMotion ? false : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reducedMotion ? undefined : { opacity: 0, y: -8 }}
            transition={{ duration: 0.28, ease: 'easeOut' }}
          >
            <WebPlayerShell
              theme={theme}
              allTracks={catalogTracks}
              trendingTracks={trendingTracks}
              localTracks={localTracks}
              isLoadingTrending={isLoadingTrending}
              lyricsLoading={lyricsLoading}
              activeTrack={activeTrack}
              canPlay={canPlay}
              playbackNotice={playbackNotice}
              isPlaying={isPlaying}
              currentTimeSec={currentTimeSec}
              spatialEnabled={spatialEnabled}
              isMuted={isMuted}
              volume={volume}
              eq={eq}
              shuffle={shuffle}
              repeat={repeat}
              automixEnabled={automixEnabled}
              stageMode={stageMode}
              selectedMoodId={selectedMoodId}
              activePlaylistId={activePlaylistId}
              likedTrackIds={likedTrackIds}
              reducedMotion={reducedMotion}
              onToggleTheme={handleToggleTheme}
              onBackToShowcase={handleBackToShowcase}
              onTogglePlay={handleTogglePlay}
              onRegisterTracks={registerTracks}
              onImportLocalFiles={handleImportLocalFiles}
              onPlayTrack={(trackId, nextQueue) =>
                handleSelectTrack(trackId, true, nextQueue)
              }
              onStepTrack={handleStepTrack}
              onScrub={handleScrub}
              onToggleLike={handleToggleLike}
              onToggleShuffle={handleToggleShuffle}
              onCycleRepeat={handleCycleRepeat}
              onToggleAutomix={() => setAutomixEnabled((prev) => !prev)}
              onToggleSpatial={handleToggleSpatial}
              onToggleStageMode={() => setStageMode((s) => !s)}
              onSetStageMode={setStageMode}
              onChangeVolume={handleChangeVolume}
              onChangeEq={setEq}
              onToggleMute={handleToggleMute}
              onSelectMoodMix={handleSelectMood}
              onSelectPlaylistId={setActivePlaylistId}
            />
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
