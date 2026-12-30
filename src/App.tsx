import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import Lenis from 'lenis';
import { AnimatePresence, motion } from 'motion/react';
import {
  audioEngine,
  DEFAULT_EQ_SETTINGS,
  DEFAULT_SPATIAL_POSITION,
  type AudioPresetId,
  type EqSettings,
  type SpatialPosition,
} from './lib/audioEngine';
import {
  extractDominantAccent,
  interpolateDynamicAccentCss,
  type DynamicAccent,
} from './lib/colorExtractor';
import {
  fetchSyncedLyrics,
  buildLyricsCacheKey,
  clearLyricsCacheForTrack,
} from './lib/lyricsService';
import { youtubePlayerBridge } from './lib/youtubePlayer';
import {
  fetchCuratedPlaylistTracks,
  fetchTrendingTracks,
  importLocalAudioFiles,
  resolveOfficialAudioStream,
} from './lib/musicService';
import { BentoChapter } from './components/chapters/BentoChapter';
import { EngineChapter } from './components/chapters/EngineChapter';
import { HeroChapter } from './components/chapters/HeroChapter';
import { SandboxChapter } from './components/chapters/SandboxChapter';
import { WebPlayerShell } from './components/player/WebPlayerShell';
import { YouTubeMiniViewport } from './components/player/YouTubeMiniViewport';
import { Navbar } from './components/ui/Navbar';
import { SpatialWaveform } from './components/ui/SpatialWaveform';
import { PLAYLISTS, TRACKS } from './data/tracks';
import { useDocumentVisible } from './hooks/useDocumentVisible';
import { useReducedMotion } from './hooks/useReducedMotion';
import type {
  AppMode,
  MoodPromptId,
  PlaybackRecoveryRecord,
  PlaybackState,
  Playlist,
  PlaylistId,
  RepeatMode,
  ScrollState,
  ThemeMode,
  Track,
  TrackId,
} from './types/soniq';

const LazySceneCanvas = lazy(() =>
  import('./components/three/SceneCanvas').then((m) => ({
    default: m.SceneCanvas,
  }))
);

gsap.registerPlugin(ScrollTrigger);

const LIKED_STORAGE_KEY = 'soniq-liked-tracks';
const PLAYER_STATE_STORAGE_KEY = 'soniq-player-state';
const CUSTOM_PLAYLISTS_STORAGE_KEY = 'soniq-custom-playlists';
const PLAYLIST_TRACKS_STORAGE_KEY = 'soniq-playlist-tracks';
const SAVED_TRACKS_STORAGE_KEY = 'soniq-saved-tracks';
const RECOVERY_STORAGE_KEY = 'soniq-playback-recovery';
const STUDIO_TRACK_IDS = new Set<TrackId>(TRACKS.map((t) => t.id));
const DEFAULT_QUEUE_IDS: TrackId[] = TRACKS.map((t) => t.id);

const CUSTOM_PLAYLIST_PALETTES = [
  {
    accentHex: '#10B981',
    secondaryHex: '#6366F1',
    coverGradient: 'linear-gradient(135deg, #064e3b 0%, #10b981 52%, #6366f1 100%)',
  },
  {
    accentHex: '#8B5CF6',
    secondaryHex: '#EC4899',
    coverGradient: 'linear-gradient(135deg, #312e81 0%, #8b5cf6 52%, #ec4899 100%)',
  },
  {
    accentHex: '#06B6D4',
    secondaryHex: '#3B82F6',
    coverGradient: 'linear-gradient(135deg, #0f172a 0%, #06b6d4 52%, #3b82f6 100%)',
  },
  {
    accentHex: '#F59E0B',
    secondaryHex: '#10B981',
    coverGradient: 'linear-gradient(135deg, #78350f 0%, #f59e0b 52%, #10b981 100%)',
  },
];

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
  if (typeof window === 'undefined') return new Set<TrackId>();
  try {
    const raw = window.localStorage.getItem(LIKED_STORAGE_KEY);
    if (!raw) return new Set<TrackId>();
    const parsed = JSON.parse(raw) as unknown;
    if (Array.isArray(parsed)) {
      return new Set<TrackId>(
        parsed.filter(
          (id): id is TrackId =>
            typeof id === 'string' && !id.startsWith('local-')
        )
      );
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

function readPersistedCustomPlaylists(): Playlist[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(CUSTOM_PLAYLISTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (p): p is Playlist =>
          Boolean(p) &&
          typeof p === 'object' &&
          typeof (p as Playlist).id === 'string' &&
          typeof (p as Playlist).title === 'string' &&
          Array.isArray((p as Playlist).trackIds)
      )
      .map((p) => ({
        ...p,
        isCustom: true,
        trackIds: p.trackIds.filter(
          (id): id is TrackId => typeof id === 'string' && !id.startsWith('local-')
        ),
      }));
  } catch {
    return [];
  }
}

function readPersistedPlaylistTrackOverrides(): Record<PlaylistId, TrackId[]> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(PLAYLIST_TRACKS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {};
    }
    const clean: Record<PlaylistId, TrackId[]> = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (Array.isArray(v)) {
        clean[k] = v.filter(
          (id): id is TrackId => typeof id === 'string' && !id.startsWith('local-')
        );
      }
    }
    return clean;
  } catch {
    return {};
  }
}

function readPersistedSavedTracks(): Track[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(SAVED_TRACKS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (t): t is Track =>
        Boolean(t) &&
        typeof t === 'object' &&
        typeof (t as Track).id === 'string' &&
        typeof (t as Track).title === 'string' &&
        !(t as Track).id.startsWith('local-')
    );
  } catch {
    return [];
  }
}

function readPlaybackRecovery(): PlaybackRecoveryRecord | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(RECOVERY_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PlaybackRecoveryRecord;
    if (
      parsed &&
      parsed.track &&
      typeof parsed.track.id === 'string' &&
      !parsed.track.id.startsWith('local-') &&
      typeof parsed.currentTimeSec === 'number' &&
      parsed.currentTimeSec >= 0
    ) {
      return parsed;
    }
  } catch {
    // ignore storage read error
  }
  return null;
}

