'use client';

import { CheckIcon, ChevronDownIcon } from 'lucide-react';
import { Select as S } from 'radix-ui';
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils/cn';
import { inputClassName } from './input';

export interface SelectOption {
  value: string;
  label: ReactNode;
  disabled?: boolean;
}

/** Radix forbids an empty item value; "" (All / Any) is mapped to this and back. */
const EMPTY = '__empty__';
const toItem = (v: string) => (v === '' ? EMPTY : v);
const fromItem = (v: string) => (v === EMPTY ? '' : v);

/**
 * A select whose open menu matches the app's other menus (dark surface, rounded, shadow, check
 * on the chosen item), instead of the browser's native list. Keyboard and screen-reader
 * behaviour come from Radix. `value` "" selects an option whose value is "" (for example
 * "All chapters"); with no such option it shows the placeholder.
 */
export function Select({
  value,
  onValueChange,
  options,
  placeholder,
  id,
  disabled,
  className,
  size = 'md',
  'aria-label': ariaLabel,
}: {
  value: string;
  onValueChange: (value: string) => void;
  options: SelectOption[];
  placeholder?: string;
  id?: string;
  disabled?: boolean;
  className?: string;
  size?: 'sm' | 'md';
  'aria-label'?: string;
}) {
  const hasEmptyOption = options.some((o) => o.value === '');
  const current = value === '' && !hasEmptyOption ? undefined : toItem(value);
  return (
    <S.Root value={current} onValueChange={(v) => onValueChange(fromItem(v))} disabled={disabled}>
      <S.Trigger
        id={id}
        aria-label={ariaLabel}
        className={cn(
          inputClassName,
          'flex items-center justify-between gap-2 text-left data-[placeholder]:text-muted-foreground data-[state=open]:border-ring',
          size === 'sm' && 'h-7 rounded-md px-2.5 text-xs',
          className,
        )}
      >
        <span className="min-w-0 truncate">
          <S.Value placeholder={placeholder} />
        </span>
        <S.Icon asChild>
          <ChevronDownIcon className={cn('shrink-0 text-muted-foreground', size === 'sm' ? 'size-3.5' : 'size-4')} />
        </S.Icon>
      </S.Trigger>
      <S.Portal>
        <S.Content
          position="popper"
          sideOffset={6}
          className={cn(
            'z-50 max-h-[min(320px,var(--radix-select-content-available-height))] min-w-[max(var(--radix-select-trigger-width),8rem)] overflow-hidden rounded-lg border border-border bg-popover text-popover-foreground shadow-md',
            'data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-[0.97] data-[state=closed]:animate-out data-[state=closed]:fade-out-0',
          )}
        >
          <S.Viewport className="p-1">
            {options.map((o) => (
              <S.Item
                key={o.value}
                value={toItem(o.value)}
                disabled={o.disabled}
                className={cn(
                  'relative flex cursor-default items-center rounded-md py-1.5 pr-8 pl-2 outline-none select-none',
                  size === 'sm' ? 'text-xs' : 'text-[13px]',
                  'data-[disabled]:pointer-events-none data-[disabled]:opacity-45 data-[highlighted]:bg-accent data-[state=checked]:text-foreground',
                )}
              >
                <S.ItemText>{o.label}</S.ItemText>
                <S.ItemIndicator className="absolute right-2 inline-flex">
                  <CheckIcon className="size-3.5 text-primary" />
                </S.ItemIndicator>
              </S.Item>
            ))}
          </S.Viewport>
        </S.Content>
      </S.Portal>
    </S.Root>
  );
}
