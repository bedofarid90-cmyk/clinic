/**
 * @file components/ui/Textarea.jsx
 * @description Textarea component with label, error, and react-hook-form compatible ref merging + auto-resize.
 */

import React, { forwardRef, useEffect, useRef, useCallback, useId } from 'react';
import { cn } from '../../utils/cn';

export const Textarea = forwardRef(function Textarea(
  { label, error, required, hint, autoResize = false, className, id, rows = 3, ...props },
  ref
) {
  const generatedId = useId();
  const textareaId = id || generatedId;
  const internalRef = useRef(null);

  const mergedRef = useCallback(
    (node) => {
      internalRef.current = node;
      if (typeof ref === 'function') ref(node);
      else if (ref) ref.current = node;
    },
    [ref],
  );

  useEffect(() => {
    if (!autoResize) return;
    const el = internalRef.current;
    if (!el) return;
    const handler = () => {
      el.style.height = 'auto';
      el.style.height = `${el.scrollHeight}px`;
    };
    el.addEventListener('input', handler);
    handler();
    return () => el.removeEventListener('input', handler);
  }, [autoResize, props.value]);

  return (
    <div className="w-full">
      {label && (
        <label htmlFor={textareaId} className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
          {label}{required && <span className="text-red-500 ms-0.5">*</span>}
        </label>
      )}
      <textarea
        ref={mergedRef}
        id={textareaId}
        rows={rows}
        className={cn(
          'block w-full rounded-lg border text-sm px-3 py-2',
          'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100',
          'placeholder:text-slate-400 dark:placeholder:text-slate-500',
          'transition-colors duration-150 resize-y',
          'focus:outline-none focus:ring-2 focus:ring-primary-500 focus:border-primary-500',
          'disabled:bg-slate-50 dark:disabled:bg-slate-800 disabled:cursor-not-allowed',
          error ? 'border-red-400 focus:ring-red-400' : 'border-slate-300 dark:border-slate-600',
          autoResize && 'resize-none overflow-hidden',
          className,
        )}
        {...props}
      />
      {error && <p className="mt-1 text-xs text-red-500">{error}</p>}
      {hint && !error && <p className="mt-1 text-xs text-slate-500">{hint}</p>}
    </div>
  );
});
