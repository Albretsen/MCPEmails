import assert from 'node:assert/strict';
import { globSync, readFileSync } from 'node:fs';
import test from 'node:test';

const files = [...globSync('src/**/*.tsx'), 'App.tsx'];

test('text fields, icons and modals go through the shared components', () => {
  assert.ok(files.length > 40);
  for (const file of files) {
    const source = readFileSync(file, 'utf8');
    // A raw controlled TextInput drops letters typed right after focus.
    if (!file.endsWith('ui/Field.tsx')) assert.doesNotMatch(source, /<TextInput\b/, file);
    // A raw SymbolView reads its system name aloud before the real label.
    if (!file.endsWith('ui/Symbol.tsx')) assert.doesNotMatch(source, /from 'expo-symbols'/, file);
    // feedback() and success() are in attention/theme.ts.
    assert.doesNotMatch(source, /from 'expo-haptics'/, file);
    // A raw Modal turns the whole app upright on a phone held sideways.
    if (!file.endsWith('ui/Modal.tsx')) assert.doesNotMatch(source, /import \{[^}]*\bModal\b[^}]*\} from 'react-native'/, file);
  }
});

test('a text field the app empties is cleared with the direct command', () => {
  // setNativeProps({ text: '' }) does nothing on a field that started empty, so an
  // address stayed typed in the recipient field after it became a chip.
  const code = readFileSync('src/ui/Field.tsx', 'utf8').replace(/\/\/.*$/gm, '');
  assert.match(code, /input\.current\.clear\(\)/);
  assert.doesNotMatch(code, /setNativeProps/);
});

test('Android icons stay in their box when the phone uses large text', () => {
  // The icon is a letter in a box. Both get the same size from Symbol.tsx (tests/scale.test.ts says which), so
  // it turns the phone's own text scaling off on the letter. That would only make the letter larger, and cut it off.
  // It relies on the package drawing exactly one Text inside one View. Check after an update.
  const source = readFileSync('../../node_modules/expo-symbols/src/SymbolView.tsx', 'utf8');
  assert.match(source, /return \(\s*<View[^>]*>\s*<Text\b[^>]*>\s*\{androidSymbolToString\(name\)\}\s*<\/Text>\s*<\/View>\s*\);/);
  assert.doesNotMatch(source, /allowFontScaling/);
  assert.match(readFileSync('src/ui/Symbol.tsx', 'utf8'), /allowFontScaling: false/);
});

test('the colors of buttons are written once, and white text can be read on each', () => {
  const air = readFileSync('src/ui/Air.tsx', 'utf8');
  const colors = [...new Set(air.match(/export const fill = .*/)![0].match(/#\w{6}/g)!)];
  assert.equal(colors.length, 3);
  const luminance = (color: string) => [1, 3, 5].map(at => parseInt(color.slice(at, at + 2), 16) / 255)
    .map(part => part <= .04045 ? part / 12.92 : ((part + .055) / 1.055) ** 2.4)
    .reduce((sum, part, i) => sum + part * [.2126, .7152, .0722][i], 0);
  for (const color of colors) {
    assert.ok(1.05 / (luminance(color) + .05) >= 4.5, color);
    for (const file of files) if (!file.endsWith('ui/Air.tsx')) assert.ok(!readFileSync(file, 'utf8').includes(color), file);
  }
});
