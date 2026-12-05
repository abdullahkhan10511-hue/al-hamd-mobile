import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawnSync } from 'child_process';
import { formatPrice } from '../../lib/utils';

/**
 * Clean invoice print: totals = saved order, payment line, wrapping, repeated table header,
 * totals only at the end, no blank pages. PDFs are generated with Playwright (installed Edge);
 * the PDF part is skipped if Edge is not available on the machine.
 */

const OUT = fs.mkdtempSync(path.join(os.tmpdir(), 'alhamd-invoice-'));
type Case = { name: string; file: string; format: 'a4' | 'thermal'; items: number; subtotal: number; discount: number; shipping: number; total: number; cod: boolean };
let cases: Case[] = [];

const text = (html: string) => html.replace(/<style[\s\S]*?<\/style>/g, '').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ');

describe('Invoice print (A4 + thermal)', () => {
  before(() => {
    const r = spawnSync(`npx tsx tests/helpers/renderInvoice.tsx "${OUT}"`, { cwd: process.cwd(), shell: true, encoding: 'utf8' });
    assert.equal(r.status, 0, `render helper failed: ${r.stderr || r.stdout}`);
    cases = JSON.parse(fs.readFileSync(path.join(OUT, 'manifest.json'), 'utf8'));
  });

  after(() => {
    fs.rmSync(OUT, { recursive: true, force: true });
  });

  it('totals on the invoice equal the saved order (1 item and 30 items)', () => {
    for (const c of cases) {
      const html = fs.readFileSync(c.file, 'utf8');
      const get = (id: string) => (html.match(new RegExp(`data-testid="${id}">([^<]*)<`)) || [])[1];
      assert.equal(get('inv-subtotal'), formatPrice(c.subtotal), `${c.name} subtotal`);
      assert.equal(get('inv-total'), formatPrice(c.total), `${c.name} total`);
      assert.equal(get('inv-shipping'), c.shipping > 0 ? formatPrice(c.shipping) : 'Free', `${c.name} shipping`);
      if (c.discount > 0) assert.equal(get('inv-discount'), `-${formatPrice(c.discount)}`);
      assert.equal((html.match(/data-testid="inv-row"/g) || []).length, c.items, `${c.name} rows`);
      assert.equal(c.subtotal - c.discount + c.shipping, c.total);
      // Totals appear once, after the items table
      assert.equal((html.match(/data-testid="inv-totals"/g) || []).length, 1);
      assert.ok(html.indexOf('data-testid="inv-totals"') > html.lastIndexOf('data-testid="inv-row"'));
    }
  });

  it('payment line: COD collect amount / paid-verified with TID', () => {
    const a1 = cases.find((c) => c.name === 'a4-1')!;
    const a30 = cases.find((c) => c.name === 'a4-30')!;
    assert.match(text(fs.readFileSync(a1.file, 'utf8')), new RegExp(`Cash on delivery – collect ${formatPrice(a1.total).replace('.', '\\.')}`));
    assert.match(text(fs.readFileSync(a30.file, 'utf8')), /Paid – verified \(Easypaisa, TID TID778899\)/);
  });

  it('print CSS: A4 page, header repeats, rows do not split, long text wraps, no forced page breaks', () => {
    const a4 = fs.readFileSync(cases.find((c) => c.name === 'a4-30')!.file, 'utf8');
    assert.match(a4, /@page \{ size: A4;/);
    assert.match(a4, /thead \{ display: table-header-group; \}/);
    assert.match(a4, /tr \{ break-inside: avoid;/);
    assert.match(a4, /overflow-wrap: anywhere/);
    assert.doesNotMatch(a4, /page-break-(before|after)|break-(before|after):\s*page/);
    const thermal = fs.readFileSync(cases.find((c) => c.name === 'thermal-30')!.file, 'utf8');
    assert.match(thermal, /@page \{ size: 80mm auto;/);
  });

  it('Playwright PDF: 1-item = 1 page, 30-item multi-page, nothing overflows, header repeats', async (t) => {
    let chromium: any;
    try {
      chromium = (await import('playwright-core')).chromium;
    } catch {
      t.skip('playwright-core not available');
      return;
    }
    let browser: any;
    try {
      browser = await chromium.launch({ channel: 'msedge', headless: true });
    } catch {
      t.skip('Microsoft Edge not available for PDF rendering');
      return;
    }
    try {
      for (const c of cases) {
        const page = await browser.newPage();
        await page.emulateMedia({ media: 'print' });
        await page.goto('file:///' + c.file.replace(/\\/g, '/'));
        const pdf: Buffer = await page.pdf({ preferCSSPageSize: true, printBackground: true });
        fs.writeFileSync(path.join(OUT, `${c.name}.pdf`), pdf);
        const pages = (pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) || []).length;

        const layout = await page.evaluate(() => {
          const root = document.querySelector('.inv') as HTMLElement;
          const overflowing = Array.from(root.querySelectorAll('td, th, .inv-totals, .inv-pay, .inv-shop, .inv-cust > div')).filter(
            (el) => (el as HTMLElement).scrollWidth > (el as HTMLElement).clientWidth + 1
          ).length;
          const thead = getComputedStyle(document.querySelector('thead')!).display;
          return {
            overflowing,
            rootOverflow: root.scrollWidth > root.clientWidth + 1 || document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
            thead,
            height: root.getBoundingClientRect().height,
            totalText: document.querySelector('[data-testid="inv-total"]')!.textContent,
          };
        });
        await page.close();
        t.diagnostic(`${c.name}: ${pages} page(s), content height ${Math.round(layout.height)}px`);

        assert.equal(layout.overflowing, 0, `${c.name}: no cell overflows`);
        assert.equal(layout.rootOverflow, false, `${c.name}: page does not overflow horizontally`);
        assert.equal(layout.thead, 'table-header-group', `${c.name}: header repeats on each page`);
        assert.ok(layout.totalText && layout.totalText.length > 0);
        if (c.name === 'a4-1') assert.equal(pages, 1, 'one item fits on one page (no blank page)');
        if (c.format === 'a4') {
          // A4 content height ≈ 271mm ≈ 1024px; allow one extra page for rows that move down whole
          const maxPages = Math.ceil(layout.height / 1024) + 1;
          assert.ok(pages >= 1 && pages <= maxPages, `${c.name}: ${pages} pages for ${Math.round(layout.height)}px (no blank pages)`);
        }
        if (c.name === 'a4-30') assert.ok(pages >= 2, '30 items run onto more than one A4 page');
      }
    } finally {
      await browser.close();
    }
  });
});
