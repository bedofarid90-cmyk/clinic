/**
 * @file utils/cn.js
 * @description Utility for merging Tailwind CSS class names.
 * Combines clsx (conditional classes) with tailwind-merge (deduplication).
 */

import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

/**
 * Merges class names using clsx and tailwind-merge.
 * Handles conditional classes, arrays, and objects.
 * Intelligently merges conflicting Tailwind classes (last wins).
 *
 * @param {...(string|undefined|null|boolean|object|Array)} inputs - Class name inputs
 * @returns {string} Merged class name string
 *
 * @example
 * cn('px-4 py-2', 'px-6') // → 'py-2 px-6'
 * cn('text-red-500', isError && 'text-green-500') // → conditional
 */
export function cn(...inputs) {
  return twMerge(clsx(inputs));
}
