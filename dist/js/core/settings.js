function renderAccountSettings(panel) {
  if (!state) return;
  panel.innerHTML = `<p class="cv-texte">Télécharge une copie de ta collection au format JSON.</p><button class="primary cv-blanc" id="export">⬇ Exporter ma collection</button><button class="cv-verre-bouton" id="import">⬆ Importer ma collection</button><input type="file" id="import-file" accept=".json,application/json" hidden><p class="auth-error" id="import-error" role="alert"></p><p class="cv-credits">${catalog.cards.length.toLocaleString("fr-FR")} cartes et ${catalog.sets.length} extensions. Scans Pokécardex et TCGdex. Les illustrations et cartes restent la propriété de leurs ayants droit.</p>`;
  panel.querySelector("#export").onclick = () => {
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(state, null, 2)], {
        type: "application/json",
      }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = "dexvault-collection.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    if (typeof toast === "function")
      toast("dexvault-collection.json téléchargé");
  };
  const file = panel.querySelector("#import-file");
  panel.querySelector("#import").onclick = () => file.click();
  file.onchange = () => {
    const chosen = file.files[0];
    file.value = "";
    if (chosen) CollectionImport.read(chosen, panel);
  };
}

/**
 * « Importer ma collection » : relit un fichier « Exporter ma collection »
 * (de DexVault, ancien ou nouveau), le fait vérifier par le serveur, demande
 * confirmation, puis remplace la collection par la sauvegarde habituelle.
 */
const CollectionImport = {
  async read(chosen, panel) {
    const error = panel.querySelector("#import-error");
    const button = panel.querySelector("#import");
    error.textContent = "";
    button.disabled = true;
    try {
      if (chosen.size > 8 * 1024 * 1024)
        throw Error("Ce fichier est trop gros pour une collection DexVault.");
      let data;
      try {
        data = JSON.parse(await chosen.text());
      } catch {
        throw Error("Ce fichier n’est pas un export de collection DexVault.");
      }
      const imported = {
        cards: data?.cards,
        binders: data?.binders,
        wishes: data?.wishes,
        lists: data?.lists ?? [],
        ...(data?.sealed ? { sealed: data.sealed } : {}),
        ...(data?.sealedWishes ? { sealedWishes: data.sealedWishes } : {}),
      };
      if (
        !["cards", "binders", "wishes"].every((k) => Array.isArray(imported[k]))
      )
        throw Error("Ce fichier n’est pas un export de collection DexVault.");
      const response = await fetch("/api/collection/verifier", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": Account.csrf,
        },
        body: JSON.stringify({ state: imported }),
        signal: AbortSignal.timeout(30000),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok)
        throw Error(
          response.status === 400
            ? "Ce fichier contient des données que DexVault ne reconnaît pas."
            : result.error || "La vérification a échoué. Réessaie.",
        );
      this.confirm(imported, result);
    } catch (e) {
      error.textContent = e.message;
    } finally {
      button.disabled = false;
    }
  },
  confirm(imported, counts) {
    const n = (value, one, many) =>
      `${value.toLocaleString("fr-FR")} ${value > 1 ? many : one}`;
    modal(
      Account.sheet({
        title: "Remplacer ta collection ?",
        text: `${n(counts.cards, "carte", "cartes")}, ${counts.sealed ? n(counts.sealed, "produit scellé", "produits scellés") + ", " : ""}${n(counts.binders, "classeur", "classeurs")} et ${n(counts.wishes, "liste de souhaits", "listes de souhaits")} prendront la place de ta collection actuelle.`,
        buttons: `<button type="button" class="cv-rouge" id="import-confirm">Importer</button>
      <button type="button" class="cv-verre-bouton" id="import-cancel">Annuler</button>`,
      }),
      () => Account.openExport(),
    );
    $("#import-cancel").onclick = () => Account.openExport();
    $("#import-confirm").onclick = async () => {
      closeModal();
      const saved = await CollectionSync.change(() => {
        state = structuredClone(imported);
      });
      if (!saved) return;
      render();
      toast("Collection importée");
    };
  },
};
