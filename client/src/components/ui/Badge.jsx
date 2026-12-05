/**
 * @file components/ui/Badge.jsx
 * @description Status/label badge with color variants.
 */

import React from 'react';
import { cn } from '../../utils/cn';

const variants = {
  default:  'bg-slate-100 text-slate-700 dark:bg-slate-700 dark:text-slate-300',
  primary:  'bg-primary-100 text-primary-700 dark:bg-primary-900/40 dark:text-primary-300',
  success:  'bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-300',
  warning:  'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300',
  danger:   'bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300',
  info:     'bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300',
  purple:   'bg-purple-100 text-purple-700 dark:bg-purple-900/40 dark:text-purple-300',
  orange:   'bg-orange-100 text-orange-700 dark:bg-orange-900/40 dark:text-orange-300',
};

const sizes = {
  sm: 'px-2 py-0.5 text-xs',
  md: 'px-2.5 py-0.5 text-xs',
  lg: 'px-3 py-1 text-sm',
};

/**
 * @param {object} props
 * @param {'default'|'primary'|'success'|'warning'|'danger'|'info'|'purple'|'orange'} [props.variant='default']
 * @param {'sm'|'md'|'lg'} [props.size='md']
 * @param {boolean} [props.dot] - Show a colored dot before the text
 */
export function Badge({ variant = 'default', size = 'md', dot = false, className, children, ...props }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 font-medium rounded-full whitespace-nowrap',
        variants[variant],
        sizes[size],
        className,
      )}
      {...props}
    >
      {dot && <span className="w-1.5 h-1.5 rounded-full bg-current" />}
      {children}
    </span>
  );
}
