import type { Config } from 'tailwindcss';

/**
 * Design tokens: Razorpay-inspired dark-navy fintech theme (Architecture.md §8).
 */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        navy: {
          950: '#0B1221', // Deep navy canvas
          900: '#111C33', // Slate surface
          800: '#162340', // Elevated card
          700: '#1E2D4F', // Borders / hover
          600: '#2A3B63', // Dividers / muted controls
        },
        brand: {
          DEFAULT: '#2563EB', // Primary accent (Razorpay blue)
          hover: '#1D4ED8',
          soft: '#2563EB1A',
        },
        cyan: {
          accent: '#38BDF8', // Highlight cyan
        },
        // Semantic recovery status colors
        recovered: '#10B981',
        atRisk: '#F59E0B',
        recovering: '#3B82F6',
        escalated: '#8B5CF6',
        stopped: '#EF4444',
      },
      fontFamily: {
        sans: ['Inter', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        display: ['"Plus Jakarta Sans"', 'Inter', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'SFMono-Regular', 'Menlo', 'monospace'],
      },
      boxShadow: {
        card: '0 1px 0 0 rgba(255,255,255,0.04) inset, 0 8px 24px -12px rgba(0,0,0,0.6)',
        glow: '0 0 0 1px rgba(37,99,235,0.4), 0 8px 32px -8px rgba(37,99,235,0.45)',
      },
      keyframes: {
        'pulse-row': {
          '0%, 100%': { backgroundColor: 'rgba(59,130,246,0.00)' },
          '50%': { backgroundColor: 'rgba(59,130,246,0.14)' },
        },
      },
      animation: {
        'pulse-row': 'pulse-row 1.2s ease-in-out infinite',
      },
    },
  },
  plugins: [],
} satisfies Config;
