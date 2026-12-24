import { APP, Device, signUp } from './device.ts';
const [serial, name, apk] = process.argv.slice(2) as [string, string, string];
const d = new Device(serial, name); d.sh('settings put global window_animation_scale 0; settings put global transition_animation_scale 0; settings put global animator_duration_scale 0'); d.net(true);
if (apk) d.adb('install', '-r', '-g', apk);
await signUp(d, name); console.log(`${name} signed up`, d.sh(`dumpsys package ${APP} | grep -m1 versionName`).trim());
