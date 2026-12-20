// Runs before first paint (classic script in the head, kept as a file so
// the Content-Security-Policy needs no inline exception). Decides whether
// the 3D stage is used, so the layout does not jump. Without the class
// "mode-3d" the page is a plain static layout with one still per section.
(function () {
  var still = /[?&]still=\w/.test(location.search);
  var reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var webgl = false;
  try {
    var c = document.createElement('canvas');
    webgl = !!(c.getContext('webgl2') || c.getContext('webgl'));
  } catch (e) {}
  var root = document.documentElement;
  if (webgl && (still || !reduced)) root.classList.add('mode-3d');
  if (still) root.classList.add('capture');
})();
