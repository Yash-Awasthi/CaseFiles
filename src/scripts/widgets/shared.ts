// Helpers shared by the in-page evidence tools. Each widget module below runs
// only when its markup exists, and is imported by the component that renders it.
export const root = document.querySelector<HTMLElement>('[data-challenge]');
export const slug = root?.dataset.slug ?? '';
export const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T | null;
