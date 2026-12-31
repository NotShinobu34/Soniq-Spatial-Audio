import { useEffect, useRef, useState, type RefObject } from 'react';
import { AudioLines, Disc3, Menu, Moon, Sun, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import type { ThemeMode } from '../../types/soniq';

interface NavbarProps {
  theme: ThemeMode;
  onToggleTheme: () => void;
  onNavigate: (sectionId: string) => void;
  onOpenWebPlayer: () => void;
  isPlaying: boolean;
  activeChapter: number;
  scrollProgressRef: RefObject<HTMLDivElement | null>;
}

const NAV_ITEMS = [
  { id: 'chapter-hero', label: 'Stage', chapter: 0 },
  { id: 'chapter-engine', label: 'Engine', chapter: 1 },
  { id: 'chapter-sandbox', label: 'Sandbox', chapter: 2 },
  { id: 'chapter-bento', label: 'Specs', chapter: 3 },
];

export function Navbar({
  theme,
  onToggleTheme,
  onNavigate,
  onOpenWebPlayer,
  isPlaying,
  activeChapter,
  scrollProgressRef,
}: NavbarProps) {
  const isLight = theme === 'light';
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const navContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!mobileMenuOpen) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMobileMenuOpen(false);
      }
    };

    const onPointerDown = (e: PointerEvent) => {
      if (
        navContainerRef.current &&
        !navContainerRef.current.contains(e.target as Node)
      ) {
        setMobileMenuOpen(false);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('pointerdown', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('pointerdown', onPointerDown);
    };
  }, [mobileMenuOpen]);

  const handleNavClick = (sectionId: string) => {
    setMobileMenuOpen(false);
    onNavigate(sectionId);
  };

  return (
    <header className="fixed top-0 left-0 right-0 z-50 pointer-events-none">
      {/* Top-edge Emerald -> Cyan -> Violet scroll progress indicator */}
      <div
        className="w-full h-[2px] overflow-hidden"
        style={{ backgroundColor: 'var(--border-hairline)' }}
        aria-hidden="true"
      >
        <div
          ref={scrollProgressRef}
          className="h-full w-full origin-left"
          style={{
            transform: 'scaleX(0)',
            background:
              'linear-gradient(90deg, var(--accent-emerald) 0%, var(--accent-cyan) 50%, var(--accent-violet) 100%)',
            boxShadow: '0 0 12px var(--accent-emerald-glow)',
          }}
        />
      </div>

      <div
        ref={navContainerRef}
        className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 pt-3 sm:pt-4"
      >
        <nav
          aria-label="Primary navigation"
          className="pointer-events-auto soniq-glass-elevated soniq-dock-blur rounded-full px-2.5 sm:px-5 h-14 flex items-center justify-between gap-2 sm:gap-3"
        >
          {/* Brand Logo */}
          <button
            type="button"
            onClick={() => handleNavClick('chapter-hero')}
            className="focus-ring flex items-center gap-2 sm:gap-2.5 rounded-full py-1.5 px-1.5 sm:px-2 cursor-pointer shrink-0 transition-opacity duration-200 hover:opacity-90"
          >
            <span
              className="size-8 rounded-full flex items-center justify-center border"
              style={{
                backgroundColor: 'rgba(16, 185, 129, 0.14)',
                borderColor: 'rgba(16, 185, 129, 0.35)',
              }}
            >
              <AudioLines
                className="size-4"
                style={{ color: 'var(--accent-emerald)' }}
                aria-hidden="true"
              />
            </span>
            <span className="font-display font-bold tracking-tight text-sm sm:text-lg">
              SONIQ
            </span>
            <span
              className="hidden lg:inline-flex items-center justify-center gap-1.5 min-w-[118px] text-[11px] font-mono-tabular uppercase px-2.5 py-0.5 rounded-full border whitespace-nowrap"
              style={{
                borderColor: 'var(--border-hairline)',
                color: isPlaying
                  ? 'var(--accent-emerald-text)'
                  : 'var(--text-muted)',
                backgroundColor: 'var(--bg-pill)',
              }}
            >
              <span
                className={`size-1.5 rounded-full ${isPlaying ? 'animate-pulse motion-reduce:animate-none' : ''}`}
                style={{
                  backgroundColor: isPlaying
                    ? 'var(--accent-emerald)'
                    : 'var(--text-muted)',
                }}
              />
              {isPlaying ? 'LIVE AUDIO' : 'SPATIAL AUDIO'}
            </span>
          </button>

          {/* Center Chapter Links (Desktop / Tablet Landscape) */}
          <ul className="hidden md:flex items-center gap-1">
            {NAV_ITEMS.map((item) => {
              const active = activeChapter === item.chapter;
              return (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => handleNavClick(item.id)}
                    aria-current={active ? 'location' : undefined}
                    className="focus-ring relative px-3.5 py-2 text-xs font-medium rounded-full transition-colors duration-200 hover:bg-white/5 cursor-pointer"
                    style={{
                      color: active
                        ? 'var(--text-primary)'
                        : 'var(--text-secondary)',
                    }}
                  >
                    {active && (
                      <motion.span
                        layoutId="nav-active-pill"
                        transition={{
                          type: 'spring',
                          stiffness: 380,
                          damping: 32,
                        }}
                        className="absolute inset-0 rounded-full -z-10"
                        style={{
                          background:
                            'linear-gradient(135deg, rgba(16,185,129,0.16), rgba(6,182,212,0.12), rgba(139,92,246,0.14))',
                          border: '1px solid rgba(16, 185, 129, 0.36)',
                        }}
                      />
                    )}
                    {item.label}
                  </button>
                </li>
              );
            })}
          </ul>

          {/* Right Controls: Theme Toggle, Sandbox CTA & Mobile Menu Toggle */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={
                isLight
                  ? 'Switch to Midnight Studio dark mode'
                  : 'Switch to Alabaster Vinyl light mode'
              }
              title={
                isLight
                  ? 'Switch to Midnight Studio (Dark)'
                  : 'Switch to Alabaster Vinyl (Light)'
              }
              className="focus-ring relative h-10 sm:h-11 min-w-[40px] sm:min-w-[44px] px-2.5 sm:px-3.5 rounded-full flex items-center justify-center gap-2 border transition-colors duration-200 hover:border-emerald-500/40 cursor-pointer"
              style={{
                backgroundColor: 'var(--bg-pill)',
                borderColor: 'var(--border-hairline)',
                color: 'var(--text-primary)',
              }}
            >
              <motion.span
                key={theme}
                initial={{ rotate: -35, scale: 0.75, opacity: 0 }}
                animate={{ rotate: 0, scale: 1, opacity: 1 }}
                transition={{ duration: 0.25, ease: 'easeOut' }}
                className="flex items-center justify-center"
              >
                {isLight ? (
                  <Sun
                    className="size-4"
                    style={{ color: 'var(--accent-emerald-text)' }}
                    aria-hidden="true"
                  />
                ) : (
                  <Moon
                    className="size-4"
                    style={{ color: 'var(--accent-emerald-text)' }}
                    aria-hidden="true"
                  />
                )}
              </motion.span>
              <span className="hidden sm:inline text-xs font-medium whitespace-nowrap">
                {isLight ? 'Alabaster' : 'Midnight'}
              </span>
            </button>

            <button
              type="button"
              onClick={onOpenWebPlayer}
              aria-label="Open SONIQ Web Player Sandbox"
              className="focus-ring soniq-cta-btn h-10 sm:h-11 px-3 sm:px-5 rounded-full text-xs font-semibold tracking-tight text-white inline-flex items-center gap-1.5 sm:gap-2 cursor-pointer whitespace-nowrap"
              style={{
                background:
                  'linear-gradient(135deg, var(--accent-emerald) 0%, var(--accent-emerald-deep) 100%)',
                boxShadow: '0 6px 20px -4px var(--accent-emerald-glow)',
              }}
            >
              <Disc3 className="size-3.5 shrink-0" aria-hidden="true" />
              <span className="hidden min-[400px]:inline">Try Sandbox</span>
              <span className="min-[400px]:hidden">Sandbox</span>
            </button>

            {/* Mobile Menu Trigger */}
            <button
              type="button"
              onClick={() => setMobileMenuOpen((open) => !open)}
              aria-expanded={mobileMenuOpen}
              aria-controls="mobile-nav-menu"
              aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
              className="focus-ring md:hidden size-10 rounded-full border flex items-center justify-center transition-colors duration-200 cursor-pointer"
              style={{
                backgroundColor: mobileMenuOpen
                  ? 'rgba(16, 185, 129, 0.14)'
                  : 'var(--bg-pill)',
                borderColor: mobileMenuOpen
                  ? 'rgba(16, 185, 129, 0.4)'
                  : 'var(--border-hairline)',
                color: 'var(--text-primary)',
              }}
            >
              {mobileMenuOpen ? (
                <X className="size-4" aria-hidden="true" />
              ) : (
                <Menu className="size-4" aria-hidden="true" />
              )}
            </button>
          </div>
        </nav>

        {/* Responsive Mobile Dropdown Menu */}
        <AnimatePresence>
          {mobileMenuOpen && (
            <motion.div
              id="mobile-nav-menu"
              role="menu"
              aria-label="Mobile navigation"
              initial={{ opacity: 0, y: -8, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -8, scale: 0.98 }}
              transition={{ duration: 0.18, ease: 'easeOut' }}
              className="pointer-events-auto md:hidden mt-2 soniq-popover soniq-dock-blur rounded-2xl p-2"
            >
              <ul className="space-y-1">
                {NAV_ITEMS.map((item) => {
                  const active = activeChapter === item.chapter;
                  return (
                    <li key={item.id} role="none">
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => handleNavClick(item.id)}
                        aria-current={active ? 'location' : undefined}
                        className="focus-ring w-full h-11 px-4 rounded-xl flex items-center justify-between text-sm font-medium transition-colors duration-150 cursor-pointer"
                        style={{
                          backgroundColor: active
                            ? 'rgba(16, 185, 129, 0.14)'
                            : 'transparent',
                          border: active
                            ? '1px solid rgba(16, 185, 129, 0.35)'
                            : '1px solid transparent',
                          color: active
                            ? 'var(--accent-emerald-text)'
                            : 'var(--text-primary)',
                        }}
                      >
                        <span>{item.label}</span>
                        {active && (
                          <span
                            className="size-1.5 rounded-full"
                            style={{ backgroundColor: 'var(--accent-emerald)' }}
                            aria-hidden="true"
                          />
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </header>
  );
}
