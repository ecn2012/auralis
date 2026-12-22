/** @type {import('tailwindcss').Config} */
export default {
  content: ['./src/renderer/index.html', './src/renderer/src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        ink: {
          950: '#05030c',
          900: '#090615',
          850: '#0d0a1e',
          800: '#120e28',
          700: '#1a1536',
          600: '#251e4a'
        },
        accent: {
          DEFAULT: 'var(--accent)',
          soft: 'var(--accent-soft)'
        }
      },
      fontFamily: {
        sans: ['"Segoe UI Variable"', '"Segoe UI"', 'Inter', 'system-ui', 'sans-serif'],
        display: ['"Segoe UI Variable Display"', '"Segoe UI"', 'Inter', 'system-ui', 'sans-serif']
      },
      boxShadow: {
        glow: '0 0 40px -8px var(--accent-glow)',
        'glow-sm': '0 0 18px -4px var(--accent-glow)',
        panel: '0 24px 60px -24px rgba(0,0,0,0.8)'
      },
      backgroundImage: {
        'aurora': 'radial-gradient(ellipse 80% 60% at 15% -10%, rgba(124,58,237,0.35), transparent 60%), radial-gradient(ellipse 60% 50% at 90% 10%, rgba(37,99,235,0.28), transparent 55%), radial-gradient(ellipse 70% 60% at 50% 110%, rgba(168,85,247,0.16), transparent 60%)'
      },
      keyframes: {
        'float-slow': {
          '0%, 100%': { transform: 'translate3d(0,0,0) scale(1)' },
          '50%': { transform: 'translate3d(3%, -4%, 0) scale(1.08)' }
        },
        shimmer: {
          '0%': { backgroundPosition: '-200% 0' },
          '100%': { backgroundPosition: '200% 0' }
        }
      },
      animation: {
        'float-slow': 'float-slow 14s ease-in-out infinite',
        shimmer: 'shimmer 1.6s linear infinite'
      }
    }
  },
  plugins: []
}
