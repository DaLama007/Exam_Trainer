import type { Config } from 'tailwindcss';

const config: Config = {
  content: ['./src/**/*.{ts,tsx}', './app/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        ink: {
          50: '#f4f7fb',
          100: '#e4ebf5',
          200: '#c5d5ea',
          300: '#9ab4d8',
          400: '#6c8fc0',
          500: '#456a9f',
          600: '#2d4d7a',
          700: '#1f3657',
          800: '#15263d',
          900: '#0b1724'
        }
      },
      boxShadow: {
        glow: '0 0 0 1px rgba(69,106,159,0.2), 0 20px 50px rgba(13,23,36,0.16)'
      },
      backgroundImage: {
        'radial-grid': 'radial-gradient(circle at 1px 1px, rgba(148,163,184,0.18) 1px, transparent 0)'
      }
    }
  },
  plugins: []
};

export default config;