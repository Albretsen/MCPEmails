const { copyFileSync, mkdirSync, readFileSync, writeFileSync } = require('node:fs');
const { dirname, join } = require('node:path');
const { crc32, deflateSync } = require('node:zlib');
const { AndroidConfig, withAndroidStyles, withDangerousMod } = require('expo/config-plugins');

// The app opens with the sky of its first page (src/ui/Opening.tsx), light or dark like the phone, so nothing flashes.
// Without this, prebuild leaves a white or black page on iPhone and a logo of Expo on Android 11 and older.
// On iPhone the same sky stays until that page is drawn (ShortcutsModule.swift).
function skies(root) {
  const source = readFileSync(join(root, 'src/ui/CloudSky.tsx'), 'utf8');
  const list = pattern => {
    const found = source.match(pattern)?.[1];
    if (!found) throw new Error('Check the sky in src/ui/CloudSky.tsx before changing the launch screen.');
    return found.split(',').map(value => value.trim().replaceAll("'", ''));
  };
  const at = list(/locations=\{\[([^\]]+)\]\}/).map(Number);
  const rows = colors => Array.from({ length: 512 }, (_, y) => {
    const place = y / 511;
    const next = Math.max(1, at.findIndex(value => value >= place));
    const share = (place - at[next - 1]) / (at[next] - at[next - 1]);
    const [from, to] = [colors[next - 1], colors[next]].map(hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)));
    return from.map((value, i) => Math.round(value + (to[i] - value) * share));
  });
  return { day: rows(list(/day: \[([^\]]+)\]/)), night: rows(list(/night: \[([^\]]+)\]/)) };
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

const mean = rows => '#' + [0, 1, 2].map(i => Math.round(rows.reduce((sum, color) => sum + color[i], 0) / rows.length)
  .toString(16).padStart(2, '0')).join('');

function write(file, content) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, content);
}

module.exports = config => {
  config = withDangerousMod(config, ['ios', mod => {
    const { projectRoot, platformProjectRoot, projectName } = mod.modRequest;
    const app = join(platformProjectRoot, projectName);
    const { day, night } = skies(projectRoot);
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
    const { projectRoot, platformProjectRoot } = mod.modRequest;
    const res = join(platformProjectRoot, 'app/src/main/res');
    for (const [name, rows] of Object.entries(skies(projectRoot))) {
      const mode = name === 'night' ? '-night' : '';
      write(join(res, `drawable${mode}-nodpi/launch_sky.png`), png(rows));
      // Android 12 and later draw one color, with the app icon on it.
      write(join(res, `values${mode}/launch.xml`),
        `<resources>\n  <color name="launch_sky">${mean(rows)}</color>\n  <bool name="launch_light">${!mode}</bool>\n</resources>\n`);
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
