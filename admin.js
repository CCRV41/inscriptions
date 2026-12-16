import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getFirestore,
  collection,
  getDocs,
  deleteDoc,
  updateDoc,
  doc
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

// ============================================================================
// 0. VÉRIFICATION D'ACCÈS ESPACE BUREAU & RETOUR VERS L'ESPACE PUBLIC
// ============================================================================
const ADMIN_ACCESS_CODE = "CCRV41-2027";
const ADMIN_SESSION_KEY = "ccrv41_admin_unlocked";
const PUBLIC_PAGE_URL = new URL("index.html", window.location.href).href;

function returnToPublicForm() {
  sessionStorage.removeItem(ADMIN_SESSION_KEY);
  window.location.assign(PUBLIC_PAGE_URL);
}

if (sessionStorage.getItem(ADMIN_SESSION_KEY) !== "1") {
  const saisie = window.prompt("Accès Espace Bureau — Veuillez saisir le code :");
  if (saisie === ADMIN_ACCESS_CODE) {
    sessionStorage.setItem(ADMIN_SESSION_KEY, "1");
  } else {
    alert("Code incorrect. Redirection vers l'espace public.");
    window.location.replace(PUBLIC_PAGE_URL);
    throw new Error("Accès refusé à l'Espace Bureau.");
  }
}

const btnLockAdminEl = document.getElementById("btnLockAdmin");
if (btnLockAdminEl) {
  btnLockAdminEl.addEventListener("click", (e) => {
    e.preventDefault();
    returnToPublicForm();
  });
}

const btnBackToFormEl = document.getElementById("btnBackToForm");
if (btnBackToFormEl) {
  btnBackToFormEl.addEventListener("click", (e) => {
    e.preventDefault();
    returnToPublicForm();
  });
}

// ============================================================================
// 1. CONFIGURATION FIREBASE
// ============================================================================
const firebaseConfig = {
  apiKey: "AIzaSyCHvplXYUaCI3_vTEOgXX3CDamDoixT96o",
  authDomain: "ccrv41-c150f.firebaseapp.com",
  projectId: "ccrv41-c150f",
  storageBucket: "ccrv41-c150f.firebasestorage.app",
  messagingSenderId: "576192525543",
  appId: "1:576192525543:web:f82f0cb3fff046daef9e42"
};

const COLLECTION_NAME = "inscriptions_2027";
const LOCAL_STORAGE_KEY = "ccrv41_adherents_demo";
const DELETED_IDS_KEY = "ccrv41_deleted_ids_2027";
const XLSX_CDN_URL = "https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js";

let db = null;
try {
  if (firebaseConfig.apiKey && firebaseConfig.projectId) {
    const app = initializeApp(firebaseConfig);
    db = getFirestore(app);
  }
} catch (err) {
  console.error("Initialisation Firebase :", err);
}

// ============================================================================
// 2. ÉTAT & RÉFÉRENCES DOM
// ============================================================================
let allInscriptions = [];
let latestIdByAdherent = new Set();

const tbodyEl = document.querySelector("#inscriptionsTable tbody");
const searchInputEl = document.getElementById("searchAdherent");
const filterTypeEl = document.getElementById("filterType");
const filterPaiementEl = document.getElementById("filterPaiement");
const btnRefreshEl = document.getElementById("btnRefresh");
const btnExportXlsxEl = document.getElementById("btnExportXlsx") || document.getElementById("btnExportCsv");
const adminStatusEl = document.getElementById("adminStatus");

const statTotalEl = document.getElementById("statTotal");
const statEfvEl = document.getElementById("statEfv");
const statValidesEl = document.getElementById("statValides");
const statMontantEl = document.getElementById("statMontant");

const detailModalEl = document.getElementById("detailModal");
const detailBodyEl = document.getElementById("detailModalBody");
const btnCloseModalEl = document.getElementById("btnCloseModal");

// ============================================================================
// 3. UTILITAIRES : PAIEMENT, VALIDATION, SUPPRESSION & INSCRIPTION PLUS RÉCENTE
// ============================================================================
function getDeletedIdsSet() {
  try {
    const arr = JSON.parse(localStorage.getItem(DELETED_IDS_KEY) || "[]");
    return new Set(Array.isArray(arr) ? arr : []);
  } catch (_) {
    return new Set();
  }
}

