import type { Config } from 'tailwindcss';
import typography from '@tailwindcss/typography';

export default {
	darkMode: ['class'],
	content: ['./src/**/*.{html,js,svelte,ts}'],
	safelist: ['dark'],
	theme: {
		container: {
			center: true,
			padding: {
				DEFAULT: '1rem', // 16px on mobile
				sm: '1.5rem', // 24px on small screens
				md: '2rem', // 32px on medium screens
				lg: '2rem', // 32px on large screens
				xl: '2rem' // 32px on extra large screens
			},
			screens: {
				'2xl': '1400px'
			}
		},
		extend: {
			// Height-based, deliberately not part of the mobile-first width scale
			// (`raw`): a handful of in-page sticky bars (SaveBar's top bar, the
			// blacklist/members tab strips) still stack under the global site
			// header. On a landscape phone (~390px tall) that two-layer stack
			// eats the entire viewport, so sticking is opt-in above this height.
			// (The org-admin header block itself no longer sticks at all —
			// unstuck 2026-08-13 — so it's no longer part of this stack.)
			screens: {
				tall: { raw: '(min-height: 640px)' },
				// Sticky desktop filter columns. Each is sticky only when the whole column
				// plus the 5rem top offset fits the viewport; otherwise its lower sections
				// would stay off screen. Measured at lg width: /organizations column 592px
				// (needs 672px), /events column 1122px (needs 1202px).
				'lg-h720': { raw: '(min-width: 1024px) and (min-height: 720px)' },
				'lg-h1240': { raw: '(min-width: 1024px) and (min-height: 1240px)' }
			},
			// Nata Sans is the brand font (imported in app.css); preflight picks
			// this up, so it applies app-wide without per-component classes.
			fontFamily: {
				sans: [
					'Nata Sans Variable',
					'ui-sans-serif',
					'system-ui',
					'-apple-system',
					'BlinkMacSystemFont',
					'Segoe UI',
					'sans-serif'
				]
			},
			colors: {
				border: 'hsl(var(--border) / <alpha-value>)',
				input: 'hsl(var(--input) / <alpha-value>)',
				ring: 'hsl(var(--ring) / <alpha-value>)',
				background: 'hsl(var(--background) / <alpha-value>)',
				foreground: 'hsl(var(--foreground) / <alpha-value>)',
				primary: {
					DEFAULT: 'hsl(var(--primary) / <alpha-value>)',
					foreground: 'hsl(var(--primary-foreground) / <alpha-value>)'
				},
				secondary: {
					DEFAULT: 'hsl(var(--secondary) / <alpha-value>)',
					foreground: 'hsl(var(--secondary-foreground) / <alpha-value>)'
				},
				destructive: {
					DEFAULT: 'hsl(var(--destructive) / <alpha-value>)',
					foreground: 'hsl(var(--destructive-foreground) / <alpha-value>)'
				},
				muted: {
					DEFAULT: 'hsl(var(--muted) / <alpha-value>)',
					foreground: 'hsl(var(--muted-foreground) / <alpha-value>)'
				},
				accent: {
					DEFAULT: 'hsl(var(--accent) / <alpha-value>)',
					foreground: 'hsl(var(--accent-foreground) / <alpha-value>)'
				},
				heart: {
					DEFAULT: 'hsl(var(--heart) / <alpha-value>)',
					foreground: 'hsl(var(--heart-foreground) / <alpha-value>)'
				},
				// Amber "highlight" pop from the brand palette (badges, callouts).
				highlight: {
					DEFAULT: 'hsl(var(--highlight) / <alpha-value>)',
					foreground: 'hsl(var(--highlight-foreground) / <alpha-value>)'
				},
				// Rebrand additions: success/info complete the semantic set.
				success: {
					DEFAULT: 'hsl(var(--success) / <alpha-value>)',
					foreground: 'hsl(var(--success-foreground) / <alpha-value>)'
				},
				info: {
					DEFAULT: 'hsl(var(--info) / <alpha-value>)',
					foreground: 'hsl(var(--info-foreground) / <alpha-value>)'
				},
				popover: {
					DEFAULT: 'hsl(var(--popover) / <alpha-value>)',
					foreground: 'hsl(var(--popover-foreground) / <alpha-value>)'
				},
				card: {
					DEFAULT: 'hsl(var(--card) / <alpha-value>)',
					foreground: 'hsl(var(--card-foreground) / <alpha-value>)'
				},
				// Poster palette as first-class utilities (bg-poster-amber, ...).
				// Fixed values, identical in dark mode by design (imagery, not surfaces).
				poster: {
					purple: 'hsl(var(--poster-purple) / <alpha-value>)',
					crimson: 'hsl(var(--poster-crimson) / <alpha-value>)',
					'crimson-deep': 'hsl(var(--poster-crimson-deep) / <alpha-value>)',
					lavender: 'hsl(var(--poster-lavender) / <alpha-value>)',
					periwinkle: 'hsl(var(--poster-periwinkle) / <alpha-value>)',
					amber: 'hsl(var(--poster-amber) / <alpha-value>)',
					ink: 'hsl(var(--poster-ink) / <alpha-value>)',
					paper: 'hsl(var(--poster-paper) / <alpha-value>)',
					aubergine: 'hsl(var(--poster-aubergine) / <alpha-value>)',
					white: 'hsl(var(--poster-white) / <alpha-value>)',
					band: 'hsl(var(--poster-band) / <alpha-value>)'
				}
			},
			// `text-destructive` is destructive-as-TEXT, which owes WCAG 4.5:1 —
			// a different obligation from `bg-destructive`, the FILL, which owes
			// 3:1 and carries --destructive-foreground as its label. In dark mode
			// one value cannot satisfy both (issue #781: the fill measured
			// 3.11:1/2.85:1 when borrowed as text), so the text half reads
			// --destructive-text. Light mode defines the two identically, so this
			// changes nothing there; dark mode gets the AA-safe rose.
			//
			// Overriding `textColor` rather than sweeping ~525 call sites keeps the
			// class name every author already reaches for correct by construction —
			// a new `text-destructive` written tomorrow is safe with no review.
			//
			// SCOPE, precisely: this remaps the `textColor` scale and nothing else,
			// so it covers `text-destructive` and every variant of it (`hover:`,
			// `focus:`, `group-hover:`, `data-[…]:`, and the alpha modifier
			// `text-destructive/90`). It does NOT cover
			//   · border-/ring-/divide-/fill-/stroke-/from-/to-destructive — correct,
			//     those are the FILL and owe 1.4.11's 3:1, not 4.5:1;
			//   · decoration-/placeholder-/caret-/accent-destructive — text-ish, but
			//     separate Tailwind scales, so they still resolve to the fill. Zero
			//     call sites today; don't reach for them to colour text;
			//   · raw CSS in a `<style>` block — write `hsl(var(--destructive-text))`
			//     by hand there (see routes/(auth)/create-org/+page.svelte).
			// MERGE SEMANTICS, verified by compiling both variants rather than
			// assumed: Tailwind DEEP-MERGES this key into the `colors.destructive`
			// scale, it does not replace it. So `text-destructive-foreground` (the
			// fill's label, 44 call sites) is inherited from `colors` and compiles
			// even if the `foreground` line below is deleted. It is restated anyway
			// — the pair is the point of this key, and stating it costs nothing and
			// survives a future Tailwind that replaces instead of merging. What is
			// genuinely load-bearing is `DEFAULT`: delete it and every
			// `text-destructive` silently reverts to the fill. That direction IS
			// covered by src/lib/utils/destructive-text-token.test.ts, which asserts
			// resolveConfig() output (compiled reality, not this literal) and was
			// mutation-tested to confirm it fails when the override is removed.
			textColor: {
				destructive: {
					DEFAULT: 'hsl(var(--destructive-text) / <alpha-value>)',
					foreground: 'hsl(var(--destructive-foreground) / <alpha-value>)'
				}
			},
			borderRadius: {
				lg: 'var(--radius)',
				md: 'calc(var(--radius) - 2px)',
				sm: 'calc(var(--radius) - 4px)'
			},
			// The landing mocks' float. Both read a CSS variable rather than a
			// literal so the shadow can flip per mode (app.css :root / .dark) —
			// an ink shadow is invisible on the dark aubergine background.
			boxShadow: {
				poster: 'var(--poster-shadow)',
				'poster-lg': 'var(--poster-shadow-lg)'
			}
		}
	},
	plugins: [typography]
} satisfies Config;
