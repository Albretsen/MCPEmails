const { copyFileSync, mkdirSync, writeFileSync } = require('node:fs');
const { dirname, join } = require('node:path');
const { crc32, deflateSync } = require('node:zlib');
const { AndroidConfig, withAndroidStyles, withDangerousMod } = require('expo/config-plugins');

// The OS draws this static sky before JS can measure the screen. Use the
// header's stops at a typical phone height, then solid porcelain. The
// first live frame adds the high cloud and adjusts for the actual safe area.
// Android 12+ uses the solid canvas behind its mandatory app icon.
function skies() {
  const at = [0, .38 * .27, .74 * .27, .27, 1];
  const rows = colors => Array.from({ length: 512 }, (_, y) => {
    const place = y / 511;
    const next = Math.max(1, at.findIndex(value => value >= place));
    const share = (place - at[next - 1]) / (at[next] - at[next - 1]);
    const [from, to] = [colors[next - 1], colors[next]].map(hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)));
    return from.map((value, i) => Math.round(value + (to[i] - value) * share));
  });
  return {
    day: rows(['#a8d3fb', '#beddfa', '#e7f1fc', '#f7f9fc', '#f7f9fc']),
    night: rows(['#233952', '#1d3047', '#122035', '#0e192b', '#0e192b']),
  };
}

// Eight points wide, and stretched over the whole screen.
function png(rows) {
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const [size, check] = [data.length, crc32(body)].map(value => { const bytes = Buffer.alloc(4); bytes.writeUInt32BE(value); return bytes; });
    return Buffer.concat([size, body, check]);
  };
  const head = Buffer.from([0, 0, 0, 8, 0, 0, rows.length >> 8, rows.length & 255, 8, 2, 0, 0, 0]);
  const pixels = Buffer.concat(rows.map(color => Buffer.from([0, ...Array(8).fill(color).flat()])));
  return Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), chunk('IHDR', head), chunk('IDAT', deflateSync(pixels)), chunk('IEND', Buffer.alloc(0))]);
}

function write(file, content) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, content);
}

module.exports = config => {
  config = withDangerousMod(config, ['ios', mod => {
    const { platformProjectRoot, projectName } = mod.modRequest;
    const app = join(platformProjectRoot, projectName);
    const { day, night } = skies();
    const set = join(app, 'Images.xcassets/LaunchSky.imageset');
    write(join(set, 'day.png'), png(day));
    write(join(set, 'night.png'), png(night));
    write(join(set, 'Contents.json'), JSON.stringify({
      images: [
        { idiom: 'universal', filename: 'day.png' },
        { idiom: 'universal', filename: 'night.png', appearances: [{ appearance: 'luminosity', value: 'dark' }] },
      ],
      info: { version: 1, author: 'expo' },
    }, null, 2));
    copyFileSync(join(__dirname, 'SplashScreen.storyboard'), join(app, 'SplashScreen.storyboard'));
    return mod;
  }]);
  config = withDangerousMod(config, ['android', mod => {
    const { platformProjectRoot } = mod.modRequest;
    const res = join(platformProjectRoot, 'app/src/main/res');
    for (const [name, rows] of Object.entries(skies())) {
      const mode = name === 'night' ? '-night' : '';
      write(join(res, `drawable${mode}-nodpi/launch_sky.png`), png(rows));
      const canvas = '#' + rows.at(-1).map(c => c.toString(16).padStart(2, '0')).join('');
      // Android 12 and later draw one color, with the app icon on it.
      write(join(res, `values${mode}/launch.xml`),
        `<resources>\n  <color name="launch_sky">${canvas}</color>\n  <bool name="launch_light">${!mode}</bool>\n</resources>\n`);
    }
    return mod;
  }]);
  return withAndroidStyles(config, mod => {
    const [app, start] = ['AppTheme', 'Theme.App.SplashScreen'].map(name => {
      const parent = mod.modResults.resources.style?.find(style => style.$.name === name)?.$;
      if (!parent) throw new Error('Check the themes in styles.xml before changing the launch screen.');
      return parent;
    });
    const set = (parent, name, value, targetApi) => {
      mod.modResults = AndroidConfig.Styles.assignStylesValue(mod.modResults, { add: true, parent, name, value, targetApi });
    };
    // MainActivity goes from the second one to the first before anything is drawn.
    for (const theme of [app, start]) set(theme, 'android:windowBackground', '@drawable/launch_sky');
    set(app, 'android:windowLightStatusBar', '@bool/launch_light');
    set(start, 'android:windowSplashScreenBackground', '@color/launch_sky', '31');
    return mod;
  });
};
