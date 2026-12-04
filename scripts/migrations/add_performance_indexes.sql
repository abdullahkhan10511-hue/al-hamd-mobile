-- Additive, idempotent performance indexes for AL-HAMD SHOP (MySQL / MariaDB)
-- Run manually in phpMyAdmin after taking a database backup.

ALTER TABLE `products`
  ADD INDEX IF NOT EXISTS `idx_products_slug` (`slug`),
  ADD INDEX IF NOT EXISTS `idx_products_category_slug` (`category_slug`),
  ADD INDEX IF NOT EXISTS `idx_products_brand` (`brand`),
  ADD INDEX IF NOT EXISTS `idx_products_status_created` (`status`, `created_at`);

ALTER TABLE `order_items`
  ADD INDEX IF NOT EXISTS `idx_order_items_product_id` (`product_id`),
  ADD INDEX IF NOT EXISTS `idx_order_items_order_id` (`order_id`);

ALTER TABLE `orders`
  ADD INDEX IF NOT EXISTS `idx_orders_created_at` (`created_at`),
  ADD INDEX IF NOT EXISTS `idx_orders_invoice_number` (`invoice_number`),
  ADD INDEX IF NOT EXISTS `idx_orders_customer_id` (`customer_id`),
  ADD INDEX IF NOT EXISTS `idx_orders_status` (`status`);

ALTER TABLE `product_models`
  ADD INDEX IF NOT EXISTS `idx_product_models_product_id` (`product_id`);

ALTER TABLE `product_colors`
  ADD INDEX IF NOT EXISTS `idx_product_colors_product_id` (`product_id`);

ALTER TABLE `product_media`
  ADD INDEX IF NOT EXISTS `idx_product_media_product_id` (`product_id`);

