/** Load the current page again from the server. In its own module so that tests can replace it. */
export function reloadPage(): void {
	window.location.reload();
}
