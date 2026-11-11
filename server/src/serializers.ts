import { articles, contactMessages, products, siteSettings } from "./schema.js";

type ArticleRow = typeof articles.$inferSelect;
type ProductRow = typeof products.$inferSelect;
type SettingsRow = typeof siteSettings.$inferSelect;
type MessageRow = typeof contactMessages.$inferSelect;

function iso(d: Date | string): string {
  return d instanceof Date ? d.toISOString() : new Date(d).toISOString();
}

/** camelCase article shape — identical fields to the original articleShape. */
export function toArticle(row: ArticleRow, productCount: number) {
  return {
    id: row.id,
    title: row.title,
    slug: row.slug,
    excerpt: row.excerpt,
    content: row.content,
    coverImageUrl: row.coverImageUrl,
    category: row.category,
    tags: row.tags,
    status: row.status,
    featured: row.featured,
    views: row.views,
    createdAt: iso(row.createdAt),
    updatedAt: iso(row.updatedAt),
    productCount,
  };
}

export function toProduct(row: ProductRow) {
  return {
    id: row.id,
    articleId: row.articleId,
    title: row.title,
    imageUrl: row.imageUrl,
    price: row.price,
    shortNote: row.shortNote,
    amazonUrl: row.amazonUrl,
    badge: row.badge,
    sortOrder: row.sortOrder,
  };
}

export function toSettings(row: SettingsRow) {
  return {
    siteName: row.siteName,
    tagline: row.tagline,
    amazonTag: row.amazonTag,
    adsEnabled: row.adsEnabled,
    headerAdCode: row.headerAdCode,
    sidebarAdCode: row.sidebarAdCode,
    inArticleAdCode: row.inArticleAdCode,
    footerAdCode: row.footerAdCode,
    disclosure: row.disclosure,
  };
}

export function toMessage(row: MessageRow) {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    message: row.message,
    createdAt: iso(row.createdAt),
  };
}

/** One pass over all products -> articleId => count (as in actions.ts). */
export async function productCounts(db: import("./db.js").Db): Promise<Map<number, number>> {
  const prods = await db.select({ articleId: products.articleId }).from(products);
  const map = new Map<number, number>();
  for (const p of prods) map.set(p.articleId, (map.get(p.articleId) ?? 0) + 1);
  return map;
}
