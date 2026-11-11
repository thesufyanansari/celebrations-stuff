-- 0001_initial.sql — Celebrations Stuff, MySQL 8 / MariaDB 10.6+
-- Port of the original SQLite migrations (drizzle/0001-0003).
-- utf8mb4 / InnoDB throughout. Run via `npm run db:migrate`.
CREATE TABLE IF NOT EXISTS `articles` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `title` VARCHAR(200) NOT NULL,
  `slug` VARCHAR(200) NOT NULL,
  `excerpt` TEXT NOT NULL DEFAULT '',
  `content` LONGTEXT NOT NULL DEFAULT '',
  `cover_image_url` VARCHAR(2000) NOT NULL DEFAULT '',
  `category` VARCHAR(60) NOT NULL DEFAULT 'General',
  `tags` VARCHAR(300) NOT NULL DEFAULT '',
  `status` ENUM('draft','published') NOT NULL DEFAULT 'draft',
  `featured` TINYINT(1) NOT NULL DEFAULT 0,
  `views` INT NOT NULL DEFAULT 0,
  `created_at` DATETIME NOT NULL,
  `updated_at` DATETIME NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `articles_slug_unique` (`slug`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `products` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `article_id` INT NOT NULL,
  `title` VARCHAR(200) NOT NULL,
  `image_url` VARCHAR(2000) NOT NULL DEFAULT '',
  `price` VARCHAR(40) NOT NULL DEFAULT '',
  `short_note` VARCHAR(280) NOT NULL DEFAULT '',
  `amazon_url` VARCHAR(2000) NOT NULL DEFAULT '',
  `badge` VARCHAR(40) NOT NULL DEFAULT '',
  `sort_order` INT NOT NULL DEFAULT 0,
  `created_at` DATETIME NOT NULL,
  PRIMARY KEY (`id`),
  KEY `products_article_id_idx` (`article_id`),
  CONSTRAINT `products_article_id_fk` FOREIGN KEY (`article_id`) REFERENCES `articles` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `contact_messages` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `name` VARCHAR(80) NOT NULL DEFAULT '',
  `email` VARCHAR(120) NOT NULL DEFAULT '',
  `message` TEXT NOT NULL DEFAULT '',
  `created_at` DATETIME NOT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `site_settings` (
  `id` INT NOT NULL,
  `site_name` VARCHAR(80) NOT NULL DEFAULT 'Celebrations Stuff',
  `tagline` VARCHAR(200) NOT NULL DEFAULT 'Thoughtful gift guides, verified Amazon picks, and celebration ideas for life''s most special moments.',
  `amazon_tag` VARCHAR(60) NOT NULL DEFAULT 'celebratio0f9-20',
  `ads_enabled` TINYINT(1) NOT NULL DEFAULT 1,
  `header_ad_code` TEXT NOT NULL DEFAULT '',
  `sidebar_ad_code` TEXT NOT NULL DEFAULT '',
  `in_article_ad_code` TEXT NOT NULL DEFAULT '',
  `footer_ad_code` TEXT NOT NULL DEFAULT '',
  `disclosure` TEXT NOT NULL DEFAULT 'As an Amazon Associate, this site earns from qualifying purchases. Prices and availability are accurate as of the date/time indicated and are subject to change.',
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT INTO `site_settings` (`id`) VALUES (1)
  ON DUPLICATE KEY UPDATE `id` = `id`;
