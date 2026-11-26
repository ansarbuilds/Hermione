import { forwardRef, type AnchorHTMLAttributes, type MouseEvent } from "react";
import { router } from "../router";

// next/link for the Vite app: a plain anchor that navigates in the app.
type Props = Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "href"> & {
  href: string | { pathname: string; query?: Record<string, string> };
  prefetch?: boolean | null;
  replace?: boolean;
  scroll?: boolean;
};

function toHref(href: Props["href"]) {
  if (typeof href === "string") return href;
  const query = href.query ? `?${new URLSearchParams(href.query)}` : "";
  return href.pathname + query;
}

const Link = forwardRef<HTMLAnchorElement, Props>(function Link({ href, prefetch: _prefetch, replace, scroll: _scroll, onClick, ...rest }, ref) {
  const target = toHref(href);
  function click(event: MouseEvent<HTMLAnchorElement>) {
    onClick?.(event);
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    if (rest.target && rest.target !== "_self") return;
    if (/^[a-z]+:/i.test(target)) return;
    event.preventDefault();
    void router.history[replace ? "replace" : "push"](target);
  }
  return <a ref={ref} href={target} onClick={click} {...rest} />;
});

export default Link;