function addDeletedId(id) {
  const set = getDeletedIdsSet();
  set.add(String(id));
  localStorage.setItem(DELETED_IDS_KEY, JSON.stringify([...set]));
}

function getTimestampMs(item) {
  if (item.createdAt) {
    if (typeof item.createdAt.toDate === "function") return item.createdAt.toDate().getTime();
    if (typeof item.createdAt.seconds === "number") return item.createdAt.seconds * 1000;
    const t = new Date(item.createdAt).getTime();
    if (!Number.isNaN(t)) return t;
  }
  if (item.updatedAt) {
    if (typeof item.updatedAt.toDate === "function") return item.updatedAt.toDate().getTime();
    if (typeof item.updatedAt.seconds === "number") return item.updatedAt.seconds * 1000;
    const t = new Date(item.updatedAt).getTime();
    if (!Number.isNaN(t)) return t;
  }
  if (item.faitLe) {
    const t = new Date(item.faitLe).getTime();
    if (!Number.isNaN(t)) return t;
  }
  return 0;
}

function normalizeIdentityKey(item) {
  const lic = String(item.numLicence || "")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
  if (lic) return `LIC:${lic}`;

  const norm = (s) =>
    String(s || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .trim()
      .toLowerCase()
      .replace(/\s+/g, " ");
  return `PERS:${norm(item.nom)}|${norm(item.prenom)}|${String(item.dateNaissance || "").trim()}`;
}

function computeLatestByAdherent(items) {
  const map = new Map();
  items.forEach((item) => {
    const key = normalizeIdentityKey(item);
    const currentLatest = map.get(key);
    if (!currentLatest || getTimestampMs(item) >= getTimestampMs(currentLatest)) {
      map.set(key, item);
    }
  });

  const latestIds = new Set();
  map.forEach((latestItem) => {
    if (latestItem && latestItem.id) latestIds.add(latestItem.id);
  });
  return latestIds;
}

function isPaymentReceived(item) {
  const mode = item.modePaiement || "Virement";
  if (mode === "Virement") return Boolean(item.virementRecu);
  if (mode === "Chèque") return Boolean(item.chequeRecu);
  if (mode === "Espèces") return Boolean(item.especesRecu);
  return Boolean(item.virementRecu || item.chequeRecu || item.especesRecu);
}

function getPaymentStatusBadgeHtml(item) {
  const mode = item.modePaiement || "Virement";
  const received = isPaymentReceived(item);
  const chequePose = Boolean(item.chequePoseBanque);

  const lines = [];

  if (received) {
    lines.push(
      `<span style="display:inline-block; background:#15803d; color:#fff; font-weight:700; font-size:0.75rem; padding:0.18rem 0.48rem; border-radius:999px;">✓ VALIDÉ COMPLÈTEMENT</span>`
    );
  } else {
    lines.push(
      `<span style="display:inline-block; background:#fef3c7; color:#92400e; border:1px solid #f59e0b; font-weight:700; font-size:0.75rem; padding:0.18rem 0.48rem; border-radius:999px;">⏳ Paiement à réceptionner</span>`
    );
  }

  if (mode === "Virement") {
    lines.push(
      `<div style="margin-top:0.25rem; font-size:0.78rem;">Virement reçu : <strong>${item.virementRecu ? "OUI" : "NON"}</strong></div>`
    );
  } else if (mode === "Chèque") {
    lines.push(
      `<div style="margin-top:0.25rem; font-size:0.78rem;">Chèque reçu : <strong>${item.chequeRecu ? "OUI" : "NON"}</strong></div>`
    );
    if (chequePose) {
      lines.push(
        `<span style="display:inline-block; margin-top:0.25rem; background:#dbeafe; color:#1e40af; border:1px solid #60a5fa; font-weight:700; font-size:0.74rem; padding:0.15rem 0.45rem; border-radius:999px;">🏦 Chèque posé à la banque</span>`
      );
    } else if (item.chequeRecu) {
      lines.push(
        `<span style="display:inline-block; margin-top:0.25rem; background:#fae8ff; color:#86198f; border:1px solid #e879f9; font-weight:700; font-size:0.74rem; padding:0.15rem 0.45rem; border-radius:999px;">📌 Chèque à poser à la banque</span>`
      );
    } else {
      lines.push(
        `<div style="margin-top:0.2rem; font-size:0.76rem;" class="hint">Chèque posé banque : NON</div>`
      );
    }
  } else if (mode === "Espèces") {
    lines.push(
      `<div style="margin-top:0.25rem; font-size:0.78rem;">Espèces reçu : <strong>${item.especesRecu ? "OUI" : "NON"}</strong></div>`
    );
  }

  return lines.join("");
}

function getPaymentPlainText(item) {
  const mode = item.modePaiement || "Virement";
  const valideTxt = isPaymentReceived(item) ? "VALIDÉ COMPLÈTEMENT" : "EN ATTENTE PAIEMENT";
  if (mode === "Virement") {
    return `${valideTxt} | Virement reçu: ${item.virementRecu ? "OUI" : "NON"}`;
  }
  if (mode === "Chèque") {
    return `${valideTxt} | Chèque reçu: ${item.chequeRecu ? "OUI" : "NON"} | Chèque posé banque: ${item.chequePoseBanque ? "OUI" : "NON"}`;
  }
  return `${valideTxt} | Espèces reçu: ${item.especesRecu ? "OUI" : "NON"}`;
}

function parseAmount(montantStr) {
  if (!montantStr) return 0;
  const cleaned = String(montantStr)
    .replace(/[^\d,.-]/g, "")
    .replace(",", ".");
  const val = parseFloat(cleaned);
  return Number.isNaN(val) ? 0 : val;
}

function formatDateDisplay(item) {
  const ms = getTimestampMs(item);
  if (ms > 0) {
    return new Date(ms).toLocaleDateString("fr-FR");
  }
  return item.faitLe || "—";
}

function hasPractice(item, keyword) {
  const acts = Array.isArray(item.activites) ? item.activites : [];
  const target = keyword.toLowerCase();
  return acts.some((a) => String(a || "").toLowerCase().includes(target));
}

function getPracticesSummary(item) {
  const flags = [
    hasPractice(item, "gravel") ? "Gravel" : null,
    hasPractice(item, "cyclo") ? "Cyclo" : null,
    hasPractice(item, "vtt") ? "VTT" : null,
    hasPractice(item, "efv") ? "EFV (7+ ans)" : null
  ].filter(Boolean);
  return flags.length > 0 ? flags.join(" • ") : "Aucune";
}

function getHealthAndEngagementsSummary(item) {
  const parts = [];
  if (item.estMineur) {
    parts.push("Mineur (Auth. parentale)");
    if (item.questionnaireSanteJeune) {
      parts.push(`Quest. jeune: ${item.questionnaireSanteJeune.resultat || "—"}`);
    }
  } else {
    parts.push(`Quest. adulte: ${item.questionnaireSanteAdulte ? "OUI" : "NON"}`);
  }
  parts.push(
    `Assureur:${item.noticeAssureur || "—"} • Honorab:${item.honorabilite || "—"} • Image:${item.droitImage || "—"} • Code:${item.respectCodeStatuts || "—"} • Règl:${item.respectReglement || "—"} • Coord:${item.commCoordonnees || "—"}`
  );
  if (item.validationSansModification) {
    parts.push("Sans modif");
  }
  return parts.join(" | ");
}

// ============================================================================
// 4. CHARGEMENT DES DOSSIERS
// ============================================================================
async function loadInscriptions() {
  if (adminStatusEl) {
    adminStatusEl.textContent = "Chargement des dossiers 2027...";
    adminStatusEl.className = "status-msg";
  }

  const deletedIds = getDeletedIdsSet();

  try {
    let items = [];
    if (db) {
      const snap = await getDocs(collection(db, COLLECTION_NAME));
      items = snap.docs
        .filter((d) => !deletedIds.has(d.id))
        .map((d) => ({ id: d.id, ...d.data() }));
    }

    try {
      const localList = JSON.parse(localStorage.getItem(LOCAL_STORAGE_KEY) || "[]");
      if (Array.isArray(localList)) {
        const existingIds = new Set(items.map((x) => x.id));
        localList.forEach((loc) => {
          if (!existingIds.has(loc.id) && !deletedIds.has(loc.id)) {
            items.push(loc);
          }
        });
      }
    } catch (_) {}

    items.sort((a, b) => getTimestampMs(b) - getTimestampMs(a));

    allInscriptions = items;
    latestIdByAdherent = computeLatestByAdherent(allInscriptions);

    updateStats(allInscriptions);
    renderTable(getFilteredInscriptions());

    if (adminStatusEl) {
      adminStatusEl.textContent = `${allInscriptions.length} dossier(s) chargé(s).`;
      adminStatusEl.className = "status-msg ok";
    }
  } catch (err) {
    console.error("Erreur chargement inscriptions :", err);
    if (adminStatusEl) {
      adminStatusEl.textContent = "Erreur chargement : " + err.message;
      adminStatusEl.className = "status-msg err";
    }
  }
}

function updateStats(list) {
  if (statTotalEl) statTotalEl.textContent = String(list.length);

  const efvCount = list.filter(
    (x) => Boolean(x.efvMineur) || hasPractice(x, "efv")
  ).length;
  if (statEfvEl) statEfvEl.textContent = String(efvCount);

  const validesCount = list.filter((x) => isPaymentReceived(x)).length;
  if (statValidesEl) statValidesEl.textContent = String(validesCount);

  const totalEur = list.reduce((acc, x) => acc + parseAmount(x.montantTotal), 0);
  if (statMontantEl) {
    statMontantEl.textContent = totalEur.toFixed(2).replace(".", ",") + " €";
  }
}

function getFilteredInscriptions() {
  const q = (searchInputEl?.value || "").trim().toLowerCase();
  const typeFilter = filterTypeEl?.value || "ALL";
  const payFilter = filterPaiementEl?.value || "ALL";

  return allInscriptions.filter((item) => {
    if (typeFilter !== "ALL" && item.typeInscription !== typeFilter) return false;

    const received = isPaymentReceived(item);
    const isCheque = (item.modePaiement || "Virement") === "Chèque";

    if (payFilter === "VALIDE" && !received) return false;
    if (payFilter === "EN_ATTENTE" && received) return false;
    if (payFilter === "CHEQUE_A_POSER" && !(isCheque && item.chequeRecu && !item.chequePoseBanque)) {
      return false;
    }
    if (payFilter === "CHEQUE_POSE" && !(isCheque && item.chequePoseBanque)) return false;

    if (q) {
      const hay = [
        item.nom,
        item.prenom,
        item.email,
        item.telephone,
        item.numLicence,
        item.ville,
        item.formuleCotisation,
        item.modePaiement,
        getPracticesSummary(item)
      ]
        .join(" ")
        .toLowerCase();
      if (!hay.includes(q)) return false;
    }

    return true;
  });
}

// ============================================================================
// 5. AFFICHAGE TABLEAU, MISE À JOUR PAIEMENT & SUPPRESSION DÉFINITIVE
// ============================================================================
function renderTable(rows) {
  if (!tbodyEl) return;

  if (!rows || rows.length === 0) {
    tbodyEl.innerHTML = `<tr><td colspan="11" style="text-align:center; padding:1.25rem;">Aucun dossier trouvé.</td></tr>`;
    return;
  }

  tbodyEl.innerHTML = rows
    .map((item) => {
      const isLatestForPerson = latestIdByAdherent.has(item.id);
      const rowStyle = isLatestForPerson
        ? "background:#dcfce7; border-left:4px solid #16a34a;"
        : "";
      const latestBadge = isLatestForPerson
        ? `<span style="display:inline-block; margin-left:0.35rem; background:#16a34a; color:#fff; font-size:0.7rem; font-weight:700; padding:0.1rem 0.42rem; border-radius:999px;">Plus récente</span>`
        : "";

      const statutAge = item.estMineur ? "Mineur" : "Adulte / Non-mineur";
      const formuleCourt = `${item.formuleCotisation || "—"} (${item.formuleBraquet || "PB"}${
        item.abonnementRevue ? " + Revue 35€" : ""
      })`;

      return `
        <tr style="${rowStyle}">
          <td>${formatDateDisplay(item)}</td>
          <td>${item.typeInscription || "Nouvelle adhésion"}${latestBadge}</td>
          <td>${item.numLicence || "—"}</td>
          <td><strong>${(item.nom || "").toUpperCase()}</strong> ${item.prenom || ""}<br/><small class="hint">${item.email || ""}</small></td>
          <td>${statutAge}<br/><small class="hint">${item.dateNaissance || "—"}</small></td>
          <td>${getPracticesSummary(item)}</td>
          <td>${formuleCourt}</td>
          <td><strong>${item.montantTotal || "0,00 €"}</strong><br/><small class="hint">${item.modePaiement || ""}</small></td>
          <td>${getPaymentStatusBadgeHtml(item)}</td>
          <td><small>${getHealthAndEngagementsSummary(item)}</small></td>
          <td style="white-space:nowrap;">
            <button type="button" class="btn btn-outline btn-detail" data-id="${item.id}" style="padding:0.25rem 0.55rem; min-height:32px; font-size:0.8rem;">Voir / Paiement</button>
            <button type="button" class="btn btn-outline btn-delete" data-id="${item.id}" style="padding:0.25rem 0.55rem; min-height:32px; font-size:0.8rem; color:#b91c1c; border-color:#fca5a5;">Suppr.</button>
          </td>
        </tr>
      `;
    })
    .join("");

  tbodyEl.querySelectorAll(".btn-detail").forEach((btn) => {
    btn.addEventListener("click", () => {
      const found = allInscriptions.find((x) => x.id === btn.dataset.id);
      if (found) openDetailModal(found);
    });
  });

  tbodyEl.querySelectorAll(".btn-delete").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const id = btn.dataset.id;
      const found = allInscriptions.find((x) => x.id === id);
      const label = found ? `${found.nom || ""} ${found.prenom || ""}`.trim() : id;
      if (!confirm(`Supprimer définitivement le dossier de ${label} ?`)) return;

      btn.disabled = true;
      try {
        if (db && !String(id).startsWith("local_")) {
          await deleteDoc(doc(db, COLLECTION_NAME, id));
        }

        addDeletedId(id);

        const localList = JSON.parse(localStorage.getItem(LOCAL_STORAGE_KEY) || "[]");
        if (Array.isArray(localList)) {
          const nextLocal = localList.filter((x) => x.id !== id);
          localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(nextLocal));
        }

        allInscriptions = allInscriptions.filter((x) => x.id !== id);
        latestIdByAdherent = computeLatestByAdherent(allInscriptions);
        updateStats(allInscriptions);
        renderTable(getFilteredInscriptions());

        if (adminStatusEl) {
          adminStatusEl.textContent = `Dossier supprimé définitivement (${label}).`;
          adminStatusEl.className = "status-msg ok";
        }
      } catch (err) {
        console.error("Échec suppression Firestore :", err);
        btn.disabled = false;
        if (adminStatusEl) {
          adminStatusEl.textContent = `Suppression impossible dans Firestore : ${err.message}`;
          adminStatusEl.className = "status-msg err";
        }
        alert(
          `La suppression dans la base de données a échoué (${err.message}).\nVérifiez que "allow delete" est bien publié dans les règles Firestore.`
        );
      }
    });
  });
}

