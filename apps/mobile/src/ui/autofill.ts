import { requireOptionalNativeModule } from 'expo';

const native = requireOptionalNativeModule<{ cancel(): void }>('Autofill');

/**
 * Android remembers what a field held after it was emptied, and still asks to
 * save it. This makes it forget. An iPhone looks at the field itself and has no
 * such module, and neither do older Android builds.
 */
export const forgetTyped = () => { native?.cancel(); };
