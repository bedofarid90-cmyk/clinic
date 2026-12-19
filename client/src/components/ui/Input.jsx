/**
 * @file components/ui/Input.jsx
 * @description Accessible Input with label, required indicator, and error state.
 */

import React, { forwardRef, useId } from 'react';
import { cn } from '../../utils/cn';

/**
 * @param {object} props
 * @param {string} [props.label] - Field label
 * @param {string} [props.error] - Error message
 * @param {boolean} [props.required]
 * @param {string} [props.hint] - Helper text below input
 * @param {React.ReactNode} [props.leftAddon] - Icon/element inside start of input
 * @param {React.ReactNode} [props.rightAddon] - Icon/element inside end of input
 */
export const Input = forwardRef(function Input(
  { label, error, required, hint, leftAddon, rightAddon, className, id, ...props },
  ref
) {
  const generatedId = useId();
  const inputId = id || generatedId;

  return (
    <div className="w-full">
      {label && (
        <label
          htmlFor={inputId}
          className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1"
        >
          {label}
          {required && <span className="text-red-500 ms-0.5">*</span>}
        </label>
      )}
      <div className="relative">
        {leftAddon && (
          <div className="absolute inset-y-0 start-0 ps-3 flex items-center pointer-events-none text-slate-400">
            {leftAddon}
          </div>
        )}
        <input
          ref={ref}
          id={inputId}
          className={cn(
            'block w-full rounded-lg border text-sm transition-colors duration-150',
            'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100',
            'placeholder:text-slate-400 dark:placeholder:text-slate-500',
            'focus:outline-none focus:ring-2 focus:ring-primary-500 focus:border-primary-500',
            'disabled:bg-slate-50 dark:disabled:bg-slate-800 disabled:text-slate-500 disabled:cursor-not-allowed',
            error
              ? 'border-red-400 focus:ring-red-400 focus:border-red-400'
              : 'border-slate-300 dark:border-slate-600',
            leftAddon ? 'ps-9' : 'ps-3',
            rightAddon ? 'pe-9' : 'pe-3',
            'py-2',
            className,
          )}
          {...props}
        />
        {rightAddon && (
          <div className="absolute inset-y-0 end-0 pe-3 flex items-center pointer-events-none text-slate-400">
            {rightAddon}
          </div>
        )}
      </div>
      {error && <p className="mt-1 text-xs text-red-500">{error}</p>}
      {hint && !error && <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{hint}</p>}
    </div>
  );
});
