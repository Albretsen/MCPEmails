// UI projection only. Never persist the grouped choice or infer delivery permissions here.
export function resolveMode(mode, required) {
  if (['dashboard', 'inline', 'chat', 'off'].includes(mode)) return mode;
  return required ? 'dashboard' : 'off';
}

export function choiceFor(mode) {
  return mode === 'inline' ? 'dashboard' : mode;
}

export function modeFor(choice, card) {
  if (choice === 'dashboard') return card === true ? 'inline' : 'dashboard';
  if (choice === 'chat' || choice === 'off') return choice;
  throw new RangeError('Unknown sending rule');
}

export function choicesFor(current, chatEnabled) {
  return chatEnabled === true || current === 'chat' ? ['dashboard', 'chat', 'off'] : ['dashboard', 'off'];
}
