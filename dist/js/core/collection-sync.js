// Une seule modification en attente par compte, même entre plusieurs onglets.
// IndexedDB garde la requête exacte (sans jeton de session), avant son envoi.
const PendingCollection = {
  async access(mode, operation) {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open("myvault-pending-collection", 1);
      request.onupgradeneeded = () =>
        request.result.createObjectStore("pending", { keyPath: "accountId" });
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    try {
      return await new Promise((resolve, reject) => {
        const tx = db.transaction("pending", mode);
        let value;
        tx.oncomplete = () => resolve(value);
        tx.onabort = () => reject(tx.error || Error("Stockage indisponible"));
        operation(tx.objectStore("pending"), (result) => (value = result));
      });
    } finally {
      db.close();
    }
  },
  get(accountId) {
    return this.access("readonly", (store, done) => {
      const request = store.get(accountId);
      request.onsuccess = () => done(request.result || null);
    });
  },
  add(record) {
    return this.access("readwrite", (store) => store.add(record));
  },
  remove(record) {
    // Un autre onglet a peut-être déjà confirmé cette requête et créé la suivante.
    return this.access("readwrite", (store) => {
      const request = store.get(record.accountId);
      request.onsuccess = () => {
        if (request.result?.id === record.id) store.delete(record.accountId);
      };
    });
  },
};

