/**
 * Typed HTTP client for the Celebrations Stuff Hostinger backend.
 *
 * Replaces the Hatch `createActionClient` RPC client (server/src/actions.ts).
 * Same method names as the old client, so App.tsx call sites are unchanged;
 * each method hits the REST endpoint from the API contract and returns the
 * same JSON shape the backend returns. Base is '' (same-origin) so the
 * Express app serves both the SPA and /api/*; `credentials: 'include'`
 * carries the session cookie. Admin mutations send `X-CSRF-Token` when a
 * CSRF token is available (cookie `csrf_token` / `csrf-token`, or
 * <meta name="csrf-token">).
 *
 * Non-2xx responses throw ApiError (with .status). Callers that need to
 * distinguish "not logged in" check `err instanceof ApiError && err.status === 401`.
 */

// ---------------------------------------------------------------- types ---

export interface Settings {
  siteName: string;
  tagline: string;
  amazonTag: string;
  adsEnabled: boolean;
  headerAdCode: string;
  sidebarAdCode: string;
  inArticleAdCode: string;
  footerAdCode: string;
  disclosure: string;
}

export interface ArticleSummary {
  id: number;
  title: string;
  slug: string;
  excerpt: string;
  coverImageUrl: string;
  category: string;
  status: string;
  featured: boolean;
  views: number;
  createdAt: string;
  updatedAt: string;
  productCount: number;
  readTimeMinutes?: number;
}

export interface Article extends ArticleSummary {
  content: string;
  tags: string;
}

export interface HomeDataResponse {
  featuredArticle: ArticleSummary | null;
  latestArticles: ArticleSummary[];
  homeLivingArticles: ArticleSummary[];
  categoryCounts: Record<string, number>;
  activeCategories: string[];
  totalArticles: number;
  popular: ArticleSummary[];
  featuredProducts: FeaturedProduct[];
  featuredProductsTotal: number;
}

export interface Product {
  id: number;
  articleId: number;
  title: string;
  imageUrl: string;
  price: string;
  shortNote: string;
  amazonUrl: string;
  badge: string;
  sortOrder: number;
  asin?: string;
}

export interface CatalogProduct extends Product {
  usageCount?: number;
}

export interface ListCatalogProductsResponse {
  products: CatalogProduct[];
}

export interface LinkProductResponse {
  linked: boolean;
  productId: number;
  articleId: number;
}

export interface FeaturedProduct extends Product {
  articleTitle: string;
  articleSlug: string;
  articleCategory: string;
}

export interface FeaturedProductsResponse {
  products: FeaturedProduct[];
  total?: number;
  offset?: number;
  limit?: number;
}

export interface ContactMessage {
  id: number;
  name: string;
  email: string;
  message: string;
  createdAt: string;
}

export interface AuthUser {
  email: string;
}

export interface SettingsResponse {
  settings: Settings;
}
export interface ListPublicArticlesResponse {
  articles: ArticleSummary[];
  categories: string[];
  popular: ArticleSummary[];
  total?: number;
  totalAll?: number;
  page?: number;
  totalPages?: number;
}
export interface GetArticleResponse {
  article: Article | null;
  products: Product[];
  related: ArticleSummary[];
  popular?: ArticleSummary[];
  referencedArticles?: ArticleSummary[];
  categories?: string[];
}
export interface ListAllArticlesResponse {
  articles: Article[];
  totalViews: number;
}
export interface GetArticleForEditResponse {
  article: Article | null;
  products: Product[];
}
export interface SaveArticleResponse {
  id: number;
  slug: string;
}
export interface SaveProductResponse {
  id: number;
}
export interface OkResponse {
  ok: true;
}
export interface ListContactMessagesResponse {
  messages: ContactMessage[];
}
export interface LoginResponse {
  ok: boolean;
  user?: AuthUser;
}
export interface MeResponse {
  authenticated: boolean;
  user: AuthUser | null;
}
export interface SetupNeededResponse {
  setupNeeded: boolean;
}

// ------------------------------------------------------------- ApiError ---

export class ApiError extends Error {
  readonly status: number;
  readonly body: unknown;
  constructor(status: number, message: string, body?: unknown) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.body = body;
  }
}

// -------------------------------------------------------------- plumbing ---

const BASE = "";