function openDetailModal(item) {
  if (!detailModalEl || !detailBodyEl) return;

  const mode = item.modePaiement || "Virement";

  const authBlock = item.autorisationParentale
    ? `
      <h3>Autorisation parentale pour les mineurs</h3>
      <ul>
        <li>Activités encadrées (jamais seul) : <strong>${item.autorisationParentale.activitesEncadrees || "—"}</strong></li>
        <li>Soins d'urgence / hospitalisation (PSC1 ou SST) : <strong>${item.autorisationParentale.soinsUrgence || "—"}</strong></li>
        <li>Trajet autonome point RDV : <strong>${item.autorisationParentale.trajetAutonome || "—"}</strong></li>
        <li>Trajets véhicule encadrant EFV : <strong>${item.autorisationParentale.vehiculeEncadrant || "—"}</strong></li>
        <li>Déclaration honneur / santé / règlements : <strong>${item.autorisationParentale.honneurSanteReglements || "—"}</strong></li>
      </ul>
    `
    : `<p class="hint">Non-mineur : autorisation parentale mineur non applicable.</p>`;

  const healthBlock = item.estMineur
    ? item.questionnaireSanteJeune
      ? `
        <h3>Questionnaire santé jeune (EFV — Mineur)</h3>
        <p>Résultat : <strong>${item.questionnaireSanteJeune.resultat || "—"}</strong> • Attestation sur l'honneur : <strong>${item.questionnaireSanteJeune.attestationHonneur || "—"}</strong></p>
      `
      : `<p class="hint">Mineur sans pratique EFV sélectionnée : questionnaire santé jeune non requis.</p>`
    : `
      <h3>Questionnaire santé adulte</h3>
      <p>Case cochée : <strong>${item.questionnaireSanteAdulte ? "OUI" : "NON"}</strong></p>
    `;

  const sigHtml = item.signatureDataUrl
    ? `<div style="margin-top:0.75rem;"><strong>Signature :</strong><br/><img src="${item.signatureDataUrl}" alt="Signature" style="max-width:340px; border:1px solid #cbd5e1; border-radius:6px; background:#fff; margin-top:0.25rem;" /></div>`
    : "";

  detailBodyEl.innerHTML = `
    <h2>${(item.nom || "").toUpperCase()} ${item.prenom || ""}</h2>
    <p><strong>Type :</strong> ${item.typeInscription || "—"} • <strong>N° Licence :</strong> ${item.numLicence || "—"} • <strong>Validation sans modif :</strong> ${item.validationSansModification ? "OUI" : "NON"}</p>
    <p><strong>Naissance :</strong> ${item.dateNaissance || "—"} (${item.estMineur ? "Mineur" : "Non-mineur"}) • <strong>Tél :</strong> ${item.telephone || "—"} • <strong>Email :</strong> ${item.email || "—"}</p>
    <p><strong>Adresse :</strong> ${item.adresse || "—"}, ${item.codePostal || ""} ${item.ville || ""}</p>
    <p><strong>Pratiques :</strong> ${getPracticesSummary(item)}</p>
    <p><strong>Formule :</strong> ${item.formuleCotisation || "—"} • <strong>Braquet :</strong> ${item.formuleBraquet || "—"} • <strong>Revue fédérale :</strong> ${item.abonnementRevue ? "OUI (+35,00 €)" : "NON"} • <strong>Total :</strong> <strong>${item.montantTotal || "0,00 €"}</strong></p>

    <div class="info-box" style="margin:1rem 0;">
      <h3>Suivi du paiement — Mode : ${mode}</h3>
      <div class="checkbox-group" style="display:flex; flex-direction:column; gap:0.5rem; margin-top:0.4rem;">
        <label>
          <input type="checkbox" id="modalVirementRecu" ${item.virementRecu ? "checked" : ""} />
          <span>Virement reçu</span>
        </label>
        <label>
          <input type="checkbox" id="modalChequeRecu" ${item.chequeRecu ? "checked" : ""} />
          <span>Chèque reçu</span>
        </label>
        <label>
          <input type="checkbox" id="modalChequePoseBanque" ${item.chequePoseBanque ? "checked" : ""} />
          <span>Chèque posé à la banque</span>
        </label>
        <label>
          <input type="checkbox" id="modalEspecesRecu" ${item.especesRecu ? "checked" : ""} />
          <span>Paiement espèces reçu</span>
        </label>
      </div>
      <div style="margin-top:0.75rem; display:flex; align-items:center; gap:0.6rem; flex-wrap:wrap;">
        <button type="button" id="btnSavePaymentStatus" class="btn btn-primary">Enregistrer l'état du paiement</button>
        <span id="modalPaymentStatusMsg" class="status-msg"></span>
      </div>
    </div>

    ${
      item.rep1Nom || item.rep1Prenom
        ? `<p><strong>Représentant légal :</strong> ${item.rep1Nom || ""} ${item.rep1Prenom || ""} (${item.rep1DateNaissance || "—"})</p>`
        : ""
    }
    ${authBlock}
    ${healthBlock}
    <h3>Déclarations & Engagements</h3>
    <ul>
      <li>Notice assureur : <strong>${item.noticeAssureur || "—"}</strong></li>
      <li>Honorabilité : <strong>${item.honorabilite || "—"}</strong></li>
      <li>Droit à l'image : <strong>${item.droitImage || "—"}</strong></li>
      <li>Respect Code de la route / statuts / règlements : <strong>${item.respectCodeStatuts || "—"}</strong></li>
      <li>Respect règlement intérieur : <strong>${item.respectReglement || "—"}</strong></li>
      <li>Communication coordonnées : <strong>${item.commCoordonnees || "—"}</strong></li>
    </ul>
    <p><strong>Fait à :</strong> ${item.faitA || "—"} <strong>le :</strong> ${item.faitLe || "—"}</p>
    ${sigHtml}
  `;

  detailModalEl.style.display = "flex";

  const btnSavePayment = document.getElementById("btnSavePaymentStatus");
  const modalMsgEl = document.getElementById("modalPaymentStatusMsg");

  if (btnSavePayment) {
    btnSavePayment.addEventListener("click", async () => {
      const updatedFields = {
        virementRecu: Boolean(document.getElementById("modalVirementRecu")?.checked),
        chequeRecu: Boolean(document.getElementById("modalChequeRecu")?.checked),
        chequePoseBanque: Boolean(document.getElementById("modalChequePoseBanque")?.checked),
        especesRecu: Boolean(document.getElementById("modalEspecesRecu")?.checked),
        updatedAt: new Date().toISOString()
      };

      btnSavePayment.disabled = true;
      try {
        let firestoreSaved = false;
        if (db && !String(item.id).startsWith("local_")) {
          try {
            await updateDoc(doc(db, COLLECTION_NAME, item.id), updatedFields);
            firestoreSaved = true;
          } catch (fsErr) {
            console.warn("Firestore updateDoc refusé :", fsErr);
          }
        }

        const localList = JSON.parse(localStorage.getItem(LOCAL_STORAGE_KEY) || "[]");
        if (Array.isArray(localList)) {
          const idx = localList.findIndex((x) => x.id === item.id);
          if (idx !== -1) {
            localList[idx] = { ...localList[idx], ...updatedFields };
          } else {
            localList.push({ ...item, ...updatedFields });
          }
          localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(localList));
        }

        Object.assign(item, updatedFields);
        updateStats(allInscriptions);
        renderTable(getFilteredInscriptions());

        if (modalMsgEl) {
          if (firestoreSaved) {
            modalMsgEl.textContent = "État du paiement enregistré dans Firestore.";
            modalMsgEl.className = "status-msg ok";
          } else {
            modalMsgEl.textContent =
              "Enregistré localement uniquement (Firestore a refusé updateDoc : vérifiez les règles Firestore).";
            modalMsgEl.className = "status-msg err";
          }
        }
      } catch (err) {
        console.error("Erreur mise à jour paiement :", err);
        if (modalMsgEl) {
          modalMsgEl.textContent = "Erreur : " + err.message;
          modalMsgEl.className = "status-msg err";
        }
      } finally {
        btnSavePayment.disabled = false;
      }
    });
  }
}