const CollectionSync = {
  revision: 0,
  busy: false,
  refreshing: false,
  pending: null,
  failures: 0,
  retryAt: 0,
  warned: false,
  blocked: false,
  async request(body, knownRevision = null) {
    const path =
      knownRevision === null
        ? "/api/collection"
        : "/api/collection?revision=" + knownRevision;
    const response = await fetch(path, {
      method: body ? "POST" : "GET",
      headers: body
        ? {
            "Content-Type": "application/json",
            "X-CSRF-Token": Account.csrf,
          }
        : {},
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(15000),
    });
    if (response.status === 401) {
      window.location.replace("/connexion");
      throw Error("Reconnecte-toi pour continuer.");
    }
    if (!response.headers.get("content-type")?.includes("application/json"))
      throw Error("La collection en ligne est momentanément indisponible.");
    const result = await response.json();
    if (!body) {
      Offline.fromCache = response.headers.get("X-MyVault-Offline") === "1";
      Offline.show();
    }
    if (!response.ok) {
      const error = Error(result.error || "La sauvegarde a échoué.");
      error.status = response.status;
      throw error;
    }
    if (!body && result.accountId !== Account.user.id) {
      window.location.reload();
      throw Error("Le compte actif a changé.");
    }
    return result;
  },
  apply(remote) {
    this.revision = remote.revision;
    state = remote.state;
  },
  interactionInProgress() {
    return (
      document.hidden ||
      this.busy ||
      !!this.pending ||
      !!$("dialog[open]:not(.filter-dock), .is-dragging") ||
      isBulkSelection() ||
      binderMove !== null ||
      document.activeElement?.matches("input, textarea, select")
    );
  },
  async loadPending() {
    const record = await PendingCollection.get(Account.user.id);
    if (record?.id !== this.pending?.id) {
      this.failures = 0;
      this.retryAt = 0;
      this.warned = false;
      this.blocked = false;
    }
    this.pending = record;
    return record;
  },
  clearNotice() {
    const el = $("#toast[data-save-action]");
    if (el) el.classList.remove("show");
  },
  async refresh() {
    if (!ready || this.refreshing || this.busy || document.hidden) return;
    this.refreshing = true;
    const revision = this.revision;
    try {
      let record;
      try {
        record = await this.loadPending();
      } catch {
        // Un navigateur qui refuse le stockage peut toujours consulter.
      }
      if (record) {
        // Ne pas fermer une fenêtre que l'utilisateur vient d'ouvrir.
        if (!$("dialog[open]:not(.filter-dock), .is-dragging") && !this.busy)
          await this.retry();
        return;
      }
      if (this.interactionInProgress()) return;
      const remote = await this.request(undefined, revision);
      if (
        revision !== this.revision ||
        remote.revision === revision ||
        this.interactionInProgress() ||
        Offline.fromCache
      )
        return;
      this.apply(remote);
      render();
    } catch {
      // La prochaine actualisation ou action réessaye.
    } finally {
      this.refreshing = false;
    }
  },
  // Jeton anti-falsification de moins d'une heure (il vit deux heures) :
  // on envoie tout de suite, sans relire la session. L'appli reste bloquée
  // moins longtemps après un appui ; le serveur refuse de toute façon une
  // collection d'un autre compte (accountId).
  csrfFresh() {
    const issued = Number(String(Account.csrf || "").split(".")[0]);
    return issued > 0 && Date.now() - issued < 3600000;
  },
  async send(record) {
    const body = () => ({
      accountId: record.accountId,
      revision: record.revision,
      state: record.state,
    });
    if (record.accountId === Account.user?.id && this.csrfFresh()) {
      try {
        return await this.request(body());
      } catch (error) {
        // Jeton refusé (horloge du téléphone décalée…) : on relit la
        // session et on réessaie une fois, comme avant.
        if (error.status !== 403) throw error;
      }
    }
    const session = await authRequest("session");
    if (session.user?.id !== record.accountId) {
      window.location.reload();
      throw Error("Le compte actif a changé.");
    }
    Account.csrf = session.csrf;
    return this.request(body());
  },

  failed(error) {
    this.failures++;
    this.blocked =
      error.status >= 400 && error.status < 500 && error.status !== 429;
    this.retryAt =
      Date.now() + Math.min(120000, 5000 * 2 ** (this.failures - 1));
    if (!this.warned && (this.blocked || this.failures >= 2)) this.notice();
  },
  notice() {
    this.warned = true;
    toast(
      this.blocked
        ? "Une modification attend ta confirmation."
        : "Sauvegarde en attente. Ta modification est conservée.",
      "warning",
      {
        label: this.blocked ? "Vérifier" : "Réessayer",
        run: () => this.review(),
      },
    );
  },
  async readConfirmed() {
    try {
      const remote = await this.request();
      if (!Offline.fromCache) this.apply(remote);
    } catch {}
  },
  async review() {
    if (this.busy) return;
    if (!this.blocked) return this.retry(true);
    // Une révision obsolète ne peut jamais écraser l'autre appareil.
    // L'utilisateur doit pouvoir consulter la version en ligne avant de choisir.
    modal(
      Account.sheet({
        title: "Modification en attente",
        text: "La collection en ligne ne peut pas accepter cette modification. Elle reste conservée sur cet appareil.",
        buttons: `<button type="button" class="cv-blanc" id="pending-retry">Réessayer</button>
      <button type="button" class="cv-rouge" id="pending-discard">Abandonner la modification</button>
      <button type="button" class="cv-verre-bouton" id="pending-close">Fermer</button>`,
      }),
    );
    $("#pending-close").onclick = closeModal;
    $("#pending-retry").onclick = () => {
      closeModal();
      this.retry(true);
    };
    $("#pending-discard").onclick = async () => {
      if (
        !(await glassConfirm({
          title: "Abandonner cette modification ?",
          text: "Vérifie ta collection avant de la refaire.",
          yes: "Abandonner",
        }))
      )
        return;
      try {
        this.busy = true;
        const record = await this.loadPending();
        const remote = await this.request();
        if (Offline.fromCache) throw Error("Hors ligne");
        if (record) await PendingCollection.remove(record);
        await this.loadPending();
        this.clearNotice();
        this.apply(remote);
        closeModal();
        render();
      } catch {
        toast("Impossible de vérifier la collection en ligne.", "warning");
      } finally {
        this.busy = false;
      }
    };
  },
  async retry(manual = false) {
    if (this.busy || (!manual && (this.blocked || Date.now() < this.retryAt)))
      return false;
    this.busy = true;
    try {
      const record = await this.loadPending();
      if (!record) {
        this.clearNotice();
        return false;
      }
      if (manual) this.warned = false;
      if (!navigator.onLine) {
        this.failed(Error("Hors ligne"));
        return false;
      }
      const result = await this.send(record);
      await PendingCollection.remove(record);
      await this.loadPending();
      // Un autre appareil a pu écrire depuis la confirmation perdue.
      // Relire la dernière version, sans remplacer la collection par une copie
      // en cache. En cas de panne, la requête confirmée reste notre référence.
      this.apply({ revision: result.revision, state: record.state });
      await this.readConfirmed();
      this.clearNotice();
      if (ready) render();
      return true;
    } catch (error) {
      if (error.status === 409) {
        await this.readConfirmed();
        if (ready) render();
      }
      this.failed(error);
      return false;
    } finally {
      this.busy = false;
    }
  },
  async change(mutate) {
    if (!ready || this.busy) return false;
    this.busy = true;
    const previous = structuredClone(state);
    const controls = ["#sidebar", ".app", "#bottomnav", "#modal"].map($);
    controls.forEach((element) => (element.inert = true));
    let record;
    try {
      if (await this.loadPending()) {
        closeModal();
        if (typeof Scanner !== "undefined" && Scanner.dialog?.open)
          Scanner.dialog.close();
        this.notice();
        return false;
      }
      mutate();
      record = {
        id: crypto.randomUUID(),
        accountId: Account.user.id,
        revision: this.revision,
        state: structuredClone(state),
      };
      // Ne jamais envoyer si la copie à renvoyer n'a pas pu être conservée.
      await PendingCollection.add(record);
      this.pending = record;
    } catch {
      state = previous;
      closeModal();
      render();
      toast(
        "Modification non enregistrée. Réessaie dans un instant.",
        "warning",
      );
      return false;
    } finally {
      // Les contrôles restent bloqués durant le premier envoi.
      if (!record || this.pending !== record) {
        controls.forEach((element) => (element.inert = false));
        this.busy = false;
      }
    }
    try {
      if (!navigator.onLine) throw Error("Hors ligne");
      const result = await this.send(record);
      this.revision = result.revision;
      await PendingCollection.remove(record);
      this.pending = null;
      // Les effets visuels ne doivent pas transformer un enregistrement
      // confirmé en échec de sauvegarde.
      try {
        if (typeof Badges !== "undefined") Badges.celebrateNew(previous);
      } catch {}
      // Objectifs du jour qui avancent (core/niveaux.js).
      try {
        if (typeof Levels !== "undefined") Levels.track(previous);
      } catch {}
      // Nouveautés pour le fil des amis (docs/COMMUNAUTE.md), sans attendre.
      try {
        if (typeof Community !== "undefined") Community.shareNews(previous);
      } catch {}
      return true;
    } catch (error) {
      state = previous;
      closeModal();
      binderMove = null;
      if (typeof Scanner !== "undefined" && Scanner.dialog?.open)
        Scanner.dialog.close();
      if (isBulkSelection()) {
        setBulkTarget(null);
        if (context?.multiple) {
          page = context.key === "wishes" ? "Souhaits" : "Classeur";
          context = null;
        }
      }
      if (error.status === 409) await this.readConfirmed();
      render();
      this.failed(error);
      return false;
    } finally {
      controls.forEach((element) => (element.inert = false));
      this.busy = false;
    }
  },
  async canLeave() {
    if (this.busy) return false;
    const record = await this.loadPending();
    if (!record) return true;
    if (
      !(await glassConfirm({
        title: "Quitter sans enregistrer ?",
        text: "Une modification attend d’être enregistrée. Elle sera retirée de cet appareil.",
        yes: "Quitter",
      }))
    ) {
      this.notice();
      return false;
    }
    await PendingCollection.remove(record);
    await this.loadPending();
    this.clearNotice();
    return true;
  },
};
