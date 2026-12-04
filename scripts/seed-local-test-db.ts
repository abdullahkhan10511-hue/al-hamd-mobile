import fs from 'node:fs';
import path from 'node:path';
import { createLocalTestDb } from '../tests/helpers/localTestDb';
import { hashPasswordSecure } from '../lib/security/password';

const DB_FILE = path.resolve(process.cwd(), '.tmp/local-test.db');

async function main() {
  fs.mkdirSync(path.dirname(DB_FILE), { recursive: true });
  if (fs.existsSync(DB_FILE)) {
    fs.unlinkSync(DB_FILE);
  }

  const { db } = createLocalTestDb(DB_FILE);

  // 1. Store & Bill settings
  db.exec(`
    INSERT OR REPLACE INTO store_settings (id, store_name, email, phone, address, currency, allow_zero_stock_orders)
    VALUES (1, 'AL-HAMD SHOP (Local Test)', 'test@alhamd.test', '+92 300 0000000', 'Hall Road, Lahore', 'PKR', 1);

    INSERT OR REPLACE INTO bill_settings (id, store_name, store_address, phone, email)
    VALUES (1, 'AL-HAMD SHOP', 'Hall Road, Lahore', '+92 300 0000000', 'test@alhamd.test');
  `);

  // 2. Staff users (Owner + Cashier)
  const ownerHash = await hashPasswordSecure('TestAdmin123!');
  const cashierHash = await hashPasswordSecure('Cashier123!');
  const insStaff = db.prepare(`
    INSERT INTO staff_users (id, name, email, password_hash, salt, role, permissions, status, is_owner)
    VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?)
  `);
  insStaff.run('staff-owner-1', 'Test Owner', 'owner@alhamd.test', ownerHash, 'scrypt', 'SUPER_ADMIN', '["*"]', 1);
  insStaff.run(
    'staff-cashier-1',
    'Test Cashier',
    'cashier@alhamd.test',
    cashierHash,
    'scrypt',
    'CASHIER',
    '["pos.view","pos.create_sale","orders.view"]',
    0
  );

  // 3. Categories & Brands
  const categories = [
    ['cat-1', 'Adapters', 'adapters'],
    ['cat-2', 'Data Cables', 'data-cable'],
    ['cat-3', 'Earbuds', 'earbuds'],
    ['cat-4', 'Handsfree', 'handfree'],
    ['cat-5', 'Headphones', 'headphones'],
    ['cat-6', 'Neckbands', 'neckband'],
    ['cat-7', 'Power Banks', 'power-bank'],
    ['cat-8', 'Covers', 'covers'],
  ];
  const insCat = db.prepare(`INSERT INTO categories (id, name, slug, image, status, is_active, sort_order) VALUES (?, ?, ?, '/placeholder.png', 'active', 1, ?)`);
  categories.forEach(([id, name, slug], idx) => insCat.run(id, name, slug, idx + 1));

  const brands = [
    ['brand-1', 'Samsung', 'samsung'],
    ['brand-2', 'Apple', 'apple'],
    ['brand-3', 'Anker', 'anker'],
    ['brand-4', 'Baseus', 'baseus'],
    ['brand-5', 'Oraimo', 'oraimo'],
    ['brand-6', 'Audionic', 'audionic'],
    ['brand-7', 'Ronin', 'ronin'],
    ['brand-8', 'Al-Hamd', 'al-hamd'],
  ];
  const insBrand = db.prepare(`INSERT INTO brands (id, name, slug, status) VALUES (?, ?, ?, 'active')`);
  brands.forEach(([id, name, slug]) => insBrand.run(id, name, slug));

  // 4. 600 Products
  const insProd = db.prepare(`
    INSERT INTO products (
      id, slug, name, description, price, compare_at_price, wholesale_price, super_wholesale_price,
      category, category_slug, brand, sku, stock, shop_stock, low_stock_threshold,
      status, is_active, is_new_arrival, is_best_seller, featured, trending
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  db.exec('BEGIN');
  for (let i = 1; i <= 600; i++) {
    const cat = categories[(i - 1) % categories.length];
    const br = brands[(i - 1) % brands.length];
    const id = `prod-${String(i).padStart(4, '0')}`;
    let name = `${br[1]} ${cat[1]} Model ${i}`;
    let slug = `${br[2]}-${cat[2]}-model-${i}`;
    if (i === 1) {
      name = 'Apple USB-C to Lightning Cable 99%';
      slug = 'apple-usb-c-to-lightning-cable-99';
    }
    const isInactive = i > 586;
    const isZeroPrice = i > 570 && i <= 580;
    const isOutOfStock = i <= 300;
    const isLowStock = i > 300 && i <= 325;
    const stock = isOutOfStock ? 0 : isLowStock ? (i % 4) + 1 : 25 + (i % 50);
    const shopStock = i % 3 === 0 ? 0 : 10;
    const price = isZeroPrice ? 0 : 500 + (i % 20) * 150;
    const compareAt = isZeroPrice ? null : price + 300;
    const wholesalePrice = isZeroPrice ? 0 : Math.round(price * 0.75);
    const superWholesalePrice = isZeroPrice ? 0 : Math.round(price * 0.65);

    insProd.run(
      id,
      slug,
      name,
      `Test description for ${name}`,
      price,
      compareAt,
      wholesalePrice,
      superWholesalePrice,
      cat[1],
      cat[2],
      br[1],
      `SKU-${String(i).padStart(4, '0')}`,
      stock,
      shopStock,
      5,
      isInactive ? 'inactive' : 'active',
      isInactive ? 0 : 1,
      i % 10 === 0 ? 1 : 0,
      i % 12 === 0 ? 1 : 0,
      i <= 16 ? 1 : 0,
      i <= 12 ? 1 : 0
    );
  }
  db.exec('COMMIT');

  // 5. Customers (10 retail, 3 wholesale, 2 super wholesale)
  const insCust = db.prepare(`
    INSERT INTO customers (id, customer_type, shop_name, full_name, first_name, last_name, email, phone, status, total_orders, total_spent)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)
  `);
  for (let i = 1; i <= 10; i++) {
    insCust.run(`cust-r-${i}`, 'RETAIL', null, `Retail User ${i}`, 'Retail', `User ${i}`, `retail${i}@example.com`, `0300100000${i}`, 1, 2000);
  }
  for (let i = 1; i <= 3; i++) {
    insCust.run(`cust-w-${i}`, 'WHOLESALE', `Wholesale Shop ${i}`, `Wholesale Owner ${i}`, 'Wholesale', `Owner ${i}`, `wholesale${i}@example.com`, `0311200000${i}`, 2, 15000);
  }
  for (let i = 1; i <= 2; i++) {
    insCust.run(`cust-sw-${i}`, 'SUPER_WHOLESALE', `Super Shop ${i}`, `Super Owner ${i}`, 'Super', `Owner ${i}`, `super${i}@example.com`, `0321300000${i}`, 3, 45000);
  }

  // 6. Orders in every status + POS sales
  const statuses = ['Pending', 'Confirmed', 'Processing', 'Packed', 'Shipped', 'Out for Delivery', 'Delivered', 'Cancelled'];
  const insOrd = db.prepare(`
    INSERT INTO orders (
      id, invoice_number, order_type, customer_type, customer_id, customer_first_name, customer_last_name,
      customer_email, customer_phone, shipping_city, subtotal, total, payment_method, payment_status, status, order_source, created_at
    ) VALUES (?, ?, ?, 'RETAIL', ?, ?, 'Customer', ?, ?, 'Lahore', ?, ?, ?, ?, ?, ?, datetime('now'))
  `);
  const insItem = db.prepare(`
    INSERT INTO order_items (order_id, product_id, product_name, sku, price, quantity, total)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);

  statuses.forEach((st, idx) => {
    const num = idx + 1;
    const ordId = `ORD-2026-${String(num).padStart(6, '0')}`;
    const invId = `INV-2026-${String(num).padStart(6, '0')}`;
    const isGuest = idx % 2 === 1;
    const total = 1500 + idx * 250;
    insOrd.run(
      ordId,
      invId,
      'online',
      isGuest ? null : `cust-r-${num}`,
      isGuest ? `Guest ${num}` : `Retail ${num}`,
      isGuest ? null : `retail${num}@example.com`,
      `0300555000${num}`,
      total,
      total,
      'Cash on Delivery',
      st === 'Delivered' ? 'Paid' : 'Pending',
      st,
      'ONLINE'
    );
    insItem.run(ordId, 'prod-0330', 'Al-Hamd Data Cables Model 330', 'SKU-0330', total, 2, total);
  });

  // 3 POS sales
  for (let p = 1; p <= 3; p++) {
    const seq = 20 + p;
    const ordId = `ORD-2026-${String(seq).padStart(6, '0')}`;
    const invId = `POS-2026-${String(seq).padStart(6, '0')}`;
    const total = 3000 + p * 500;
    insOrd.run(ordId, invId, 'walk_in', null, `WalkIn ${p}`, null, `0333888000${p}`, total, total, 'Cash', 'Paid', 'Delivered', 'POS');
    insItem.run(ordId, 'prod-0335', 'Oraimo Earbuds Model 335', 'SKU-0335', total, 3, total);
  }
  db.exec(`INSERT OR REPLACE INTO order_sequences (seq_key, last_val) VALUES ('ORD-2026', 25), ('INV-2026', 25);`);

  // 7. Promo codes
  db.exec(`
    INSERT INTO promotions (id, code, description, discount_type, discount_value, minimum_order_amount, maximum_discount, is_active, expiry_date)
    VALUES
      ('promo-1', 'SAVE10', '10% off storewide', 'percentage', 10, 500, 1000, 1, '2099-12-31'),
      ('promo-2', 'EXPIRED50', 'Expired promo', 'percentage', 50, 0, NULL, 1, '2020-01-01'),
      ('promo-3', 'MIN5000', 'Rs 500 off above 5000', 'fixed', 500, 5000, NULL, 1, '2099-12-31');
  `);

  // 8. Inquiries
  const insInq = db.prepare(`
    INSERT INTO customer_inquiries (id, reference_no, name, phone, email, inquiry_type, subject, message, status, priority)
    VALUES (?, ?, ?, ?, ?, 'GENERAL', ?, ?, ?, 'MEDIUM')
  `);
  insInq.run('inq-1', 'INQ-2026-0001', 'Ali Raza', '03001234567', 'ali@example.com', 'Bulk charger order', 'Need 50 fast chargers.', 'NEW');
  insInq.run('inq-2', 'INQ-2026-0002', 'Sara Khan', '03211234567', 'sara@example.com', 'Order status', 'Where is my parcel?', 'IN_PROGRESS');
  insInq.run('inq-3', 'INQ-2026-0003', 'Bilal Ahmed', '03331234567', null, 'Warranty', 'Cable replacement query.', 'RESOLVED');

  // 9. Shop bill
  db.exec(`
    INSERT INTO shop_bills (id, bill_number, status, notes, created_by, finalized_by)
    VALUES ('sb-1', 'SB-2026-0001', 'FINALIZED', 'Initial counter restock', 'owner@alhamd.test', 'owner@alhamd.test');
    INSERT INTO shop_bill_items (shop_bill_id, product_id, product_name, sku, transfer_quantity, warehouse_stock_before, warehouse_stock_after, shop_stock_before, shop_stock_after)
    VALUES ('sb-1', 'prod-0330', 'Al-Hamd Data Cables Model 330', 'SKU-0330', 10, 40, 30, 0, 10);
  `);

  db.close();
  console.log(`Seeded local test DB at ${DB_FILE} (600 products, 15 customers, 11 orders, 3 promos, 3 inquiries).`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
