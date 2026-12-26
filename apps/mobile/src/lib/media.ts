import { Asset } from 'expo-asset';
import * as Crypto from 'expo-crypto';
import * as DocumentPicker from 'expo-document-picker';
import { File, Paths } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import * as MediaLibrary from 'expo-media-library';
import core from '../../modules/secure-core';
import type { Att } from '../core/db.ts';
import { cleanGif } from '../core/gif.ts';
import { mediaFile, openDir, preparingFile } from './app.ts';
import { keepPhoto, peekPhoto } from './photos.ts';

export const MAX_FILE = 100 * 1024 * 1024;
export class MediaError extends Error {}
type Ready = Parameters<import('../core/engine.ts').Engine['sendFile']>[1];
const tmp = (ext: string) => { if (!openDir.exists) openDir.create({ intermediates: true }); return new File(openDir, `${Crypto.randomUUID()}.${ext}`); };
const drop = (uri: string) => { try { const f = new File(uri); if (f.exists) f.delete(); } catch {} };

/** Encrypts into permanent storage, then deletes the plain temporary file whatever happened. */
const seal = (uri: string, rest: Pick<Ready, 'kind' | 'mime'> & Partial<Ready>): Promise<Ready> => preparingFile(() => sealNow(uri, rest));
async function sealNow(uri: string, rest: Pick<Ready, 'kind' | 'mime'> & Partial<Ready>): Promise<Ready> {
  try {
    const size = new File(uri).size ?? 0;
    if (size > MAX_FILE) throw new MediaError('Files can be up to 100 MB.');
    if (Paths.availableDiskSpace < size + 50 * 1024 * 1024) throw new MediaError('Not enough free storage on this phone.');
    const file = `${Crypto.randomUUID()}.enc`; const e = await core.encryptFile(uri, mediaFile(file).uri);
    return { name: null, width: null, height: null, duration_ms: null, thumb: null, wave: null, ...rest, file, key: e.key, sha256: e.sha256, cipher_size: e.cipherSize, size: e.size };
  } finally { drop(uri); }
}
/** Drawing the picture again leaves EXIF, GPS and other metadata behind. */
export const preparePhoto = (uri: string, w: number, h: number): Promise<Ready> => preparingFile(() => preparePhotoNow(uri, w, h));
async function preparePhotoNow(uri: string, w: number, h: number): Promise<Ready> {
  const draw = async (max: number, compress: number, base64 = false) => {
    const c = ImageManipulator.manipulate(uri); const k = Math.min(1, max / Math.max(w, h, 1)); if (k < 1) c.resize({ width: Math.max(1, Math.round(w * k)) });
    const img = await c.renderAsync(); try { return await img.saveAsync({ format: SaveFormat.JPEG, compress, base64 }); } finally { img.release(); c.release(); }
  };
  try {
    const small = await draw(160, 0.4, true); drop(small.uri); const full = await draw(2048, 0.82);
    return await seal(full.uri, { kind: 'photo', mime: 'image/jpeg', width: full.width, height: full.height, thumb: small.base64 ?? null });
  } finally { drop(uri); }
}
const MAX_GIF = 8 * 1024 * 1024;
/** Drawing a GIF again would stop it moving, so it is copied without its hidden text instead. */
export const prepareGif = (uri: string): Promise<Ready> => preparingFile(() => prepareGifNow(uri));
async function prepareGifNow(uri: string): Promise<Ready> {
  const out = tmp('gif');
  try {
    const f = new File(uri); if ((f.size ?? 0) > MAX_GIF) throw new MediaError('GIFs can be up to 8 MB.');
    let g; try { g = cleanGif(await f.bytes()); } catch { throw new MediaError('This GIF is damaged.'); }
    let thumb: string | null = null;
    try { const c = ImageManipulator.manipulate(uri); c.resize({ width: 120 }); const img = await c.renderAsync(); const j = await img.saveAsync({ format: SaveFormat.JPEG, compress: 0.4, base64: true }); img.release(); c.release(); drop(j.uri); thumb = j.base64 ?? null; } catch {}
    out.create(); await out.write(g.data);
    return await seal(out.uri, { kind: 'photo', mime: 'image/gif', width: g.width, height: g.height, thumb });
  } finally { drop(uri); drop(out.uri); }
}
export async function builtInGif(src: number): Promise<Ready> {
  // In a release build expo-asset calls bundled images "downloaded" while they are still inside the APK. Clearing that makes it copy the file out.
  const a = Asset.fromModule(src); if (!a.localUri?.startsWith('file:')) a.downloaded = false; await a.downloadAsync(); const f = tmp('gif'); await new File(a.localUri!).copy(f); return prepareGif(f.uri);
}
export const prepareVideo = (uri: string): Promise<Ready> => preparingFile(() => prepareVideoNow(uri));
async function prepareVideoNow(uri: string): Promise<Ready> {
  const out = tmp('mp4');
  try { const v = await core.compressVideo(uri, out.uri); return await seal(out.uri, { kind: 'video', mime: 'video/mp4', width: v.width || null, height: v.height || null, duration_ms: v.durationMs, thumb: v.thumb }); } finally { drop(uri); drop(out.uri); }
}
export const prepareVoice = (uri: string, ms: number, wave: string) => seal(uri, { kind: 'voice', mime: 'audio/mp4', duration_ms: ms, wave: wave || null });
/** Turns loudness samples in decibels into at most 40 bars from 0 to 9. */
export function bars(db: number[]): string {
  const n = Math.min(40, db.length); let out = '';
  for (let i = 0; i < n; i++) { const part = db.slice(Math.floor((i * db.length) / n), Math.floor(((i + 1) * db.length) / n)); out += Math.round(Math.min(1, Math.max(0, (Math.max(...part) + 50) / 45)) * 9); }
  return out;
}

