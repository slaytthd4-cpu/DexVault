// Introduction animée à l'ouverture de l'appli. Première ouverture du jour :
// elle dure au moins le temps de l'animation. Ensuite (même jour) : elle
// s'efface dès que le catalogue est prêt, avec un fondu rapide (choix d'Evan,
// 09/12/2026, pour ouvrir plus vite). Elle reste tant que le catalogue charge
// (avec une petite barre). Un appui la passe. Jamais plus de 7 secondes.
(() => {
  const intro = document.getElementById("intro");
  if (!intro?.isConnected) return;
  const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const today = new Date().toLocaleDateString("fr-CA");
  const seenToday = DisplayPreferences.read().introVue === today;
  if (!seenToday) DisplayPreferences.set("introVue", today);
  const minimum = seenToday ? 0 : calm ? 500 : 2800;
  if (seenToday) intro.classList.add("intro-quick");
  let done = false;
  const finish = () => {
    if (done) return;
    done = true;
    intro.classList.add("intro-out");
    setTimeout(() => intro.remove(), seenToday ? 300 : 650);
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
    setTimeout(check, seenToday ? 30 : 100);
  };
  check();
})();
