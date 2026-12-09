/**
 * Pins the class strings the shadcn button and alert render.
 *
 * The expected strings were recorded on tailwind-variants 3.3.1 and
 * tailwind-merge 3.7.1, before the upgrade to tailwind-variants 4 (#1439).
 * Version 4 resolves variant conflicts with its own compiled merge tables,
 * and the components merge caller classes through `cn()` (tailwind-merge).
 * A later upgrade that changes either step fails here instead of silently
 * restyling every button and alert.
 */
import { describe, expect, it } from 'vitest';
import { cn } from '$lib/utils/cn';
import { buttonVariants, type ButtonSize, type ButtonVariant } from './button/button.svelte';
import { alertVariants, type AlertVariant } from './alert/alert.svelte';

const BUTTON_VARIANTS: [variant: ButtonVariant, size: ButtonSize, expected: string][] = [
	[
		'default',
		'default',
		'ring-offset-background focus-visible:ring-ring inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0 bg-primary text-primary-foreground hover:bg-primary/90 h-10 px-4 py-2'
	],
	[
		'destructive',
		'default',
		'ring-offset-background focus-visible:ring-ring inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0 bg-destructive text-destructive-foreground hover:bg-destructive/90 h-10 px-4 py-2'
	],
	[
		'outline',
		'default',
		'ring-offset-background focus-visible:ring-ring inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0 border-input bg-background hover:bg-accent hover:text-accent-foreground border h-10 px-4 py-2'
	],
	[
		'secondary',
		'default',
		'ring-offset-background focus-visible:ring-ring inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0 bg-secondary text-secondary-foreground hover:bg-secondary/80 h-10 px-4 py-2'
	],
	[
		'ghost',
		'default',
		'ring-offset-background focus-visible:ring-ring inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0 hover:bg-accent hover:text-accent-foreground h-10 px-4 py-2'
	],
	[
		'link',
		'default',
		'ring-offset-background focus-visible:ring-ring inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0 text-primary underline-offset-4 hover:underline h-10 px-4 py-2'
	],
	[
		'default',
		'sm',
		'ring-offset-background focus-visible:ring-ring inline-flex items-center justify-center gap-2 whitespace-nowrap text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0 bg-primary text-primary-foreground hover:bg-primary/90 h-9 rounded-md px-3'
	],
	[
		'default',
		'lg',
		'ring-offset-background focus-visible:ring-ring inline-flex items-center justify-center gap-2 whitespace-nowrap text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0 bg-primary text-primary-foreground hover:bg-primary/90 h-11 rounded-md px-8'
	],
	[
		'default',
		'icon',
		'ring-offset-background focus-visible:ring-ring inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0 bg-primary text-primary-foreground hover:bg-primary/90 h-10 w-10'
	]
];

/** Caller classes, merged the way button.svelte does: `cn(buttonVariants(...), className)`. */
const BUTTON_WITH_CLASS: [
	variant: ButtonVariant,
	size: ButtonSize,
	className: string,
	expected: string
][] = [
	[
		'default',
		'default',
		'h-12 px-2 bg-heart rounded-full',
		'ring-offset-background focus-visible:ring-ring inline-flex items-center justify-center gap-2 whitespace-nowrap text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0 text-primary-foreground hover:bg-primary/90 py-2 h-12 px-2 bg-heart rounded-full'
	],
	[
		'outline',
		'icon',
		'h-12 px-2 bg-heart rounded-full',
		'ring-offset-background focus-visible:ring-ring inline-flex items-center justify-center gap-2 whitespace-nowrap text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0 border-input hover:bg-accent hover:text-accent-foreground border w-10 h-12 px-2 bg-heart rounded-full'
	],
	[
		'ghost',
		'sm',
		'text-destructive hover:bg-transparent p-0',
		'ring-offset-background focus-visible:ring-ring inline-flex items-center justify-center gap-2 whitespace-nowrap text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0 hover:text-accent-foreground h-9 rounded-md text-destructive hover:bg-transparent p-0'
	],
	[
		'default',
		'lg',
		'w-full shadow-poster',
		'ring-offset-background focus-visible:ring-ring inline-flex items-center justify-center gap-2 whitespace-nowrap text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0 bg-primary text-primary-foreground hover:bg-primary/90 h-11 rounded-md px-8 w-full shadow-poster'
	],
	[
		'link',
		'default',
		'text-destructive hover:bg-transparent p-0',
		'ring-offset-background focus-visible:ring-ring inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0 underline-offset-4 hover:underline h-10 text-destructive hover:bg-transparent p-0'
	]
];

const ALERT_VARIANTS: [variant: AlertVariant, expected: string][] = [
	[
		'default',
		'[&>svg]:text-foreground relative w-full rounded-lg border p-4 [&>svg]:absolute [&>svg]:left-4 [&>svg]:top-4 [&>svg~*]:pl-7 bg-background text-foreground'
	],
	[
		'destructive',
		'relative w-full rounded-lg border p-4 [&>svg]:absolute [&>svg]:left-4 [&>svg]:top-4 [&>svg~*]:pl-7 border-destructive/50 text-destructive dark:border-destructive [&>svg]:text-destructive'
	],
	[
		'warning',
		'relative w-full rounded-lg border p-4 [&>svg]:absolute [&>svg]:left-4 [&>svg]:top-4 [&>svg~*]:pl-7 border-highlight bg-background text-foreground [&>svg]:text-foreground'
	]
];

/** Caller classes, merged the way alert.svelte does: `cn(alertVariants(...), className)`. */
const ALERT_WITH_CLASS: [variant: AlertVariant, className: string, expected: string][] = [
	[
		'destructive',
		'p-2 border-0',
		'relative w-full rounded-lg [&>svg]:absolute [&>svg]:left-4 [&>svg]:top-4 [&>svg~*]:pl-7 border-destructive/50 text-destructive dark:border-destructive [&>svg]:text-destructive p-2 border-0'
	],
	[
		'warning',
		'bg-highlight/10 text-sm',
		'relative w-full rounded-lg border p-4 [&>svg]:absolute [&>svg]:left-4 [&>svg]:top-4 [&>svg~*]:pl-7 border-highlight text-foreground [&>svg]:text-foreground bg-highlight/10 text-sm'
	]
];

describe('button classes', () => {
	it.each(BUTTON_VARIANTS)('variant %s, size %s', (variant, size, expected) => {
		expect(buttonVariants({ variant, size })).toBe(expected);
	});

	it.each(BUTTON_WITH_CLASS)(
		'variant %s, size %s, class %s',
		(variant, size, className, expected) => {
			expect(cn(buttonVariants({ variant, size }), className)).toBe(expected);
		}
	);
});

describe('alert classes', () => {
	it.each(ALERT_VARIANTS)('variant %s', (variant, expected) => {
		expect(alertVariants({ variant })).toBe(expected);
	});

	it.each(ALERT_WITH_CLASS)('variant %s, class %s', (variant, className, expected) => {
		expect(cn(alertVariants({ variant }), className)).toBe(expected);
	});
});
