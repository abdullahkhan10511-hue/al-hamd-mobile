-- Additive idempotent migration for atomic order & invoice number sequences
CREATE TABLE IF NOT EXISTS `order_sequences` (
  `seq_key` varchar(32) NOT NULL,
  `last_val` int NOT NULL DEFAULT 0,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`seq_key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

