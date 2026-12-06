/**
 * @file components/ui/StatCard.jsx
 * @description Summary statistic card for dashboard use (count, currency, trend).
 */

import React from 'react';
import { cn } from '../../utils/cn';
import { TrendingUp, TrendingDown, Minus } from 'lucide-react';

/**
 * @param {object} props
 * @param {string} props.title
 * @param {string|number} props.value
 * @param {React.ReactNode} [props.icon]
 * @param {string} [props.iconBg] - Tailwind bg class for icon background
 * @param {string} [props.iconColor] - Tailwind text class for icon color
 * @param {string} [props.subtitle]
 * @param {'up'|'down'|'neutral'} [props.trend]
 * @param {string} [props.trendValue]
 */
export function StatCard({ title, value, icon, iconBg, iconColor, subtitle, trend, trendValue, className }) {
  return (
    <div className={cn('surface-card-hover group relative overflow-hidden bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 p-5', className)}>
      <div className="flex items-start justify-between gap-4">
        <div className="flex-1 min-w-0">
          <p className="text-sm font-medium text-slate-500 dark:text-slate-400 truncate">{title}</p>
          <p className="mt-1 text-2xl font-bold text-slate-900 dark:text-slate-100 truncate">{value}</p>
          {subtitle && (
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{subtitle}</p>
          )}
          {trend && trendValue && (
            <div className={cn('mt-2 inline-flex items-center gap-1 text-xs font-medium',
              trend === 'up' ? 'text-green-600' : trend === 'down' ? 'text-red-500' : 'text-slate-500'
            )}>
              {trend === 'up' ? <TrendingUp size={12} /> : trend === 'down' ? <TrendingDown size={12} /> : <Minus size={12} />}
              {trendValue}
            </div>
          )}
        </div>
        {icon && (
          <div className={cn('p-2.5 rounded-xl shrink-0 transition-transform duration-300 group-hover:scale-110', iconBg || 'bg-primary-50 dark:bg-primary-900/30')}>
            <span className={cn('block transition-transform duration-300 group-hover:rotate-[-4deg]', iconColor || 'text-primary-600 dark:text-primary-400')}>
              {icon}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