if (btnCloseModalEl && detailModalEl) {
  btnCloseModalEl.addEventListener("click", () => {
    detailModalEl.style.display = "none";
  });
  detailModalEl.addEventListener("click", (e) => {
    if (e.target === detailModalEl) detailModalEl.style.display = "none";
  });
}

// ============================================================================
// 6. EXPORT EXCEL (.XLSX)
// ============================================================================
function ensureXlsxLoaded() {
  return new Promise((resolve, reject) => {
    if (window.XLSX) {
      resolve(window.XLSX);
      return;
    }
    const existing = document.querySelector('script[data-xlsx-loader="1"]');
    if (existing) {
      existing.addEventListener("load", () => resolve(window.XLSX));
      existing.addEventListener("error", () => reject(new Error("Impossible de charger SheetJS.")));
      return;
    }
    const script = document.createElement("script");
    script.src = XLSX_CDN_URL;
    script.async = true;
    script.dataset.xlsxLoader = "1";
    script.onload = () => {
      if (window.XLSX) resolve(window.XLSX);
      else reject(new Error("SheetJS indisponible après chargement."));
    };
    script.onerror = () => reject(new Error("Échec du chargement de SheetJS."));
    document.head.appendChild(script);
  });
}

function buildExportRows(rows) {
  return rows.map((item) => ({
    Date_Inscription: formatDateDisplay(item),
    Inscription_Plus_Recente: latestIdByAdherent.has(item.id) ? "OUI" : "NON",
    Dossier_Valide_Completement: isPaymentReceived(item) ? "OUI" : "NON",
    Type_Dossier: item.typeInscription || "Nouvelle adhésion",
    Validation_Sans_Modif: item.validationSansModification ? "OUI" : "NON",
    Num_Licence: item.numLicence || "",
    Nom: item.nom || "",
    Prenom: item.prenom || "",
    Date_Naissance: item.dateNaissance || "",
    Est_Mineur: item.estMineur ? "OUI" : "NON",
    Email: item.email || "",
    Telephone: item.telephone || "",
    Adresse: item.adresse || "",
    Code_Postal: item.codePostal || "",
    Ville: item.ville || "",
    Pratique_Gravel: hasPractice(item, "gravel") ? "OUI" : "NON",
    Pratique_Cyclo: hasPractice(item, "cyclo") ? "OUI" : "NON",
    Pratique_VTT: hasPractice(item, "vtt") ? "OUI" : "NON",
    Pratique_EFV_7_ans_et_plus: hasPractice(item, "efv") ? "OUI" : "NON",
    Formule_Cotisation: item.formuleCotisation || "",
    Formule_Braquet: item.formuleBraquet || "",
    Abonnement_Revue_35E: item.abonnementRevue ? "OUI" : "NON",
    Montant_Total: item.montantTotal || "",
    Mode_Paiement: item.modePaiement || "",
    Virement_Recu: item.virementRecu ? "OUI" : "NON",
    Cheque_Recu: item.chequeRecu ? "OUI" : "NON",
    Cheque_Pose_Banque: item.chequePoseBanque ? "OUI" : "NON",
    Especes_Recu: item.especesRecu ? "OUI" : "NON",
    Suivi_Paiement_Resume: getPaymentPlainText(item),
    Representant_Nom: item.rep1Nom || "",
    Representant_Prenom: item.rep1Prenom || "",
    Representant_Date_Naissance: item.rep1DateNaissance || "",
    Auth_Parentale_Activites: item.autorisationParentale?.activitesEncadrees || "",
    Auth_Parentale_Soins_Urgence: item.autorisationParentale?.soinsUrgence || "",
    Auth_Parentale_Trajet_Autonome: item.autorisationParentale?.trajetAutonome || "",
    Auth_Parentale_Vehicule_Encadrant: item.autorisationParentale?.vehiculeEncadrant || "",
    Auth_Parentale_Honneur_Sante: item.autorisationParentale?.honneurSanteReglements || "",
    Questionnaire_Sante_Jeune: item.questionnaireSanteJeune?.resultat || "",
    Attestation_Honneur_Jeune: item.questionnaireSanteJeune?.attestationHonneur || "",
    Questionnaire_Sante_Adulte: item.estMineur
      ? ""
      : item.questionnaireSanteAdulte
        ? "OUI"
        : "NON",
    Notice_Assureur: item.noticeAssureur || "",
    Honorabilite: item.honorabilite || "",
    Droit_Image: item.droitImage || "",
    Respect_Code_Statuts: item.respectCodeStatuts || "",
    Respect_Reglement: item.respectReglement || "",
    Comm_Coordonnees: item.commCoordonnees || "",
    Fait_A: item.faitA || "",
    Fait_Le: item.faitLe || ""
  }));
}

