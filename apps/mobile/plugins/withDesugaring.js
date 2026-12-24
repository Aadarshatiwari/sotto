// libsignal needs Java library desugaring in the app module as well.
const { withAppBuildGradle } = require('expo/config-plugins');
module.exports = (config) => withAppBuildGradle(config, (c) => {
  if (!c.modResults.contents.includes('coreLibraryDesugaring')) c.modResults.contents += `
android { compileOptions { coreLibraryDesugaringEnabled true } }
dependencies { coreLibraryDesugaring 'com.android.tools:desugar_jdk_libs:2.1.5' }
`;
  return c;
});
