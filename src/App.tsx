import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import Lenis from 'lenis';
import { AnimatePresence, motion } from 'motion/react';
import { audioEngine, type EqSettings } from './lib/audioEngine';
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
const VALID_TRACK_IDS = new Set<TrackId>(TRACKS.map((t) => t.id));
const DEFAULT_QUEUE_IDS: TrackId[] = TRACKS.map((t) => t.id);

interface PersistedPlayerState {
  activeTrackId?: TrackId;
  activePlaylistId?: PlaylistId;
  queueIds?: TrackId[];
  shuffle?: boolean;
  repeat?: RepeatMode;
  volume?: number;
  spatialEnabled?: boolean;
  eq?: EqSettings;
}

function readPersistedLikedIds(): Set<TrackId> {
  if (typeof window === 'undefined') {
    return new Set<TrackId>(['midnight-lofi', 'glass-horizon']);
  }
  try {
    const raw = window.localStorage.getItem(LIKED_STORAGE_KEY);
    if (!raw) return new Set<TrackId>(['midnight-lofi', 'glass-horizon']);
    const parsed = JSON.parse(raw) as unknown;
    if (Array.isArray(parsed)) {
      const valid = parsed.filter(
        (id): id is TrackId =>
          typeof id === 'string' && VALID_TRACK_IDS.has(id as TrackId)
      );
      return new Set<TrackId>(valid);
    }
  } catch {
    // Ignore storage read failure
  }
  return new Set<TrackId>(['midnight-lofi', 'glass-horizon']);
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

  const [selectedMoodId, setSelectedMoodId] =
    useState<MoodPromptId>('deep-focus');
  const [activeTrackId, setActiveTrackId] = useState<TrackId>(() =>
    initialPlayerState.activeTrackId &&
    VALID_TRACK_IDS.has(initialPlayerState.activeTrackId)
      ? initialPlayerState.activeTrackId
      : 'midnight-lofi'
  );
  const [activePlaylistId, setActivePlaylistId] = useState<PlaylistId>(
    () => initialPlayerState.activePlaylistId ?? 'midnight-coding'
  );
  const [queueIds, setQueueIds] = useState<TrackId[]>(() => {
    const persisted = initialPlayerState.queueIds?.filter((id) =>
      VALID_TRACK_IDS.has(id)
    );
    return persisted && persisted.length > 0 ? persisted : DEFAULT_QUEUE_IDS;
  });
  const [likedTrackIds, setLikedTrackIds] = useState<Set<TrackId>>(() =>
    readPersistedLikedIds()
  );

  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTimeSec, setCurrentTimeSec] = useState(24);
  const [spatialEnabled, setSpatialEnabled] = useState(
    () => initialPlayerState.spatialEnabled ?? true
  );
  const [shuffle, setShuffle] = useState(
    () => initialPlayerState.shuffle ?? false
  );
  const [repeat, setRepeat] = useState<RepeatMode>(
    () => initialPlayerState.repeat ?? 'all'
  );
  const [volume, setVolume] = useState(() =>
    typeof initialPlayerState.volume === 'number'
      ? Math.max(0, Math.min(1, initialPlayerState.volume))
      : 0.72
  );
  const [eq, setEq] = useState<EqSettings>(() => ({
    lowDb: initialPlayerState.eq?.lowDb ?? 0,
    midDb: initialPlayerState.eq?.midDb ?? 0,
    highDb: initialPlayerState.eq?.highDb ?? 0,
  }));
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

  const tracksById = useMemo(
    () => new Map(TRACKS.map((t) => [t.id, t])),
    []
  );

  // Showcase AI-ranked 3-track queue based on active Mood Prompt
  const orderedShowcaseTracks = useMemo(() => {
    return [...TRACKS]
      .sort(
        (a, b) =>
          b.moodAffinity[selectedMoodId] - a.moodAffinity[selectedMoodId]
      )
      .slice(0, 3);
  }, [selectedMoodId]);

  const activeTrack = useMemo(
    () => tracksById.get(activeTrackId) ?? TRACKS[0],
    [activeTrackId, tracksById]
  );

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
      window.localStorage.setItem(
        LIKED_STORAGE_KEY,
        JSON.stringify(Array.from(likedTrackIds))
      );
    } catch {
      // ignore storage failure
    }
  }, [likedTrackIds]);

  // Persist active queue and player preferences to localStorage
  useEffect(() => {
    try {
      const payload: PersistedPlayerState = {
        activeTrackId,
        activePlaylistId,
        queueIds,
        shuffle,
        repeat,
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
    activeTrackId,
    eq,
    queueIds,
    repeat,
    shuffle,
    spatialEnabled,
    volume,
  ]);

  // Keep audioEngine gain, EQ & spatial settings synchronized on mount / changes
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
      const effectiveQueue = queueIds.length > 0 ? queueIds : DEFAULT_QUEUE_IDS;
      if (shuffle && effectiveQueue.length > 1) {
        const candidates = effectiveQueue.filter((id) => id !== activeTrack.id);
        const pick = candidates[Math.floor(Math.random() * candidates.length)];
        return tracksById.get(pick) ?? activeTrack;
      }

      const idx = effectiveQueue.indexOf(activeTrack.id);
      const safeIdx = idx >= 0 ? idx : 0;
      const rawNext = safeIdx + dir;

      if (repeat === 'off' && (rawNext < 0 || rawNext >= effectiveQueue.length)) {
        return null;
      }

      const nextIdx = (rawNext + effectiveQueue.length) % effectiveQueue.length;
      return tracksById.get(effectiveQueue[nextIdx]) ?? TRACKS[0];
    },
    [activeTrack, queueIds, repeat, shuffle, tracksById]
  );

  // High-precision playback clock progression (200ms) + automatic queue advancement
  useEffect(() => {
    if (!isPlaying) return;
    let lastNow = performance.now();
    const id = window.setInterval(() => {
      const now = performance.now();
      const deltaSec = Math.max(0, (now - lastNow) / 1000);
      lastNow = now;

      setCurrentTimeSec((prev) => {
        const nextTime = prev + deltaSec;
        if (nextTime >= activeTrack.durationSec) {
          if (repeat === 'one') {
            audioEngine.seek(0);
            audioEngine.start(activeTrack);
            return 0;
          }
          const next = getNextTrackInQueue(1);
          if (!next) {
            setIsPlaying(false);
            audioEngine.stop();
            return 0;
          }
          setActiveTrackId(next.id);
          audioEngine.start(next);
          return 0;
        }
        return nextTime;
      });
    }, 200);

    return () => window.clearInterval(id);
  }, [activeTrack, getNextTrackInQueue, isPlaying, repeat]);

  // Stop audio on unmount
  useEffect(() => {
    return () => {
      audioEngine.stop();
    };
  }, []);

  const handleTogglePlay = useCallback(() => {
    setIsPlaying((prev) => {
      const next = !prev;
      if (next) {
        audioEngine.start(activeTrack);
      } else {
        audioEngine.stop();
      }
      return next;
    });
  }, [activeTrack]);

  const handleSelectTrack = useCallback(
    (id: TrackId, autoplay = true, customQueue?: TrackId[]) => {
      const chosen = tracksById.get(id);
      if (!chosen) return;
      if (customQueue && customQueue.length > 0) {
        setQueueIds(customQueue);
      }
      setActiveTrackId(id);
      setCurrentTimeSec(0);
      if (autoplay) {
        setIsPlaying(true);
        audioEngine.start(chosen);
      }
    },
    [tracksById]
  );

  const handleStepTrack = useCallback(
    (dir: 1 | -1) => {
      const effectiveQueue = queueIds.length > 0 ? queueIds : DEFAULT_QUEUE_IDS;
      let next: Track | null = null;
      if (shuffle && effectiveQueue.length > 1) {
        const candidates = effectiveQueue.filter((id) => id !== activeTrack.id);
        const pick = candidates[Math.floor(Math.random() * candidates.length)];
        next = tracksById.get(pick) ?? activeTrack;
      } else {
        const idx = effectiveQueue.indexOf(activeTrack.id);
        const safeIdx = idx >= 0 ? idx : 0;
        const nextIdx =
          (safeIdx + dir + effectiveQueue.length) % effectiveQueue.length;
        next = tracksById.get(effectiveQueue[nextIdx]) ?? TRACKS[0];
      }
      if (!next) return;
      setActiveTrackId(next.id);
      setCurrentTimeSec(0);
      if (isPlaying) {
        audioEngine.start(next);
      }
    },
    [activeTrack, isPlaying, queueIds, shuffle, tracksById]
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

  const handleChangeVolume = useCallback((nextVol: number) => {
    const clamped = Math.max(0, Math.min(1, nextVol));
    setVolume(clamped);
    if (clamped > 0 && isMuted) {
      setIsMuted(false);
      audioEngine.setMuted(false);
    } else if (clamped === 0 && !isMuted) {
      setIsMuted(true);
      audioEngine.setMuted(true);
    }
  }, [isMuted]);

  const handleScrub = useCallback((nextSec: number) => {
    setCurrentTimeSec(nextSec);
    audioEngine.seek(nextSec);
  }, []);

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

  const handleSelectMood = useCallback(
    (moodId: MoodPromptId, autoplay = false) => {
      setSelectedMoodId(moodId);
      const ranked = [...TRACKS].sort(
        (a, b) => b.moodAffinity[moodId] - a.moodAffinity[moodId]
      );
      setQueueIds(ranked.map((t) => t.id));
      const topTrack = ranked[0];
      if (topTrack) {
        setActiveTrackId(topTrack.id);
        setCurrentTimeSec(0);
        if (autoplay || isPlaying) {
          setIsPlaying(true);
          audioEngine.start(topTrack);
        }
      }
    },
    [isPlaying]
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

  const handleOpenWebPlayer = useCallback(() => {
    setAppMode('player');
    setStageMode(false);
    if (!isPlaying) {
      setIsPlaying(true);
      audioEngine.start(activeTrack);
    }
  }, [activeTrack, isPlaying]);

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
        bpm={activeTrack.bpm}
        spatialEnabled={spatialEnabled}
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
                onSelectMood={(moodId) => handleSelectMood(moodId, false)}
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
              activeTrack={activeTrack}
              isPlaying={isPlaying}
              currentTimeSec={currentTimeSec}
              spatialEnabled={spatialEnabled}
              isMuted={isMuted}
              volume={volume}
              eq={eq}
              shuffle={shuffle}
              repeat={repeat}
              stageMode={stageMode}
              selectedMoodId={selectedMoodId}
              activePlaylistId={activePlaylistId}
              likedTrackIds={likedTrackIds}
              reducedMotion={reducedMotion}
              onToggleTheme={handleToggleTheme}
              onBackToShowcase={handleBackToShowcase}
              onTogglePlay={handleTogglePlay}
              onPlayTrack={(trackId, nextQueue) =>
                handleSelectTrack(trackId, true, nextQueue)
              }
              onStepTrack={handleStepTrack}
              onScrub={handleScrub}
              onToggleLike={handleToggleLike}
              onToggleShuffle={handleToggleShuffle}
              onCycleRepeat={handleCycleRepeat}
              onToggleSpatial={handleToggleSpatial}
              onToggleStageMode={() => setStageMode((s) => !s)}
              onSetStageMode={setStageMode}
              onChangeVolume={handleChangeVolume}
              onChangeEq={setEq}
              onToggleMute={handleToggleMute}
              onSelectMoodMix={(moodId) => handleSelectMood(moodId, true)}
              onSelectPlaylistId={setActivePlaylistId}
            />
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
