import 'server-only';
import fs from 'fs';
import path from 'path';
import { AnnouncementItem } from '@/types/admin';
import { seedAnnouncements } from './seed';
import { getDataFilePath, writeAtomicJsonFile } from '@/lib/storage/dataDir';

function getAnnouncementsFilePath(): string {
  return getDataFilePath('announcements.json');
}

const EXCLUDED_ANNOUNCEMENT_LINKS = new Set(['/about', '/contact', '/deals', '/faq', '/track-order']);

function normalizeAnnouncements(raw: AnnouncementItem[]): AnnouncementItem[] {
  const items = (raw || [])
    .filter((a) => {
      if (!a || typeof a !== 'object') return false;
      const link = String(a.link || '').trim().toLowerCase().replace(/\/+$/, '');
      const linkText = String(a.linkText || '').trim().toLowerCase();
      if (EXCLUDED_ANNOUNCEMENT_LINKS.has(link)) return false;
      if (linkText === 'explore deals') return false;
      return true;
    })
    .map((a) => {
      if (a.text?.includes('Worldwide Shipping') || a.text?.includes('$50')) {
        return { ...a, text: 'Free Nationwide Delivery on Orders Over Rs. 5,000' };
      }
      return a;
    });
  return items.sort((a, b) => (a.displayOrder || 0) - (b.displayOrder || 0));
}

export function readPersistentAnnouncements(): AnnouncementItem[] {
  const filePath = getAnnouncementsFilePath();
  try {
    if (fs.existsSync(filePath)) {
      const content = fs.readFileSync(filePath, 'utf8');
      const parsed = JSON.parse(content);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return normalizeAnnouncements(parsed);
      }
    }
  } catch (err) {
    console.warn('Error reading announcements.json:', err);
  }

  const defaults = normalizeAnnouncements(seedAnnouncements);
  try {
    writeAtomicJsonFile(filePath, defaults);
  } catch {}
  return defaults;
}

export function writePersistentAnnouncements(items: AnnouncementItem[]): void {
  try {
    const filePath = getAnnouncementsFilePath();
    const normalized = normalizeAnnouncements(items);
    writeAtomicJsonFile(filePath, normalized);
  } catch (err) {
    console.error('Failed to write announcements.json:', err);
    throw new Error('Failed to write announcements to persistent server storage.');
  }
}

/**
 * Extracts a promo code referenced in announcement text (e.g. "Use code SAVE10", "Promo: EID20").
 */
export function extractAnnouncementPromoCode(text: string): string | null {
  if (!text || typeof text !== 'string') return null;
  const match = text.match(/\b(?:promo\s*code|promo|code)\s*[:\-]?\s*([A-Z0-9_-]{3,24})\b/i);
  if (match && match[1]) {
    return match[1].trim().toUpperCase();
  }
  const useMatch = text.match(/\buse\s+([A-Z0-9_-]{4,24})\b/);
  if (useMatch && useMatch[1] && /[0-9]/.test(useMatch[1])) {
    return useMatch[1].trim().toUpperCase();
  }
  return null;
}

/**
 * Filters active announcements and hides any that advertise an inactive, missing, or expired promo code.
 */
export async function readValidPublicAnnouncements(): Promise<AnnouncementItem[]> {
  const active = readPersistentAnnouncements().filter((a) => a.active !== false);
  const { isDbConfigured } = await import('@/lib/db/mysql');
  if (!isDbConfigured()) return active;

  const { getPromoCodeByCodeFromDb } = await import('@/lib/db/repositories/promotions');
  const now = Date.now();
  const kept: AnnouncementItem[] = [];

  for (const item of active) {
    const code = extractAnnouncementPromoCode(item.text || '');
    if (!code) {
      kept.push(item);
      continue;
    }
    try {
      const promo = await getPromoCodeByCodeFromDb(code);
      if (!promo || !promo.isActive || !promo.onlineAllowed) continue;
      if (promo.startDate && new Date(promo.startDate).getTime() > now) continue;
      if (promo.expiryDate && new Date(promo.expiryDate).getTime() < now) continue;
      if (promo.usageLimit !== null && promo.usageLimit !== undefined && promo.usedCount >= promo.usageLimit) continue;
      kept.push(item);
    } catch {
      // If DB check fails, hide unverified promo announcement rather than advertising an invalid code
    }
  }

  return kept;
}
