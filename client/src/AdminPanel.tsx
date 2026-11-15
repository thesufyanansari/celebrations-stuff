import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, ApiError, type ApiResponse } from "./api";
import { PRIMARY_TAXONOMY, ALL_TAXONOMY_CATEGORIES, articleHref } from "./taxonomy";
import { formatDate, extractAsin, withTag } from "./utils";

type Settings = ApiResponse<typeof api, "getSettings">["settings"];
type Product = ApiResponse<typeof api, "getArticle">["products"][number];
type ContactMessage = ApiResponse<typeof api, "listContactMessages">["messages"][number];
type Article = ApiResponse<typeof api, "listAllArticles">["articles"][number];

const inputCls =
  "w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2.5 text-base text-[var(--text)] outline-none focus:border-[var(--accent)]";
const labelCls = "block text-xs font-bold uppercase tracking-[0.12em] text-[var(--text-muted)]";

function AdminProductThumb({ product }: { product: Product }) {
  const [broken, setBroken] = useState(false);
  if (!product.imageUrl || broken) {
    return (
      <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface-alt)] text-xs font-bold text-[var(--text-muted)]">
        Item
      </div>
    );
  }
  return (
    <img
      src={product.imageUrl}
      alt={product.title}
      width={48}
      height={48}
      loading="lazy"
      onError={() => setBroken(true)}
      className="h-12 w-12 shrink-0 rounded-lg border border-[var(--border)] bg-white object-contain p-1"
    />
  );
}

function AdminCoverThumb({ article }: { article: Article }) {
  const [broken, setBroken] = useState(false);
  if (!article.coverImageUrl || broken) {
    return (
      <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface-alt)] px-1 text-center text-[10px] font-bold text-[var(--text-muted)]">
        Guide
      </div>
    );
  }
  return (
    <img
      src={article.coverImageUrl}
      alt={article.title}
      width={56}
      height={56}
      loading="lazy"
      onError={() => setBroken(true)}
      className="h-14 w-14 shrink-0 rounded-lg border border-[var(--border)] object-cover"
    />
  );
}

