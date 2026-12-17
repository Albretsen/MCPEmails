import { assistants, initialSetup, type SetupState } from './model.ts';

export type Progress = { setup: SetupState; completed: boolean };
export type Guide = {
  progress: Progress;
  firstVisit: boolean;
  save: (progress: Progress) => Promise<boolean>;
};

type Storage = {
  digest: (scope: string) => Promise<string>;
  get: (key: string) => Promise<string | null>;
  set: (key: string, value: string) => Promise<void>;
};

export function blankProgress(): Progress {
  return { setup: initialSetup(true), completed: false };
}

function encode({ setup: { step, assistant }, completed }: Progress) {
  // Allowlist navigation data. No sample approval flag, profile or auth fields.
  return JSON.stringify(completed ? { completed } : { step, assistant });
}

function decode(value: string): Progress {
  const fresh = blankProgress();
  try {
    const data = JSON.parse(value);
    if (data?.completed === true) return { ...fresh, completed: true };
    const { step, assistant } = data;
    if (!['assistant', 'approvals', 'mailbox'].includes(step)) return fresh;
    if (assistant !== null && !assistants.includes(assistant)) return fresh;
    // Older setup paths sometimes held fictional prompt and mailbox choices.
    if ('path' in data) return fresh;
    return { setup: { ...fresh.setup, step, assistant }, completed: false };
  } catch {
    return fresh;
  }
}

// Unavailable storage must neither block sign-in nor overwrite a record
// we couldn't read. The guide remains reachable from Settings in memory.
export function transientGuide(): Guide {
  return { firstVisit: false, progress: blankProgress(), save: async () => false };
}

export function createGuideStore(storage: Storage) {
  const pending = new Map<string, Promise<boolean>>();
  return async (environment: string, userId: string | null): Promise<Guide> => {
    if (!environment || !userId) return transientGuide();
    try {
      const key = 'mcpemails.setup.v1.' + await storage.digest(JSON.stringify([environment, userId]));
      await pending.get(key);
      const value = await storage.get(key);
      return {
        firstVisit: value === null,
        progress: value === null ? blankProgress() : decode(value),
        save(progress) {
          const snapshot = encode(progress);
          const write = async () => {
            try {
              await storage.set(key, snapshot);
              return true;
            } catch {
              return false;
            }
          };
          const task = (pending.get(key) ?? Promise.resolve()).then(write);
          pending.set(key, task);
          void task.then(() => { if (pending.get(key) === task) pending.delete(key); });
          return task;
        },
      };
    } catch {
      return transientGuide();
    }
  };
}
