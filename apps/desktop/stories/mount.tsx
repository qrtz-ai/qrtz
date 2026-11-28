import { createMemoryRouter, RouterProvider } from 'react-router';
import { createTauriTransport } from '@qrtz/core';
import { createMockBridge } from '../src/mock/backend';

type Routes = Parameters<typeof createMemoryRouter>[0];
const routes = new Map<string, Promise<Routes>>();

/**
 * The shell's routes behind the in-page mock backend, as `bun run dev:mock` runs them. `?dev=1` lists the
 * dev-only sub apps (dash) the same way unpackaged builds do; set before the registry is first imported. `query`:
 * extra mock params for one story (QRT-384: `onboarding=1` shows the first-run setup).
 */
export function loadRoutes(
  query: Record<string, string> = {},
): Promise<Routes> {
  const key = JSON.stringify(query);
  let r = routes.get(key);
  if (r) return r;
  r = (async () => {
    const q = new URLSearchParams(location.search);
    if (q.get('dev') !== '1') {
      q.set('dev', '1');
      history.replaceState(
        null,
        '',
        `${location.pathname}?${q}${location.hash}`,
      );
    }
    // QRT-384: a story's own first-run state (the setup screen) rides on the mock, not the page URL.
    window.qrtzTransport = createTauriTransport(createMockBridge({ query }));
    return (await import('../src/shell/App')).routes;
  })();
  routes.set(key, r);
  return r;
}

export function Page({ routes: r, path }: { routes: Routes; path: string }) {
  return (
    <RouterProvider
      key={path}
      router={createMemoryRouter(r, { initialEntries: [path] })}
    />
  );
}
