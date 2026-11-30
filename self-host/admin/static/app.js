// Asks for confirmation before a destructive form is submitted.
// Forms opt in with data-confirm="<question>"; no inline script is needed,
// so the Content-Security-Policy can forbid inline scripts.
document.addEventListener("submit", (event) => {
  const message = event.target instanceof HTMLFormElement ? event.target.dataset.confirm : undefined;
  if (message && !globalThis.confirm(message)) event.preventDefault();
});
