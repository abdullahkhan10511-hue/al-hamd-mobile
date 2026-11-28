# AL-HAMD SHOP — Full QA Checklist

> **Scope**: End-to-end storefront, customer account, checkout, and admin panel verification across desktop (`1440px`) and mobile (`375px`).

---

## 1. Homepage & Global Chrome
- [ ] **Homepage Hero** (`/`): Hero video/media loads on both desktop and mobile; text/CTA visibility matches admin settings.
- [ ] **Homepage Sections**: Section order and enabled/disabled state match admin Homepage Settings with zero flash of hidden content.
- [ ] **Shop by Category & Shop by Brand Marquees**: Smooth px/s scroll speed, hover/touch pause works, images load eagerly with letter-badge fallbacks if missing, `prefers-reduced-motion` collapses to horizontal scroll.
- [ ] **New Arrivals & Best Sellers Sections**: Show only products flagged in admin (no fallback padding).
- [ ] **Header, Navigation & Search Modal**: Desktop and mobile menus match admin navigation; Search Modal opens, debounces queries, and navigates to `/search?q=...`.
- [ ] **Announcement Bar & Floating WhatsApp**: Match admin settings without flash on refresh.

## 2. Catalog, Listing & Filtering Pages
- [ ] **`/shop`**: Loads full active catalog (including price-0 items) with `PageHeader`, skeleton cards while loading (no `"No products found"` flash), category pills, brand filters, price filter, sort dropdown, and `"Load More Products"` (no numbered pagination).
- [ ] **`/new-arrivals` & `/best-sellers`**: Light `PageHeader`, skeleton cards while loading, Retry button on API error, no `"No products found"` flash, filters + Load More work cleanly.
- [ ] **`/categories` & `/category/[slug]`**: Light `PageHeader`, real-time category search, every category (including names with spaces/`&`/`/`/dots and virtual categories from products) opens with products matching menu counts.
- [ ] **`/brands` & `/brand/[slug]`**: Light `PageHeader`, real-time brand search, every brand (including `"MIX ITEM"`, special characters, and virtual brands from products) opens with products matching menu counts.
- [ ] **`/search`**: Light `PageHeader`, skeleton cards while loading, `"No products found"` only after API returns 0 results, filters + Load More work.
- [ ] **`/deals` & `/deals/[slug]`**: Active deals load cleanly; expired/inactive deals are excluded.

## 3. Product Detail Page (`/product/[slug]`)
- [ ] **Media Gallery**: Product images, thumbnails, zoom/lightbox, and videos render without broken images.
- [ ] **Variants**: Model selection and color swatches update price, stock, and selected image properly.
- [ ] **Pricing Rules**:
  - Retail price `0` shows `"Price on Request"` / `"Contact for Price"` and blocks direct cart/checkout.
  - Logged-in Wholesale / Super Wholesale users see their tier pricing (`wholesale_price` / `super_wholesale_price`).

## 4. Cart, Wishlist & Checkout
- [ ] **Wishlist (`/wishlist`)**: Add/remove items, `"Add All to Bag"`, persists across refresh.
- [ ] **Cart (`/cart` & Drawer)**: Quantity +/-, remove item, promo code validation, free-shipping progress bar, subtotal/total accuracy.
- [ ] **Checkout (`/checkout`)**:
  - Retail customers see **COD** and enabled online methods.
  - Wholesale / Super Wholesale customers do **NOT** see COD (online/advance methods only).
  - Zero-price items are rejected before order creation.
- [ ] **Order Success Page**: Shows Order Number, Invoice Number, Order Status, Payment Method, Total Amount, `"CONTINUE SHOPPING"` button; no WhatsApp auto-open/confirm button.

## 5. Customer Account (`/account`, `/login`, `/reset-password`)
- [ ] **Login / Register / Forgot & Reset Password**: Validations, error messages, and session persistence work.
- [ ] **Account Dashboard & Orders (`/account/orders/[id]`)**: Past orders list and order detail view render accurately.

## 6. Admin Panel (`/admin/*`)
- [ ] **Admin Login & Session**: Invalid/expired cookie redirects cleanly to `/admin/login?next=...` (no white screen or 307 loop); `staff_users.last_login` updates on login.
- [ ] **Every Admin Page Loads Without Error**: Dashboard, Products, Categories, Brands, Deals, Orders, Customers, Inventory, Shop Inventory, POS, Shop Bills, Invoices, Payments, Payment Methods, Promo Codes, Homepage, Homepage Videos, Homepage Animations, Navigation, Pages, WhatsApp, Shop Location, Settings (SEO, Order Success, Login Appearance), Staff, Activity.
- [ ] **Product Create / Edit / Image Upload**: Saves to DB, uploads to `/uploads/products/...`, invalidates caches.
- [ ] **Categories & Brands CRUD**: Create/edit/reorder/delete reflect on storefront within 60s (immediate via `revalidatePath`).
- [ ] **Settings Save -> Storefront**: Saving in admin shows `"Saved and live"` and updates public storefront after refresh.
- [ ] **POS, Shop Bills & Invoices**: Create bill/invoice, print view, void flow, inventory deduction.

## 7. Responsive Layout & Technical Checks
- [ ] **Mobile (`375px`)**: No horizontal page overflow, readable headers, usable filter drawers and cart drawer.
- [ ] **Desktop (`1440px`)**: Aligned `max-w-7xl` grids, consistent `PageHeader` spacing.
- [x] **SEO & Health**: `/sitemap.xml`, `/robots.txt`, and `/llms.txt` return HTTP 200; zero console errors; zero 404 images.

## 8. Automated Verification Baseline (`release-1`)
- [x] `npm run test:unit` (13/13 passed)
- [x] `npm run test:integration` (6/6 passed)
- [x] `npm run test:e2e` (8/8 passed across `1440px` desktop & `375px` mobile)
- [x] `npm run verify:all` (8/8 active step checks passed)
- [x] `npx tsc --noEmit` (0 errors) & `npm run lint` (0 errors) & `npm audit` (0 vulnerabilities) & `npm run build` (PASS)

