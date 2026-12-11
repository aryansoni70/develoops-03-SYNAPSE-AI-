import { formatRelativeTime } from '@/lib/utils/format-time';

/**
 * "5 minutes ago" as a <time> element. The server and the browser compute it at slightly different
 * moments, so a minute boundary between them changes the text; suppressHydrationWarning is React's
 * documented escape hatch for timestamps and applies to this element's own text only.
 */
export function RelativeTime({ value, className }: { value: string | Date; className?: string }) {
  const iso = typeof value === 'string' ? value : value.toISOString();
  return (
    <time dateTime={iso} className={className} suppressHydrationWarning>
      {formatRelativeTime(value)}
    </time>
  );
}
