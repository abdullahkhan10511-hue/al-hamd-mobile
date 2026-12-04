-- Seed / repair order_sequences for the CURRENT Pakistan year from the existing orders table.
-- Additive and idempotent: safe to run any number of times. No DROP, no DELETE, no changes to orders.
-- It never lowers a counter: last_val = GREATEST(current last_val, highest number already used).
-- No hard-coded numbers: the highest ORD-/INV- suffix is computed from the orders table.
-- Run manually in phpMyAdmin AFTER a backup, and AFTER add_order_sequences.sql.
-- (The app also does this automatically inside each order transaction; this file just pre-seeds it.)

-- Same definition as add_order_sequences.sql, so this file also works on its own.
CREATE TABLE IF NOT EXISTS `order_sequences` (
  `seq_key` varchar(32) NOT NULL,
  `last_val` int NOT NULL DEFAULT 0,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`seq_key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Current year in Pakistan time (Asia/Karachi = UTC+5); the DB clock runs in UTC.
SET @pk_year := YEAR(UTC_TIMESTAMP() + INTERVAL 5 HOUR);

-- ORD-<year>: highest numeric suffix of orders.id such as ORD-2026-000002
INSERT INTO `order_sequences` (`seq_key`, `last_val`)
SELECT CONCAT('ORD-', @pk_year),
       COALESCE(MAX(CAST(SUBSTRING_INDEX(`id`, '-', -1) AS UNSIGNED)), 0)
FROM `orders`
WHERE `id` REGEXP CONCAT('^ORD-', @pk_year, '-[0-9]+$')
ON DUPLICATE KEY UPDATE `last_val` = GREATEST(`last_val`, VALUES(`last_val`));

-- INV-<year>: highest numeric suffix of orders.invoice_number such as INV-2026-000002
INSERT INTO `order_sequences` (`seq_key`, `last_val`)
SELECT CONCAT('INV-', @pk_year),
       COALESCE(MAX(CAST(SUBSTRING_INDEX(`invoice_number`, '-', -1) AS UNSIGNED)), 0)
FROM `orders`
WHERE `invoice_number` REGEXP CONCAT('^INV-', @pk_year, '-[0-9]+$')
ON DUPLICATE KEY UPDATE `last_val` = GREATEST(`last_val`, VALUES(`last_val`));

-- Check the result (read-only):
SELECT `seq_key`, `last_val`, `updated_at` FROM `order_sequences` ORDER BY `seq_key`;
