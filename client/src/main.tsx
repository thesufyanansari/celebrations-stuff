import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./theme.css";
import faviconUrl from "./assets/favicon.png";

// Point the tab icon at the bundled Celebrations Stuff favicon.
const iconLink = document.querySelector<HTMLLinkElement>("link[rel='icon']");
if (iconLink) iconLink.href = faviconUrl;

// Local QueryClient owned by this app (no shared SDK client).
const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      retry: (failureCount, error) => {
        // Never retry auth failures; one retry for transient failures.
        if (error instanceof Error && "status" in error && (error as { status?: number }).status === 401) return false;
        return failureCount < 1;
      },
    },
  },
});

// Clean-URL boot: the server sitemap and shared links use clean paths
// (/article/<slug>, /category/<name>, /about, ...). This SPA routes by hash,
// so translate a clean path into the matching hash view before React mounts.
// Bots get prerendered HTML from the server and never reach this code.
{
  const path = window.location.pathname;
  const hash = window.location.hash;
  if (!hash || hash === "#/") {
    const decode = (v: string) => {
      try { return decodeURIComponent(v); } catch { return v; }
    };
    let target: string | null = null;
    const article = path.match(/^\/article\/(.+)$/);
    const category = path.match(/^\/category\/(.+)$/);
    const page = path.match(/^\/(about|contact|privacy|terms|disclosure)$/);
    if (article) target = `#/article/${article[1]}`;
    else if (category) target = `#/category/${decode(category[1])}`;
    else if (page) target = `#/page/${page[1]}`;
    else if (path === "/admin") target = "#/admin";
    if (target) window.history.replaceState(null, "", target);
  }
}

const rootEl = document.getElementById("root");
if (!rootEl) {
  throw new Error("missing #root element");
}

createRoot(rootEl).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <App />
    </QueryClientProvider>
  </StrictMode>,
);
