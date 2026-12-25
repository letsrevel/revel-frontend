import { toast } from 'svelte-sonner';

/**
 * Warns staff that the holder of a just-confirmed ticket or pass is banned. The
 * toast stays until staff close it. `name` tells them which row it was about.
 */
export function warnBannedHolder(message: string, name: string | undefined): void {
	toast.warning(message, {
		description: name,
		duration: Number.POSITIVE_INFINITY,
		closeButton: true
	});
}