function savePlaybackRecovery(track: Track | null, currentTimeSec: number): void {
  if (typeof window === 'undefined') return;
  try {
    if (
      !track ||
      track.source === 'local' ||
      track.id.startsWith('local-') ||
      track.isDemo
    ) {
      return;
    }
    // Strip volatile stream URL before saving; fresh URL resolved on resume
    const safeTrack: Track = {
      ...track,
      audioUrl: undefined,
      lyrics: [],
      lyricsStatus: undefined,
    };
    const payload: PlaybackRecoveryRecord = {
      track: safeTrack,
      currentTimeSec: Math.max(0, currentTimeSec),
      savedAt: Date.now(),
    };
    window.localStorage.setItem(RECOVERY_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // ignore storage quota errors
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
  const initialRecovery = useMemo(() => readPlaybackRecovery(), []);

  const [theme, setTheme] = useState<ThemeMode>(() => {
    if (typeof document !== 'undefined') {
      const attr = document.documentElement.getAttribute('data-theme');
      if (attr === 'light' || attr === 'dark') return attr;
    }
    return 'dark';
  });

  const [appMode, setAppMode] = useState<AppMode>('showcase');
  const [stageMode, setStageMode] = useState(false);

  const [catalogTracks, setCatalogTracks] = useState<Track[]>(() => {
    const saved = readPersistedSavedTracks();
    const list = [...TRACKS];
    const seen = new Set(list.map((t) => t.id));
    for (const item of saved) {
      if (!seen.has(item.id)) {
        seen.add(item.id);
        list.push(item);
      }
    }
    if (initialRecovery?.track && !seen.has(initialRecovery.track.id)) {
      list.push(initialRecovery.track);
    }
    return list;
  });

  const [trendingTracks, setTrendingTracks] = useState<Track[]>([]);
  const [localTracks, setLocalTracks] = useState<Track[]>([]);
  const [isLoadingTrending, setIsLoadingTrending] = useState(true);
  const [lyricsLoading, setLyricsLoading] = useState(false);
  const [lyricsRetryTick, setLyricsRetryTick] = useState(0);
  const [playbackNotice, setPlaybackNotice] = useState<string | null>(null);

  const [customPlaylists, setCustomPlaylists] = useState<Playlist[]>(() =>
    readPersistedCustomPlaylists()
  );
  const [playlistTrackOverrides, setPlaylistTrackOverrides] = useState<
    Record<PlaylistId, TrackId[]>
  >(() => readPersistedPlaylistTrackOverrides());
  const [curatedTrackIdsByPlaylist, setCuratedTrackIdsByPlaylist] = useState<
    Record<PlaylistId, TrackId[]>
  >({});

  const [selectedMoodId, setSelectedMoodId] =
    useState<MoodPromptId>('deep-focus');

  // Strict Zero Autoplay Rule: restore previous track/time only in paused Resume state
  const [activeTrackId, setActiveTrackId] = useState<TrackId | null>(
    () => initialRecovery?.track.id ?? null
  );
  const [playbackState, setPlaybackState] = useState<PlaybackState>(() =>
    initialRecovery ? 'paused' : 'idle'
  );
  const [recoveryResumeSec, setRecoveryResumeSec] = useState<number | null>(
    () =>
      initialRecovery && initialRecovery.currentTimeSec > 1
        ? initialRecovery.currentTimeSec
        : null
  );
  const [seekVersion, setSeekVersion] = useState(0);

  const isPlaying = playbackState === 'playing';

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

  // Neutral DSP by default: spatial OFF, flat EQ 0dB
  const [spatialEnabled, setSpatialEnabled] = useState(
    () => initialPlayerState.spatialEnabled ?? false
  );
  const [shuffle, setShuffle] = useState(
    () => initialPlayerState.shuffle ?? false
  );
  const [repeat, setRepeat] = useState<RepeatMode>(
    () => initialPlayerState.repeat ?? 'all'
  );
  const [automixEnabled, setAutomixEnabled] = useState<boolean>(
    () => initialPlayerState.automixEnabled ?? false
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
  const [demoMode, setDemoMode] = useState<'off' | 'playing' | 'paused'>('off');
  const [activePreset, setActivePreset] = useState<AudioPresetId | null>(null);
  const [spatialPos, setSpatialPos] = useState<SpatialPosition>({
    ...DEFAULT_SPATIAL_POSITION,
  });
  const [activeChapter, setActiveChapter] = useState(0);

  const mainRef = useRef<HTMLDivElement>(null);
  const lenisRef = useRef<Lenis | null>(null);
  const scrollProgressRef = useRef<HTMLDivElement>(null);
  const playbackTimeRef = useRef<number>(
    initialRecovery?.currentTimeSec ?? 0
  );
  const bufferedPctRef = useRef<number>(0);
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
    }, 5000);
  }, []);

  const tracksById = useMemo(
    () => new Map(catalogTracks.map((t) => [t.id, t])),
    [catalogTracks]
  );

  const playlists = useMemo<Playlist[]>(() => {
    const builtIns = PLAYLISTS.map((pl) => ({
      ...pl,
      trackIds:
        playlistTrackOverrides[pl.id] ??
        curatedTrackIdsByPlaylist[pl.id] ??
        pl.trackIds,
    }));
    return [...builtIns, ...customPlaylists];
  }, [curatedTrackIdsByPlaylist, customPlaylists, playlistTrackOverrides]);

  const upNextTracks = useMemo<Track[]>(() => {
    const idx = activeTrackId ? queueIds.indexOf(activeTrackId) : -1;
    const slice = idx >= 0 ? queueIds.slice(idx + 1) : queueIds;
    return slice
      .map((id) => tracksById.get(id))
      .filter((t): t is Track => Boolean(t));
  }, [activeTrackId, queueIds, tracksById]);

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

  const isPlayableTrack = (t: Track | undefined): boolean =>
    Boolean(
      t &&
        !t.isDemo &&
        (Boolean(t.audioUrl) || (t.provider === 'ytmusic' && Boolean(t.videoId)))
    );

  const playableTracks = useMemo(
    () => catalogTracks.filter((t) => isPlayableTrack(t)),
    [catalogTracks]
  );

  const canPlay = Boolean(activeTrack) || playableTracks.length > 0;

  const registerTracks = useCallback((incoming: Track[]) => {
    if (incoming.length === 0) return;
    setCatalogTracks((prev) => {
      const existing = new Set(prev.map((t) => t.id));
      const additions = incoming.filter((t) => !existing.has(t.id));
      return additions.length > 0 ? [...prev, ...additions] : prev;
    });
  }, []);

  // Fetch Audius trending tracks on mount (never autoplays)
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
        // Offline / error handled cleanly
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setIsLoadingTrending(false);
        }
      });

    return () => controller.abort();
  }, [registerTracks]);

  // Populate curated playlists with genre-matched Audius full tracks
  useEffect(() => {
    const controller = new AbortController();
    Promise.all(
      PLAYLISTS.map(async (pl) => {
        const tracks = await fetchCuratedPlaylistTracks(pl.id, controller.signal);
        return { id: pl.id, tracks };
      })
    )
      .then((results) => {
        if (controller.signal.aborted) return;
        const allIncoming: Track[] = [];
        const idMap: Record<PlaylistId, TrackId[]> = {};
        for (const item of results) {
          if (item.tracks.length > 0) {
            allIncoming.push(...item.tracks);
            idMap[item.id] = item.tracks.map((t) => t.id);
          }
        }
        if (allIncoming.length > 0) {
          registerTracks(allIncoming);
          setCuratedTrackIdsByPlaylist(idMap);
        }
      })
      .catch(() => {
        // Ignore abort / network error
      });

    return () => controller.abort();
  }, [registerTracks]);

  // Fetch verified lyrics on track change (LRCLIB exact -> LRCLIB search -> Clashgram)
  const handleRetryLyrics = useCallback(() => {
    if (!activeTrack) return;
    clearLyricsCacheForTrack(
      buildLyricsCacheKey({
        trackId: activeTrack.id,
        title: activeTrack.title,
        artist: activeTrack.artist,
      })
    );
    const resetTrack = (list: Track[]) =>
      list.map((t) =>
        t.id === activeTrack.id
          ? { ...t, lyrics: [], lyricsSource: undefined, lyricsStatus: 'idle' as const }
          : t
      );
    setCatalogTracks(resetTrack);
    setTrendingTracks(resetTrack);
    setLocalTracks(resetTrack);
    setLyricsRetryTick((n) => n + 1);
  }, [activeTrack]);

  useEffect(() => {
    if (!activeTrack) {
      setLyricsLoading(false);
      return;
    }
    if (
      activeTrack.lyricsStatus === 'ready' ||
      activeTrack.lyricsStatus === 'instrumental' ||
      activeTrack.lyricsStatus === 'empty'
    ) {
      setLyricsLoading(false);
      return;
    }

    const controller = new AbortController();
    setLyricsLoading(true);
    const targetId = activeTrack.id;

    fetchSyncedLyrics({
      trackId: activeTrack.id,
      title: activeTrack.title,
      artist: activeTrack.artist,
      album: activeTrack.album,
      durationSec: activeTrack.durationSec,
      bypassCache: lyricsRetryTick > 0,
      signal: controller.signal,
    })
      .then((result) => {
        if (controller.signal.aborted) return;

        const patchTrack = (list: Track[]) =>
          list.map((t) =>
            t.id === targetId
              ? {
                  ...t,
                  lyrics: result.lines,
                  lyricsSource: result.source,
                  lyricsStatus: result.status,
                }
              : t
          );

        setCatalogTracks(patchTrack);
        setTrendingTracks(patchTrack);
        setLocalTracks(patchTrack);
      })
      .catch(() => {
        // Abort / error ignored
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLyricsLoading(false);
        }
      });

    return () => controller.abort();
  }, [activeTrack, lyricsRetryTick]);

  // Revoke object URLs and release engine on unmount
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

  // Theme persistence
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    try {
      window.localStorage.setItem('soniq-theme', theme);
    } catch {
      // ignore
    }
  }, [theme]);

  // Liked songs & custom playlist persistence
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
      // ignore
    }
  }, [likedTrackIds]);

  useEffect(() => {
    try {
      const serializableCustom = customPlaylists.map((pl) => ({
        ...pl,
        trackIds: pl.trackIds.filter((id) => !id.startsWith('local-')),
      }));
      window.localStorage.setItem(
        CUSTOM_PLAYLISTS_STORAGE_KEY,
        JSON.stringify(serializableCustom)
      );
      window.localStorage.setItem(
        PLAYLIST_TRACKS_STORAGE_KEY,
        JSON.stringify(playlistTrackOverrides)
      );

      const referencedIds = new Set<TrackId>(likedTrackIds);
      for (const pl of playlists) {
        for (const id of pl.trackIds) {
          referencedIds.add(id);
        }
      }
      const tracksToPersist = catalogTracks
        .filter(
          (t) =>
            referencedIds.has(t.id) &&
            !t.id.startsWith('local-') &&
            !STUDIO_TRACK_IDS.has(t.id)
        )
        .map((t) => ({ ...t, lyrics: [], lyricsStatus: undefined }));
      window.localStorage.setItem(
        SAVED_TRACKS_STORAGE_KEY,
        JSON.stringify(tracksToPersist)
      );
    } catch {
      // ignore
    }
  }, [
    catalogTracks,
    customPlaylists,
    likedTrackIds,
    playlistTrackOverrides,
    playlists,
  ]);

  // Player preferences persistence (never auto-starts)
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
      // ignore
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

  // Periodic low-frequency (3s) + pagehide recovery saving (zero per-frame writes)
  useEffect(() => {
    const onPageHide = () => {
      const t = audioEngine.getPlaybackTimeSec() ?? playbackTimeRef.current;
      savePlaybackRecovery(activeTrack, t);
    };
    window.addEventListener('pagehide', onPageHide);

    let intervalId: number | null = null;
    if (isPlaying && activeTrack) {
      intervalId = window.setInterval(() => {
        const t = audioEngine.getPlaybackTimeSec() ?? playbackTimeRef.current;
        savePlaybackRecovery(activeTrack, t);
      }, 3000);
    }

    return () => {
      window.removeEventListener('pagehide', onPageHide);
      if (intervalId !== null) window.clearInterval(intervalId);
    };
  }, [activeTrack, isPlaying]);

  // Offscreen 16x16 color extraction -> CSS vars & 3D rim light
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

  // Neutral DSP synchronization (flat EQ, spatial off by default)
  useEffect(() => {
    audioEngine.setVolume(volume);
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

  // Showcase Lenis + GSAP choreography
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
        isPlayableTrack(tracksById.get(id))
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

  // Explicit A. loadTrack(track) command: only for new tracks or fresh stream resolution
  const loadTrack = useCallback(
    (track: Track, startAtSec = 0, autoPlay = true) => {
      setRecoveryResumeSec(null);
      playbackTimeRef.current = startAtSec;
      bufferedPctRef.current = 0;
      setSeekVersion((v) => v + 1);
      setActiveTrackId(track.id);
      savePlaybackRecovery(track, startAtSec);

      if (track.provider === 'ytmusic') {
        playRequestIdRef.current += 1;
        audioEngine.stopDemoSynth(false);
        setDemoMode('off');
        audioEngine.pause();
        youtubePlayerBridge.setVolume(isMuted ? 0 : volume);
        void youtubePlayerBridge.loadTrack(track, startAtSec, autoPlay);
        return;
      }

      setDemoMode('off');
      youtubePlayerBridge.stop();
      audioEngine.prepareOnUserGesture();

      if (track.source === 'local' || track.provider === 'local') {
        audioEngine.loadTrack(track, startAtSec, autoPlay);
        return;
      }

      playRequestIdRef.current += 1;
      const reqId = playRequestIdRef.current;
      audioEngine.notifyResolvingSource(track.id);

      void resolveOfficialAudioStream(track).then(
        ({ streamUrl, isFullStream, durationSec, bitrate, codecLabel }) => {
          if (playRequestIdRef.current !== reqId) return;
          if (!streamUrl) {
            setPlaybackState('error');
            showNotice(
              `No playable stream found for "${track.title}". Import local audio in Your Library or try another track.`
            );
            return;
          }

          const resolvedTrack: Track = {
            ...track,
            audioUrl: streamUrl,
            durationSec: durationSec ?? track.durationSec,
            isPreview: !isFullStream,
            bitrate:
              bitrate ?? (isFullStream ? 'MP3 STREAM' : 'PREVIEW CLIP'),
            codecLabel: codecLabel ?? track.codecLabel,
          };

          setCatalogTracks((prev) =>
            prev.map((t) => (t.id === track.id ? resolvedTrack : t))
          );
          setTrendingTracks((prev) =>
            prev.map((t) => (t.id === track.id ? resolvedTrack : t))
          );

          audioEngine.loadTrack(resolvedTrack, startAtSec, autoPlay);
        }
      );
    },
    [isMuted, showNotice, volume]
  );

  // Subscribe to native media + YouTube player event state machines
  useEffect(() => {
    audioEngine.setOnStateChange((snapshot) => {
      if (activeTrack?.provider === 'ytmusic') return;
      bufferedPctRef.current = snapshot.bufferedPct;
      if (!audioEngine.isLoadedForTrack(activeTrackId ?? '') && !snapshot.trackId) {
        if (snapshot.state === 'idle' && recoveryResumeSec !== null) {
          return;
        }
      }
      setPlaybackState(snapshot.state);
    });

    youtubePlayerBridge.setOnStateChange((snapshot) => {
      if (activeTrack?.provider !== 'ytmusic') return;
      bufferedPctRef.current = snapshot.bufferedPct;
      if (snapshot.durationSec > 0 && snapshot.trackId) {
        const rounded = Math.max(1, Math.round(snapshot.durationSec));
        setCatalogTracks((prev) =>
          prev.map((t) =>
            t.id === snapshot.trackId && t.durationSec !== rounded
              ? { ...t, durationSec: rounded }
              : t
          )
        );
      }
      setPlaybackState(snapshot.state);
      if (snapshot.state === 'error' && snapshot.errorMessage) {
        showNotice(snapshot.errorMessage);
      }
    });

    audioEngine.setOnDurationChange((realDurationSec, reportedTrackId) => {
      const targetId = reportedTrackId ?? activeTrack?.id;
      if (!targetId) return;
      const rounded = Math.max(1, Math.round(realDurationSec));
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

    audioEngine.setOnPreviewFallback((failedTrack) => {
      if (!failedTrack) return;
      const downgraded: Track = {
        ...failedTrack,
        durationSec: 30,
        isPreview: true,
        source: 'itunes',
        bitrate: 'PREVIEW CLIP',
        qualityKind: 'aac-preview',
        audioUrl: failedTrack.previewUrl ?? failedTrack.audioUrl,
      };
      setCatalogTracks((prev) =>
        prev.map((t) => (t.id === failedTrack.id ? downgraded : t))
      );
    });

    audioEngine.setOnPlaybackError((failedTrack, reason) => {
      showNotice(
        failedTrack?.title
          ? `Unable to play "${failedTrack.title}": ${
              reason ?? 'stream unavailable or CORS/Range restricted'
            }.`
          : 'Audio stream unavailable.'
      );
    });

    return () => {
      audioEngine.setOnStateChange(null);
      audioEngine.setOnDurationChange(null);
      audioEngine.setOnPreviewFallback(null);
      audioEngine.setOnPlaybackError(null);
      youtubePlayerBridge.setOnStateChange(null);
    };
  }, [activeTrack?.id, activeTrack?.provider, activeTrackId, recoveryResumeSec, showNotice]);

  // Handle track end
  const advanceTrackOnEnd = useCallback(() => {
    if (!activeTrack) {
      setPlaybackState('ended');
      return;
    }
    if (repeat === 'one') {
      if (activeTrack.provider === 'ytmusic') {
        youtubePlayerBridge.replayCurrentTrack();
      } else {
        audioEngine.replayCurrentTrack();
      }
      playbackTimeRef.current = 0;
      setSeekVersion((v) => v + 1);
      return;
    }
    const next = getNextTrackInQueue(1);
    if (!next) {
      setPlaybackState('ended');
      return;
    }
    loadTrack(next, 0, true);
  }, [activeTrack, getNextTrackInQueue, loadTrack, repeat]);

  useEffect(() => {
    audioEngine.setOnEnded(advanceTrackOnEnd);
    youtubePlayerBridge.setOnEnded(advanceTrackOnEnd);
    return () => {
      audioEngine.setOnEnded(null);
      youtubePlayerBridge.setOnEnded(null);
    };
  }, [advanceTrackOnEnd]);

  // 60fps requestAnimationFrame playhead tracking + Automix 3s crossfade
  useEffect(() => {
    preloadedForTrackRef.current = null;
    crossfadedForTrackRef.current = null;
  }, [activeTrack?.id]);

  useEffect(() => {
    if (!isPlaying || !activeTrack) return;

    const maybeTriggerAutomix = (elapsedSec: number): boolean => {
      if (!automixEnabled || repeat === 'one' || activeTrack.durationSec <= 45) {
        return false;
      }
      const remaining = activeTrack.durationSec - elapsedSec;

      if (
        remaining <= 9.0 &&
        remaining > 3.2 &&
        preloadedForTrackRef.current !== activeTrack.id
      ) {
        const upcoming = getNextTrackInQueue(1);
        if (upcoming && upcoming.id !== activeTrack.id) {
          preloadedForTrackRef.current = activeTrack.id;
          void resolveOfficialAudioStream(upcoming).then(({ streamUrl }) => {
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
            playbackTimeRef.current = 0;
            setSeekVersion((v) => v + 1);
            setActiveTrackId(upcoming.id);
            return true;
          }
        }
      }

      return false;
    };

    let rafId = 0;
    const tick = () => {
      if (activeTrack.provider === 'ytmusic') {
        const ytTime = youtubePlayerBridge.getPlaybackTimeSec();
        if (ytTime !== null) {
          playbackTimeRef.current = ytTime;
          bufferedPctRef.current = youtubePlayerBridge.getBufferedPct();
        }
      } else {
        const mediaTime = audioEngine.getPlaybackTimeSec();
        if (mediaTime !== null) {
          playbackTimeRef.current = mediaTime;
          if (maybeTriggerAutomix(mediaTime)) return;
        }
      }
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [
    activeTrack,
    automixEnabled,
    getNextTrackInQueue,
    isPlaying,
    repeat,
  ]);

  // Explicit B/C pause() and resume() — NEVER calls loadTrack when resuming loaded audio
  const pauseTrack = useCallback(() => {
    playRequestIdRef.current += 1;
    if (activeTrack?.provider === 'ytmusic') {
      const exactTime =
        youtubePlayerBridge.getPlaybackTimeSec() ?? playbackTimeRef.current;
      playbackTimeRef.current = exactTime;
      youtubePlayerBridge.pause();
      savePlaybackRecovery(activeTrack, exactTime);
      setSeekVersion((v) => v + 1);
      return;
    }
    const exactTime = audioEngine.getPlaybackTimeSec() ?? playbackTimeRef.current;
    playbackTimeRef.current = exactTime;
    audioEngine.pause();
    savePlaybackRecovery(activeTrack, exactTime);
    setSeekVersion((v) => v + 1);
  }, [activeTrack]);

  const resumeTrack = useCallback(() => {
    if (!activeTrack) return;
    setRecoveryResumeSec(null);

    if (activeTrack.provider === 'ytmusic') {
      if (youtubePlayerBridge.isLoadedForTrack(activeTrack.id)) {
        youtubePlayerBridge.resume(activeTrack.id);
        return;
      }
      loadTrack(activeTrack, playbackTimeRef.current, true);
      return;
    }

    audioEngine.prepareOnUserGesture();

    // Same element + same source loaded -> resume from exact paused timestamp
    if (audioEngine.isLoadedForTrack(activeTrack.id)) {
      audioEngine.resume(activeTrack.id);
      return;
    }

    // Restored after reload (element not loaded yet) -> resolve fresh stream URL + seek to saved position
    loadTrack(activeTrack, playbackTimeRef.current, true);
  }, [activeTrack, loadTrack]);

  const handleTogglePlay = useCallback(() => {
    if (!activeTrack) {
      const firstPlayable =
        playableTracks.find((t) => queueIds.includes(t.id)) ??
        playableTracks[0];
      if (!firstPlayable) {
        showNotice(
          'No stream loaded yet. Search the catalog or import local audio files in Your Library.'
        );
        return;
      }
      loadTrack(firstPlayable, 0, true);
      return;
    }

    if (playbackState === 'ended') {
      if (activeTrack.provider === 'ytmusic') {
        if (!youtubePlayerBridge.replayCurrentTrack()) {
          loadTrack(activeTrack, 0, true);
        }
        return;
      }
      audioEngine.prepareOnUserGesture();
      if (!audioEngine.replayCurrentTrack()) {
        loadTrack(activeTrack, 0, true);
      }
      return;
    }

    if (isPlaying) {
      pauseTrack();
    } else {
      resumeTrack();
    }
  }, [
    activeTrack,
    isPlaying,
    loadTrack,
    pauseTrack,
    playableTracks,
    playbackState,
    queueIds,
    resumeTrack,
    showNotice,
  ]);

  const handleReplayTrack = useCallback(() => {
    if (!activeTrack) return;
    playbackTimeRef.current = 0;
    setSeekVersion((v) => v + 1);
    if (activeTrack.provider === 'ytmusic') {
      if (!youtubePlayerBridge.replayCurrentTrack()) {
        loadTrack(activeTrack, 0, true);
      }
      return;
    }
    audioEngine.prepareOnUserGesture();
    if (!audioEngine.replayCurrentTrack()) {
      loadTrack(activeTrack, 0, true);
    }
  }, [activeTrack, loadTrack]);

  const handleSelectTrack = useCallback(
    (id: TrackId, autoplay = true, customQueue?: TrackId[]) => {
      const chosen = tracksById.get(id);
      if (!chosen) return;
      if (customQueue && customQueue.length > 0) {
        setQueueIds(customQueue);
      }
      if (chosen.isDemo && !chosen.audioUrl) {
        showNotice(
          `"${chosen.title}" is an offline demo entry. Pick a live catalog track or import your own audio file.`
        );
        return;
      }
      const isAlreadyLoaded =
        chosen.provider === 'ytmusic'
          ? youtubePlayerBridge.isLoadedForTrack(id)
          : audioEngine.isLoadedForTrack(id);
      // Same track already loaded -> toggle pause/resume cleanly instead of restarting at 0:00
      if (activeTrackId === id && isAlreadyLoaded && autoplay) {
        if (isPlaying) pauseTrack();
        else resumeTrack();
        return;
      }
      loadTrack(chosen, 0, autoplay);
    },
    [
      activeTrackId,
      isPlaying,
      loadTrack,
      pauseTrack,
      resumeTrack,
      showNotice,
      tracksById,
    ]
  );

  const handleImportLocalFiles = useCallback(
    (files: FileList | File[]) => {
      const { tracks: imported, unsupportedFiles } = importLocalAudioFiles(files);
      if (unsupportedFiles.length > 0) {
        showNotice(
          `Skipped unsupported audio format: ${unsupportedFiles[0]}`
        );
      }
      if (imported.length === 0) return;

      for (const t of imported) {
        if (t.audioUrl) objectUrlsRef.current.push(t.audioUrl);
      }

      setLocalTracks((prev) => [...imported, ...prev]);
      setCatalogTracks((prev) => [...imported, ...prev]);

      const first = imported[0];
      setQueueIds(imported.map((t) => t.id));
      loadTrack(first, 0, true);
    },
    [loadTrack, showNotice]
  );

  // Separate D. nextTrack / previousTrack (always resets new track to 0:00)
  const handleStepTrack = useCallback(
    (dir: 1 | -1) => {
      if (!activeTrack) return;
      const next = getNextTrackInQueue(dir);
      if (!next) return;
      loadTrack(next, 0, isPlaying);
    },
    [activeTrack, getNextTrackInQueue, isPlaying, loadTrack]
  );

  const handleStopPlayback = useCallback(() => {
    playRequestIdRef.current += 1;
    audioEngine.stopDemoSynth(false);
    setDemoMode('off');
    youtubePlayerBridge.stop();
    audioEngine.stop();
    playbackTimeRef.current = 0;
    bufferedPctRef.current = 0;
    setPlaybackState('idle');
    setSeekVersion((v) => v + 1);
  }, []);

  const handleToggleDemoSynth = useCallback(() => {
    if (demoMode === 'playing') {
      audioEngine.pauseDemoSynth();
      setDemoMode('paused');
    } else {
      const startAt =
        demoMode === 'paused' ? audioEngine.getDemoSynthTimeSec() : 0;
      const started = audioEngine.startDemoSynth(startAt);
      if (started) {
        setDemoMode('playing');
      }
    }
  }, [demoMode]);

  const handleUnifiedPlayPause = useCallback(() => {
    if (demoMode !== 'off') {
      handleToggleDemoSynth();
      return;
    }
    if (!activeTrack && !canPlay) {
      handleToggleDemoSynth();
      return;
    }
    handleTogglePlay();
  }, [activeTrack, canPlay, demoMode, handleToggleDemoSynth, handleTogglePlay]);

  const handleSelectPreset = useCallback((presetId: AudioPresetId) => {
    const preset = audioEngine.applyPreset(presetId);
    setActivePreset(presetId);
    setSpatialPos({ ...preset.position });
    setEq({ ...preset.eq });
    setSpatialEnabled(preset.spatialEnabled);
    if (!preset.spatialEnabled) {
      audioEngine.setSpatialAutoOrbit(false);
    }
  }, []);

  const handleChangeSpatialPos = useCallback((next: SpatialPosition) => {
    setSpatialPos(next);
    setActivePreset(null);
    audioEngine.setSpatialPosition(next);
  }, []);

  const handleResetSpatialPos = useCallback(() => {
    const reset = { ...DEFAULT_SPATIAL_POSITION };
    setSpatialPos(reset);
    audioEngine.setSpatialAutoOrbit(false);
    audioEngine.setSpatialPosition(reset);
  }, []);

  const handleToggleSpatial = useCallback(() => {
    setActivePreset(null);
    setSpatialEnabled((prev) => !prev);
  }, []);

  const handleToggleMute = useCallback(() => {
    setIsMuted((prev) => {
      const next = !prev;
      audioEngine.setMuted(next);
      youtubePlayerBridge.setVolume(next ? 0 : volume);
      return next;
    });
  }, [volume]);

  const handleChangeVolume = useCallback(
    (nextVol: number) => {
      const clamped = Math.max(0, Math.min(1, nextVol));
      setVolume(clamped);
      youtubePlayerBridge.setVolume(clamped);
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

  // Separate E. seek(seconds) (preserves play/pause state & stores pending seek)
  const handleScrub = useCallback(
    (nextSec: number) => {
      if (!activeTrack) return;
      const dur =
        activeTrack.provider === 'ytmusic'
          ? Math.max(youtubePlayerBridge.getDurationSec(), activeTrack.durationSec, 1)
          : Math.max(activeTrack.durationSec, 1);
      const clamped = Math.max(0, Math.min(nextSec, dur));
      playbackTimeRef.current = clamped;
      setRecoveryResumeSec(null);

      if (activeTrack.provider === 'ytmusic') {
        if (youtubePlayerBridge.isLoadedForTrack(activeTrack.id)) {
          youtubePlayerBridge.seek(clamped);
        } else {
          loadTrack(activeTrack, clamped, false);
        }
      } else if (audioEngine.isLoadedForTrack(activeTrack.id)) {
        audioEngine.seek(clamped);
      } else {
        // Restoring seek before user pressed Play -> load source at clamped position (stay paused)
        loadTrack(activeTrack, clamped, false);
      }
      savePlaybackRecovery(activeTrack, clamped);
      setSeekVersion((v) => v + 1);
    },
    [activeTrack, loadTrack]
  );

  const handleUnifiedScrub = useCallback(
    (sec: number) => {
      if (demoMode !== 'off') {
        audioEngine.seekDemoSynth(sec);
        playbackTimeRef.current = sec;
        setSeekVersion((v) => v + 1);
        return;
      }
      handleScrub(sec);
    },
    [demoMode, handleScrub]
  );

  // Global keyboard shortcuts respecting inputs and sliders
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      const isTextControl =
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        Boolean(target?.isContentEditable);

      if (e.code === 'Space') {
        if (
          isTextControl ||
          tag === 'BUTTON' ||
          tag === 'A' ||
          target?.getAttribute('role') === 'slider'
        ) {
          return;
        }
        e.preventDefault();
        handleTogglePlay();
        return;
      }

      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        if (isTextControl || target?.getAttribute('role') === 'slider') {
          return;
        }
        if (!activeTrack) return;
        e.preventDefault();
        const liveSec =
          (activeTrack.provider === 'ytmusic'
            ? youtubePlayerBridge.getPlaybackTimeSec()
            : audioEngine.getPlaybackTimeSec()) ?? playbackTimeRef.current;
        const delta = e.key === 'ArrowRight' ? 5 : -5;
        handleScrub(liveSec + delta);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeTrack, handleScrub, handleTogglePlay]);

  const handleToggleLike = useCallback((trackId: TrackId) => {
    setLikedTrackIds((prev) => {
      const next = new Set(prev);
      if (next.has(trackId)) next.delete(trackId);
      else next.add(trackId);
      return next;
    });
  }, []);

  const handleCreatePlaylist = useCallback(
    (name: string, initialTrack?: Track): PlaylistId | null => {
      const trimmed = name.trim();
      if (!trimmed) return null;
      const id: PlaylistId = `custom-${Date.now().toString(36)}`;
      const palette =
        CUSTOM_PLAYLIST_PALETTES[
          customPlaylists.length % CUSTOM_PLAYLIST_PALETTES.length
        ];
      if (initialTrack) {
        registerTracks([initialTrack]);
      }
      const created: Playlist = {
        id,
        title: trimmed,
        subtitle: 'Custom Playlist · Local Vault',
        description: 'Your personal SONIQ collection persisted locally.',
        category: 'playlists',
        isLossless: false,
        isAiMix: false,
        isCustom: true,
        accentHex: palette.accentHex,
        secondaryHex: palette.secondaryHex,
        coverGradient: palette.coverGradient,
        trackIds: initialTrack ? [initialTrack.id] : [],
      };
      setCustomPlaylists((prev) => [...prev, created]);
      showNotice(
        initialTrack
          ? `Created "${trimmed}" with "${initialTrack.title}".`
          : `Created playlist "${trimmed}".`
      );
      return id;
    },
    [customPlaylists.length, registerTracks, showNotice]
  );

  const handleToggleTrackInPlaylist = useCallback(
    (playlistId: PlaylistId, track: Track) => {
      registerTracks([track]);
      const isCustom = customPlaylists.some((pl) => pl.id === playlistId);

      if (isCustom) {
        setCustomPlaylists((prev) =>
          prev.map((pl) => {
            if (pl.id !== playlistId) return pl;
            const exists = pl.trackIds.includes(track.id);
            const nextIds = exists
              ? pl.trackIds.filter((id) => id !== track.id)
              : [...pl.trackIds, track.id];
            showNotice(
              exists
                ? `Removed "${track.title}" from "${pl.title}".`
                : `Added "${track.title}" to "${pl.title}".`
            );
            return { ...pl, trackIds: nextIds };
          })
        );
        return;
      }

      const builtIn = PLAYLISTS.find((pl) => pl.id === playlistId);
      if (!builtIn) return;
      setPlaylistTrackOverrides((prev) => {
        const currentIds =
          prev[playlistId] ??
          curatedTrackIdsByPlaylist[playlistId] ??
          builtIn.trackIds;
        const exists = currentIds.includes(track.id);
        const nextIds = exists
          ? currentIds.filter((id) => id !== track.id)
          : [track.id, ...currentIds];
        showNotice(
          exists
            ? `Removed "${track.title}" from "${builtIn.title}".`
            : `Added "${track.title}" to "${builtIn.title}".`
        );
        return { ...prev, [playlistId]: nextIds };
      });
    },
    [curatedTrackIdsByPlaylist, customPlaylists, registerTracks, showNotice]
  );

  const handleDeletePlaylist = useCallback(
    (playlistId: PlaylistId) => {
      setCustomPlaylists((prev) => prev.filter((pl) => pl.id !== playlistId));
      if (activePlaylistId === playlistId) {
        setActivePlaylistId('midnight-coding');
      }
      showNotice('Playlist deleted.');
    },
    [activePlaylistId, showNotice]
  );

  const handleRemoveFromQueue = useCallback((trackId: TrackId) => {
    setQueueIds((prev) => {
      const idx = prev.indexOf(trackId);
      if (idx < 0) return prev;
      return [...prev.slice(0, idx), ...prev.slice(idx + 1)];
    });
  }, []);

  const handleClearQueue = useCallback(() => {
    setQueueIds(activeTrackId ? [activeTrackId] : []);
  }, [activeTrackId]);

  const handleToggleShuffle = useCallback(() => {
    setShuffle((prev) => !prev);
  }, []);

  const handleCycleRepeat = useCallback(() => {
    setRepeat((prev) =>
      prev === 'off' ? 'all' : prev === 'all' ? 'one' : 'off'
    );
  }, []);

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
    if (demoMode !== 'off') {
      audioEngine.stopDemoSynth(false);
      setDemoMode('off');
    }
    setAppMode('player');
    setStageMode(false);
  }, [demoMode]);

  const handleBackToShowcase = useCallback(() => {
    setStageMode(false);
    setAppMode('showcase');
  }, []);

  // Reserve heavy WebGL 3D vinyl scene exclusively for Web Player Stage Mode
  // (keeps Hero and Sound Engine lightweight with zero giant sphere or orbital rings)
  const shouldRender3D = stageMode;
  const isDemoActive = demoMode !== 'off';
  const isDemoPlaying = demoMode === 'playing';
  const visualIsPlaying = isPlaying || isDemoPlaying;

  return (
    <>
      {/* Root-Level Full-Viewport Scroll-Driven Exploded Spatial Waveform (Showcase Only) */}
      {appMode === 'showcase' && (
        <SpatialWaveform
          theme={theme}
          isPlaying={visualIsPlaying}
          isMuted={isMuted}
          spatialEnabled={spatialEnabled}
          reducedMotion={reducedMotion}
          lockSectionId="chapter-engine"
        />
      )}

      <div className="relative z-10 min-h-[100dvh] selection:bg-emerald-500/30">
        <a
          href={appMode === 'player' ? '#player-main-scroll' : '#chapter-hero'}
          className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[60] focus:px-4 focus:py-2.5 focus:rounded-full focus:text-xs focus:font-semibold focus:text-white focus:bg-emerald-600 focus:shadow-lg"
        >
          Skip to main content
        </a>

        {/* Lazy-Loaded 3D WebGL Stage (only mounted for Web Player 3D Stage Mode) */}
      {shouldRender3D && (
        <Suspense fallback={null}>
          <LazySceneCanvas
            theme={theme}
            appMode={appMode}
            stageMode={stageMode}
            scrollStateRef={scrollStateRef}
            isPlaying={visualIsPlaying}
            bpm={activeTrack?.bpm ?? 88}
            spatialEnabled={spatialEnabled}
            dynamicPrimaryHex={dynamicAccent.primaryHex}
            dynamicSecondaryHex={dynamicAccent.secondaryHex}
            reducedMotion={reducedMotion}
            isVisible={isVisible}
          />
        </Suspense>
      )}

      <AnimatePresence mode="wait">
        {appMode === 'showcase' ? (
          <motion.div
            key="showcase"
            className="relative z-10 overflow-x-clip"
            initial={reducedMotion ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={reducedMotion ? undefined : { opacity: 0 }}
            transition={{ duration: 0.28, ease: 'easeOut' }}
          >
            <Navbar
              theme={theme}
              onToggleTheme={handleToggleTheme}
              onNavigate={navigateToSection}
              onOpenWebPlayer={handleOpenWebPlayer}
              isPlaying={visualIsPlaying}
              activeChapter={activeChapter}
              scrollProgressRef={scrollProgressRef}
            />

            <main ref={mainRef} className="relative z-10 overflow-x-clip">
              <HeroChapter
                theme={theme}
                activeTrack={activeTrack}
                hasMultipleTracks={playableTracks.length > 1}
                isPlaying={isPlaying}
                isDemoActive={isDemoActive}
                isDemoPlaying={isDemoPlaying}
                playbackTimeRef={playbackTimeRef}
                seekVersion={seekVersion}
                volume={volume}
                isMuted={isMuted}
                spatialEnabled={spatialEnabled}
                activePreset={activePreset}
                onPlayPause={handleUnifiedPlayPause}
                onStepTrack={handleStepTrack}
                onScrub={handleUnifiedScrub}
                onChangeVolume={handleChangeVolume}
                onToggleMute={handleToggleMute}
                onSelectPreset={handleSelectPreset}
                onOpenWebPlayer={handleOpenWebPlayer}
                onExploreEngine={() => navigateToSection('chapter-engine')}
                reducedMotion={reducedMotion}
              />

              <EngineChapter
                isPlaying={isPlaying}
                isDemoPlaying={isDemoPlaying}
                isMuted={isMuted}
                reducedMotion={reducedMotion}
              />

              <SandboxChapter
                tracks={orderedShowcaseTracks}
                activeTrack={activeTrack}
                canPlay={canPlay}
                isPlaying={isPlaying}
                demoMode={demoMode}
                activePreset={activePreset}
                spatialPos={spatialPos}
                playbackTimeRef={playbackTimeRef}
                seekVersion={seekVersion}
                spatialEnabled={spatialEnabled}
                isMuted={isMuted}
                volume={volume}
                selectedMoodId={selectedMoodId}
                onSelectTrack={(id, autoplay) =>
                  handleSelectTrack(id, autoplay)
                }
                onTogglePlay={handleTogglePlay}
                onToggleDemoSynth={handleToggleDemoSynth}
                onStopPlayback={handleStopPlayback}
                onStepTrack={handleStepTrack}
                onScrub={handleScrub}
                onToggleSpatial={handleToggleSpatial}
                onSelectPreset={handleSelectPreset}
                onChangeSpatialPos={handleChangeSpatialPos}
                onResetSpatialPos={handleResetSpatialPos}
                onChangeVolume={handleChangeVolume}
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
              playlists={playlists}
              upNextTracks={upNextTracks}
              isLoadingTrending={isLoadingTrending}
              lyricsLoading={lyricsLoading}
              activeTrack={activeTrack}
              canPlay={canPlay}
              playbackNotice={playbackNotice}
              playbackState={playbackState}
              isPlaying={isPlaying}
              playbackTimeRef={playbackTimeRef}
              bufferedPctRef={bufferedPctRef}
              seekVersion={seekVersion}
              recoveryResumeSec={recoveryResumeSec}
              onDismissRecovery={() => setRecoveryResumeSec(null)}
              onResumeRecovery={resumeTrack}
              onReplayTrack={handleReplayTrack}
              onRetryLyrics={handleRetryLyrics}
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
              onToggleTrackInPlaylist={handleToggleTrackInPlaylist}
              onCreatePlaylist={handleCreatePlaylist}
              onDeletePlaylist={handleDeletePlaylist}
              onRemoveFromQueue={handleRemoveFromQueue}
              onClearQueue={handleClearQueue}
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
      {/* Persistent Visible Official YouTube IFrame Viewport (never unmounts mid-track) */}
      <YouTubeMiniViewport
        activeTrack={activeTrack}
        visible={appMode === 'player' || activeTrack?.provider === 'ytmusic'}
      />
      </div>
    </>
  );
}
