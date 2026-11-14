-- 0003_shared_products_and_article_products.sql — Centralized Shared Products & Many-to-Many Relationships
-- Creates the article_products junction table and adds unique ASIN support to products.

CREATE TABLE IF NOT EXISTS `article_products` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `article_id` INT NOT NULL,
  `product_id` INT NOT NULL,
  `sort_order` INT NOT NULL DEFAULT 0,
  `short_note` VARCHAR(280) NOT NULL DEFAULT '',
  `badge` VARCHAR(40) NOT NULL DEFAULT '',
  `created_at` DATETIME NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `article_products_article_product_unique` (`article_id`, `product_id`),
  KEY `article_products_article_id_idx` (`article_id`),
  KEY `article_products_product_id_idx` (`product_id`),
  CONSTRAINT `article_products_article_id_fk` FOREIGN KEY (`article_id`) REFERENCES `articles` (`id`) ON DELETE CASCADE,
  CONSTRAINT `article_products_product_id_fk` FOREIGN KEY (`product_id`) REFERENCES `products` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Migration script (scripts/migrate-to-shared-products.ts) safely handles:
-- 1. Backfilling ASIN and metadata for canonical products.
-- 2. Migrating all 1,407 article-product relationships into article_products.
-- 3. Dropping legacy products_article_id_fk and modifying article_id to NULL.
-- 4. Deduplicating non-canonical products.
-- 5. Applying UNIQUE KEY products_asin_unique (asin).