function readCookie(name: string): string | null {
  const match = document.cookie.match(
    new RegExp(`(?:^|;\\s*)${name.replace(/[-/\\^$*+?.()|[\]{}]/g, "\\$&")}=([^;]*)`),
  );
  return match ? decodeURIComponent(match[1]) : null;
}

/** CSRF token, if the backend issued one (cookie or meta tag). */
function csrfToken(): string | null {
  return (
    readCookie("cs_csrf") ??
    readCookie("csrf_token") ??
    readCookie("csrf-token") ??
    readCookie("XSRF-TOKEN") ??
    document.querySelector<HTMLMetaElement>('meta[name="csrf-token"]')?.content ??
    null
  );
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = { ...(init.headers as Record<string, string> | undefined) };
  const hasBody = init.body !== undefined && init.body !== null;
  if (hasBody && !headers["Content-Type"]) headers["Content-Type"] = "application/json";
  const method = (init.method ?? "GET").toUpperCase();
  if (method !== "GET" && method !== "HEAD") {
    const token = csrfToken();
    if (token) headers["X-CSRF-Token"] = token;
  }
  let res: Response;
  try {
    res = await fetch(`${BASE}${path}`, { credentials: "include", ...init, headers });
  } catch (err) {
    throw new ApiError(0, `Network error reaching ${path}: ${err instanceof Error ? err.message : String(err)}`);
  }
  let body: unknown = null;
  const text = await res.text();
  if (text) {
    try {
      body = JSON.parse(text);
    } catch {
      body = text;
    }
  }
  if (!res.ok) {
    const message =
      (body && typeof body === "object" && "error" in body && typeof (body as { error: unknown }).error === "string"
        ? (body as { error: string }).error
        : null) ??
      (body && typeof body === "object" && "error" in body && (body as { error: { message?: unknown } }).error &&
        typeof (body as { error: { message?: unknown } }).error === "object" &&
        typeof (body as { error: { message?: unknown } }).error.message === "string"
        ? (body as { error: { message: string } }).error.message
        : null) ??
      (body && typeof body === "object" && "message" in body && typeof (body as { message: unknown }).message === "string"
        ? (body as { message: string }).message
        : null) ??
      `Request failed (${res.status})`;
    throw new ApiError(res.status, message, body);
  }
  return body as T;
}

function queryString(params: Record<string, string | number | undefined>): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== "") q.set(k, String(v));
  }
  const s = q.toString();
  return s ? `?${s}` : "";
}

// ----------------------------------------------------------------- client ---

