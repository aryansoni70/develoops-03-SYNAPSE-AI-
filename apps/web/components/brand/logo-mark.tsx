import { cn } from "@/lib/utils/cn";

/** Our own mark: three stacked bars (stock arriving in time). Not nao's logo. */
export function LogoMark({ size = 20, className, animated = false }: { size?: number; className?: string; animated?: boolean }) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" aria-hidden className={cn("shrink-0 text-primary", className)}>
      <rect x="2" y="11" width="4" height="7" rx="1.5" fill="currentColor" opacity="0.55" className={animated ? "animate-pulse [animation-delay:0ms]" : undefined} />
      <rect x="8" y="6" width="4" height="12" rx="1.5" fill="currentColor" opacity="0.8" className={animated ? "animate-pulse [animation-delay:150ms]" : undefined} />
      <rect x="14" y="2" width="4" height="16" rx="1.5" fill="currentColor" className={animated ? "animate-pulse [animation-delay:300ms]" : undefined} />
    </svg>
  );
}
