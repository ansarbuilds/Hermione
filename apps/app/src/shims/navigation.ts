import { useRouterState } from "@tanstack/react-router";
import { useMemo } from "react";
import { refreshData } from "../data";
import { router } from "../router";

// next/navigation for the Vite app, on TanStack Router.

export function useRouter() {
  return useMemo(
    () => ({
      push: (href: string, _options?: { scroll?: boolean }) => void router.history.push(href),
      replace: (href: string, _options?: { scroll?: boolean }) => void router.history.replace(href),
      back: () => router.history.back(),
      forward: () => router.history.forward(),
      refresh: () => void refreshData(),
      prefetch: () => {},
    }),
    [],
  );
}

export function usePathname(): string {
  return useRouterState({ select: (state) => state.location.pathname });
}

export function useSearchParams(): URLSearchParams {
  const search = useRouterState({ select: (state) => state.location.searchStr });
  return useMemo(() => new URLSearchParams(search), [search]);
}

export function useParams<T extends Record<string, string>>(): T {
  const params = useRouterState<typeof router, Record<string, string>>({ select: (state) => (state.matches.at(-1)?.params ?? {}) as Record<string, string> });
  return params as T;
}

/** Thrown by redirect() and notFound(), like Next.js. The router's error screen recognises it. */
export class NavigationSignal extends Error {
  constructor(readonly href: string | null) {
    super(href ? "NEXT_REDIRECT" : "NEXT_HTTP_ERROR_FALLBACK;404");
  }
  get digest() {
    return this.message;
  }
}

/** Like Next's redirect: stop here and go to `href`. */
export function redirect(href: string): never {
  // commit() has already reloaded the page cache, so the next page sees the change.
  void router.history.push(href);
  throw new NavigationSignal(href);
}

export function notFound(): never {
  throw new NavigationSignal(null);
}

/**
 * What Next.js does around a server action: when the action ends in
 * redirect(), the navigation has started and the caller's await never
 * finishes (the page it was waiting on goes away), instead of seeing an error.
 * vite.config.ts wraps every export of a "use server" module in this.
 */
export function serverAction<A extends unknown[], R>(action: (...args: A) => Promise<R>) {
  return async (...args: A): Promise<R> => {
    try {
      return await action(...args);
    } catch (error) {
      if (error instanceof NavigationSignal && error.href) return new Promise<R>(() => {});
      throw error;
    }
  };
}
