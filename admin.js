import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getFirestore,
  collection,
  getDocs,
  deleteDoc,
  doc
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

// ============================================================================
// 0. VÉRIFICATION D'ACCÈS ESPACE BUREAU
// ============================================================================
const ADMIN_ACCESS_CODE = "CCRV41-2027";
const ADMIN_SESSION_KEY = "ccrv41_admin_unlocked";

if (sessionStorage.getItem(ADMIN_SESSION_KEY) !== "1") {
  const saisie = window.prompt("Accès Espace Bureau — Veuillez saisir le code :");
  if (saisie === ADMIN_ACCESS_CODE) {
    sessionStorage.setItem(ADMIN_SESSION_KEY, "1");
  } else {
    alert("Code incorrect. Redirection vers l'espace public.");
    window.location.replace("index.html");
    throw new Error("Accès refusé à l'Espace Bureau.");
  }
}

const btnLockAdminEl = document.getElementById("btnLockAdmin");
if (btnLockAdminEl) {
  btnLockAdminEl.addEventListener("click", () => {
    sessionStorage.removeItem(ADMIN_SESSION_KEY);
    window.location.href = "index.html";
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

const tbodyEl = document.querySelector("#inscriptionsTable tbody");
const searchInputEl = document.getElementById("searchAdherent");
const filterTypeEl = document.getElementById("filterType");
const filterEfvEl = document.getElementById("filterEfv");
const btnRefreshEl = document.getElementById("btnRefresh");
const btnExportXlsxEl = document.getElementById("btnExportXlsx") || document.getElementById("btnExportCsv");
const adminStatusEl = document.getElementById("adminStatus");

const statTotalEl = document.getElementById("statTotal");
const statEfvEl = document.getElementById("statEfv");
const statRenouvellementEl = document.getElementById("statRenouvellement");
const statMontantEl = document.getElementById("statMontant");

const detailModalEl = document.getElementById("detailModal");
const detailBodyEl = document.getElementById("detailModalBody");
const btnCloseModalEl = document.getElementById("btnCloseModal");

// ============================================================================
// 3. UTILITAIRES DE FORMATAGE & EXTRACTION
// ============================================================================
function parseAmount(montantStr) {
  if (!montantStr) return 0;
  const cleaned = String(montantStr)
    .replace(/[^\d,.-]/g, "")
    .replace(",", ".");
  const val = parseFloat(cleaned);
  return Number.isNaN(val) ? 0 : val;
}

function formatDateDisplay(item) {
  if (item.createdAt) {
    if (typeof item.createdAt.toDate === "function") {
      return item.createdAt.toDate().toLocaleDateString("fr-FR");
    }
    if (typeof item.createdAt.seconds === "number") {
      return new Date(item.createdAt.seconds * 1000).toLocaleDateString("fr-FR");
    }
    const d = new Date(item.createdAt);
    if (!Number.isNaN(d.getTime())) return d.toLocaleDateString("fr-FR");
  }
  if (item.faitLe) {
    const d = new Date(item.faitLe);
    if (!Number.isNaN(d.getTime())) return d.toLocaleDateString("fr-FR");
    return item.faitLe;
  }
  return "—";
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

function getHealthSummary(item) {
  const parts = [];
  if (item.estMineur) {
    parts.push("Mineur : Autorisation parentale renseignée");
    if (item.questionnaireSanteJeune) {
      parts.push(
        `Quest. jeune : ${item.questionnaireSanteJeune.resultat || "—"} (Attest. ${item.questionnaireSanteJeune.attestationHonneur || "—"})`
      );
    }
  } else {
    parts.push(
      `Quest. adulte : ${item.questionnaireSanteAdulte ? "Coché (attesté)" : "Non coché"}`
    );
  }
  if (item.validationSansModification) {
    parts.push("Validation sans modif");
  }
  return parts.join(" | ");
}

function getEngagementsSummary(item) {
  return [
    `Assureur:${item.noticeAssureur || "—"}`,
    `Honorab:${item.honorabilite || "—"}`,
    `Image:${item.droitImage || "—"}`,
    `Code/Statuts:${item.respectCodeStatuts || "—"}`,
    `Règl:${item.respectReglement || "—"}`,
    `Coord:${item.commCoordonnees || "—"}`
  ].join(" • ");
}

// ============================================================================
// 4. CHARGEMENT DES DOSSIERS
// ============================================================================
async function loadInscriptions() {
  if (adminStatusEl) {
    adminStatusEl.textContent = "Chargement des dossiers 2027...";
    adminStatusEl.className = "status-msg";
  }

  try {
    let items = [];
    if (db) {
      const snap = await getDocs(collection(db, COLLECTION_NAME));
      items = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    }

    try {
      const localList = JSON.parse(localStorage.getItem(LOCAL_STORAGE_KEY) || "[]");
      if (Array.isArray(localList)) {
        const existingIds = new Set(items.map((x) => x.id));
        localList.forEach((loc) => {
          if (!existingIds.has(loc.id)) items.push(loc);
        });
      }
    } catch (_) {}

    items.sort((a, b) => {
      const ta = a.createdAt?.seconds
        ? a.createdAt.seconds * 1000
        : new Date(a.createdAt || a.faitLe || 0).getTime() || 0;
      const tb = b.createdAt?.seconds
        ? b.createdAt.seconds * 1000
        : new Date(b.createdAt || b.faitLe || 0).getTime() || 0;
      return tb - ta;
    });

    allInscriptions = items;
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

  const renCount = list.filter((x) => x.typeInscription === "Renouvellement").length;
  if (statRenouvellementEl) statRenouvellementEl.textContent = String(renCount);

  const totalEur = list.reduce((acc, x) => acc + parseAmount(x.montantTotal), 0);
  if (statMontantEl) {
    statMontantEl.textContent = totalEur.toFixed(2).replace(".", ",") + " €";
  }
}

function getFilteredInscriptions() {
  const q = (searchInputEl?.value || "").trim().toLowerCase();
  const typeFilter = filterTypeEl?.value || "ALL";
  const efvFilter = filterEfvEl?.value || "ALL";

  return allInscriptions.filter((item) => {
    if (typeFilter !== "ALL" && item.typeInscription !== typeFilter) return false;

    const isEfv = Boolean(item.efvMineur) || hasPractice(item, "efv");
    if (efvFilter === "EFV" && !isEfv) return false;
    if (efvFilter === "NON_EFV" && isEfv) return false;

    if (q) {
      const hay = [
        item.nom,
        item.prenom,
        item.email,
        item.telephone,
        item.numLicence,
        item.ville,
        item.formuleCotisation,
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
// 5. AFFICHAGE TABLEAU & DÉTAIL MODALE
// ============================================================================
function renderTable(rows) {
  if (!tbodyEl) return;

  if (!rows || rows.length === 0) {
    tbodyEl.innerHTML = `<tr><td colspan="11" style="text-align:center; padding:1.25rem;">Aucun dossier trouvé.</td></tr>`;
    return;
  }

  tbodyEl.innerHTML = rows
    .map((item) => {
      const statutAge = item.estMineur ? "Mineur" : "Adulte / Non-mineur";
      const formuleCourt = `${item.formuleCotisation || "—"} (${item.formuleBraquet || "PB"}${
        item.abonnementRevue ? " + Revue 35€" : ""
      })`;

      return `
        <tr>
          <td>${formatDateDisplay(item)}</td>
          <td>${item.typeInscription || "Nouvelle adhésion"}</td>
          <td>${item.numLicence || "—"}</td>
          <td><strong>${(item.nom || "").toUpperCase()}</strong> ${item.prenom || ""}<br/><small class="hint">${item.email || ""}</small></td>
          <td>${statutAge}<br/><small class="hint">${item.dateNaissance || "—"}</small></td>
          <td>${getPracticesSummary(item)}</td>
          <td>${formuleCourt}</td>
          <td><strong>${item.montantTotal || "0,00 €"}</strong><br/><small class="hint">${item.modePaiement || ""}</small></td>
          <td><small>${getHealthSummary(item)}</small></td>
          <td><small>${getEngagementsSummary(item)}</small></td>
          <td style="white-space:nowrap;">
            <button type="button" class="btn btn-outline btn-detail" data-id="${item.id}" style="padding:0.25rem 0.55rem; min-height:32px; font-size:0.8rem;">Voir</button>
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
      if (!confirm(`Supprimer le dossier de ${label} ?`)) return;

      try {
        if (db && !String(id).startsWith("local_")) {
          await deleteDoc(doc(db, COLLECTION_NAME, id));
        }
        const localList = JSON.parse(localStorage.getItem(LOCAL_STORAGE_KEY) || "[]");
        if (Array.isArray(localList)) {
          const nextLocal = localList.filter((x) => x.id !== id);
          localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(nextLocal));
        }
        allInscriptions = allInscriptions.filter((x) => x.id !== id);
        updateStats(allInscriptions);
        renderTable(getFilteredInscriptions());
      } catch (err) {
        alert("Erreur suppression : " + err.message);
      }
    });
  });
}

function openDetailModal(item) {
  if (!detailModalEl || !detailBodyEl) return;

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
    <p><strong>Formule :</strong> ${item.formuleCotisation || "—"} • <strong>Braquet :</strong> ${item.formuleBraquet || "—"} • <strong>Revue fédérale :</strong> ${item.abonnementRevue ? "OUI (+35,00 €)" : "NON"} • <strong>Total :</strong> <strong>${item.montantTotal || "0,00 €"}</strong> • <strong>Paiement :</strong> ${item.modePaiement || "—"}</p>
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
[searchInputEl, filterTypeEl, filterEfvEl].forEach((el) => {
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
