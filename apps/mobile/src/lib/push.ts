import * as Notifications from 'expo-notifications';
import * as TaskManager from 'expo-task-manager';
import { AppState, Platform } from 'react-native';
import { api, boot, syncNow } from './app.ts';
import { call } from './calls.ts';

const TASK = 'wake';
/** Even the phone's own notification says nothing about who or what. */
const show = () => Notifications.scheduleNotificationAsync({ identifier: 'new', content: { title: 'Sotto', body: 'New message' }, trigger: Platform.OS === 'android' ? { channelId: 'messages' } : null });
TaskManager.defineTask(TASK, async () => { await boot(); await syncNow(); if (AppState.currentState !== 'active' && call.call?.phase !== 'ringing') await show(); });
Notifications.setNotificationHandler({ handleNotification: async () => ({ shouldPlaySound: false, shouldSetBadge: false, shouldShowBanner: false, shouldShowList: false }) });

/** Returns false when this build or phone has no push service; messages then arrive while the app is open. */
export async function enablePush(): Promise<boolean> {
  try {
    if (Platform.OS === 'android') await Notifications.setNotificationChannelAsync('messages', { name: 'Messages', importance: Notifications.AndroidImportance.HIGH, lockscreenVisibility: Notifications.AndroidNotificationVisibility.PRIVATE });
    if (!(await Notifications.requestPermissionsAsync()).granted) return false;
    const t = await Notifications.getDevicePushTokenAsync(); await Notifications.registerTaskAsync(TASK); await api.pushToken(String(t.data)); return true;
  } catch { return false; }
}
export const clearNotifications = () => Notifications.dismissAllNotificationsAsync().catch(() => {});
