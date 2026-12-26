import type { KeyUpload, PreKeyBundle } from '@sotto/protocol';
import { requireNativeModule } from 'expo-modules-core';

export type Outgoing = { type: 2 | 3; ciphertext: string; toDevice: string };
export type Decrypted = { status: 'ok'; text: string } | { status: 'duplicate' } | { status: 'failed' };
export type EncryptedFile = { key: string; sha256: string; cipherSize: number; size: number };

/** Private keys stay on the native side: nothing here returns one. Errors carry only a short code. */
export interface SecureCore {
  hasIdentity(): Promise<boolean>;
  createIdentity(): Promise<{ registrationId: number; identityKey: string }>;
  generateKeys(n: number): Promise<KeyUpload>;
  keysAgeMs(): Promise<number>;
  getSecret(k: string): Promise<string | null>;
  setSecret(k: string, v: string | null): Promise<void>;
  messageDbKey(): Promise<string>;
  startSession(b: PreKeyBundle): Promise<void>;
  hasSession(peer: string): Promise<boolean>;
  encrypt(peer: string, msgId: string, text: string): Promise<Outgoing>;
  sent(peer: string, msgId: string): Promise<void>;
  forgetDevice(peer: string): Promise<void>;
  decrypt(envId: string, peer: string, device: string, type: number, ciphertext: string): Promise<Decrypted>;
  received(envId: string): Promise<void>;
  peer(peer: string): Promise<{ known: boolean; verified: boolean; changed: boolean }>;
  acceptIdentity(peer: string, shownDigits: string): Promise<void>;
  setVerified(peer: string, v: boolean, shownDigits: string): Promise<void>;
  safetyNumber(peer: string): Promise<{ digits: string; qr: string }>;
  matchesQr(peer: string, qr: string): Promise<boolean>;
  encryptFile(src: string, dst: string): Promise<EncryptedFile>;
  verifyFile(src: string, sha256: string): Promise<boolean>;
  decryptFile(src: string, key: string, dst: string): Promise<void>;
  decryptToBase64(src: string, key: string): Promise<string>;
  uploadPart(src: string, offset: number, length: number, url: string): Promise<string>;
  download(url: string, dst: string, expected: number): Promise<void>;
  compressVideo(src: string, dst: string): Promise<{ width: number; height: number; durationMs: number; thumb: string | null }>;
  /** Closes every open connection, so that the next request makes a new one. */
  renewConnections(files: boolean): Promise<void>;
  hideInRecents(on: boolean): Promise<void>;
  wipe(): Promise<void>;
}
export default requireNativeModule<SecureCore>('SecureCore');