async function handleExportXlsx() {
  const rowsToExport = getFilteredInscriptions();
  if (!rowsToExport || rowsToExport.length === 0) {
    alert("Aucune donnée à exporter.");
    return;
  }

  try {
    const XLSX = await ensureXlsxLoaded();
    const sheetData = buildExportRows(rowsToExport);
    const worksheet = XLSX.utils.json_to_sheet(sheetData);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, "Inscriptions_2027");
    XLSX.writeFile(workbook, "CCRV41_Inscriptions_2027.xlsx");
  } catch (err) {
    console.error("Erreur export Excel :", err);
    alert("Erreur lors de l'export Excel : " + err.message);
  }
}

// ============================================================================
// 7. ÉVÉNEMENTS & INITIALISATION
// ============================================================================
[searchInputEl, filterTypeEl, filterPaiementEl].forEach((el) => {
  if (!el) return;
  el.addEventListener("input", () => renderTable(getFilteredInscriptions()));
  el.addEventListener("change", () => renderTable(getFilteredInscriptions()));
});

if (btnRefreshEl) {
  btnRefreshEl.addEventListener("click", loadInscriptions);
}

if (btnExportXlsxEl) {
  btnExportXlsxEl.addEventListener("click", handleExportXlsx);
}

loadInscriptions();
