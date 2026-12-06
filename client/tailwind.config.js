/** @type {import('tailwindcss').Config} */
export default {
  /**
   * Enable class-based dark mode so users can toggle it programmatically
   * by adding/removing the 'dark' class on <html>.
   */
  darkMode: 'class',

  content: [
    './index.html',
    './src/**/*.{js,ts,jsx,tsx}',
  ],

  theme: {
    extend: {
      /**
       * Custom font family using Inter for a clean, modern medical UI.
       */
      fontFamily: {
        sans: ['var(--font-sans)', 'Inter', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        inter: ['Inter', 'sans-serif'],
      },

      colors: {
        /**
         * Primary brand palette — teal/cyan for clinical trust & clarity.
         */
        primary: {
          50:  '#f0fdfa',
          100: '#ccfbf1',
          200: '#99f6e4',
          300: '#5eead4',
          400: '#2dd4bf',
          500: '#14b8a6',
          600: '#0d9488',
          700: '#0f766e',
          800: '#115e59',
          900: '#134e4a',
          950: '#042f2e',
        },

        /**
         * Danger palette — red for alerts, cancellations, critical status.
         */
        danger: {
          50:  '#fff1f2',
          100: '#ffe4e6',
          200: '#fecdd3',
          300: '#fda4af',
          400: '#fb7185',
          500: '#f43f5e',
          600: '#e11d48',
          700: '#be123c',
          800: '#9f1239',
          900: '#881337',
          950: '#4c0519',
        },

        /**
         * Warning palette — amber for pending states, reminders.
         */
        warning: {
          50:  '#fffbeb',
          100: '#fef3c7',
          200: '#fde68a',
          300: '#fcd34d',
          400: '#fbbf24',
          500: '#f59e0b',
          600: '#d97706',
          700: '#b45309',
          800: '#92400e',
          900: '#78350f',
          950: '#451a03',
        },

        /**
         * Success palette — green for completed visits, confirmed payments.
         */
        success: {
          50:  '#f0fdf4',
          100: '#dcfce7',
          200: '#bbf7d0',
          300: '#86efac',
          400: '#4ade80',
          500: '#22c55e',
          600: '#16a34a',
          700: '#15803d',
          800: '#166534',
          900: '#14532d',
          950: '#052e16',
        },
      },

      /**
       * Box shadow tokens for card depth.
       */
      boxShadow: {
        card: '0 1px 3px 0 rgba(0,0,0,0.07), 0 1px 2px -1px rgba(0,0,0,0.07)',
        'card-hover': '0 4px 6px -1px rgba(0,0,0,0.1), 0 2px 4px -2px rgba(0,0,0,0.1)',
      },

      /**
       * Border radius tokens for consistent rounding.
       */
      borderRadius: {
        xl: '0.875rem',
        '2xl': '1.25rem',
      },

      /**
       * Animation utilities for smooth transitions.
       */
      animation: {
        'fade-in': 'fadeIn 0.32s cubic-bezier(.2,.75,.25,1) both',
        'slide-in': 'slideIn 0.28s cubic-bezier(.2,.75,.25,1) both',
        'soft-pulse': 'softPulse 2.8s ease-in-out infinite',
        'spin-slow': 'spin 2s linear infinite',
      },

      keyframes: {
        fadeIn: {
          '0%': { opacity: '0', transform: 'translateY(8px)' },
          '100%': { opacity: '1', transform: 'translateY(0)' },
        },
        slideIn: {
          '0%': { opacity: '0', transform: 'translateY(-10px) scale(.99)' },
          '100%': { opacity: '1', transform: 'translateY(0) scale(1)' },
        },
        softPulse: {
          '0%, 100%': { opacity: '.78', transform: 'scale(1)' },
          '50%': { opacity: '1', transform: 'scale(1.04)' },
        },
      },
    },
  },

  plugins: [],
};
