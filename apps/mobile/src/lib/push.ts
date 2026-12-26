import * as Notifications from 'expo-notifications';
import { AppRegistry, AppState, Platform } from 'react-native';
import { api, boot, onNews, rest, syncNow, usePush } from './app.ts';
import { call, onMissed, ringingOver } from './calls.ts';

/** Even the phone's own notification says nothing about who or what. */
const TEXT = { message: 'New message', missed: 'Missed call', request: 'New contact request', unsure: 'You may have new messages' };
let latest = 0;
async function show(what: keyof typeof TEXT): Promise<void> {
  if (AppState.currentState === 'active') return; latest = Date.now(); await channel();
  await Notifications.scheduleNotificationAsync({ identifier: what === 'unsure' ? 'message' : what, content: { title: 'Sotto', body: TEXT[what] }, trigger: Platform.OS === 'android' ? { channelId: 'messages' } : null });
}
const channel = async () => { if (Platform.OS === 'android') await Notifications.setNotificationChannelAsync('messages', { name: 'Messages', importance: Notifications.AndroidImportance.HIGH, lockscreenVisibility: Notifications.AndroidNotificationVisibility.PRIVATE }); };
onNews((what) => { void show(what).catch(() => {}); });
onMissed(() => { void show('missed').catch(() => {}); });

const WAKE_MS = 15_000, pause = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
/** Google's signal woke the phone, perhaps with the app closed. Android allows about 20 seconds, or as long as a call rings. */
AppRegistry.registerHeadlessTask('wake', () => async () => {
  if (AppState.currentState === 'active') return void (await syncNow());
  const start = Date.now(); usePush(); await boot(); let ok = false;
  // Files may take longer than the time there is. The messages themselves come first, so waiting for the rest has a limit.
  while (!ok && Date.now() - start < WAKE_MS) { ok = await Promise.race([syncNow(), pause(WAKE_MS - (Date.now() - start)).then(() => true)]); if (!ok) await pause(1000); }
  if (!ok && latest < start) await show('unsure').catch(() => {});
  if (call.call) await ringingOver();
  rest();
});
Notifications.setNotificationHandler({ handleNotification: async () => ({ shouldPlaySound: false, shouldSetBadge: false, shouldShowBanner: false, shouldShowList: false }) });

/** Returns false when this build or phone has no push service; messages then arrive while the app is open. */
export async function enablePush(): Promise<boolean> {
  try {
    await channel();
    if (!(await Notifications.requestPermissionsAsync()).granted) return false;
    const t = await Notifications.getDevicePushTokenAsync(); await api.pushToken(String(t.data)); usePush(); return true;
  } catch { return false; }
}
export const clearNotifications = () => Notifications.dismissAllNotificationsAsync().catch(() => {});
