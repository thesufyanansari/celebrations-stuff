import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App, preloadInitialRoute } from "./App";
import { categoryHref } from "./taxonomy";
import "./theme.css";
import faviconUrl from "./assets/favicon.png";

// Point the tab icon at the bundled Celebrations Stuff favicon.
const iconLink = document.querySelector<HTMLLinkElement>("link[rel='icon']");
if (iconLink) iconLink.href = faviconUrl;

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      retry: (failureCount, error) => {
        if (error instanceof Error && "status" in error && (error as { status?: number }).status === 401) return false;
        return failureCount < 1;
      },
    },
  },
});

// Legacy hash-URL fallback: translate old bookmarks (#/article/..., #/category/...,
// #/page/..., #/admin) to clean canonical paths before React mounts.
{
  const hash = window.location.hash;
  if (hash && hash !== "#/") {
    const raw = hash.replace(/^#\/?/, "");
    const [head, ...rest] = raw.split("/");
    const tail = rest.join("/");
    let target: string | null = null;
    if (head === "article" && tail) target = `/blog/${encodeURIComponent(decodeURIComponent(tail))}/`;
    else if (head === "category" && tail) target = categoryHref(decodeURIComponent(tail));
    else if (head === "page") {
      const map: Record<string, string> = {
        about: "/about/",
        contact: "/contact/",
        privacy: "/privacy-policy/",
        terms: "/terms-and-conditions/",
        disclosure: "/affiliate-disclosure/",
      };
      target = map[tail] ?? null;
    } else if (head === "admin") {
      target = "/admin/login";
    }
    if (target) window.history.replaceState(null, "", target);
  }
}

const rootEl = document.getElementById("root");
if (!rootEl) {
  throw new Error("missing #root element");
}

void preloadInitialRoute().finally(() => {
  createRoot(rootEl).render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <App />
      </QueryClientProvider>
    </StrictMode>,
  );
});
