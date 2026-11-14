import {
  boolean,
  datetime,
  int,
  longtext,
  mysqlEnum,
  mysqlTable,
  text,
  uniqueIndex,
  varchar,
} from "drizzle-orm/mysql-core";
import { relations } from "drizzle-orm";

/**
 * MySQL (utf8mb4 / InnoDB) port of the original SQLite Drizzle schema
 * (source server/src/schema.ts). Column names, defaults and limits are
 * preserved; `featured`/`ads_enabled` are TINYINT(1) booleans, timestamps
 * are DATETIME (UTC, stored as JS Date by drizzle).
 */

export const articles = mysqlTable(
  "articles",
  {
    id: int("id").autoincrement().primaryKey(),
    title: varchar("title", { length: 200 }).notNull(),
    slug: varchar("slug", { length: 200 }).notNull(),
    excerpt: text("excerpt").notNull().default(""),
    content: longtext("content").notNull().default(""),
    coverImageUrl: varchar("cover_image_url", { length: 2000 }).notNull().default(""),
    category: varchar("category", { length: 60 }).notNull().default("General"),
    tags: varchar("tags", { length: 300 }).notNull().default(""),
    status: mysqlEnum("status", ["draft", "published"]).notNull().default("draft"),
    featured: boolean("featured").notNull().default(false),
    views: int("views").notNull().default(0),
    createdAt: datetime("created_at").notNull(),
    updatedAt: datetime("updated_at").notNull(),
  },
  (t) => [uniqueIndex("articles_slug_unique").on(t.slug)],
);

export const products = mysqlTable(
  "products",
  {
    id: int("id").autoincrement().primaryKey(),
    asin: varchar("asin", { length: 20 }),
    articleId: int("article_id").references(() => articles.id, { onDelete: "cascade" }),
    title: varchar("title", { length: 200 }).notNull(),
    imageUrl: varchar("image_url", { length: 2000 }).notNull().default(""),
    price: varchar("price", { length: 40 }).notNull().default(""),
    shortNote: varchar("short_note", { length: 280 }).notNull().default(""),
    amazonUrl: varchar("amazon_url", { length: 2000 }).notNull().default(""),
    badge: varchar("badge", { length: 40 }).notNull().default(""),
    sortOrder: int("sort_order").notNull().default(0),
    createdAt: datetime("created_at").notNull(),
  },
  (t) => [uniqueIndex("products_asin_unique").on(t.asin)],
);

export const articleProducts = mysqlTable(
  "article_products",
  {
    id: int("id").autoincrement().primaryKey(),
    articleId: int("article_id")
      .notNull()
      .references(() => articles.id, { onDelete: "cascade" }),
    productId: int("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    sortOrder: int("sort_order").notNull().default(0),
    shortNote: varchar("short_note", { length: 280 }).notNull().default(""),
    badge: varchar("badge", { length: 40 }).notNull().default(""),
    createdAt: datetime("created_at").notNull(),
  },
  (t) => [
    uniqueIndex("article_products_article_product_unique").on(t.articleId, t.productId),
  ],
);

export const contactMessages = mysqlTable("contact_messages", {
  id: int("id").autoincrement().primaryKey(),
  name: varchar("name", { length: 80 }).notNull().default(""),
  email: varchar("email", { length: 120 }).notNull().default(""),
  message: text("message").notNull().default(""),
  createdAt: datetime("created_at").notNull(),
});

export const siteSettings = mysqlTable("site_settings", {
  id: int("id").primaryKey(),
  siteName: varchar("site_name", { length: 80 }).notNull().default("Celebrations Stuff"),
  tagline: varchar("tagline", { length: 200 })
    .notNull()
    .default(
      "Thoughtful gift guides, verified Amazon picks, and celebration ideas for life's most special moments.",
    ),
  amazonTag: varchar("amazon_tag", { length: 60 }).notNull().default("celebratio0f9-20"),
  adsEnabled: boolean("ads_enabled").notNull().default(true),
  headerAdCode: text("header_ad_code").notNull().default(""),
  sidebarAdCode: text("sidebar_ad_code").notNull().default(""),
  inArticleAdCode: text("in_article_ad_code").notNull().default(""),
  footerAdCode: text("footer_ad_code").notNull().default(""),
  disclosure: text("disclosure")
    .notNull()
    .default(
      "As an Amazon Associate, this site earns from qualifying purchases. Prices and availability are accurate as of the date/time indicated and are subject to change.",
    ),
});

/** Admin accounts. Passwords are bcrypt hashes (cost 12) — never plaintext. */
export const adminUsers = mysqlTable(
  "admin_users",
  {
    id: int("id").autoincrement().primaryKey(),
    email: varchar("email", { length: 190 }).notNull(),
    passwordHash: varchar("password_hash", { length: 255 }).notNull(),
    createdAt: datetime("created_at").notNull(),
  },
  (t) => [uniqueIndex("admin_users_email_unique").on(t.email)],
);

/** Server-side sessions. The cookie holds only a random session id. */
export const sessions = mysqlTable("sessions", {
  id: varchar("id", { length: 64 }).primaryKey(),
  adminId: int("admin_id")
    .notNull()
    .references(() => adminUsers.id, { onDelete: "cascade" }),
  expiresAt: datetime("expires_at").notNull(),
  createdAt: datetime("created_at").notNull(),
});

export const articlesRelations = relations(articles, ({ many }) => ({
  products: many(products),
  articleProducts: many(articleProducts),
}));
export const productsRelations = relations(products, ({ one, many }) => ({
  article: one(articles, { fields: [products.articleId], references: [articles.id] }),
  articleProducts: many(articleProducts),
}));
export const articleProductsRelations = relations(articleProducts, ({ one }) => ({
  article: one(articles, { fields: [articleProducts.articleId], references: [articles.id] }),
  product: one(products, { fields: [articleProducts.productId], references: [products.id] }),
}));
export const sessionsRelations = relations(sessions, ({ one }) => ({
  admin: one(adminUsers, { fields: [sessions.adminId], references: [adminUsers.id] }),
}));
