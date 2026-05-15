import type { Config } from 'tailwindcss'

const config: Config = {
  content: [
    './pages/**/*.{js,ts,jsx,tsx,mdx}',
    './components/**/*.{js,ts,jsx,tsx,mdx}',
    './app/**/*.{js,ts,jsx,tsx,mdx}',
  ],
  theme: {
    extend: {
      colors: {
        canvas: '#07080a',
        surface: '#0d0d0d',
        'surface-elevated': '#101111',
        'surface-card': '#121212',
        hairline: '#242728',
        'hairline-soft': 'rgba(255,255,255,0.08)',
        'hairline-strong': 'rgba(255,255,255,0.16)',
        ink: '#f4f4f6',
        body: '#cdcdcd',
        mute: '#9c9c9d',
        ash: '#6a6b6c',
        stone: '#434345',
        'accent-blue': '#57c1ff',
        'accent-blue-soft': 'rgba(87,193,255,0.15)',
        'accent-red': '#ff6161',
        'accent-red-soft': 'rgba(255,97,97,0.15)',
        'accent-green': '#59d499',
        'accent-green-soft': 'rgba(89,212,153,0.15)',
        'accent-yellow': '#ffc533',
        'accent-yellow-soft': 'rgba(255,197,51,0.15)',
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', 'sans-serif'],
      },
      borderRadius: {
        sm: '6px',
        md: '8px',
        lg: '10px',
        xl: '16px',
      },
      fontSize: {
        xs: ['12px', { lineHeight: '1.5' }],
        sm: ['13px', { lineHeight: '1.4' }],
        base: ['14px', { lineHeight: '1.6' }],
        md: ['16px', { lineHeight: '1.6' }],
        lg: ['18px', { lineHeight: '1.6' }],
        xl: ['20px', { lineHeight: '1.4' }],
        '2xl': ['22px', { lineHeight: '1.15' }],
        '3xl': ['24px', { lineHeight: '1.6' }],
        '4xl': ['56px', { lineHeight: '1.17' }],
        '5xl': ['64px', { lineHeight: '1.1' }],
      },
    },
  },
  plugins: [],
}

export default config
