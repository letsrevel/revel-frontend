// Test helper: a reactive stand-in for `page.params` of `$app/state`.
export const params = $state<Record<string, string>>({ slug: 'a' });
export const url = $state({ search: '', hash: '' });
