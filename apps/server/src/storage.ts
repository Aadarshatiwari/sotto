import {
  AbortMultipartUploadCommand, CompleteMultipartUploadCommand, CreateBucketCommand, CreateMultipartUploadCommand,
  DeleteObjectCommand, GetObjectCommand, HeadBucketCommand, HeadObjectCommand, ListObjectVersionsCommand, S3Client, UploadPartCommand,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import type { Config } from './config.ts';

const URL_TTL = 600;
/** The app is a large file: a phone on a slow line must be able to go on after a break, or it keeps a cut-off file that Android calls invalid. */
const APP_URL_TTL = 24 * 3600;

export class Storage {
  private inner: S3Client;
  private signer: S3Client;
  private bucket: string;
  private versions: boolean;
  constructor(c: Config) {
    const base = {
      region: c.S3_REGION, forcePathStyle: true,
      credentials: { accessKeyId: c.S3_ACCESS_KEY, secretAccessKey: c.S3_SECRET_KEY },
      requestChecksumCalculation: 'WHEN_REQUIRED', responseChecksumValidation: 'WHEN_REQUIRED',
    } as const;
    this.inner = new S3Client({ ...base, endpoint: c.S3_ENDPOINT });
    this.signer = new S3Client({ ...base, endpoint: c.S3_PUBLIC_ENDPOINT });
    this.bucket = c.S3_BUCKET; this.versions = c.S3_VERSIONED === '1';
  }
  async init(): Promise<void> {
    for (let i = 0; ; i++) {
      try {
        await this.inner.send(new HeadBucketCommand({ Bucket: this.bucket }));
        return;
      } catch (e) {
        const status = (e as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode;
        if (status === 404) await this.inner.send(new CreateBucketCommand({ Bucket: this.bucket })).catch(() => {});
        if (i >= 30) throw new Error('Object storage is not reachable');
        await new Promise((r) => setTimeout(r, 1000));
      }
    }
  }
  async begin(key: string): Promise<string> {
    const r = await this.inner.send(new CreateMultipartUploadCommand({ Bucket: this.bucket, Key: key, ContentType: 'application/octet-stream' }));
    if (!r.UploadId) throw new Error('storage returned no upload id');
    return r.UploadId;
  }
  partUrl(key: string, uploadId: string, n: number): Promise<string> {
    return getSignedUrl(this.signer, new UploadPartCommand({ Bucket: this.bucket, Key: key, UploadId: uploadId, PartNumber: n }), { expiresIn: URL_TTL });
  }
  /** Completes the upload and returns the stored size. */
  async complete(key: string, uploadId: string, parts: { n: number; etag: string }[]): Promise<number> {
    await this.inner.send(new CompleteMultipartUploadCommand({
      Bucket: this.bucket, Key: key, UploadId: uploadId,
      MultipartUpload: { Parts: [...parts].sort((a, b) => a.n - b.n).map((p) => ({ PartNumber: p.n, ETag: p.etag })) },
    }));
    return this.size(key);
  }
  async size(key: string): Promise<number> {
    const r = await this.inner.send(new HeadObjectCommand({ Bucket: this.bucket, Key: key }));
    return r.ContentLength ?? -1;
  }
  getUrl(key: string): Promise<string> {
    return getSignedUrl(this.signer, new GetObjectCommand({ Bucket: this.bucket, Key: key }), { expiresIn: URL_TTL });
  }
  appUrl(key: string): Promise<string> {
    return getSignedUrl(this.signer, new GetObjectCommand({ Bucket: this.bucket, Key: key, ResponseContentType: 'application/vnd.android.package-archive', ResponseContentDisposition: 'attachment; filename="sotto.apk"' }), { expiresIn: APP_URL_TTL });
  }
  async remove(key: string, uploadId: string | null): Promise<void> {
    if (uploadId) {
      await this.inner.send(new AbortMultipartUploadCommand({ Bucket: this.bucket, Key: key, UploadId: uploadId })).catch((e) => {
        const err = e as { name?: string; $metadata?: { httpStatusCode?: number } };
        if (err.name !== 'NoSuchUpload' && err.$metadata?.httpStatusCode !== 404) throw e;
      });
    }
    // Storage that keeps versions, as Backblaze B2 always does, only hides a file on a plain delete. Every version must go.
    if (this.versions) {
      const r = await this.inner.send(new ListObjectVersionsCommand({ Bucket: this.bucket, Prefix: key }));
      for (const v of [...(r.Versions ?? []), ...(r.DeleteMarkers ?? [])]) if (v.Key === key && v.VersionId) await this.inner.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key, VersionId: v.VersionId }));
      return;
    }
    await this.inner.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }));
  }
}
