import { requireOptionalNativeModule } from 'expo';

/** What only the phone knows or can show (modules/air-preview). Missing in a build from before it: what needs it isn't offered. */
export const phone = requireOptionalNativeModule<{
  /** False in the simulator, where the camera screen would crash. */
  camera: boolean;
  /** The phone's own list of people. Gives the one address that was chosen, or null, and needs no access to contacts. */
  pickEmailAsync(): Promise<string | null>;
}>('Phone');
