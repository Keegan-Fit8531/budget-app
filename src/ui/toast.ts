// ---------------------------------------------------------------------------------------------
// A short note at the bottom of the screen that goes by itself (or when tapped), for "it's saved"
// moments that don't need a button press. Every change made by hand has one (state/store.tsx → `update`).
// ---------------------------------------------------------------------------------------------

/** `ms`: how long it stays, long enough to read. */
export function showToast(text: string, ms = 2000 + 40 * text.length): void {
  document.querySelectorAll('.toast').forEach((x) => x.remove());
  const el = document.createElement('div');
  el.className = 'toast';
  el.setAttribute('role', 'status');
  el.textContent = text;
  const go = () => { el.classList.add('out'); setTimeout(() => el.remove(), 250); };
  el.addEventListener('click', go);
  document.body.appendChild(el);
  // Above the keyboard, while that's up (it covers the page: useAboveKeyboard.ts).
  const seen = window.visualViewport, under = seen ? el.getBoundingClientRect().bottom - seen.offsetTop - seen.height : 0;
  if (under > 0) el.style.marginBottom = `${under + 12}px`;
  setTimeout(go, ms);
}
