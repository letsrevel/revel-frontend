// The confirm calls need the browser's credentialed fetch (HttpOnly cookie on the API host),
// so this page never renders or loads on the server.
export const ssr = false;
export const prerender = false;
