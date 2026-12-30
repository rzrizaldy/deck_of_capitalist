/** Public-folder URLs that work on itch.io subpaths and DigitalOcean alike. */
export function publicAsset(path: string): string {
  const normalized = path.replace(/^\//, '');
  return `${import.meta.env.BASE_URL}${normalized}`;
}
