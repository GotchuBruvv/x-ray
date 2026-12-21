const LOGOS = import.meta.glob('../assets/brand/*.png', { query: '?url', import: 'default', eager: true }) as Record<string, string>;
export const logo = (id: string) => LOGOS[`../assets/brand/${id}.png`];