export const api = {
  // -- public --
  getSettings(_args: Record<string, never> = {}): Promise<SettingsResponse> {
    return request<SettingsResponse>("/api/settings");
  },

  getHomeData(args: { trendingLimit?: number } = {}): Promise<HomeDataResponse> {
    return request<HomeDataResponse>(`/api/home${queryString({ trendingLimit: args.trendingLimit })}`);
  },

  getFeaturedProducts(
    args: { limit?: number; offset?: number } = {},
    init?: RequestInit,
  ): Promise<FeaturedProductsResponse> {
    return request<FeaturedProductsResponse>(
      `/api/featured-products${queryString({ limit: args.limit, offset: args.offset })}`,
      init,
    );
  },

  listPublicArticles(args: {
    category?: string;
    categorySlug?: string;
    search?: string;
    page?: number;
    limit?: number;
  }): Promise<ListPublicArticlesResponse> {
    return request<ListPublicArticlesResponse>(
      `/api/articles${queryString({
        category: args.category,
        categorySlug: args.categorySlug,
        search: args.search,
        page: args.page,
        limit: args.limit,
      })}`,
    );
  },

  getArticle(args: { slug: string }): Promise<GetArticleResponse> {
    return request<GetArticleResponse>(`/api/articles/${encodeURIComponent(args.slug)}`);
  },

  submitContactMessage(args: { name: string; email: string; message: string }): Promise<OkResponse> {
    return request<OkResponse>("/api/contact", { method: "POST", body: JSON.stringify(args) });
  },

  // -- admin: settings --
  updateSettings(args: Settings): Promise<OkResponse> {
    return request<OkResponse>("/api/admin/settings", { method: "PUT", body: JSON.stringify(args) });
  },

  // -- admin: articles --
  listAllArticles(_args: Record<string, never> = {}): Promise<ListAllArticlesResponse> {
    return request<ListAllArticlesResponse>("/api/admin/articles");
  },

  getArticleForEdit(args: { id: number }): Promise<GetArticleForEditResponse> {
    return request<GetArticleForEditResponse>(`/api/admin/articles/${args.id}`);
  },

  saveArticle(args: {
    id?: number;
    title: string;
    excerpt: string;
    content: string;
    coverImageUrl: string;
    category: string;
    tags: string;
    status: "draft" | "published";
    featured: boolean;
  }): Promise<SaveArticleResponse> {
    const { id, ...rest } = args;
    return id
      ? request<SaveArticleResponse>(`/api/admin/articles/${id}`, { method: "PUT", body: JSON.stringify(rest) })
      : request<SaveArticleResponse>("/api/admin/articles", { method: "POST", body: JSON.stringify(rest) });
  },

  deleteArticle(args: { id: number }): Promise<OkResponse> {
    return request<OkResponse>(`/api/admin/articles/${args.id}`, { method: "DELETE" });
  },

  // -- admin: products --
  saveProduct(args: {
    id?: number;
    articleId: number;
    title: string;
    imageUrl: string;
    price: string;
    shortNote: string;
    amazonUrl: string;
    badge: string;
    sortOrder: number;
  }): Promise<SaveProductResponse> {
    const { id, ...rest } = args;
    return id
      ? request<SaveProductResponse>(`/api/admin/products/${id}`, { method: "PUT", body: JSON.stringify(rest) })
      : request<SaveProductResponse>("/api/admin/products", { method: "POST", body: JSON.stringify(rest) });
  },

  deleteProduct(args: { id: number }): Promise<OkResponse> {
    return request<OkResponse>(`/api/admin/products/${args.id}`, { method: "DELETE" });
  },

  // -- admin: catalog & product reuse --
  searchCatalogProducts(
    args: { search?: string; limit?: number; offset?: number } = {},
  ): Promise<ListCatalogProductsResponse> {
    return request<ListCatalogProductsResponse>(
      `/api/admin/products${queryString({ search: args.search, limit: args.limit, offset: args.offset })}`,
    );
  },

  linkProductToArticle(args: {
    articleId: number;
    productId: number;
    shortNote?: string;
    badge?: string;
  }): Promise<LinkProductResponse> {
    const { articleId, ...rest } = args;
    return request<LinkProductResponse>(`/api/admin/articles/${articleId}/products`, {
      method: "POST",
      body: JSON.stringify(rest),
    });
  },

  unlinkProductFromArticle(args: { articleId: number; productId: number }): Promise<OkResponse> {
    return request<OkResponse>(`/api/admin/articles/${args.articleId}/products/${args.productId}`, {
      method: "DELETE",
    });
  },

  reorderArticleProducts(args: {
    articleId: number;
    items: Array<{ productId: number; sortOrder: number; shortNote?: string; badge?: string }>;
  }): Promise<OkResponse> {
    const { articleId, items } = args;
    return request<OkResponse>(`/api/admin/articles/${articleId}/products/reorder`, {
      method: "PUT",
      body: JSON.stringify({ items }),
    });
  },

  // -- admin: inbox --
  listContactMessages(_args: Record<string, never> = {}): Promise<ListContactMessagesResponse> {
    return request<ListContactMessagesResponse>("/api/admin/messages");
  },

  deleteContactMessage(args: { id: number }): Promise<OkResponse> {
    return request<OkResponse>(`/api/admin/messages/${args.id}`, { method: "DELETE" });
  },

  // -- auth --
  login(args: { email: string; password: string }): Promise<LoginResponse> {
    return request<LoginResponse>("/api/auth/login", { method: "POST", body: JSON.stringify(args) });
  },

  logout(): Promise<OkResponse> {
    return request<OkResponse>("/api/auth/logout", { method: "POST" });
  },

  /** Throws ApiError 401 when there is no admin session. */
  me(): Promise<MeResponse> {
    return request<MeResponse>("/api/auth/me");
  },

  setupNeeded(): Promise<SetupNeededResponse> {
    return request<SetupNeededResponse>("/api/auth/setup-needed");
  },
};

/**
 * Compatibility helper for the old `ApiResponse<typeof api, "method">` type
 * usage in App.tsx: `ApiResponse<typeof api, "listPublicArticles">` resolves
 * to that method's response object, so `["articles"][number]` etc. keep working.
 */
export type ApiResponse<T, K extends keyof T> = T[K] extends (...args: never[]) => Promise<infer R> ? R : never;
