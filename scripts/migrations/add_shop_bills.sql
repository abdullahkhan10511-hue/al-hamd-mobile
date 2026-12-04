-- Additive, idempotent migration: warehouse -> shop stock transfer bills (used by lib/db/repositories/shopBills.ts).
-- Safe if the tables already exist (CREATE TABLE IF NOT EXISTS / ADD COLUMN IF NOT EXISTS). No DROP, no data changes.
-- Run manually in phpMyAdmin after taking a database backup. MariaDB 10.3+.

CREATE TABLE IF NOT EXISTS `shop_bills` (
  `id` VARCHAR(100) NOT NULL,
  `bill_number` VARCHAR(50) NOT NULL,
  `status` VARCHAR(20) NOT NULL DEFAULT 'draft',
  `notes` TEXT NULL,
  `created_by` VARCHAR(255) NOT NULL,
  `finalized_by` VARCHAR(255) NULL,
  `voided_by` VARCHAR(255) NULL,
  `voided_at` DATETIME NULL,
  `void_reason` TEXT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_shop_bills_bill_number` (`bill_number`),
  KEY `idx_shop_bills_created_at` (`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `shop_bill_items` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `shop_bill_id` VARCHAR(100) NOT NULL,
  `product_id` VARCHAR(100) NOT NULL,
  `product_name` VARCHAR(255) NOT NULL,
  `sku` VARCHAR(100) NULL,
  `model_id` VARCHAR(100) NULL,
  `model_name` VARCHAR(255) NULL,
  `transfer_quantity` INT NOT NULL DEFAULT 0,
  `warehouse_stock_before` INT NOT NULL DEFAULT 0,
  `warehouse_stock_after` INT NOT NULL DEFAULT 0,
  `shop_stock_before` INT NOT NULL DEFAULT 0,
  `shop_stock_after` INT NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  KEY `idx_shop_bill_items_bill` (`shop_bill_id`),
  KEY `idx_shop_bill_items_product` (`product_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- If the tables were created earlier by hand, make sure every column the code uses exists.
ALTER TABLE `shop_bills`
  ADD COLUMN IF NOT EXISTS `finalized_by` VARCHAR(255) NULL,
  ADD COLUMN IF NOT EXISTS `voided_by` VARCHAR(255) NULL,
  ADD COLUMN IF NOT EXISTS `voided_at` DATETIME NULL,
  ADD COLUMN IF NOT EXISTS `void_reason` TEXT NULL;

ALTER TABLE `shop_bill_items`
  ADD COLUMN IF NOT EXISTS `model_id` VARCHAR(100) NULL,
  ADD COLUMN IF NOT EXISTS `model_name` VARCHAR(255) NULL,
  ADD COLUMN IF NOT EXISTS `warehouse_stock_before` INT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS `warehouse_stock_after` INT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS `shop_stock_before` INT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS `shop_stock_after` INT NOT NULL DEFAULT 0;
