// Introduction animée à l'ouverture de l'appli : elle dure au moins le temps
// de l'animation, reste tant que le catalogue charge (avec une petite barre),
// puis s'efface. Un appui la passe. Jamais plus de 7 secondes.
(() => {
  const intro = document.getElementById("intro");
  if (!intro?.isConnected) return;
  const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const minimum = calm ? 500 : 2800;
  let done = false;
  const finish = () => {
    if (done) return;
    done = true;
    intro.classList.add("intro-out");
    setTimeout(() => intro.remove(), 650);
  };
  intro.addEventListener("click", finish);
  const check = () => {
    if (done) return;
    const elapsed = performance.now();
    const loaded =
      (typeof ready !== "undefined" && ready) ||
      (typeof loadError !== "undefined" && loadError);
    if ((loaded && elapsed >= minimum) || elapsed > 7000) return finish();
    intro.classList.toggle("intro-waiting", elapsed > minimum + 300);
    setTimeout(check, 100);
  };
  check();
})();
