-- Additive, idempotent migration for StoreSettings online zero-stock ordering flag.
-- Run manually in phpMyAdmin after taking a database backup.

ALTER TABLE `store_settings`
  ADD COLUMN IF NOT EXISTS `allow_zero_stock_online_orders` TINYINT(1) NOT NULL DEFAULT 1;
