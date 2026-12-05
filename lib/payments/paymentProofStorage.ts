import 'server-only';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { getUploadsRootDir } from '@/lib/mediaStorage';

/**
 * Private storage for customer payment screenshots.
 *
 *  - jpg / png / webp only (real type checked from the file bytes, not the name or browser MIME)
 *  - max 5 MB
 *  - re-encoded with sharp (drops EXIF / GPS / all metadata) and saved as <random>.webp
 *  - stored in <uploads>/payment-proofs, which is NEVER served by /uploads (blocked) and never inside public/
 *  - files are only ever created (flag 'wx'); nothing here deletes or overwrites a file
 */

export const PAYMENT_PROOF_MAX_BYTES = 5 * 1024 * 1024;
export const PAYMENT_PROOF_DIR_NAME = 'payment-proofs';
const PROOF_NAME_RE = /^[a-f0-9]{32}\.webp$/;

export class PaymentProofError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

/**
 * <uploads>/payment-proofs when the uploads root is outside public/ (production PERSISTENT_UPLOADS_DIR).
 * When uploads live in public/ (local default) Next would serve them statically, so proofs go to
 * <app>/private_uploads/payment-proofs instead. PAYMENT_PROOFS_DIR overrides both.
 */
export function getPaymentProofsDir(): string {
  const override = process.env.PAYMENT_PROOFS_DIR?.trim().replace(/^["']|["']$/g, '');
  if (override) {
    return path.isAbsolute(override) ? path.normalize(override) : path.join(process.cwd(), override);
  }
  const root = path.resolve(getUploadsRootDir());
  const publicDir = path.resolve(process.cwd(), 'public');
  if (root === publicDir || root.startsWith(publicDir + path.sep)) {
    return path.join(process.cwd(), 'private_uploads', PAYMENT_PROOF_DIR_NAME);
  }
  return path.join(root, PAYMENT_PROOF_DIR_NAME);
}

export type SniffedImage = 'jpeg' | 'png' | 'webp';

/** Real file type from magic bytes. */
export function sniffImageType(buf: Buffer): SniffedImage | null {
  if (!buf || buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpeg';
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47 && buf[4] === 0x0d && buf[5] === 0x0a && buf[6] === 0x1a && buf[7] === 0x0a) return 'png';
  if (buf.subarray(0, 4).toString('latin1') === 'RIFF' && buf.subarray(8, 12).toString('latin1') === 'WEBP') return 'webp';
  return null;
}

export function isValidProofFileName(name: unknown): name is string {
  return typeof name === 'string' && PROOF_NAME_RE.test(name);
}

async function loadSharp(): Promise<any> {
  try {
    const mod: any = await import('sharp');
    return mod.default || mod;
  } catch {
    throw new PaymentProofError('Screenshot upload is temporarily unavailable. Please enter the Transaction ID instead.', 503);
  }
}

/** Validates, re-encodes (metadata stripped) and stores a screenshot. Returns the private file name. */
export async function savePaymentProof(input: Buffer): Promise<{ fileName: string; bytes: number }> {
  if (!input || input.length === 0) throw new PaymentProofError('The screenshot file is empty.');
  if (input.length > PAYMENT_PROOF_MAX_BYTES) throw new PaymentProofError('The screenshot is too large (max 5 MB).', 413);
  if (!sniffImageType(input)) throw new PaymentProofError('Only JPG, PNG or WEBP screenshots are allowed.', 415);

  const sharp = await loadSharp();
  let output: Buffer;
  try {
    // rotate() applies the EXIF orientation; sharp drops all metadata (EXIF/GPS/ICC) unless withMetadata() is called
    output = await sharp(input, { limitInputPixels: 50_000_000, failOn: 'error', animated: false })
      .rotate()
      .resize({ width: 2400, height: 2400, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 85 })
      .toBuffer();
  } catch {
    throw new PaymentProofError('The screenshot could not be read. Please upload a valid JPG, PNG or WEBP image.', 415);
  }

  const dir = getPaymentProofsDir();
  await fs.promises.mkdir(dir, { recursive: true });
  for (let attempt = 0; attempt < 3; attempt++) {
    const fileName = `${crypto.randomBytes(16).toString('hex')}.webp`;
    try {
      await fs.promises.writeFile(path.join(dir, fileName), output, { flag: 'wx' }); // never overwrite
      return { fileName, bytes: output.length };
    } catch (err: any) {
      if (err?.code !== 'EEXIST') throw err;
    }
  }
  throw new PaymentProofError('Could not store the screenshot. Please try again.', 500);
}

export function paymentProofExists(fileName: string): boolean {
  if (!isValidProofFileName(fileName)) return false;
  try {
    return fs.statSync(path.join(getPaymentProofsDir(), fileName)).isFile();
  } catch {
    return false;
  }
}

export async function readPaymentProof(fileName: string): Promise<Buffer | null> {
  if (!isValidProofFileName(fileName)) return null;
  try {
    return await fs.promises.readFile(path.join(getPaymentProofsDir(), fileName));
  } catch {
    return null;
  }
}
