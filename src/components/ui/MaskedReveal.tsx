import { useEffect, useRef, type ReactNode } from 'react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';

gsap.registerPlugin(ScrollTrigger);

interface MaskedRevealProps {
  children: ReactNode;
  className?: string;
  delay?: number;
  immediate?: boolean;
  reducedMotion?: boolean;
}

/**
 * Kinetic masked vertical reveal for display headings and chapter titles.
 */
export function MaskedReveal({
  children,
  className = '',
  delay = 0,
  immediate = false,
  reducedMotion = false,
}: MaskedRevealProps) {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const innerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const inner = innerRef.current;
    const wrapper = wrapperRef.current;
    if (!inner || !wrapper) return;

    if (reducedMotion) {
      gsap.set(inner, { yPercent: 0, opacity: 1 });
      return;
    }

    const ctx = gsap.context(() => {
      if (immediate) {
        gsap.fromTo(
          inner,
          { yPercent: 105, opacity: 0 },
          {
            yPercent: 0,
            opacity: 1,
            duration: 0.85,
            delay,
            ease: 'power3.out',
          }
        );
      } else {
        gsap.fromTo(
          inner,
          { yPercent: 105, opacity: 0 },
          {
            yPercent: 0,
            opacity: 1,
            duration: 0.85,
            delay,
            ease: 'power3.out',
            scrollTrigger: {
              trigger: wrapper,
              start: 'top 88%',
              once: true,
            },
          }
        );
      }
    }, wrapper);

    return () => ctx.revert();
  }, [delay, immediate, reducedMotion]);

  return (
    <div ref={wrapperRef} className={`overflow-hidden ${className}`}>
      <div ref={innerRef} className="will-change-transform">
        {children}
      </div>
    </div>
  );
}
