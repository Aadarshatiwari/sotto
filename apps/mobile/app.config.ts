import type { ExpoConfig } from 'expo/config';

const apiUrl = process.env.SOTTO_API_URL ?? 'http://10.0.2.2:58080';
const allowHttp = process.env.SOTTO_ALLOW_HTTP === '1';
if (process.env.SOTTO_RELEASE === '1' && (!apiUrl.startsWith('https://') || allowHttp)) throw new Error('Release builds need an https SOTTO_API_URL');

const FONT: [string, number][] = [['400Regular', 400], ['500Medium', 500], ['600SemiBold', 600], ['700Bold', 700]];
const font = (n: string) => `../../node_modules/@expo-google-fonts/figtree/${n}/Figtree_${n}.ttf`;

const config: ExpoConfig = {
  name: 'Sotto', slug: 'sotto', scheme: 'sotto', version: '0.6.3',
  orientation: 'portrait', userInterfaceStyle: 'automatic', icon: './assets/icon.png', backgroundColor: '#0C0A14',
  ios: { bundleIdentifier: 'app.sotto.messenger', supportsTablet: false },
  android: {
    package: 'app.sotto.messenger', permissions: ['android.permission.CAMERA', 'android.permission.RECORD_AUDIO', 'android.permission.MODIFY_AUDIO_SETTINGS', 'android.permission.BLUETOOTH_CONNECT', 'android.permission.VIBRATE', 'android.permission.ACCESS_NETWORK_STATE'], versionCode: 12, allowBackup: false,
    adaptiveIcon: { foregroundImage: './assets/icon-foreground.png', monochromeImage: './assets/icon-mono.png', backgroundImage: './assets/icon-background.png', backgroundColor: '#FF7068' },
    ...(process.env.GOOGLE_SERVICES_JSON ? { googleServicesFile: process.env.GOOGLE_SERVICES_JSON } : {}),
    blockedPermissions: ['android.permission.SYSTEM_ALERT_WINDOW', 'android.permission.READ_MEDIA_IMAGES', 'android.permission.READ_MEDIA_VIDEO', 'android.permission.READ_MEDIA_AUDIO', 'android.permission.READ_MEDIA_VISUAL_USER_SELECTED', 'android.permission.ACCESS_MEDIA_LOCATION', 'android.permission.READ_EXTERNAL_STORAGE',
      // Added by libraries, never used here.
      'com.anddoes.launcher.permission.UPDATE_COUNT', 'com.htc.launcher.permission.READ_SETTINGS', 'com.htc.launcher.permission.UPDATE_SHORTCUT', 'com.huawei.android.launcher.permission.CHANGE_BADGE', 'com.huawei.android.launcher.permission.READ_SETTINGS', 'com.huawei.android.launcher.permission.WRITE_SETTINGS', 'com.majeur.launcher.permission.UPDATE_BADGE', 'com.oppo.launcher.permission.READ_SETTINGS', 'com.oppo.launcher.permission.WRITE_SETTINGS', 'com.sec.android.provider.badge.permission.READ', 'com.sec.android.provider.badge.permission.WRITE', 'com.sonyericsson.home.permission.BROADCAST_BADGE', 'com.sonymobile.home.permission.PROVIDER_INSERT_BADGE', 'me.everything.badger.permission.BADGE_COUNT_READ', 'me.everything.badger.permission.BADGE_COUNT_WRITE', 'android.permission.READ_APP_BADGE', 'com.google.android.finsky.permission.BIND_GET_INSTALL_REFERRER_SERVICE'],
  },
  plugins: [
    ['expo-router', { root: './src/app' }],
    ['expo-build-properties', { android: {
      extraMavenRepos: ['https://build-artifacts.signal.org/libraries/maven/'], usesCleartextTraffic: allowHttp,
      packagingOptions: { exclude: ['**/libsignal_jni_testing.so', '**/libsignal_jni*.dylib', '**/signal_jni*.dll'] },
    } }],
    ['expo-sqlite', { useSQLCipher: true }],
    // Built into the app, so text never flashes in another typeface.
    ['expo-font', { android: { fonts: [{ fontFamily: 'Figtree', fontDefinitions: FONT.map(([name, weight]) => ({ path: font(name), weight })) }] }, ios: { fonts: FONT.map(([name]) => font(name)) } }],
    ['expo-splash-screen', { image: './assets/splash.png', imageWidth: 220, backgroundColor: '#0C0A14' }],
    ['expo-image-picker', { photosPermission: false, cameraPermission: 'Take a photo to send, or make a video call.' }],
    ['expo-camera', { cameraPermission: 'Scan a safety code.' }],
    ['expo-audio', { microphonePermission: 'Record voice notes and make calls.', enableBackgroundPlayback: false }],
    ['expo-local-authentication', { faceIDPermission: 'Unlock Sotto.' }],
    // Otherwise Android puts a pale bar behind the back, home and recents buttons.
    ['expo-navigation-bar', { enforceContrast: false }],
    'expo-video', 'expo-image', 'expo-sharing', 'expo-notifications',
    './plugins/withPrivateStorage.js', './plugins/withDesugaring.js',
  ],
  extra: { apiUrl },
};
export default config;
