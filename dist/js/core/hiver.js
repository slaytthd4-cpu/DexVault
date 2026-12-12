// Active automatiquement le thème Hiver de décembre à février.
(function () {
  try {
    var params = new URLSearchParams(window.location.search);
    var force = params.get("saison");
    var month = new Date().getMonth(); // 0 = janvier, 1 = février, 11 = décembre
    if (
      force === "hiver" ||
      (force !== "off" && (month === 11 || month === 0 || month === 1))
    ) {
      document.documentElement.dataset.saison = "hiver";
    }
  } catch (e) {
    // Silencieux si l'environnement restreint URLSearchParams
  }
})();
