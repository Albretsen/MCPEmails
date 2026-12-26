import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { androidFeel } from '../src/ui/androidFeel.ts';

test('every meaning can be felt on every Android version the app runs on', () => {
  // The package throws for a type the phone doesn't know, and then nothing is felt.
  const kotlin = readFileSync('../../node_modules/expo-haptics/android/src/main/java/expo/modules/haptics/arguments/HapticsTypes.kt', 'utf8');
  const names = new Map([...kotlin.matchAll(/^ {2}([A-Z_]+)\("([a-z-]+)"\)[,;]/gm)].map(([, name, value]) => [name, value]));
  const versions: Record<string, number> = { BASE: 1, O_MR1: 27, R: 30, UPSIDE_DOWN_CAKE: 34 };
  const since = new Map<string, number>();
  for (const [, list, version] of kotlin.slice(kotlin.indexOf('val addedInSdk')).matchAll(/^ {6}([A-Z_, ]+) ->\s+Build\.VERSION_CODES\.(\w+)/gm)) {
    assert.ok(versions[version], version);
    for (const name of list.split(', ')) since.set(names.get(name)!, versions[version]);
  }
  assert.equal(since.get('segment-tick'), 34);
  for (let version = 24; version <= 37; version++) {
    for (const [meaning, feel] of Object.entries(androidFeel(version))) assert.ok(since.get(feel)! <= version, `${meaning} on ${version}: ${feel}`);
  }
  // A choice, a button and a question about something final never feel the same.
  for (const version of [24, 30, 34]) {
    const { select, press, warning } = androidFeel(version);
    assert.equal(new Set([select, press, warning]).size, 3);
  }
});