function ProductEditor({
  articleId,
  products,
  tag,
}: {
  articleId: number;
  products: Product[];
  tag: string;
}) {
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState<"library" | "new">("library");
  const [searchQuery, setSearchQuery] = useState("");
  const [form, setForm] = useState({ title: "", imageUrl: "", price: "", shortNote: "", amazonUrl: "", badge: "" });
  const [editing, setEditing] = useState<Product | null>(null);
  const [duplicateMatch, setDuplicateMatch] = useState<{ id: number; title: string; asin?: string; imageUrl: string } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ["edit-article", articleId] });
    queryClient.invalidateQueries({ queryKey: ["admin-articles"] });
    queryClient.invalidateQueries({ queryKey: ["public-articles"] });
    queryClient.invalidateQueries({ queryKey: ["featured-products"] });
    queryClient.invalidateQueries({ queryKey: ["catalog-products"] });
  };

  const showNotice = (msg: string) => {
    setNotice(msg);
    setTimeout(() => setNotice(null), 4000);
  };

  // Search catalog
  const catalogQuery = useQuery({
    queryKey: ["catalog-products", searchQuery],
    queryFn: () => api.searchCatalogProducts({ search: searchQuery.trim(), limit: 30 }),
  });

  // Link existing product from library
  const link = useMutation({
    mutationFn: async ({ productId, shortNote, badge }: { productId: number; shortNote?: string; badge?: string }) =>
      await api.linkProductToArticle({ articleId, productId, shortNote, badge }),
    onSuccess: () => {
      showNotice("Product attached to this article.");
      invalidate();
    },
  });

  // Unlink product from article
  const unlink = useMutation({
    mutationFn: async (productId: number) =>
      await api.unlinkProductFromArticle({ articleId, productId }),
    onSuccess: () => {
      showNotice("Product removed from article (still saved in product library).");
      invalidate();
    },
  });

  // Reorder products in article
  const reorder = useMutation({
    mutationFn: async (items: Array<{ productId: number; sortOrder: number }>) =>
      await api.reorderArticleProducts({ articleId, items }),
    onSuccess: invalidate,
  });

  const moveProduct = (index: number, direction: "up" | "down") => {
    const target = direction === "up" ? index - 1 : index + 1;
    if (target < 0 || target >= products.length) return;
    const reordered = [...products];
    const item = reordered[index]!;
    reordered.splice(index, 1);
    reordered.splice(target, 0, item);
    const payload = reordered.map((p, idx) => ({ productId: p.id, sortOrder: idx }));
    reorder.mutate(payload);
  };

  // Save (create new or edit existing)
  const save = useMutation({
    mutationFn: async () =>
      await api.saveProduct({
        ...(editing ? { id: editing.id } : {}),
        articleId,
        title: form.title.trim(),
        imageUrl: form.imageUrl.trim(),
        price: form.price.trim(),
        shortNote: form.shortNote.trim(),
        amazonUrl: form.amazonUrl.trim(),
        badge: form.badge.trim(),
        sortOrder: editing ? editing.sortOrder : products.length,
      }),
    onSuccess: () => {
      setForm({ title: "", imageUrl: "", price: "", shortNote: "", amazonUrl: "", badge: "" });
      setEditing(null);
      setDuplicateMatch(null);
      showNotice("Product saved successfully.");
      invalidate();
    },
  });

  // Real-time duplicate ASIN detection when creating new product
  useEffect(() => {
    if (editing) return;
    const asin = extractAsin(form.amazonUrl);
    if (!asin) {
      setDuplicateMatch(null);
      return;
    }
    const timer = setTimeout(async () => {
      try {
        const res = await api.searchCatalogProducts({ search: asin, limit: 1 });
        const match = res.products.find((p) => (p.asin && p.asin.toUpperCase() === asin) || extractAsin(p.amazonUrl) === asin);
        if (match) {
          setDuplicateMatch({ id: match.id, title: match.title, asin: match.asin || asin, imageUrl: match.imageUrl });
        } else {
          setDuplicateMatch(null);
        }
      } catch {
        setDuplicateMatch(null);
      }
    }, 250);
    return () => clearTimeout(timer);
  }, [form.amazonUrl, editing]);

  const attachedIds = new Set(products.map((p) => p.id));
  const previewUrl = form.amazonUrl.trim() ? withTag(form.amazonUrl.trim(), tag) : "";

  return (
    <section className="mt-8 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4 shadow-sm sm:p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="font-display text-xl">Attached Products ({products.length})</h3>
        <span className="text-xs text-[var(--text-muted)]">
          Centralized product library — products can be reused across multiple articles.
        </span>
      </div>

      {notice && (
        <div className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2 text-xs font-semibold text-emerald-800">
          ✓ {notice}
        </div>
      )}

      {products.length > 0 ? (
        <ul className="mt-4 divide-y divide-[var(--border)]">
          {products.map((p, i) => {
            const asin = p.asin || extractAsin(p.amazonUrl);
            return (
              <li key={p.id} className="flex flex-wrap items-center gap-3 py-3">
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    disabled={i === 0 || reorder.isPending}
                    onClick={() => moveProduct(i, "up")}
                    className="flex h-7 w-7 items-center justify-center rounded border border-[var(--border)] text-xs text-[var(--text-muted)] hover:bg-[var(--surface-alt)] disabled:opacity-30"
                    title="Move up"
                  >
                    ▲
                  </button>
                  <button
                    type="button"
                    disabled={i === products.length - 1 || reorder.isPending}
                    onClick={() => moveProduct(i, "down")}
                    className="flex h-7 w-7 items-center justify-center rounded border border-[var(--border)] text-xs text-[var(--text-muted)] hover:bg-[var(--surface-alt)] disabled:opacity-30"
                    title="Move down"
                  >
                    ▼
                  </button>
                </div>
                <AdminProductThumb product={p} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="truncate text-sm font-semibold">
                      {i + 1}. {p.title}
                    </span>
                    {asin && (
                      <span className="shrink-0 rounded bg-stone-100 px-1.5 py-0.5 font-mono text-[10px] text-stone-600">
                        {asin}
                      </span>
                    )}
                    {p.badge && (
                      <span className="shrink-0 rounded-full bg-[var(--gold-bg)] px-2 py-0.5 text-[10px] font-bold text-[var(--gold-text)]">
                        {p.badge}
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 truncate text-xs text-[var(--text-muted)]">
                    {p.price || "No price"} · {p.shortNote ? `“${p.shortNote}”` : "No custom note"}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setEditing(p);
                      setForm({
                        title: p.title,
                        imageUrl: p.imageUrl,
                        price: p.price,
                        shortNote: p.shortNote,
                        amazonUrl: p.amazonUrl,
                        badge: p.badge,
                      });
                      setActiveTab("new");
                    }}
                    className="rounded-full border border-[var(--border)] px-3 py-1.5 text-xs font-bold hover:border-[var(--border-strong)]"
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => unlink.mutate(p.id)}
                    disabled={unlink.isPending}
                    className="rounded-full border border-red-200 px-3 py-1.5 text-xs font-bold text-[var(--danger)] hover:bg-[var(--danger-bg)]"
                    title="Remove this product from this article (keeps it in product library)"
                  >
                    Remove
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="mt-3 rounded-lg border border-dashed border-[var(--border)] bg-[var(--surface-alt)] p-4 text-center text-sm text-[var(--text-muted)]">
          No products attached to this article yet. Attach existing products from your library or create a new one below.
        </p>
      )}

      {/* Tabs */}
      <div className="mt-6 border-b border-[var(--border)] pb-2 flex items-center gap-3">
        <button
          type="button"
          onClick={() => {
            setActiveTab("library");
            setEditing(null);
          }}
          className={`px-3 py-1.5 text-sm font-bold rounded-lg transition-colors ${
            activeTab === "library"
              ? "bg-[var(--text)] text-white"
              : "bg-[var(--surface-alt)] text-[var(--text-muted)] hover:text-[var(--text)]"
          }`}
        >
          🔍 Browse / Search Product Library
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("new")}
          className={`px-3 py-1.5 text-sm font-bold rounded-lg transition-colors ${
            activeTab === "new"
              ? "bg-[var(--text)] text-white"
              : "bg-[var(--surface-alt)] text-[var(--text-muted)] hover:text-[var(--text)]"
          }`}
        >
          {editing ? `✏️ Editing Attached Product` : `➕ Create New Product`}
        </button>
      </div>

      {activeTab === "library" && (
        <div className="mt-4">
          <div className="flex items-center gap-2">
            <input
              type="search"
              className={inputCls}
              placeholder="Search library by product name, ASIN (e.g. B08N5WRWNW), or URL..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                className="rounded-xl border border-[var(--border)] px-3 py-2.5 text-xs font-bold hover:bg-[var(--surface-alt)]"
              >
                Clear
              </button>
            )}
          </div>

          <div className="mt-3">
            {catalogQuery.isLoading ? (
              <p className="py-6 text-center text-xs text-[var(--text-muted)]">Loading product catalog…</p>
            ) : catalogQuery.data?.products && catalogQuery.data.products.length > 0 ? (
              <div className="grid gap-2 sm:grid-cols-2">
                {catalogQuery.data.products.map((item) => {
                  const isAttached = attachedIds.has(item.id);
                  const itemAsin = item.asin || extractAsin(item.amazonUrl);
                  return (
                    <div
                      key={item.id}
                      className="flex items-center gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface-alt)] p-3"
                    >
                      <AdminProductThumb product={item} />
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-xs font-bold">{item.title}</div>
                        <div className="flex items-center gap-2 text-[11px] text-[var(--text-muted)]">
                          {itemAsin && <span className="font-mono text-[10px] text-stone-500">{itemAsin}</span>}
                          {item.price && <span>{item.price}</span>}
                          {item.usageCount !== undefined && (
                            <span>· {item.usageCount} {item.usageCount === 1 ? "article" : "articles"}</span>
                          )}
                        </div>
                      </div>
                      {isAttached ? (
                        <span className="shrink-0 rounded-full bg-emerald-100 px-2.5 py-1 text-[11px] font-bold text-emerald-800">
                          ✓ Attached
                        </span>
                      ) : (
                        <button
                          type="button"
                          disabled={link.isPending}
                          onClick={() => link.mutate({ productId: item.id })}
                          className="shrink-0 rounded-full bg-[var(--accent)] px-3 py-1.5 text-xs font-bold text-white hover:bg-[var(--accent-dark)] disabled:opacity-50"
                        >
                          + Attach
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="py-6 text-center text-xs text-[var(--text-muted)]">
                {searchQuery ? "No products matching your search." : "No products found in the library."}
              </p>
            )}
          </div>
        </div>
      )}

      {activeTab === "new" && (
        <div className="mt-4 rounded-xl border border-[var(--border)] bg-[var(--surface-alt)] p-4">
          <div className="flex items-center justify-between">
            <h4 className="text-sm font-bold">{editing ? `Editing: ${editing.title}` : "Create a new product"}</h4>
            {editing && (
              <button
                type="button"
                onClick={() => {
                  setEditing(null);
                  setForm({ title: "", imageUrl: "", price: "", shortNote: "", amazonUrl: "", badge: "" });
                  setActiveTab("library");
                }}
                className="text-xs font-semibold text-[var(--text-muted)] underline hover:text-[var(--text)]"
              >
                Cancel &amp; return to library
              </button>
            )}
          </div>

          {/* Real-time duplicate ASIN detection warning */}
          {!editing && duplicateMatch && (
            <div className="mt-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900">
              <div className="flex items-center gap-2 font-bold">
                <span>⚠️ Product already exists in library:</span>
                <span className="font-mono">{duplicateMatch.asin}</span>
              </div>
              <p className="mt-1">
                <strong>{duplicateMatch.title}</strong> is already in your shared product database.
              </p>
              <div className="mt-2 flex items-center gap-2">
                {attachedIds.has(duplicateMatch.id) ? (
                  <span className="font-semibold text-emerald-700">✓ This product is already attached to this article.</span>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      link.mutate({
                        productId: duplicateMatch.id,
                        shortNote: form.shortNote.trim(),
                        badge: form.badge.trim(),
                      });
                      setForm({ title: "", imageUrl: "", price: "", shortNote: "", amazonUrl: "", badge: "" });
                      setDuplicateMatch(null);
                    }}
                    className="rounded-full bg-amber-700 px-3 py-1 font-bold text-white hover:bg-amber-800"
                  >
                    Attach Existing Product to this Article
                  </button>
                )}
              </div>
            </div>
          )}

          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className={labelCls} htmlFor="p-title">
                Product name *
              </label>
              <input
                id="p-title"
                className={inputCls}
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
                placeholder="e.g. Ninja Air Fryer XL 5.5 Qt"
              />
            </div>
            <div className="sm:col-span-2">
              <label className={labelCls} htmlFor="p-url">
                Amazon product link *
              </label>
              <input
                id="p-url"
                className={inputCls}
                value={form.amazonUrl}
                onChange={(e) => setForm({ ...form, amazonUrl: e.target.value })}
                placeholder="https://www.amazon.com/dp/B08N5WRWNW"
                inputMode="url"
              />
              {previewUrl && <p className="mt-1 break-all text-xs text-[var(--text-muted)]">Tagged URL: {previewUrl}</p>}
            </div>
            <div>
              <label className={labelCls} htmlFor="p-price">
                Price (optional)
              </label>
              <input
                id="p-price"
                className={inputCls}
                value={form.price}
                onChange={(e) => setForm({ ...form, price: e.target.value })}
                placeholder="$49.99"
              />
            </div>
            <div>
              <label className={labelCls} htmlFor="p-badge">
                Badge (optional)
              </label>
              <input
                id="p-badge"
                className={inputCls}
                value={form.badge}
                onChange={(e) => setForm({ ...form, badge: e.target.value })}
                placeholder="Best Value / Editor's Pick"
              />
            </div>
            <div className="sm:col-span-2">
              <label className={labelCls} htmlFor="p-img">
                Product image URL (optional)
              </label>
              <input
                id="p-img"
                className={inputCls}
                value={form.imageUrl}
                onChange={(e) => setForm({ ...form, imageUrl: e.target.value })}
                placeholder="https://m.media-amazon.com/images/..."
                inputMode="url"
              />
            </div>
            <div className="sm:col-span-2">
              <label className={labelCls} htmlFor="p-note">
                Article-specific short note (1–2 lines)
              </label>
              <input
                id="p-note"
                className={inputCls}
                value={form.shortNote}
                onChange={(e) => setForm({ ...form, shortNote: e.target.value })}
                placeholder="e.g. Even heating, dishwasher-safe parts, ideal for everyday kitchens."
                maxLength={280}
              />
              <p className="mt-1 text-[11px] text-[var(--text-muted)]">
                Custom note shown specifically for this recommendation in this article.
              </p>
            </div>
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            <button
              type="button"
              disabled={!form.title.trim() || save.isPending}
              onClick={() => save.mutate()}
              className="rounded-full bg-[var(--accent)] px-5 py-2.5 text-sm font-bold text-white hover:bg-[var(--accent-dark)] disabled:opacity-50"
            >
              {save.isPending ? "Saving…" : editing ? "Save changes" : "Create & attach product"}
            </button>
            {editing && (
              <button
                type="button"
                onClick={() => {
                  setEditing(null);
                  setForm({ title: "", imageUrl: "", price: "", shortNote: "", amazonUrl: "", badge: "" });
                  setActiveTab("library");
                }}
                className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-5 py-2.5 text-sm font-bold"
              >
                Cancel edit
              </button>
            )}
          </div>
          {save.isError && (
            <p role="alert" className="mt-2 text-sm font-medium text-[var(--danger)]">
              {save.error instanceof ApiError ? save.error.message : "Could not save the product. Try again."}
            </p>
          )}
        </div>
      )}
    </section>
  );
}

function ArticleEditor({
  articleId,
  tag,
  onSaved,
  onNavigate,
}: {
  articleId: number | null;
  tag: string;
  onSaved: (id: number) => void;
  onNavigate: (href: string) => void;
}) {
  const queryClient = useQueryClient();
  const editQuery = useQuery({
    queryKey: ["edit-article", articleId],
    queryFn: () => api.getArticleForEdit({ id: articleId ?? 0 }),
    enabled: articleId !== null,
  });

  const [form, setForm] = useState({
    title: "",
    excerpt: "",
    content: "",
    coverImageUrl: "",
    category: "Home & Living",
    tags: "",
    featured: false,
  });
  const [loadedFor, setLoadedFor] = useState<number | null>(null);
  const [savedSlug, setSavedSlug] = useState<string>("");

  useEffect(() => {
    if (articleId === null) {
      if (loadedFor !== -1) {
        setForm({
          title: "",
          excerpt: "",
          content: "",
          coverImageUrl: "",
          category: "Home & Living",
          tags: "",
          featured: false,
        });
        setLoadedFor(-1);
        setSavedSlug("");
      }
      return;
    }
    const data = editQuery.data;
    if (data?.article && loadedFor !== articleId) {
      const a = data.article;
      setForm({
        title: a.title,
        excerpt: a.excerpt,
        content: a.content,
        coverImageUrl: a.coverImageUrl,
        category: a.category,
        tags: a.tags,
        featured: a.featured,
      });
      setSavedSlug(a.slug);
      setLoadedFor(articleId);
    }
  }, [articleId, editQuery.data, loadedFor]);

  const save = useMutation({
    mutationFn: async (status: "draft" | "published") =>
      await api.saveArticle({
        ...(articleId ? { id: articleId } : {}),
        title: form.title.trim(),
        excerpt: form.excerpt.trim(),
        content: form.content,
        coverImageUrl: form.coverImageUrl.trim(),
        category: form.category.trim() || "General",
        tags: form.tags.trim(),
        status,
        featured: form.featured,
      }),
    onSuccess: (res) => {
      setSavedSlug(res.slug);
      queryClient.invalidateQueries({ queryKey: ["admin-articles"] });
      queryClient.invalidateQueries({ queryKey: ["public-articles"] });
      queryClient.invalidateQueries({ queryKey: ["featured-products"] });
      onSaved(res.id);
    },
  });

  const products = editQuery.data?.products ?? [];
  const currentId = articleId;
  const allNames = ALL_TAXONOMY_CATEGORIES.map((c) => c.name);
  const categoryIsCustom = !allNames.includes(form.category) && form.category !== "General";

  return (
    <div>
      <section className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4 shadow-sm sm:p-5">
        <h3 className="font-display text-xl">{articleId ? "Edit article" : "New article"}</h3>
        <div className="mt-4 grid gap-4">
          <div>
            <label className={labelCls} htmlFor="a-title">
              Title *
            </label>
            <input
              id="a-title"
              className={inputCls}
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              placeholder="e.g. 12 Thoughtful Birthday Gifts for Home Cooks"
            />
          </div>
          <div>
            <label className={labelCls} htmlFor="a-excerpt">
              Short intro / excerpt
            </label>
            <textarea
              id="a-excerpt"
              className={inputCls}
              rows={2}
              value={form.excerpt}
              onChange={(e) => setForm({ ...form, excerpt: e.target.value })}
              placeholder="One or two lines shown in article cards and search descriptions."
              maxLength={400}
            />
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label className={labelCls} htmlFor="a-category">
                Category
              </label>
              <select
                id="a-category"
                className={inputCls}
                value={form.category}
                onChange={(e) => setForm({ ...form, category: e.target.value })}
              >
                {categoryIsCustom && <option value={form.category}>{form.category} (existing)</option>}
                <option value="General">General</option>
                {PRIMARY_TAXONOMY.map((g) => (
                  <optgroup key={g.slug} label={g.name}>
                    <option value={g.name}>{g.name} — All</option>
                    {g.subcategories.map((s) => (
                      <option key={s.slug} value={s.name}>
                        {s.name}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </div>
            <div>
              <label className={labelCls} htmlFor="a-tags">
                Tags (comma separated)
              </label>
              <input
                id="a-tags"
                className={inputCls}
                value={form.tags}
                onChange={(e) => setForm({ ...form, tags: e.target.value })}
                placeholder="gift guide, kitchen"
              />
            </div>
            <div>
              <label className={labelCls} htmlFor="a-cover">
                Cover image URL
              </label>
              <input
                id="a-cover"
                className={inputCls}
                value={form.coverImageUrl}
                onChange={(e) => setForm({ ...form, coverImageUrl: e.target.value })}
                placeholder="https://..."
                inputMode="url"
              />
            </div>
          </div>
          <div>
            <label className={labelCls} htmlFor="a-content">
              Article body
            </label>
            <textarea
              id="a-content"
              className={`${inputCls} leading-relaxed`}
              rows={14}
              value={form.content}
              onChange={(e) => setForm({ ...form, content: e.target.value })}
              placeholder={"Write the article here. Blank line = new paragraph.\n\n## Section heading\n### Subheading\n- bullet point"}
            />
            <p className="mt-1 text-xs text-[var(--text-muted)]">
              Formatting: blank line = new paragraph · “## ” = section heading · “### ” = subheading · “- ” lines = bullet list.
            </p>
          </div>
          <label className="flex min-h-[44px] cursor-pointer items-center gap-3 text-sm font-semibold">
            <input
              type="checkbox"
              checked={form.featured}
              onChange={(e) => setForm({ ...form, featured: e.target.checked })}
              className="h-5 w-5 accent-[var(--accent)]"
            />
            Feature this article in the homepage spotlight
          </label>
        </div>

        <div className="mt-5 flex flex-wrap gap-2">
          <button
            type="button"
            disabled={!form.title.trim() || save.isPending}
            onClick={() => save.mutate("published")}
            className="rounded-full bg-[var(--accent)] px-6 py-3 text-sm font-bold text-white hover:bg-[var(--accent-dark)] disabled:opacity-50"
          >
            {save.isPending ? "Saving…" : "Publish article"}
          </button>
          <button
            type="button"
            disabled={!form.title.trim() || save.isPending}
            onClick={() => save.mutate("draft")}
            className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-6 py-3 text-sm font-bold hover:border-[var(--border-strong)] disabled:opacity-50"
          >
            Save draft
          </button>
          {savedSlug && (
            <a
              href={articleHref(savedSlug)}
              onClick={(e) => {
                if (!e.metaKey && !e.ctrlKey && !e.shiftKey && e.button === 0) {
                  e.preventDefault();
                  onNavigate(articleHref(savedSlug));
                }
              }}
              className="inline-flex items-center rounded-full bg-[var(--text)] px-6 py-3 text-sm font-bold text-white"
            >
              View live article →
            </a>
          )}
        </div>
        {save.isError && (
          <p role="alert" className="mt-2 text-sm font-medium text-[var(--danger)]">
            {save.error instanceof ApiError ? save.error.message : "Could not save. Check the title and try again."}
          </p>
        )}
        {save.isSuccess && (
          <p className="mt-2 text-sm font-semibold text-[var(--gold-text)]">
            Saved — manage attached products below or preview the article.
          </p>
        )}
      </section>

      {currentId !== null ? (
        <ProductEditor articleId={currentId} products={products} tag={tag} />
      ) : (
        <p className="mt-6 rounded-[var(--radius)] border border-dashed border-[var(--border)] bg-[var(--surface-alt)] px-4 py-5 text-center text-sm text-[var(--text-muted)]">
          Save this article first to attach Amazon product recommendations.
        </p>
      )}
    </div>
  );
}

function SettingsEditor({ settings }: { settings: Settings }) {
  const queryClient = useQueryClient();
  const [form, setForm] = useState(settings);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    if (!loaded) {
      setForm(settings);
      setLoaded(true);
    }
  }, [settings, loaded]);

  const save = useMutation({
    mutationFn: async () =>
      await api.updateSettings({ ...form, siteName: form.siteName.trim() || "Celebrations Stuff" }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["settings"] }),
  });

  return (
    <section className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4 shadow-sm sm:p-5">
      <h3 className="font-display text-xl">Site settings, affiliate tag &amp; ads</h3>
      <div className="mt-4 grid gap-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className={labelCls} htmlFor="s-name">
              Site name
            </label>
            <input
              id="s-name"
              className={inputCls}
              value={form.siteName}
              onChange={(e) => setForm({ ...form, siteName: e.target.value })}
            />
          </div>
          <div>
            <label className={labelCls} htmlFor="s-tag">
              Amazon Associates tag
            </label>
            <input
              id="s-tag"
              className={inputCls}
              value={form.amazonTag}
              onChange={(e) => setForm({ ...form, amazonTag: e.target.value })}
            />
            <p className="mt-1 text-xs text-[var(--text-muted)]">
              Automatically appended to Amazon product links lacking a tag.
            </p>
          </div>
        </div>
        <div>
          <label className={labelCls} htmlFor="s-tagline">
            Tagline
          </label>
          <input
            id="s-tagline"
            className={inputCls}
            value={form.tagline}
            onChange={(e) => setForm({ ...form, tagline: e.target.value })}
          />
        </div>

        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-alt)] p-4">
          <label className="flex min-h-[44px] cursor-pointer items-center gap-3 text-sm font-bold">
            <input
              type="checkbox"
              checked={form.adsEnabled}
              onChange={(e) => setForm({ ...form, adsEnabled: e.target.checked })}
              className="h-5 w-5 accent-[var(--accent)]"
            />
            Enable display ad slots
          </label>
          <p className="text-sm text-[var(--text-muted)]">
            Paste AdSense snippets below when ready. Empty slots stay hidden on public pages until code is configured.
          </p>
          <div className="mt-3 grid gap-3">
            <div>
              <label className={labelCls} htmlFor="s-ad-header">
                Header / top-of-article ad code
              </label>
              <textarea
                id="s-ad-header"
                className={inputCls}
                rows={3}
                value={form.headerAdCode}
                onChange={(e) => setForm({ ...form, headerAdCode: e.target.value })}
                placeholder='<ins class="adsbygoogle" ...>'
              />
            </div>
            <div>
              <label className={labelCls} htmlFor="s-ad-sidebar">
                Sidebar ad code
              </label>
              <textarea
                id="s-ad-sidebar"
                className={inputCls}
                rows={3}
                value={form.sidebarAdCode}
                onChange={(e) => setForm({ ...form, sidebarAdCode: e.target.value })}
                placeholder='<ins class="adsbygoogle" ...>'
              />
            </div>
            <div>
              <label className={labelCls} htmlFor="s-ad-inarticle">
                In-article ad code
              </label>
              <textarea
                id="s-ad-inarticle"
                className={inputCls}
                rows={3}
                value={form.inArticleAdCode}
                onChange={(e) => setForm({ ...form, inArticleAdCode: e.target.value })}
                placeholder='<ins class="adsbygoogle" ...>'
              />
            </div>
            <div>
              <label className={labelCls} htmlFor="s-ad-footer">
                Footer ad code
              </label>
              <textarea
                id="s-ad-footer"
                className={inputCls}
                rows={3}
                value={form.footerAdCode}
                onChange={(e) => setForm({ ...form, footerAdCode: e.target.value })}
                placeholder='<ins class="adsbygoogle" ...>'
              />
            </div>
          </div>
        </div>

        <div>
          <label className={labelCls} htmlFor="s-disclosure">
            Affiliate disclosure (shown on articles &amp; footer)
          </label>
          <textarea
            id="s-disclosure"
            className={inputCls}
            rows={2}
            value={form.disclosure}
            onChange={(e) => setForm({ ...form, disclosure: e.target.value })}
          />
        </div>
      </div>
      <button
        type="button"
        disabled={save.isPending}
        onClick={() => save.mutate()}
        className="mt-5 rounded-full bg-[var(--accent)] px-6 py-3 text-sm font-bold text-white hover:bg-[var(--accent-dark)] disabled:opacity-50"
      >
        {save.isPending ? "Saving…" : "Save settings"}
      </button>
      {save.isSuccess && <p className="mt-2 text-sm font-semibold text-[var(--gold-text)]">Settings saved</p>}
      {save.isError && (
        <p role="alert" className="mt-2 text-sm font-medium text-[var(--danger)]">
          Could not save settings.
        </p>
      )}
    </section>
  );
}

function InboxView() {
  const queryClient = useQueryClient();
  const listQuery = useQuery({ queryKey: ["contact-messages"], queryFn: () => api.listContactMessages({}) });
  const messages: ContactMessage[] = listQuery.data?.messages ?? [];
  const remove = useMutation({
    mutationFn: async (id: number) => await api.deleteContactMessage({ id }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["contact-messages"] }),
  });

  if (listQuery.isPending) return <p className="py-10 text-center text-[var(--text-muted)]">Loading messages…</p>;
  if (messages.length === 0) {
    return (
      <div className="rounded-[var(--radius)] border border-dashed border-[var(--border)] bg-[var(--surface-alt)] px-4 py-12 text-center">
        <p className="font-display text-2xl">Inbox is empty</p>
        <p className="mx-auto mt-2 max-w-md text-sm text-[var(--text-muted)]">
          Messages submitted on the public Contact page will appear here.
        </p>
      </div>
    );
  }
  return (
    <ul className="flex flex-col gap-3">
      {messages.map((m) => (
        <li key={m.id} className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4 shadow-sm">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <p className="font-display text-lg leading-snug">{m.name}</p>
            <p className="text-xs text-[var(--text-muted)]">{formatDate(m.createdAt)}</p>
          </div>
          {m.email && (
            <a href={`mailto:${m.email}`} className="text-sm font-semibold text-[var(--accent-soft)] underline-offset-2 hover:underline">
              {m.email}
            </a>
          )}
          <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-[var(--text-muted)]">{m.message}</p>
          <button
            type="button"
            onClick={() => remove.mutate(m.id)}
            disabled={remove.isPending}
            className="mt-3 rounded-full border border-red-300 px-3.5 py-2 text-xs font-bold text-[var(--danger)] hover:bg-[var(--danger-bg)]"
            aria-label={`Delete message from ${m.name}`}
          >
            Delete message
          </button>
        </li>
      ))}
    </ul>
  );
}

function AdminDashboard({
  settings,
  onNavigate,
}: {
  settings: Settings;
  onNavigate: (href: string) => void;
}) {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<"articles" | "editor" | "inbox" | "settings">("articles");
  const [editingId, setEditingId] = useState<number | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<number | null>(null);

  const listQuery = useQuery({ queryKey: ["admin-articles"], queryFn: () => api.listAllArticles({}) });
  const inboxQuery = useQuery({ queryKey: ["contact-messages"], queryFn: () => api.listContactMessages({}) });

  useEffect(() => {
    if (listQuery.error instanceof ApiError && listQuery.error.status === 401) {
      queryClient.invalidateQueries({ queryKey: ["auth-me"] });
    }
  }, [listQuery.error, queryClient]);

  const articles = listQuery.data?.articles ?? [];
  const published = articles.filter((a) => a.status === "published").length;
  const inboxCount = inboxQuery.data?.messages.length ?? 0;

  const remove = useMutation({
    mutationFn: async (id: number) => await api.deleteArticle({ id }),
    onSuccess: () => {
      setConfirmDelete(null);
      queryClient.invalidateQueries({ queryKey: ["admin-articles"] });
      queryClient.invalidateQueries({ queryKey: ["public-articles"] });
      queryClient.invalidateQueries({ queryKey: ["featured-products"] });
    },
  });

  const openEditor = (id: number | null) => {
    setEditingId(id);
    setTab("editor");
  };

  return (
    <main id="main-content" className="mx-auto max-w-6xl px-4 pb-16 pt-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl">Admin Dashboard</h1>
          <p className="mt-1 text-sm text-[var(--text-muted)]">
            {articles.length} articles · {published} published · {listQuery.data?.totalViews ?? 0} total views
          </p>
        </div>
        <button
          type="button"
          onClick={() => openEditor(null)}
          className="rounded-full bg-[var(--accent)] px-5 py-3 text-sm font-bold text-white hover:bg-[var(--accent-dark)]"
        >
          + New article
        </button>
      </div>

      <div className="mt-5 flex flex-wrap gap-2" role="tablist" aria-label="Admin sections">
        {(
          [
            ["articles", "Articles"],
            ["editor", "Editor"],
            ["inbox", inboxCount > 0 ? `Inbox (${inboxCount})` : "Inbox"],
            ["settings", "Settings & Ads"],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            onClick={() => setTab(key)}
            className={`rounded-full px-4 py-2.5 text-sm font-semibold ${
              tab === key
                ? "bg-[var(--text)] text-white"
                : "border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="mt-6">
        {tab === "articles" && (
          <section>
            {listQuery.isPending && <p className="py-10 text-center text-[var(--text-muted)]">Loading…</p>}
            {listQuery.isSuccess && articles.length === 0 && (
              <div className="rounded-[var(--radius)] border border-dashed border-[var(--border)] bg-[var(--surface-alt)] px-4 py-12 text-center">
                <p className="font-display text-2xl">No articles yet</p>
                <p className="mx-auto mt-2 max-w-md text-sm text-[var(--text-muted)]">
                  Create your first buying guide and attach Amazon products.
                </p>
                <button
                  type="button"
                  onClick={() => openEditor(null)}
                  className="mt-5 rounded-full bg-[var(--accent)] px-5 py-2.5 text-sm font-bold text-white"
                >
                  Start writing
                </button>
              </div>
            )}
            <ul className="flex flex-col gap-3">
              {articles.map((a) => (
                <li
                  key={a.id}
                  className="flex flex-wrap items-center gap-3 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-3 shadow-sm"
                >
                  <AdminCoverThumb article={a} />
                  <span className="min-w-0 flex-1 basis-48">
                    <span className="block truncate font-display text-lg leading-snug">{a.title}</span>
                    <span className="mt-0.5 block text-xs text-[var(--text-muted)]">
                      {a.category} · {formatDate(a.createdAt)} · {a.views} views · {a.productCount} products
                      {a.featured ? " · Featured" : ""}
                    </span>
                  </span>
                  <span
                    className={`rounded-full px-3 py-1 text-xs font-bold ${
                      a.status === "published"
                        ? "bg-[var(--gold-bg)] text-[var(--gold-text)]"
                        : "bg-[var(--surface-alt)] text-[var(--text-muted)]"
                    }`}
                  >
                    {a.status === "published" ? "Published" : "Draft"}
                  </span>
                  {a.status === "published" && (
                    <a
                      href={articleHref(a.slug)}
                      onClick={(e) => {
                        if (!e.metaKey && !e.ctrlKey && !e.shiftKey && e.button === 0) {
                          e.preventDefault();
                          onNavigate(articleHref(a.slug));
                        }
                      }}
                      className="rounded-full border border-[var(--border)] px-3.5 py-2 text-xs font-bold hover:border-[var(--border-strong)]"
                    >
                      View
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => openEditor(a.id)}
                    className="rounded-full border border-[var(--border)] px-3.5 py-2 text-xs font-bold hover:border-[var(--border-strong)]"
                  >
                    Edit
                  </button>
                  {confirmDelete === a.id ? (
                    <span className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => remove.mutate(a.id)}
                        disabled={remove.isPending}
                        className="rounded-full bg-[var(--danger)] px-3.5 py-2 text-xs font-bold text-white"
                      >
                        Confirm delete
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDelete(null)}
                        className="rounded-full border border-[var(--border)] px-3.5 py-2 text-xs font-bold"
                      >
                        Keep
                      </button>
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(a.id)}
                      className="rounded-full border border-red-300 px-3.5 py-2 text-xs font-bold text-[var(--danger)] hover:bg-[var(--danger-bg)]"
                      aria-label={`Delete ${a.title}`}
                    >
                      Delete
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </section>
        )}

        {tab === "editor" && (
          <ArticleEditor
            key={editingId ?? "new"}
            articleId={editingId}
            tag={settings.amazonTag}
            onSaved={(id) => setEditingId(id)}
            onNavigate={onNavigate}
          />
        )}

        {tab === "inbox" && <InboxView />}

        {tab === "settings" && <SettingsEditor settings={settings} />}
      </div>
    </main>
  );
}

function AdminLogin({ onLoggedIn }: { onLoggedIn: (user?: { email: string }) => void }) {
  const queryClient = useQueryClient();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [retryAfterSeconds, setRetryAfterSeconds] = useState<number | null>(null);
  const setupQuery = useQuery({ queryKey: ["setup-needed"], queryFn: () => api.setupNeeded(), retry: false });

  // Cooldown countdown timer when rate limited
  useEffect(() => {
    if (retryAfterSeconds === null || retryAfterSeconds <= 0) return;
    const timer = setInterval(() => {
      setRetryAfterSeconds((prev) => {
        if (prev === null || prev <= 1) {
          clearInterval(timer);
          setError("");
          return null;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [retryAfterSeconds]);

  const login = useMutation({
    mutationFn: () => api.login({ email: email.trim(), password }),
    onSuccess: (data) => {
      setError("");
      setRetryAfterSeconds(null);
      const user = data.user ?? { email: email.trim() };
      // Synchronously populate React Query cache before route transition to prevent race conditions
      queryClient.setQueryData(["auth-me"], { authenticated: true, user, admin: user });
      onLoggedIn(user);
    },
    onError: (err) => {
      if (err instanceof ApiError && err.status === 429) {
        const body = err.body as { error?: { retryAfter?: number; message?: string } } | undefined;
        const seconds = typeof body?.error?.retryAfter === "number" ? body.error.retryAfter : 60;
        setRetryAfterSeconds(seconds);
        const mins = Math.ceil(seconds / 60);
        setError(
          body?.error?.message ??
            `Too many login attempts. Please wait ${mins} minute${mins === 1 ? "" : "s"} before trying again.`,
        );
      } else if (err instanceof ApiError && err.status === 401) {
        setError("Incorrect email or password.");
      } else {
        setError("Could not sign in. Please check your connection and try again.");
      }
    },
  });

  const isCoolingDown = retryAfterSeconds !== null && retryAfterSeconds > 0;
  const formatCountdown = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}:${s < 10 ? "0" : ""}${s}`;
  };

  return (
    <main id="main-content" className="mx-auto max-w-md px-4 pb-16 pt-12">
      <span className="kicker">Restricted Area</span>
      <h1 className="font-display mt-4 text-3xl">Admin Sign In</h1>
      <p className="mt-2 text-sm leading-relaxed text-[var(--text-muted)]">
        Sign in with your administrator credentials to publish articles and manage site settings.
      </p>
      {setupQuery.data?.setupNeeded && (
        <p className="mt-4 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface-alt)] px-4 py-3 text-sm text-[var(--text-muted)]">
          No admin account exists yet — complete server admin setup before signing in.
        </p>
      )}
      <form
        className="mt-6 flex flex-col gap-4 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-6 shadow-sm"
        onSubmit={(e) => {
          e.preventDefault();
          if (email.trim() && password && !login.isPending && !isCoolingDown) {
            login.mutate();
          }
        }}
      >
        <div>
          <label className={labelCls} htmlFor="login-email">
            Email
          </label>
          <input
            id="login-email"
            className={inputCls}
            type="email"
            autoComplete="username"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="admin@example.com"
            required
            disabled={isCoolingDown}
          />
        </div>
        <div>
          <label className={labelCls} htmlFor="login-password">
            Password
          </label>
          <input
            id="login-password"
            className={inputCls}
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            disabled={isCoolingDown}
          />
        </div>
        {error && (
          <div role="alert" className="rounded-lg bg-[var(--danger-bg)] px-3 py-2 text-sm font-medium text-[var(--danger)]">
            <p>{error}</p>
            {isCoolingDown && (
              <p className="mt-1 text-xs font-mono font-semibold">
                Cooldown remaining: {formatCountdown(retryAfterSeconds)}
              </p>
            )}
          </div>
        )}
        <button
          type="submit"
          disabled={!email.trim() || !password || login.isPending || isCoolingDown}
          className="rounded-full bg-[var(--accent)] px-6 py-3 text-sm font-bold text-white hover:bg-[var(--accent-dark)] disabled:opacity-50"
        >
          {login.isPending ? "Signing in…" : isCoolingDown ? `Locked (${formatCountdown(retryAfterSeconds)})` : "Sign in"}
        </button>
      </form>
    </main>
  );
}

export default function AdminPanel({
  mode,
  settings,
  onNavigate,
}: {
  mode: "login" | "dashboard";
  settings: Settings;
  onNavigate: (href: string, replace?: boolean) => void;
}) {
  const queryClient = useQueryClient();
  const meQuery = useQuery({
    queryKey: ["auth-me"],
    queryFn: () => api.me(),
    retry: (failureCount, error) => {
      // Never retry 401 (unauthorized)
      if (error instanceof ApiError && error.status === 401) return false;
      // Retry once on network hiccups
      return failureCount < 1;
    },
    staleTime: 5 * 60 * 1000, // 5 minutes
  });

  const logout = useMutation({
    mutationFn: () => api.logout(),
    onSuccess: () => {
      queryClient.removeQueries({ queryKey: ["auth-me"] });
      queryClient.invalidateQueries();
      onNavigate("/admin/login", true);
    },
  });

  const authenticated = Boolean(meQuery.data?.authenticated);
  const isExplicitlyUnauthorized = meQuery.isError && meQuery.error instanceof ApiError && meQuery.error.status === 401;

  useEffect(() => {
    // Only redirect once session check is settled
    if (meQuery.isPending || meQuery.isFetching) return;

    if (mode === "dashboard" && isExplicitlyUnauthorized) {
      onNavigate("/admin/login", true);
    } else if (mode === "login" && authenticated) {
      onNavigate("/admin/dashboard", true);
    }
  }, [meQuery.isPending, meQuery.isFetching, isExplicitlyUnauthorized, authenticated, mode, onNavigate]);

  if (meQuery.isPending) {
    return (
      <main id="main-content" className="flex min-h-[50vh] flex-col items-center justify-center px-4 py-20 text-center">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-[var(--accent)] border-t-transparent" />
        <p className="mt-4 text-sm font-medium text-[var(--text-muted)]">Verifying admin session…</p>
      </main>
    );
  }

  // Network connection error during session check on dashboard
  if (mode === "dashboard" && meQuery.isError && !isExplicitlyUnauthorized) {
    return (
      <main id="main-content" className="mx-auto max-w-md px-4 py-20 text-center">
        <h2 className="font-display text-xl text-[var(--text)]">Connection Issue</h2>
        <p className="mt-2 text-sm text-[var(--text-muted)]">
          Could not verify your admin session due to a network error.
        </p>
        <button
          type="button"
          onClick={() => meQuery.refetch()}
          className="mt-4 rounded-full bg-[var(--accent)] px-5 py-2 text-xs font-bold text-white hover:bg-[var(--accent-dark)]"
        >
          Retry Connection
        </button>
      </main>
    );
  }

  if (!authenticated) {
    return (
      <div className="min-h-screen bg-[var(--bg)]">
        <header className="border-b border-[var(--border)] bg-[var(--surface)]">
          <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-4">
            <span className="font-display text-xl text-[var(--text)]">{settings.siteName} Admin</span>
            <a
              href="/"
              onClick={(e) => {
                if (!e.metaKey && !e.ctrlKey && !e.shiftKey && e.button === 0) {
                  e.preventDefault();
                  onNavigate("/");
                }
              }}
              className="text-sm font-semibold text-[var(--text-muted)] hover:text-[var(--text)]"
            >
              ← Return to site
            </a>
          </div>
        </header>
        <AdminLogin
          onLoggedIn={() => {
            onNavigate("/admin/dashboard", true);
          }}
        />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[var(--bg)]">
      <header className="border-b border-[var(--border)] bg-[var(--surface)]">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3.5 text-xs text-[var(--text-muted)]">
          <div className="flex items-center gap-4">
            <span className="font-display text-lg text-[var(--text)]">{settings.siteName} Admin</span>
            <span>
              Signed in as <strong className="text-[var(--text)]">{meQuery.data?.user?.email ?? "admin"}</strong>
            </span>
          </div>
          <div className="flex items-center gap-3">
            <a
              href="/"
              onClick={(e) => {
                if (!e.metaKey && !e.ctrlKey && !e.shiftKey && e.button === 0) {
                  e.preventDefault();
                  onNavigate("/");
                }
              }}
              className="rounded-full border border-[var(--border)] px-3.5 py-2 text-xs font-bold text-[var(--text)] hover:border-[var(--border-strong)]"
            >
              View public site
            </a>
            <button
              type="button"
              onClick={() => logout.mutate()}
              disabled={logout.isPending}
              className="rounded-full border border-[var(--border)] px-3.5 py-2 text-xs font-bold text-[var(--text)] hover:border-[var(--border-strong)] disabled:opacity-50"
            >
              {logout.isPending ? "Signing out…" : "Log out"}
            </button>
          </div>
        </div>
      </header>
      <AdminDashboard settings={settings} onNavigate={onNavigate} />
    </div>
  );
}

