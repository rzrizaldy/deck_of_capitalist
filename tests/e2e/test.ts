import { test as base } from '@playwright/test';

export * from '@playwright/test';
/** Every test but the opening screen's own starts past it, as a reload in the same tab does. */
export const skipSplash = () => { try { sessionStorage.setItem('doc-entered', '1'); } catch { /* Storage is blocked on purpose in some tests. */ } };
export const test = base.extend({
  context: async ({ context }, use) => { await context.addInitScript(skipSplash); await use(context); },
});
