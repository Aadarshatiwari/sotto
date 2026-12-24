// Keeps app data out of cloud backup and device-to-device transfer. allowBackup=false alone does not stop transfer on Android 12+.
const { withAndroidManifest, withDangerousMod, AndroidConfig } = require('expo/config-plugins');
const fs = require('node:fs');
const path = require('node:path');
const domains = ['root', 'file', 'database', 'sharedpref', 'external', 'device_root', 'device_file', 'device_database', 'device_sharedpref'];
const ex = domains.map((d) => `    <exclude domain="${d}" path="." />`).join('\n');
const rules = `<?xml version="1.0" encoding="utf-8"?>\n<data-extraction-rules>\n  <cloud-backup>\n${ex}\n  </cloud-backup>\n  <device-transfer>\n${ex}\n  </device-transfer>\n</data-extraction-rules>\n`;
module.exports = (config) => {
  config = withDangerousMod(config, ['android', async (c) => {
    const dir = path.join(c.modRequest.platformProjectRoot, 'app/src/main/res/xml');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'sotto_no_backup.xml'), rules);
    return c;
  }]);
  return withAndroidManifest(config, (c) => {
    const app = AndroidConfig.Manifest.getMainApplicationOrThrow(c.modResults);
    app.$['android:allowBackup'] = 'false';
    app.$['android:fullBackupContent'] = 'false';
    app.$['android:dataExtractionRules'] = '@xml/sotto_no_backup';
    return c;
  });
};
