// Cloudinary access without the SDK: signed uploads (browser → Cloudinary directly),
// reading an asset's real details, and deleting. Swappable for tests, like EmailService.
import { createHash, timingSafeEqual } from 'node:crypto';
import { ALLOWED_IMAGE_FORMATS } from '@/lib/catalog/image-rules';

export type CloudinaryAsset = {
  publicId: string;
  version: number;
  format: string;
  bytes: number;
  width: number;
  height: number;
  secureUrl: string;
  resourceType: string;
};

export type SignedUpload = {
  uploadUrl: string;
  fields: Record<string, string>; // send these + `file` as multipart form data
};

export interface CloudinaryService {
  configured(): boolean;
  /** Short-lived permission for the browser to upload one image into `folder`. */
  signUpload(folder: string): SignedUpload;
  /** Checks the signature Cloudinary returns with an upload (proves it came from our account). */
  verifyUploadSignature(publicId: string, version: number | string, signature: string): boolean;
  /** The stored file's real details, straight from Cloudinary (null if it doesn't exist). */
  getAsset(publicId: string): Promise<CloudinaryAsset | null>;
  destroy(publicId: string): Promise<void>;
}

/** Cloudinary's request signature: sha1 of the sorted "key=value&..." string + API secret. */
export function cloudinarySignature(params: Record<string, string | number>, secret: string): string {
  const toSign = Object.keys(params)
    .filter((k) => params[k] !== '' && params[k] !== undefined)
    .sort()
    .map((k) => `${k}=${params[k]}`)
    .join('&');
  return createHash('sha1').update(toSign + secret).digest('hex');
}

function safeEqual(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/**
 * Top folder for this environment's uploads: CLOUDINARY_FOLDER (e.g. "modern-closet-staging"), default
 * "modern-closet". Staging and production can share one Cloudinary account without mixing files, and
 * every upload check verifies the folder, so a staging upload can't be attached in production.
 */
/**
 * Cloudinary API address. CLOUDINARY_API_URL points it at the end-to-end tests' fake Cloudinary; ignored
 * unless APP_ENV is unset, and refused by the startup check on deployed servers.
 */
export function cloudinaryApiBase(env: Record<string, string | undefined> = process.env): string {
  return env.CLOUDINARY_API_URL && !env.APP_ENV ? env.CLOUDINARY_API_URL.replace(/\/$/, '') : 'https://api.cloudinary.com';
}

export function cloudinaryFolder(sub: string): string {
  const root = process.env.CLOUDINARY_FOLDER && /^[a-z0-9][a-z0-9-]{0,40}$/.test(process.env.CLOUDINARY_FOLDER) ? process.env.CLOUDINARY_FOLDER : 'modern-closet';
  return `${root}/${sub}`;
}

export class HttpCloudinaryService implements CloudinaryService {
  constructor(
    private readonly cloudName = process.env.CLOUDINARY_CLOUD_NAME ?? '',
    private readonly apiKey = process.env.CLOUDINARY_API_KEY ?? '',
    private readonly apiSecret = process.env.CLOUDINARY_API_SECRET ?? '',
  ) {}

  configured() {
    return Boolean(this.cloudName && this.apiKey && this.apiSecret);
  }

  private assertConfigured() {
    if (!this.configured()) throw new Error('Cloudinary is not configured. Set CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY and CLOUDINARY_API_SECRET.');
  }

  signUpload(folder: string): SignedUpload {
    this.assertConfigured();
    const params = {
      folder,
      timestamp: Math.floor(Date.now() / 1000), // Cloudinary rejects signatures older than 1 hour
      allowed_formats: ALLOWED_IMAGE_FORMATS.join(','), // Cloudinary refuses anything else
    };
    return {
      uploadUrl: `${cloudinaryApiBase()}/v1_1/${this.cloudName}/image/upload`,
      fields: {
        ...Object.fromEntries(Object.entries(params).map(([k, v]) => [k, String(v)])),
        api_key: this.apiKey,
        signature: cloudinarySignature(params, this.apiSecret),
      },
    };
  }

  verifyUploadSignature(publicId: string, version: number | string, signature: string) {
    if (!this.configured() || !signature) return false;
    return safeEqual(cloudinarySignature({ public_id: publicId, version }, this.apiSecret), signature);
  }

  async getAsset(publicId: string): Promise<CloudinaryAsset | null> {
    this.assertConfigured();
    const path = publicId.split('/').map(encodeURIComponent).join('/');
    const res = await fetch(`${cloudinaryApiBase()}/v1_1/${this.cloudName}/resources/image/upload/${path}`, {
      headers: { Authorization: `Basic ${Buffer.from(`${this.apiKey}:${this.apiSecret}`).toString('base64')}` },
      cache: 'no-store',
    });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`Cloudinary lookup failed (${res.status})`);
    const a = (await res.json()) as Record<string, unknown>;
    return {
      publicId: String(a.public_id),
      version: Number(a.version),
      format: String(a.format),
      bytes: Number(a.bytes),
      width: Number(a.width),
      height: Number(a.height),
      secureUrl: String(a.secure_url),
      resourceType: String(a.resource_type),
    };
  }

  async destroy(publicId: string) {
    this.assertConfigured();
    const params = { public_id: publicId, timestamp: Math.floor(Date.now() / 1000), invalidate: 'true' };
    const body = new URLSearchParams({
      ...Object.fromEntries(Object.entries(params).map(([k, v]) => [k, String(v)])),
      api_key: this.apiKey,
      signature: cloudinarySignature(params, this.apiSecret),
    });
    const res = await fetch(`${cloudinaryApiBase()}/v1_1/${this.cloudName}/image/destroy`, { method: 'POST', body });
    const json = (await res.json().catch(() => ({}))) as { result?: string };
    // "not found" is fine: it's already gone.
    if (!res.ok || (json.result !== 'ok' && json.result !== 'not found')) {
      throw new Error(`Cloudinary delete failed (${res.status} ${json.result ?? ''})`);
    }
  }
}

let current: CloudinaryService = new HttpCloudinaryService();

export function getCloudinary(): CloudinaryService {
  return current;
}

/** Tests swap in a fake. */
export function setCloudinary(service: CloudinaryService) {
  current = service;
}
