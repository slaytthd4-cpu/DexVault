/**
 * Scanner : caméra en direct, reconnaissance continue de la carte placée dans
 * le cadre (empreinte de l'image, puis lecture du numéro si besoin), et fiche
 * de la carte reconnue par-dessus la caméra.
 *
 * Tout se passe sur l'appareil : aucune image n'est envoyée sur internet.
 */
const Scanner = {
  dialog: null,
  stream: null,
  matcher: null,
  matchers: {}, // une reconnaissance par langue
  hashes: null,
  lang: DisplayPreferences.get("langueScanner", ["fr", "ja"], "fr"),
  ocr: null,
  ocrLoading: null,
  paused: false,
  timer: null,
  history: [], // derniers résultats, pour n'afficher qu'un résultat stable
  lastShown: { id: null, at: 0 },
  count: 0,
  since: 0, // début de la recherche sur la carte actuelle
  scanEpoch: 0, // invalide les lectures OCR d'une session précédente

  async open() {
    if (this.dialog?.open) return;
    this.count = 0;
    this.lastShown = { id: null, at: 0 };
    this.build();
    this.dialog.classList.remove("no-camera");
    this.dialog.showModal();
    // Le focus va sur le scanner lui-même : pas d'anneau autour de ✕.
    this.dialog.focus({ preventScroll: true });
    this.setHint("Ouverture de la caméra…");
    try {
      if (!(await this.startCamera())) return;
    } catch (error) {
      this.cameraError(error);
      return;
    }
    this.setHint("Préparation de la reconnaissance…");
    try {
      await this.loadMatcher();
    } catch {
      this.setHint(
        "La reconnaissance n’a pas pu être chargée. Vérifie ta connexion puis réessaie.",
        true,
      );
      return;
    }
    this.resume();
    // Lecture du numéro préparée en avance (7 Mo, gardés ensuite par le
    // navigateur) : prête quand l'image seule ne suffit pas.
    setTimeout(() => {
      if (this.dialog?.open && !this.ocr) this.loadOcr();
    }, 1500);
  },

  build() {
    if (this.dialog) return;
    const dialog = document.createElement("dialog");
    dialog.id = "scanner";
    dialog.tabIndex = -1;
    dialog.setAttribute("aria-label", "Scanner une carte");
    dialog.innerHTML = `
      <video id="scanner-video" playsinline muted autoplay></video>
      <div class="scanner-guide" aria-hidden="true"><i></i><i></i><i></i><i></i></div>
      <div class="scanner-top">
        <button type="button" class="scanner-round" id="scanner-close" aria-label="Fermer le scanner"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button>
        <h2 class="scanner-title">Scanner</h2>
        <span class="scanner-count" id="scanner-count" hidden></span>
      </div>
      <div class="scanner-lang" role="group" aria-label="Langue des cartes">${langButtons(this.lang)}</div>
      <p class="scanner-hint" id="scanner-hint" role="status"></p>
      <div class="scanner-bottom">
        <button type="button" class="scanner-round scanner-side" id="scanner-manual" aria-label="Rechercher à la main"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/></svg></button>
        <button type="button" class="scanner-shutter" id="scanner-shutter" aria-label="Scanner la carte"><span></span></button>
        <button type="button" class="scanner-round scanner-side" id="scanner-torch" aria-label="Lampe" aria-pressed="false" hidden><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M13 2L5 14h6l-1 8 8-12h-6z"/></svg></button>
      </div>
      <section class="scanner-sheet" id="scanner-sheet" hidden aria-live="polite"></section>
      <canvas id="scanner-canvas" hidden></canvas>
      <canvas id="scanner-ocr-canvas" hidden></canvas>`;
    document.body.append(dialog);
    this.dialog = dialog;
    dialog.addEventListener("close", () => {
      this.stop();
      // Fermer le scanner ramène à la page précédente : la caméra ne se
      // rouvre pas toute seule.
      if (this.leaveTo !== null && page === "Scan")
        go(this.leaveTo || sectionTrail.pop() || "Accueil");
      this.leaveTo = undefined;
    });
    dialog.addEventListener("cancel", (event) => {
      // Échap ou retour : ferme d'abord la fiche affichée, puis le scanner.
      if (!$("#scanner-sheet").hidden) {
        event.preventDefault();
        this.hideSheet();
      }
    });
    $("#scanner-close").onclick = () => dialog.close();
    $("#scanner-manual").onclick = () => {
      this.leaveTo = null;
      dialog.close();
      setCatalogLang(this.lang);
      openCatalog("", null, "Cartes");
    };
    dialog
      .querySelectorAll("[data-lang]")
      .forEach((b) => (b.onclick = () => this.setLang(b.dataset.lang)));
    $("#scanner-torch").onclick = () => this.toggleTorch();
    $("#scanner-shutter").onclick = () => this.capture();
  },

  // Gros bouton rond : montre tout de suite ce que la caméra voit, sans
  // attendre que le résultat se répète (la recherche continue sinon seule).
  capture() {
    if (!this.dialog?.open || this.paused || !this.stream || !this.matcher)
      return;
    navigator.vibrate?.(15);
    this.forced = performance.now();
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.tick(), 0);
  },

  async startCamera() {
    if (!navigator.mediaDevices?.getUserMedia)
      throw Object.assign(Error(), { name: "NotSupportedError" });
    const epoch = this.scanEpoch;
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        facingMode: { ideal: "environment" },
        width: { ideal: 1920 },
        height: { ideal: 1080 },
      },
    });
    // Scanner fermé pendant le démarrage (demande d'autorisation encore
    // affichée…) : la caméra arrivée trop tard est rendue aussitôt, sinon
    // elle resterait allumée derrière l'appli.
    if (epoch !== this.scanEpoch || !this.dialog?.open) {
      stream.getTracks().forEach((t) => t.stop());
      return false;
    }
    this.stream = stream;
    const video = $("#scanner-video");
    video.srcObject = this.stream;
    await video.play().catch(() => {});
    await new Promise((resolve) =>
      video.readyState >= 2
        ? resolve()
        : video.addEventListener("loadeddata", resolve, { once: true }),
    );
    const track = this.stream.getVideoTracks()[0];
    const caps = track.getCapabilities?.() || {};
    $("#scanner-torch").hidden = !caps.torch;
    if (caps.exposureMode?.includes("continuous"))
      track
        .applyConstraints({ advanced: [{ exposureMode: "continuous" }] })
        .catch(() => {});
    if (caps.focusMode?.includes("continuous"))
      track
        .applyConstraints({ advanced: [{ focusMode: "continuous" }] })
        .catch(() => {});
    return true;
  },

  cameraError(error) {
    const denied =
      error?.name === "NotAllowedError" || error?.name === "SecurityError";
    const missing =
      error?.name === "NotFoundError" || error?.name === "OverconstrainedError";
    const unsupported = error?.name === "NotSupportedError";
    const message = denied
      ? "DexVault n’a pas accès à l’appareil photo. Autorise-le dans les réglages du téléphone (sur iPhone : Réglages › Safari › Appareil photo), puis rouvre le scanner."
      : missing
        ? "Aucun appareil photo n’a été trouvé sur cet appareil."
        : unsupported
          ? "Ce navigateur ne permet pas d’utiliser l’appareil photo. Ouvre DexVault dans Safari ou Chrome à jour."
          : "L’appareil photo n’a pas pu démarrer. Ferme les autres applis qui l’utilisent, puis réessaie.";
    this.setHint(message, true);
    this.dialog.classList.add("no-camera");
  },

  async loadMatcher() {
    if (!this.hashes) {
      const response = await fetch("data/card-hashes.json", {
        signal: AbortSignal.timeout(60000),
      });
      if (!response.ok) throw Error();
      this.hashes = await response.json();
    }
    this.useLang();
  },
  useLang() {
    this.matchers[this.lang] ||= createCardMatcher(
      catalog,
      this.hashes,
      this.lang,
    );
    this.matcher = this.matchers[this.lang];
  },
  // Cartes françaises ou japonaises : gardé pour les cartes suivantes et la
  // prochaine ouverture du scanner.
  setLang(lang) {
    if (lang === this.lang) return;
    this.lang = lang;
    DisplayPreferences.set("langueScanner", lang);
    this.dialog
      .querySelectorAll("[data-lang]")
      .forEach((b) =>
        b.setAttribute("aria-pressed", String(b.dataset.lang === lang)),
      );
    if (!this.hashes) return; // la reconnaissance se prépare encore
    this.useLang();
    if (!this.stream) return;
    if ($("#scanner-sheet").hidden) this.resume();
    else this.hideSheet();
  },

  // Lecture du numéro : chargée seulement quand l'image ne suffit pas.
  loadOcr() {
    this.ocrLoading ||= (async () => {
      await new Promise((resolve, reject) => {
        if (window.Tesseract) return resolve();
        const script = document.createElement("script");
        script.src = "vendor/tesseract/tesseract.min.js";
        script.onload = resolve;
        script.onerror = reject;
        document.head.append(script);
      });
      const base = new URL("vendor/tesseract/", location.href).href;
      const worker = await Tesseract.createWorker("eng", 1, {
        workerPath: base + "worker.min.js",
        corePath: base,
        langPath: base.replace(/\/$/, ""),
        gzip: true,
      });
      await worker.setParameters({
        tessedit_pageseg_mode: Tesseract.PSM.SPARSE_TEXT,
        tessedit_char_whitelist: "0123456789/ABCDEFGHIJKLMNOPQRSTUVWXYZ",
      });
      this.ocr = worker;
    })().catch(() => {
      this.ocrLoading = null; // nouvel essai plus tard
    });
    return this.ocrLoading;
  },

  stop() {
    this.scanEpoch++;
    clearTimeout(this.timer);
    this.timer = null;
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.hideSheet(false);
  },

  setHint(text, error = false) {
    const hint = $("#scanner-hint");
    if (!hint) return;
    hint.textContent = text;
    hint.classList.toggle("error", error);
  },

  resume() {
    this.scanEpoch++;
    this.averager?.reset();
    this.paused = false;
    this.history = [];
    this.since = performance.now();
    this.forced = 0;
    this.setHint("");
    this.dialog.classList.add("scanning");
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.tick(), 120);
  },

  // Correspondance entre la vidéo (pixels de la caméra) et l'écran : la
  // vidéo remplit l'écran et déborde (recadrage « cover »).
  videoFit() {
    const video = $("#scanner-video"),
      view = video.getBoundingClientRect();
    const scale = Math.max(
      view.width / video.videoWidth,
      view.height / video.videoHeight,
    );
    return {
      view,
      scale,
      offsetX: (view.width - video.videoWidth * scale) / 2,
      offsetY: (view.height - video.videoHeight * scale) / 2,
    };
  },

  // Zone du cadre, en pixels de la vidéo.
  guideBox() {
    const { view, scale, offsetX, offsetY } = this.videoFit();
    const guide = this.dialog
      .querySelector(".scanner-guide")
      .getBoundingClientRect();
    return {
      x: (guide.left - view.left - offsetX) / scale,
      y: (guide.top - view.top - offsetY) / scale,
      w: guide.width / scale,
      h: guide.height / scale,
    };
  },

  // Pénombre : on propose la lampe (ou de se rapprocher d'une lumière).
  checkLight(brightness, status) {
    const dark = brightness < 45 && status !== "sure";
    this.darkSince = dark ? this.darkSince || performance.now() : 0;
    const torch = $("#scanner-torch");
    const lit = torch.getAttribute("aria-pressed") === "true";
    const show = dark && performance.now() - this.darkSince > 1500;
    torch.classList.toggle("suggest", show && !torch.hidden && !lit);
    if (show && !lit)
      this.setHint(
        torch.hidden
          ? "Il fait un peu sombre : rapproche la carte d’une lumière"
          : "Il fait un peu sombre : allume la lampe ⚡",
      );
    else if (this.darkHint && !show) this.setHint("");
    this.darkHint = show && !lit;
  },

  // Contour lumineux posé sur la carte repérée (ou caché).
  showLock(box) {
    const lock = this.dialog.querySelector(".scanner-lock");
    if (!lock) return; // plus de contour à l'écran (scanner simplifié)
    if (!box) {
      lock.hidden = true;
      return;
    }
    const { scale, offsetX, offsetY } = this.videoFit();
    lock.hidden = false;
    Object.assign(lock.style, {
      left: box.x * scale + offsetX + "px",
      top: box.y * scale + offsetY + "px",
      width: box.w * scale + "px",
      height: box.h * scale + "px",
    });
  },

  async tick() {
    if (!this.dialog?.open || this.paused || !this.stream) return;
    const epoch = this.scanEpoch;
    const video = $("#scanner-video");
    let result = { status: "none" };
    if (video.videoWidth) {
      const guide = this.guideBox(),
        canvas = $("#scanner-canvas");
      // 1. Les bords de la carte, cherchés autour du cadre : pas besoin de
      //    viser juste. 2. Le cadre lui-même, en secours.
      const found = detectCard(video, searchArea(guide), canvas);
      const boxes = found ? cardFramings(found, guide) : framingBoxes(guide);
      const framed = (box) => ({
        box,
        hash: hashFromSource(video, box, canvas),
      });
      let best = this.matcher.bestFraming(boxes.map(framed));
      // 3. Affinage autour du meilleur cadrage : la carte est plus souvent
      //    reconnue par l'image seule, sans attendre la lecture du numéro.
      best = this.matcher.bestFraming([
        best,
        ...refineFramings(best.box).map(framed),
      ]);
      result = this.matcher.identifyCard({ hash: best.hash });
      // « Mode nuit » : moyenne des dernières images si une seule ne suffit pas.
      this.averager ||= createFrameAverager(4);
      const mean = this.averager.add(
        cropRgba(video, best.box, canvas),
        best.box,
      );
      if (result.status === "none" && mean.count >= 2)
        result = this.matcher.identifyCard({ hash: hashFromRgba(mean.rgba) });
      this.checkLight(best.hash.brightness, result.status);
      this.showLock(found && result.status !== "none" ? found : null);
      this.dialog.classList.toggle(
        "locked",
        !!found && result.status !== "none",
      );
      // L'image hésite depuis un moment : on lit le numéro en bas de la carte.
      if (result.status !== "sure" && performance.now() - this.since > 700) {
        if (!this.ocr) this.loadOcr();
        else {
          const text = await this.readNumber(video, best.box);
          if (epoch !== this.scanEpoch || !this.dialog?.open || this.paused)
            return;
          const withText = this.matcher.identifyCard({ hash: best.hash, text });
          if (withText.status !== "none") result = withText;
        }
      }
    }
    if (epoch !== this.scanEpoch || !this.dialog?.open || this.paused) return;
    this.consider(result);
    if (!this.paused) this.timer = setTimeout(() => this.tick(), 150);
  },

  // Bas de la carte (numéro à gauche sur les cartes récentes, à droite sur les
  // anciennes), agrandi et contrasté pour la lecture.
  async readNumber(video, box) {
    const canvas = $("#scanner-ocr-canvas");
    const strip = {
      x: box.x,
      y: box.y + box.h * 0.88,
      w: box.w,
      h: box.h * 0.12,
    };
    const scale = Math.min(3, 1400 / strip.w);
    canvas.width = Math.round(strip.w * scale);
    canvas.height = Math.round(strip.h * scale);
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.filter = "grayscale(1) contrast(1.6)";
    ctx.drawImage(
      video,
      strip.x,
      strip.y,
      strip.w,
      strip.h,
      0,
      0,
      canvas.width,
      canvas.height,
    );
    try {
      const { data } = await this.ocr.recognize(canvas);
      return data.text;
    } catch {
      return "";
    }
  },

  // Un résultat n'est montré que s'il se répète : pas de fiche « au hasard ».
  consider(result) {
    const key =
      result.status === "sure"
        ? "sure:" + result.card.id
        : result.status === "choice"
          ? "choice:" +
            result.cards
              .map((c) => c.id)
              .sort()
              .join(",")
          : "none";
    // Ressemblance évidente : une image suffit ; sinon deux (trois pour un choix).
    const stable = stableScanResult(
      this.history,
      key,
      result.status === "sure" ? (result.instant ? 1 : 2) : 3,
    );
    const forced = this.forced && performance.now() - this.forced < 2500;
    if (this.forced && !forced) {
      this.forced = 0;
      if (key === "none")
        return this.setHint(
          "Aucune carte reconnue : rapproche-la, bien à plat",
        );
    }
    if (key === "none") return;
    if (forced) {
      this.forced = 0;
      return this.show(result);
    }
    // Même carte que celle qu'on vient d'ajouter : on attend qu'elle change.
    if (
      result.status === "sure" &&
      result.card.id === this.lastShown.id &&
      performance.now() - this.lastShown.at < 4000
    )
      return;
    if (stable) this.show(result);
  },

  show(result) {
    this.paused = true;
    this.showLock(null);
    this.dialog.classList.remove("locked");
    this.dialog.classList.remove("scanning");
    navigator.vibrate?.(35);
    if (result.status === "sure")
      this.showCard(result.card, result.alternatives);
    else this.showChoice(result.cards);
  },

  showChoice(cards) {
    const sheet = $("#scanner-sheet");
    sheet.hidden = false;
    sheet.innerHTML = `<span class="scanner-handle" aria-hidden="true"></span><h2>Laquelle est-ce ?</h2>
      <div class="scanner-choices">${cards
        .map(
          (c) =>
            `<button type="button" class="scanner-choice" data-scan-pick="${esc(c.id)}">${art(c)}<b>${esc(c.name)}</b><small>${japaneseFlag(c)}${esc(c.setName)} · ${cardNumber(c)}</small></button>`,
        )
        .join("")}</div>
      <div class="scanner-sheet-actions"><button type="button" class="secondary" id="scan-again">Ce n’est aucune de celles-ci</button></div>`;
    sheet.querySelectorAll("[data-scan-pick]").forEach(
      (b) =>
        (b.onclick = () =>
          this.showCard(
            byCard.get(b.dataset.scanPick),
            cards.filter((c) => c.id !== b.dataset.scanPick),
          )),
    );
    $("#scan-again").onclick = () => this.hideSheet();
    this.bindSheetSwipe(sheet, () => this.hideSheet());
  },

  showCard(card, alternatives = []) {
    this.current = card.id;
    const sheet = $("#scanner-sheet");
    const rarity = cardRarities().get(card.id);
    const code = this.matcher.setCode(card.setId);
    const owned = state.cards
      .filter((r) => r.cardId === card.id)
      .reduce((n, r) => n + Number(r.qty || 1), 0);
    sheet.hidden = false;
    sheet.innerHTML = `<span class="scanner-handle" aria-hidden="true"></span>
      <div class="scanner-card">
        <button type="button" class="scanner-card-art" id="scan-art" aria-label="Voir ${esc(card.name)} en grand">${art(card, true)}</button>
        <div class="scanner-card-info">
          <p class="scanner-found">✓ Carte reconnue</p>
          <h2>${esc(card.name)}</h2>
          <p class="scanner-set">${code ? `<span class="code">${esc(code)}</span>` : ""}<span>${japaneseFlag(card)}${esc(card.setName)}</span></p>
          <p class="scanner-number">N° ${cardNumber(card)}</p>
          ${rarity && rarity !== "Sans Rareté" ? `<span class="rarity-mark ${rarityTone(rarity)}"><b aria-hidden="true">${raritySymbol(rarity, card.setId)}</b>${esc(rarityLabel(rarity))}</span>` : ""}
        </div>
      </div>
      <div class="scanner-price" id="scan-price"><small>Cote Cardmarket${this.lang === "ja" ? " japonaise" : ""}</small><strong><span class="skeleton skeleton-text"></span></strong></div>
      ${owned ? `<p class="scanner-owned">✓ Tu en as déjà ${owned} dans ta collection</p>` : ""}
      <div class="scanner-options">
        <div class="scanner-version">
          <label>Version / finition
            <select id="scan-version">
              <option value="Normale" selected>Normale</option>
            </select>
          </label>
        </div>
        <div class="scanner-qty" role="group" aria-label="Quantité">
          <button type="button" id="scan-less" aria-label="Un de moins">−</button>
          <output id="scan-qty" aria-live="polite">1</output>
          <button type="button" id="scan-more" aria-label="Un de plus">+</button>
        </div>
      </div>
      <button type="button" class="primary scanner-add" id="scan-add">Ajouter à ma collection</button>
      <div class="scanner-sheet-actions">
        <button type="button" class="secondary" id="scan-wish"><svg class="coeur-plein" viewBox="0 0 24 24" aria-hidden="true"><use href="#nav-icon-heart"></use></svg>Souhait</button>
        <button type="button" class="secondary" id="scan-next">Carte suivante →</button>
      </div>
      <button type="button" class="scanner-wrong" id="scan-wrong">Ce n’est pas la bonne carte ?</button>`;
    let version = "Normale",
      qty = 1;
    const versionSelect = $("#scan-version");
    // Comme la fenêtre d'ajout : les versions qui existent pour cette carte,
    // « Normale » choisie si elle existe, sinon la première (une carte
    // seulement holo, par exemple). Sans réponse, « Normale » reste seule.
    fetchCardDetails(card, 10000)
      .then((details) => {
        if (!versionSelect.isConnected || this.current !== card.id) return;
        const labels = [...new Set(cardVariantLabels(details))];
        if (!labels.length) return;
        const keep = labels.includes(version)
          ? version
          : labels.includes("Normale")
            ? "Normale"
            : labels[0];
        versionSelect.replaceChildren(
          ...labels.map(
            (label) => new Option(label, label, false, label === keep),
          ),
        );
        if (keep !== version) {
          version = keep;
          drawPrice(true);
        }
      })
      .catch(() => {});
    const drawPrice = (loaded = false) => {
      const box = $("#scan-price");
      if (!box || (!marketPrices.has(card.id) && !loaded)) return;
      const price = marketPrices.get(card.id);
      const value = cardMarketValue(card.id, version === "Reverse");
      const trend =
        version !== "Reverse" && price?.avg7 && price?.avg30
          ? Math.round(((price.avg7 - price.avg30) / price.avg30) * 100)
          : null;
      box.innerHTML = value
        ? `<small>Cote Cardmarket${this.lang === "ja" ? " japonaise" : ""}${version === "Reverse" ? " · Reverse" : ""}</small><strong>${euros.format(value)}</strong>${
            trend !== null && Math.abs(trend) >= 1
              ? `<span class="price-change ${trend > 0 ? "up" : "down"}">${trend > 0 ? "▲ +" : "▼ −"}${Math.abs(trend)} % sur 7 j</span>`
              : ""
          }`
        : `<small>Cote Cardmarket${this.lang === "ja" ? " japonaise" : ""}</small><strong class="none">Pas de cote</strong>`;
    };
    const drawAdd = () => {
      $("#scan-qty").textContent = qty;
      $("#scan-less").disabled = qty <= 1;
      $("#scan-add").textContent =
        qty > 1 ? `Ajouter ${qty} exemplaires` : "Ajouter à ma collection";
    };
    versionSelect.onchange = () => {
      version = versionSelect.value;
      drawPrice(true);
    };
    $("#scan-less").onclick = () => {
      qty = Math.max(1, qty - 1);
      drawAdd();
    };
    $("#scan-more").onclick = () => {
      qty = Math.min(99, qty + 1);
      drawAdd();
    };
    drawAdd();
    $("#scan-art").onclick = () => openCardZoom(card);
    // Cote introuvable (pas de connexion, carte sans cote) : « Pas de cote »
    // au lieu d'un chargement sans fin.
    const priceLoaded = () => {
      if (versionSelect.isConnected && this.current === card.id)
        drawPrice(true);
    };
    loadMarketPrices([card.id]).then(priceLoaded, priceLoaded);
    $("#scan-add").onclick = async (event) => {
      event.currentTarget.disabled = true;
      const variant = version;
      const before = celebrationSnapshot([card]);
      const ok = await CollectionSync.change(() =>
        addInventoryCopy(card, variant, qty),
      );
      if (!ok) {
        event.currentTarget.disabled = false;
        return;
      }
      this.count += qty;
      const counter = $("#scanner-count");
      counter.hidden = false;
      counter.textContent = `${this.count} carte${this.count > 1 ? "s" : ""} ajoutée${this.count > 1 ? "s" : ""}`;
      this.done("", card.id);
      celebrateAdd([card], qty, before);
    };
    // ♡ Souhait : la fenêtre demande dans quelle liste mettre la carte.
    $("#scan-wish").onclick = async () => {
      if (await putWish(card)) this.done("", card.id);
    };
    $("#scan-wrong").onclick = () =>
      alternatives.length ? this.showChoice(alternatives) : this.hideSheet();
    $("#scan-next").onclick = () => this.done("", card.id);
    this.bindSheetSwipe(sheet, () => this.done("", card.id));
  },

  // Glisser la fiche vers le bas : on passe à la carte suivante.
  // Au doigt, le navigateur garde le geste pour lui (défilement) et annule
  // les événements « pointer » : on suit donc le doigt avec les événements
  // tactiles, en bloquant le défilement seulement quand la fiche descend.
  bindSheetSwipe(sheet, dismiss) {
    let start = null,
      dy = 0;
    const begin = (target, y) => {
      start =
        target.closest("button, output, select, label") || sheet.scrollTop > 0
          ? null
          : y;
      dy = 0;
    };
    const move = (y) => {
      if (start === null) return false;
      dy = Math.max(0, y - start);
      sheet.style.transition = "none";
      sheet.style.transform = `translateY(${dy}px)`;
      return dy > 0;
    };
    const end = () => {
      if (start === null) return;
      start = null;
      sheet.style.transition = "";
      sheet.style.transform = "";
      if (dy > 90) dismiss();
    };
    sheet.ontouchstart = (event) =>
      begin(event.target, event.touches[0].clientY);
    // Sur un élément (pas la page), ce gestionnaire peut bloquer le défilement.
    sheet.ontouchmove = (event) => {
      if (move(event.touches[0].clientY)) event.preventDefault();
    };
    sheet.ontouchend = end;
    sheet.ontouchcancel = () => {
      dy = 0;
      end();
    };
    // Souris (ordinateur).
    sheet.onpointerdown = (event) => {
      if (event.pointerType === "mouse") begin(event.target, event.clientY);
    };
    sheet.onpointermove = (event) => {
      if (event.pointerType === "mouse") move(event.clientY);
    };
    sheet.onpointerup = sheet.onpointercancel = (event) => {
      if (event.pointerType === "mouse") end();
    };
  },

  // Fin d'une carte : petit message, puis la caméra reprend.
  done(message, cardId) {
    this.lastShown = { id: cardId, at: performance.now() };
    this.hideSheet(false);
    if (message) {
      this.setHint(message);
      $("#scanner-hint").classList.add("success");
      setTimeout(() => {
        if (!this.dialog?.open) return;
        $("#scanner-hint").classList.remove("success");
        this.resume();
      }, 1100);
    } else this.resume();
  },

  hideSheet(resume = true) {
    const sheet = $("#scanner-sheet");
    if (!sheet) return;
    // La carte qu'on vient de fermer n'est pas reproposée tout de suite,
    // même si elle est encore devant l'objectif.
    if (this.current)
      this.lastShown = { id: this.current, at: performance.now() };
    this.current = null;
    sheet.hidden = true;
    sheet.innerHTML = "";
    sheet.style.transform = "";
    if (resume && this.dialog?.open) this.resume();
  },

  async toggleTorch() {
    const track = this.stream?.getVideoTracks()[0];
    if (!track) return;
    const button = $("#scanner-torch");
    const on = button.getAttribute("aria-pressed") !== "true";
    try {
      await track.applyConstraints({ advanced: [{ torch: on }] });
      button.setAttribute("aria-pressed", on);
    } catch {
      button.hidden = true;
    }
  },
};
