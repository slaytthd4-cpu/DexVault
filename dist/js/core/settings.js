function renderAccountSettings(panel) {
  if (!state) return;
  panel.innerHTML = `<p class="note">Télécharge une copie de ta collection au format JSON.</p><button class="primary" id="export">Exporter ma collection</button><p class="note">${catalog.cards.length.toLocaleString("fr-FR")} cartes et ${catalog.sets.length} extensions. Scans Pokécardex et TCGdex. Les illustrations et cartes restent la propriété de leurs ayants droit.</p>`;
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
  };
}
