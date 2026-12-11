'use client';

import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';

const BORDER_STROKE = 1;

/**
 * A measured, focus-aware outline for the chat composer.
 * Adapted from Nao's ChatInputAnimatedBorder; no Nao branding or assets are used.
 */
export function ChatInputAnimatedBorder({
  isStatic = false,
  isDrawnIn = !isStatic,
}: {
  isStatic?: boolean;
  isDrawnIn?: boolean;
}) {
  const containerRef = useRef<HTMLSpanElement>(null);
  const gradientId = `chat-input-border-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const [{ width, height, radius }, setGeometry] = useState({ width: 0, height: 0, radius: 0 });
  const [isFocused, setIsFocused] = useState(false);

  useLayoutEffect(() => {
    const element = containerRef.current;
    if (!element) return;

    const measure = (nextWidth: number, nextHeight: number) => {
      const parent = element.parentElement;
      const computedRadius = parent ? Number.parseFloat(getComputedStyle(parent).borderTopLeftRadius) || 0 : 0;
      setGeometry({
        width: nextWidth,
        height: nextHeight,
        radius: Math.min(computedRadius, nextWidth / 2, nextHeight / 2),
      });
    };

    const initial = element.getBoundingClientRect();
    measure(initial.width, initial.height);

    if (typeof ResizeObserver === 'undefined') {
      const handleResize = () => {
        const rect = element.getBoundingClientRect();
        measure(rect.width, rect.height);
      };
      window.addEventListener('resize', handleResize);
      return () => window.removeEventListener('resize', handleResize);
    }

    const observer = new ResizeObserver(([entry]) => {
      if (entry) measure(entry.contentRect.width, entry.contentRect.height);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const parent = containerRef.current?.parentElement;
    if (!parent) return;

    const handleFocusIn = () => setIsFocused(true);
    const handleFocusOut = (event: FocusEvent) => {
      const nextTarget = event.relatedTarget;
      if (nextTarget instanceof Node && parent.contains(nextTarget)) return;
      setIsFocused(false);
    };

    setIsFocused(parent.contains(document.activeElement));
    parent.addEventListener('focusin', handleFocusIn);
    parent.addEventListener('focusout', handleFocusOut);
    return () => {
      parent.removeEventListener('focusin', handleFocusIn);
      parent.removeEventListener('focusout', handleFocusOut);
    };
  }, []);

  const hasSize = width > 0 && height > 0;
  const highlighted = isStatic || isFocused;
  const strokeColor = highlighted ? 'var(--primary)' : 'var(--muted-foreground)';

  return (
    <span ref={containerRef} aria-hidden="true" className="pointer-events-none absolute inset-0 z-10">
      {hasSize ? (
        <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} fill="none" className="block overflow-visible">
          <defs>
            <linearGradient id={gradientId} x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" style={{ stopColor: strokeColor, stopOpacity: highlighted ? 0.35 : 0.25 }} className="chat-input-border-stop" />
              <stop offset="100%" style={{ stopColor: strokeColor, stopOpacity: highlighted ? 1 : 0.4 }} className="chat-input-border-stop" />
            </linearGradient>
          </defs>
          <rect
            className={isDrawnIn ? 'chat-input-border-path' : undefined}
            width={width}
            height={height}
            rx={radius}
            ry={radius}
            pathLength={100}
            stroke={`url(#${gradientId})`}
            strokeWidth={BORDER_STROKE}
            strokeLinecap="round"
          />
        </svg>
      ) : null}
    </span>
  );
}
