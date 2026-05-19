import type { Config } from 'tailwindcss'

// Tokens are driven by CSS variables (see app/globals.css) so the same class
// names render correctly in both light and dark themes. The variable names
// match the token names from landing/CLAY-DESIGN.md.
//
// Legacy alias names (canvas, surface, ink, body, mute, ash, hairline,
// accent-*) are kept so existing components don't need a sweeping rename.
const config: Config = {
  content: [
    './pages/**/*.{js,ts,jsx,tsx,mdx}',
    './components/**/*.{js,ts,jsx,tsx,mdx}',
    './app/**/*.{js,ts,jsx,tsx,mdx}',
  ],
  darkMode: ['class', '[data-theme="dark"]'],
  theme: {
    extend: {
      colors: {
        // Clay surface ladder
        canvas: 'var(--canvas)',
        surface: 'var(--surface-soft)',
        'surface-elevated': 'var(--surface-card)',
        'surface-card': 'var(--surface-card)',
        'surface-strong': 'var(--surface-strong)',

        // Text
        ink: 'var(--ink)',
        body: 'var(--body)',
        'body-strong': 'var(--body-strong)',
        mute: 'var(--muted)',
        ash: 'var(--muted-soft)',
        stone: 'var(--muted-soft)',
        'on-primary': 'var(--on-primary)',
        'on-dark': 'var(--on-dark)',

        // Lines
        hairline: 'var(--hairline)',
        'hairline-soft': 'var(--hairline-soft)',
        'hairline-strong': 'var(--hairline)',

        // Brand (clay)
        primary: 'var(--primary)',
        'primary-active': 'var(--primary-active)',
        'brand-pink': 'var(--brand-pink)',
        'brand-teal': 'var(--brand-teal)',
        'brand-lavender': 'var(--brand-lavender)',
        'brand-peach': 'var(--brand-peach)',
        'brand-ochre': 'var(--brand-ochre)',
        'brand-mint': 'var(--brand-mint)',
        'brand-coral': 'var(--brand-coral)',

        // Legacy accent aliases — mapped to clay brand palette so existing
        // ScoreBadge/VisaBadge/etc. keep working.
        'accent-blue': 'var(--brand-lavender)',
        'accent-blue-soft': 'var(--brand-lavender-soft)',
        'accent-red': 'var(--brand-coral)',
        'accent-red-soft': 'var(--brand-coral-soft)',
        'accent-green': 'var(--brand-mint)',
        'accent-green-soft': 'var(--brand-mint-soft)',
        'accent-yellow': 'var(--brand-ochre)',
        'accent-yellow-soft': 'var(--brand-ochre-soft)',
        'accent-pink': 'var(--brand-pink)',
      },
      fontFamily: {
        sans: ['Inter', '-apple-system', 'BlinkMacSystemFont', 'Segoe UI', 'sans-serif'],
        display: ['Inter', '-apple-system', 'BlinkMacSystemFont', 'Segoe UI', 'sans-serif'],
      },
      borderRadius: {
        xs: '6px',
        sm: '8px',
        md: '12px',
        lg: '16px',
        xl: '24px',
      },
      fontSize: {
        xs: ['12px', { lineHeight: '1.5' }],
        sm: ['13px', { lineHeight: '1.4' }],
        base: ['14px', { lineHeight: '1.55' }],
        md: ['16px', { lineHeight: '1.55' }],
        lg: ['18px', { lineHeight: '1.4' }],
        xl: ['24px', { lineHeight: '1.3' }],
        '2xl': ['32px', { lineHeight: '1.15', letterSpacing: '-0.015em' }],
        '3xl': ['40px', { lineHeight: '1.1', letterSpacing: '-0.025em' }],
        '4xl': ['56px', { lineHeight: '1.05', letterSpacing: '-0.035em' }],
        '5xl': ['72px', { lineHeight: '1', letterSpacing: '-0.04em' }],
      },
      boxShadow: {
        clay: 'var(--shadow-clay)',
        'clay-strong': 'var(--shadow-clay-strong)',
      },
    },
  },
  plugins: [],
}

export default config
