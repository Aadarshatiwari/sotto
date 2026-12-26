import { requireOptionalNativeModule } from 'expo-modules-core';

/** Keeps the microphone (and camera) working while a call continues in the background. Android only; the notification names nobody. */
type CallService = { start(video: boolean): Promise<void>; stop(): Promise<void>; /** Shows or removes the notification for an incoming call. */ ring(on: boolean): Promise<void>;
  /** While this is on, leaving the app starts the JavaScript task "send", and Android lets the app work until that is done. */ unsent(on: boolean): void };
export default requireOptionalNativeModule<CallService>('CallService');
