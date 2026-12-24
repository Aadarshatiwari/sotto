import * as Crypto from 'expo-crypto';
import * as DocumentPicker from 'expo-document-picker';
import { File, Paths } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import core from '../../modules/secure-core';
import type { Att } from '../core/db.ts';
import { mediaFile, openDir } from './app.ts';

export const MAX_FILE = 100 * 1024 * 1024;
export class MediaError extends Error {}
type Ready = Parameters<import('../core/engine.ts').Engine['sendFile']>[1];
const tmp = (ext: string) => { if (!openDir.exists) openDir.create({ intermediates: true }); return new File(openDir, `${Crypto.randomUUID()}.${ext}`); };
const drop = (uri: string) => { try { const f = new File(uri); if (f.exists) f.delete(); } catch {} };

/** Encrypts into permanent storage, then deletes the plain temporary file whatever happened. */
async function seal(uri: string, rest: Pick<Ready, 'kind' | 'mime'> & Partial<Ready>): Promise<Ready> {
  try {
    const size = new File(uri).size ?? 0;
    if (size > MAX_FILE) throw new MediaError('Files can be up to 100 MB.');
    if (Paths.availableDiskSpace < size + 50 * 1024 * 1024) throw new MediaError('Not enough free storage on this phone.');
    const file = `${Crypto.randomUUID()}.enc`; const e = await core.encryptFile(uri, mediaFile(file).uri);
    return { name: null, width: null, height: null, duration_ms: null, thumb: null, wave: null, ...rest, file, key: e.key, sha256: e.sha256, cipher_size: e.cipherSize, size: e.size };
  } finally { drop(uri); }
}
/** Drawing the picture again leaves EXIF, GPS and other metadata behind. */
export async function preparePhoto(uri: string, w: number, h: number): Promise<Ready> {
  const draw = async (max: number, compress: number, base64 = false) => {
    const c = ImageManipulator.manipulate(uri); const k = Math.min(1, max / Math.max(w, h, 1)); if (k < 1) c.resize({ width: Math.max(1, Math.round(w * k)) });
    const img = await c.renderAsync(); try { return await img.saveAsync({ format: SaveFormat.JPEG, compress, base64 }); } finally { img.release(); c.release(); }
  };
  try {
    const small = await draw(160, 0.4, true); drop(small.uri); const full = await draw(2048, 0.82);
    return await seal(full.uri, { kind: 'photo', mime: 'image/jpeg', width: full.width, height: full.height, thumb: small.base64 ?? null });
  } finally { drop(uri); }
}
export async function prepareVideo(uri: string): Promise<Ready> {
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
async function fromPicker(r: ImagePicker.ImagePickerResult): Promise<Ready | null> { const a = r.canceled ? null : r.assets[0]; if (!a) return null; return a.type === 'video' ? prepareVideo(a.uri) : preparePhoto(a.uri, a.width, a.height); }
export async function pickDocument(): Promise<Ready | null> {
  const r = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true }); const a = r.canceled ? null : r.assets[0]; if (!a) return null;
  return seal(a.uri, { kind: 'document', mime: /^[\w.+-]+\/[\w.+-]+$/.test(a.mimeType ?? '') ? a.mimeType! : 'application/octet-stream', name: a.name.slice(0, 200) });
}
const EXT: Record<string, string> = { 'image/jpeg': 'jpg', 'video/mp4': 'mp4', 'audio/mp4': 'm4a', 'application/pdf': 'pdf' };
/** Makes a temporary decrypted copy. Call close() as soon as it is no longer needed. */
export async function openCopy(a: Att): Promise<{ uri: string; close(): void }> {
  const fromName = /\.([A-Za-z0-9]{1,8})$/.exec(a.name ?? '')?.[1]; const f = tmp(EXT[a.mime] ?? fromName ?? 'bin');
  await core.decryptFile(mediaFile(a.file!).uri, a.key, f.uri); return { uri: f.uri, close: () => drop(f.uri) };
}
export const photoData = async (a: Att) => `data:image/jpeg;base64,${await core.decryptToBase64(mediaFile(a.file!).uri, a.key)}`;
