import { rm } from 'node:fs/promises';

// The catalogue and the original, unmastered voice files are authoring assets.
for (const file of ['title.png', 'companions/soloman.png', 'companions/gemoy.png',
  'generated/deck-of-capitalist-card-catalog.png', 'sfx']) {
  await rm(new URL('../dist/assets/' + file, import.meta.url), { force: true, recursive: true });
}

// The runtime uses two portrait atlases. Omit the archived helper artwork.
await rm(new URL('../dist/assets/tycoons/', import.meta.url), { recursive: true, force: true });
await rm(new URL('../dist/README.md', import.meta.url), { force: true });
