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
    // A raw Modal turns the whole app upright on a phone held sideways.
    if (!file.endsWith('ui/Modal.tsx')) assert.doesNotMatch(source, /import \{[^}]*\bModal\b[^}]*\} from 'react-native'/, file);
  }
});

test('a text field the app empties is cleared with the direct command', () => {
  // setNativeProps({ text: '' }) does nothing on a field that started empty, so an
  // address stayed typed in the recipient field after it became a chip.
  const code = readFileSync('src/ui/Field.tsx', 'utf8').replace(/\/\/.*$/gm, '');
  assert.match(code, /input\.current\?\.clear\(\)/);
  assert.doesNotMatch(code, /setNativeProps/);
});

test('Android icons keep their size when the phone uses large text', () => {
  // The icon is a letter in a fixed box. Symbol.tsx turns text scaling off on it, and
  // relies on the package drawing exactly one Text inside one View. Check after an update.
  const source = readFileSync('../../node_modules/expo-symbols/src/SymbolView.tsx', 'utf8');
  assert.match(source, /return \(\s*<View[^>]*>\s*<Text\b[^>]*>\s*\{androidSymbolToString\(name\)\}\s*<\/Text>\s*<\/View>\s*\);/);
  assert.doesNotMatch(source, /allowFontScaling/);
  assert.match(readFileSync('src/ui/Symbol.tsx', 'utf8'), /allowFontScaling: false/);
});
