// Apply the saved theme before first paint to avoid a flash. A separate file (not inline) so the
// Content-Security-Policy can be script-src 'self' without hashes.
(function () {
  try {
    var t = localStorage.getItem('rh.theme') || 'system';
    var dark = t === 'dark' || (t === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
    if (dark) document.documentElement.classList.add('dark');
  } catch (e) {}
})();
