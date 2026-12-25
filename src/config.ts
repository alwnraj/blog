export const SITE = {
  title: "Alwin's Blog",
  author: 'Alwin Rajkumar',
  description: 'Notes on software, systems, and projects by Alwin Rajkumar.',
  lang: 'en',
  nav: [
    { title: 'Home', href: '/' },
    { title: 'About', href: '/about/' },
  ],
  external: [
    { title: 'Mail', icon: 'envelope', href: 'mailto:alwnraj@users.noreply.github.com' },
    { title: 'Github', icon: 'github', href: 'https://github.com/alwnraj/blog' },
    { title: 'Subscribe', icon: 'rss', href: '/feed.xml' },
  ],
} as const;

export function withBase(path: string): string {
  if (/^(https?:|mailto:)/.test(path)) return path;
  const base = import.meta.env.BASE_URL.replace(/\/$/, '');
  const clean = path.startsWith('/') ? path : `/${path}`;
  return `${base}${clean}`;
}

export function formatISODate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function formatLongDate(date: Date): string {
  const month = date.toLocaleString('en-US', { month: 'long', timeZone: 'UTC' });
  const day = String(date.getUTCDate()).padStart(2, '0');
  const year = date.getUTCFullYear();
  return `${month} ${day}, ${year}`;
}
