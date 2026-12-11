'use client';

/*
 * Adapted from Nao's TextShimmer (getnao/nao, apps/frontend/src/components/ui/text-shimmer.tsx;
 * Copyright 2025 nao Labs; Apache-2.0, see /licenses/NAO-APACHE-2.0.txt). Uses our own mark.
 */
import { useState } from 'react';
import { LogoMark } from '@/components/brand/logo-mark';
import { cn } from '@/lib/utils/cn';

const DEFAULT_WORDS = ['Thinking', 'Analyzing', 'Crunching'];

/** The tutor's "working" line: the animated mark and a word. Pass `text` for a specific step. */
export function TextShimmer({ text, showLogo = false, className }: { text?: string; showLogo?: boolean; className?: string }) {
  // One word per mount, like Nao. A server-rendered word may differ from the client's, which is harmless.
  const [word] = useState(() => DEFAULT_WORDS[Math.floor(Math.random() * DEFAULT_WORDS.length)]!);

  return (
    <div className={cn('flex items-center gap-2', className)} role="status" aria-live="polite">
      {showLogo ? <LogoMark size={16} animated /> : null}
      <span className="text-sm font-medium text-foreground" suppressHydrationWarning>
        {text ?? word}
      </span>
    </div>
  );
}
