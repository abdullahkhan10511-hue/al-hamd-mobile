import 'server-only';
import fs from 'fs';
import { PaymentMethodConfig, PaymentSecuritySettings } from '@/types/admin';
import { seedPaymentMethods, seedPaymentSecuritySettings } from './paymentMethods';
import { getMethodDetails, sanitizeMethodDetails } from '@/lib/payments/methodDetails';
import { getDataDir, getDataFilePath, writeAtomicJsonFile } from '@/lib/storage/dataDir';

function getPaymentMethodsFile(): string {
  return getDataFilePath('payment-methods.json');
}

function ensureDataDir(): void {
  const dir = getDataDir();
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

export interface PersistentPaymentConfig {
  methods: PaymentMethodConfig[];
  security: PaymentSecuritySettings;
}

/**
 * Computes default allowedCustomerTypes based on payment method type for backward compatibility:
 * - type === 'cod' -> ['RETAIL']
 * - every other type -> ['WHOLESALE', 'SUPER_WHOLESALE']
 */
export function computeAllowedCustomerTypes(method: Pick<PaymentMethodConfig, 'type' | 'allowedCustomerTypes'>): ('RETAIL' | 'WHOLESALE' | 'SUPER_WHOLESALE')[] {
  if (Array.isArray(method.allowedCustomerTypes) && method.allowedCustomerTypes.length > 0) {
    const valid = method.allowedCustomerTypes.filter((t) => t === 'RETAIL' || t === 'WHOLESALE' || t === 'SUPER_WHOLESALE');
    if (valid.length > 0) return valid;
  }
  // Default when the admin has not chosen: COD for retail; online methods for every customer type.
  // The admin decides per method in Payment Methods → 'Customer types' (e.g. switch COD off and keep online only).
  return method.type === 'cod' ? ['RETAIL'] : ['RETAIL', 'WHOLESALE', 'SUPER_WHOLESALE'];
}

/** autoCancelUnverifiedHours: whole hours 0–720, 0 = OFF. */
/**
 * Saved methods are merged field-by-field over what is already stored (matched by the internal id),
 * so a save from the simple form never wipes an "Advanced" value, and methods not sent are kept.
 * Details text is plain text, max 2,000 characters.
 */
function mergeMethods(current: PaymentMethodConfig[], incoming: PaymentMethodConfig[]): PaymentMethodConfig[] {
  const byId = new Map(current.map((m) => [m.id, m]));
  const result: PaymentMethodConfig[] = [];
  const seen = new Set<string>();
  for (const m of incoming) {
    if (!m || typeof m !== 'object' || !m.id) continue;
    const merged: PaymentMethodConfig = { ...(byId.get(m.id) || ({} as PaymentMethodConfig)), ...m, id: m.id };
    if (merged.details !== undefined) merged.details = sanitizeMethodDetails(merged.details);
    merged.allowedCustomerTypes = computeAllowedCustomerTypes(merged);
    result.push(merged);
    seen.add(m.id);
  }
  for (const m of current) if (!seen.has(m.id)) result.push(m);
  return result;
}

function sanitizeSecurity<T extends { autoCancelUnverifiedHours?: number }>(sec: T): T {
  const n = Math.floor(Number(sec.autoCancelUnverifiedHours) || 0);
  return { ...sec, autoCancelUnverifiedHours: Math.max(0, Math.min(720, n)) };
}

export function readPersistentPaymentConfig(): PersistentPaymentConfig {
  const filePath = getPaymentMethodsFile();
  try {
    ensureDataDir();
    if (fs.existsSync(filePath)) {
      const content = fs.readFileSync(filePath, 'utf8');
      const parsed = JSON.parse(content);
      if (parsed && typeof parsed === 'object') {
        const rawMethods: PaymentMethodConfig[] = Array.isArray(parsed.methods) && parsed.methods.length > 0
          ? parsed.methods.map((pm: PaymentMethodConfig) => {
              const seed = seedPaymentMethods.find((s) => s.id === pm.id);
              const merged = seed ? { ...seed, ...pm } : pm;
              merged.allowedCustomerTypes = computeAllowedCustomerTypes(merged);
              // No Details text yet: build it once from the older fields so nothing disappears
              if (typeof merged.details !== 'string') merged.details = getMethodDetails(merged);
              return merged;
            })
          : seedPaymentMethods.map((m) => ({
              ...m,
              allowedCustomerTypes: computeAllowedCustomerTypes(m),
            }));

        const security = parsed.security && typeof parsed.security === 'object'
          ? { ...seedPaymentSecuritySettings, ...parsed.security }
          : seedPaymentSecuritySettings;

        return {
          methods: rawMethods.sort((a, b) => (a.displayOrder || 0) - (b.displayOrder || 0)),
          security,
        };
      }
    }
  } catch (err) {
    console.warn('Error reading payment-methods.json:', err);
  }

  const defaultMethods = seedPaymentMethods.map((m) => ({
    ...m,
    allowedCustomerTypes: computeAllowedCustomerTypes(m),
  }));

  const defaults: PersistentPaymentConfig = {
    methods: defaultMethods,
    security: seedPaymentSecuritySettings,
  };

  try {
    writeAtomicJsonFile(filePath, defaults);
  } catch {}

  return defaults;
}

export function writePersistentPaymentConfig(data: Partial<PersistentPaymentConfig>): void {
  const filePath = getPaymentMethodsFile();
  try {
    const current = readPersistentPaymentConfig();
    const updatedMethods = data.methods
      ? mergeMethods(current.methods, data.methods).sort((a, b) => (a.displayOrder || 0) - (b.displayOrder || 0))
      : current.methods;

    const updated: PersistentPaymentConfig = {
      methods: updatedMethods,
      security: data.security ? sanitizeSecurity({ ...current.security, ...data.security }) : current.security,
    };
    writeAtomicJsonFile(filePath, updated);
  } catch (err) {
    console.error('Failed to write payment-methods.json:', err);
    throw new Error('Failed to write payment methods configuration to persistent server storage.');
  }
}
