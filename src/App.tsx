import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import Lenis from 'lenis';
import { soundEngine } from './audio/soundEngine';
import { BentoChapter } from './components/chapters/BentoChapter';
import { EngineChapter } from './components/chapters/EngineChapter';
import { HeroChapter } from './components/chapters/HeroChapter';
import { SandboxChapter } from './components/chapters/SandboxChapter';
import { SceneCanvas } from './components/three/SceneCanvas';
import { Navbar } from './components/ui/Navbar';
import { TRACKS } from './data/tracks';
import { useDocumentVisible } from './hooks/useDocumentVisible';
import { useReducedMotion } from './hooks/useReducedMotion';
import type {
  MoodPromptId,
  ScrollState,
  ThemeMode,
  TrackId,
} from './types/soniq';

gsap.registerPlugin(ScrollTrigger);

function getChapterFromProgress(progress: number): number {
  if (progress < 0.25) return 0;
  if (progress < 0.5) return 1;
  if (progress < 0.8) return 2;
  return 3;
}

export default function App() {
  const reducedMotion = useReducedMotion();
  const isVisible = useDocumentVisible();

  const [theme, setTheme] = useState<ThemeMode>(() => {
    if (typeof document !== 'undefined') {
      const attr = document.documentElement.getAttribute('data-theme');
      if (attr === 'light' || attr === 'dark') return attr;
    }
    return 'dark';
  });

  const [selectedMoodId, setSelectedMoodId] =
    useState<MoodPromptId>('deep-focus');
  const [activeTrackId, setActiveTrackId] = useState<TrackId>('midnight-lofi');
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTimeSec, setCurrentTimeSec] = useState(24);
  const [spatialEnabled, setSpatialEnabled] = useState(true);
  const [isMuted, setIsMuted] = useState(false);
  const [activeChapter, setActiveChapter] = useState(0);

  const mainRef = useRef<HTMLDivElement>(null);
  const lenisRef = useRef<Lenis | null>(null);
  const scrollProgressRef = useRef<HTMLDivElement>(null);
  const scrollStateRef = useRef<ScrollState>({
    progress: 0,
    velocity: 0,
    chapter: 0,
  });
  const audioEnergyRef = useRef<number>(0.1);
  const energyBinsRef = useRef<number[]>(new Array(12).fill(0.1));

  // AI-ranked track queue based on active Mood Prompt
  const orderedTracks = useMemo(() => {
    return [...TRACKS].sort(
      (a, b) =>
        b.moodAffinity[selectedMoodId] - a.moodAffinity[selectedMoodId]
    );
  }, [selectedMoodId]);

  const activeTrack = useMemo(
    () => TRACKS.find((t) => t.id === activeTrackId) ?? orderedTracks[0],
    [activeTrackId, orderedTracks]
  );

  // Sync theme attribute and localStorage
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    try {
      localStorage.setItem('soniq-theme', theme);
    } catch {
      // ignore storage failure in private modes
    }
  }, [theme]);

  const handleToggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  // Lenis + GSAP ScrollTrigger Choreography
  useEffect(() => {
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
  }, [reducedMotion]);

  // Real-time audio energy sampler driving 3D ferrofluid core waves
  useEffect(() => {
    if (!isVisible) return;
    let rafId = 0;
    const startMs = performance.now();

    const loop = (nowMs: number) => {
      const elapsed = (nowMs - startMs) / 1000;
      const avg = soundEngine.sampleSpectrum(
        energyBinsRef.current,
        activeTrack.bpm,
        isPlaying,
        elapsed
      );
      audioEnergyRef.current = avg;
      rafId = window.requestAnimationFrame(loop);
    };

    rafId = window.requestAnimationFrame(loop);
    return () => window.cancelAnimationFrame(rafId);
  }, [activeTrack.bpm, isPlaying, isVisible]);

  // Playback clock progression + automatic advance to next AI-ranked track
  useEffect(() => {
    if (!isPlaying) return;
    const id = window.setInterval(() => {
      setCurrentTimeSec((prev) => {
        if (prev + 1 >= activeTrack.durationSec) {
          const idx = orderedTracks.findIndex((t) => t.id === activeTrack.id);
          const next = orderedTracks[(idx + 1) % orderedTracks.length];
          setActiveTrackId(next.id);
          soundEngine.start(next);
          return 0;
        }
        return prev + 1;
      });
    }, 1000);

    return () => window.clearInterval(id);
  }, [activeTrack.durationSec, activeTrack.id, isPlaying, orderedTracks]);

  // Stop audio on unmount
  useEffect(() => {
    return () => {
      soundEngine.stop();
    };
  }, []);

  const handleTogglePlay = useCallback(() => {
    setIsPlaying((prev) => {
      const next = !prev;
      if (next) {
        soundEngine.start(activeTrack);
      } else {
        soundEngine.stop();
      }
      return next;
    });
  }, [activeTrack]);

  const handleSelectTrack = useCallback(
    (id: TrackId, autoplay = true) => {
      const chosen = TRACKS.find((t) => t.id === id);
      if (!chosen) return;
      setActiveTrackId(id);
      setCurrentTimeSec(0);
      if (autoplay) {
        setIsPlaying(true);
        soundEngine.start(chosen);
      }
    },
    []
  );

  const handleStepTrack = useCallback(
    (dir: 1 | -1) => {
      const idx = orderedTracks.findIndex((t) => t.id === activeTrack.id);
      const nextIdx =
        (idx + dir + orderedTracks.length) % orderedTracks.length;
      const next = orderedTracks[nextIdx];
      setActiveTrackId(next.id);
      setCurrentTimeSec(0);
      if (isPlaying) {
        soundEngine.start(next);
      }
    },
    [activeTrack.id, isPlaying, orderedTracks]
  );

  const handleToggleSpatial = useCallback(() => {
    setSpatialEnabled((prev) => {
      const next = !prev;
      soundEngine.setSpatialEnabled(next);
      return next;
    });
  }, []);

  const handleToggleMute = useCallback(() => {
    setIsMuted((prev) => {
      const next = !prev;
      soundEngine.setMuted(next);
      return next;
    });
  }, []);

  const handleSelectMood = useCallback(
    (moodId: MoodPromptId) => {
      setSelectedMoodId(moodId);
      const ranked = [...TRACKS].sort(
        (a, b) => b.moodAffinity[moodId] - a.moodAffinity[moodId]
      );
      const topTrack = ranked[0];
      if (topTrack && topTrack.id !== activeTrack.id) {
        setActiveTrackId(topTrack.id);
        setCurrentTimeSec(0);
        if (isPlaying) {
          soundEngine.start(topTrack);
        }
      }
    },
    [activeTrack.id, isPlaying]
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

  const handleLaunchPlayer = useCallback(() => {
    navigateToSection('chapter-sandbox');
    if (!isPlaying) {
      setIsPlaying(true);
      soundEngine.start(activeTrack);
    }
  }, [activeTrack, isPlaying, navigateToSection]);

  return (
    <div className="relative min-h-[100dvh] selection:bg-emerald-500/30">
      {/* Persistent Fixed 3D WebGL Stage */}
      <SceneCanvas
        theme={theme}
        scrollStateRef={scrollStateRef}
        isPlaying={isPlaying}
        bpm={activeTrack.bpm}
        spatialEnabled={spatialEnabled}
        audioEnergyRef={audioEnergyRef}
        reducedMotion={reducedMotion}
        isVisible={isVisible}
      />

      {/* Floating Glass Navbar + Top Scroll Progress Bar */}
      <Navbar
        theme={theme}
        onToggleTheme={handleToggleTheme}
        onNavigate={navigateToSection}
        isPlaying={isPlaying}
        activeChapter={activeChapter}
        scrollProgressRef={scrollProgressRef}
      />

      {/* 4-Chapter Scrollable Narrative Foreground */}
      <main ref={mainRef} className="relative z-10">
        <HeroChapter
          onLaunchPlayer={handleLaunchPlayer}
          onExploreEngine={() => navigateToSection('chapter-engine')}
          reducedMotion={reducedMotion}
        />

        <EngineChapter reducedMotion={reducedMotion} />

        <SandboxChapter
          tracks={orderedTracks}
          activeTrack={activeTrack}
          isPlaying={isPlaying}
          currentTimeSec={currentTimeSec}
          spatialEnabled={spatialEnabled}
          isMuted={isMuted}
          selectedMoodId={selectedMoodId}
          onSelectTrack={handleSelectTrack}
          onTogglePlay={handleTogglePlay}
          onStepTrack={handleStepTrack}
          onScrub={setCurrentTimeSec}
          onToggleSpatial={handleToggleSpatial}
          onToggleMute={handleToggleMute}
          onSelectMood={handleSelectMood}
          reducedMotion={reducedMotion}
        />

        <BentoChapter
          onLaunchSandbox={handleLaunchPlayer}
          reducedMotion={reducedMotion}
        />
      </main>
    </div>
  );
}