export async function pickPhotoOrVideo(): Promise<Ready | null> { return fromPicker(await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images', 'videos'], exif: false, quality: 1 })); }
export async function takePhoto(): Promise<Ready | null> {
  if (!(await ImagePicker.requestCameraPermissionsAsync()).granted) throw new MediaError('Allow camera access in system settings to take a photo.');
  return fromPicker(await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], exif: false, quality: 1 }));
}
async function fromPicker(r: ImagePicker.ImagePickerResult): Promise<Ready | null> { const a = r.canceled ? null : r.assets[0]; if (!a) return null; return a.type === 'video' ? prepareVideo(a.uri) : a.mimeType === 'image/gif' || /\.gif$/i.test(a.uri) ? prepareGif(a.uri) : preparePhoto(a.uri, a.width, a.height); }
export async function pickDocument(): Promise<Ready | null> {
  const r = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true }); const a = r.canceled ? null : r.assets[0]; if (!a) return null;
  return seal(a.uri, { kind: 'document', mime: /^[\w.+-]+\/[\w.+-]+$/.test(a.mimeType ?? '') ? a.mimeType! : 'application/octet-stream', name: a.name.slice(0, 200) });
}
const EXT: Record<string, string> = { 'image/jpeg': 'jpg', 'image/gif': 'gif', 'video/mp4': 'mp4', 'audio/mp4': 'm4a', 'application/pdf': 'pdf' };
/** Makes a temporary decrypted copy. Call close() as soon as it is no longer needed. */
export async function openCopy(a: Att): Promise<{ uri: string; close(): void }> {
  const fromName = /\.([A-Za-z0-9]{1,8})$/.exec(a.name ?? '')?.[1]; const f = tmp(EXT[a.mime] ?? fromName ?? 'bin');
  await core.decryptFile(mediaFile(a.file!).uri, a.key, f.uri); return { uri: f.uri, close: () => drop(f.uri) };
}
export const photoData = async (a: Pick<Att, 'file' | 'key' | 'mime'>) => peekPhoto(a.file) ?? keepPhoto(a.file!, `data:image/${a.mime === 'image/gif' ? 'gif' : 'jpeg'};base64,${await core.decryptToBase64(mediaFile(a.file!).uri, a.key)}`);
/** Puts a readable copy in the phone's gallery. Only ever called because the person asked. */
export async function saveToGallery(a: Att): Promise<void> {
  if (!(await MediaLibrary.requestPermissionsAsync(true)).granted) throw new MediaError('Allow access to your gallery in system settings to save files.');
  const c = await openCopy(a); try { await MediaLibrary.Asset.create(c.uri); } finally { c.close(); }
}
/** Encrypts the file again with a new key, so neither the server nor the two contacts can match the copies. */
export async function copyToForward(a: Att): Promise<Ready> {
  const c = await openCopy(a); return seal(c.uri, { kind: a.kind, mime: a.mime, name: a.name, width: a.width, height: a.height, duration_ms: a.duration_ms, thumb: a.thumb, wave: a.wave });
}
export async function pickBackground(): Promise<{ file: string; key: string } | null> {
  const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], exif: false, quality: 1 }); const a = r.canceled ? null : r.assets[0]; if (!a) return null;
  const p = await preparePhoto(a.uri, a.width, a.height); return { file: p.file!, key: p.key };
}
