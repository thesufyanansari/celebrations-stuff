import { z } from "zod";

/** Zod schemas for every input — mirrors the limits in server/src/actions.ts. */

export const settingsSchema = z.object({
  siteName: z.string().min(1).max(80),
  tagline: z.string().max(200),
  amazonTag: z.string().max(60),
  adsEnabled: z.boolean(),
  headerAdCode: z.string().max(8000),
  sidebarAdCode: z.string().max(8000),
  inArticleAdCode: z.string().max(8000),
  footerAdCode: z.string().max(8000),
  disclosure: z.string().max(600),
});

export const articleInputSchema = z.object({
  title: z.string().min(1).max(200),
  excerpt: z.string().max(400).default(""),
  content: z.string().max(60000).default(""),
  coverImageUrl: z.string().max(2000).default(""),
  category: z.string().min(1).max(60),
  tags: z.string().max(300).default(""),
  status: z.enum(["draft", "published"]),
  featured: z.boolean().default(false),
});

export const productInputSchema = z.object({
  articleId: z.number().int().positive(),
  title: z.string().min(1).max(200),
  imageUrl: z.string().max(2000).default(""),
  price: z.string().max(40).default(""),
  shortNote: z.string().max(280).default(""),
  amazonUrl: z.string().max(2000).default(""),
  badge: z.string().max(40).default(""),
  sortOrder: z.number().int().min(0).max(999).default(0),
});

export const contactSchema = z.object({
  name: z.string().min(1).max(80),
  email: z.string().max(120).email(),
  message: z.string().min(1).max(2000),
});

export const loginSchema = z.object({
  email: z.string().max(190).email(),
  password: z.string().min(1).max(200),
});

export const idParamSchema = z.object({ id: z.coerce.number().int().positive() });

export const linkProductSchema = z.object({
  productId: z.number().int().positive(),
  shortNote: z.string().max(280).default(""),
  badge: z.string().max(40).default(""),
});

export const reorderArticleProductsSchema = z.object({
  items: z.array(
    z.object({
      productId: z.number().int().positive(),
      sortOrder: z.number().int().min(0).max(999),
      shortNote: z.string().max(280).optional(),
      badge: z.string().max(40).optional(),
    }),
  ),
});

export function parseQueryLimit(raw: unknown, def = 50): number {
  const n = typeof raw === "string" ? Number.parseInt(raw, 10) : NaN;
  if (Number.isNaN(n)) return def;
  return Math.min(500, Math.max(1, n));
}
