import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getFirestore,
  collection,
  getDocs,
  doc,
  deleteDoc,
  writeBatch,
  query,
  orderBy
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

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

// ============================================================================
// 2. MOT DE PASSE DE L'ESPACE BUREAU & MODÈLE PDF OFFICIEL
// ============================================================================
const BUREAU_PASSWORD = "CCRV41";
const TEMPLATE_PDF_URL = "./declaration-licencie-2027.pdf";

const isFirebaseConfigured = Boolean(firebaseConfig.apiKey && firebaseConfig.projectId);
let db = null;
if (isFirebaseConfigured) {
  const app = initializeApp(firebaseConfig);
  db = getFirestore(app);
}

let allDossiers = [];
let selectedDocIds = new Set();

const loginSection = document.getElementById("loginSection");
const dashboardSection = document.getElementById("dashboardSection");
const loginError = document.getElementById("loginError");

if (sessionStorage.getItem("ccrv41_admin_auth") === "1") {
  openDashboard();
}

document.getElementById("loginForm").addEventListener("submit", (e) => {
  e.preventDefault();
  const pass = document.getElementById("adminPass").value.trim();
  if (pass === BUREAU_PASSWORD.trim()) {
    loginError.textContent = "";
    sessionStorage.setItem("ccrv41_admin_auth", "1");
    openDashboard();
  } else {
    loginError.textContent = "Mot de passe incorrect.";
  }
});

document.getElementById("btnLogout").addEventListener("click", () => {
  sessionStorage.removeItem("ccrv41_admin_auth");
  window.location.reload();
});

async function openDashboard() {
  loginSection.classList.remove("active");
  dashboardSection.classList.add("active");
  await loadDossiers();
}

async function loadDossiers() {
  const tbody = document.getElementById("dossiersBody");
  tbody.innerHTML = '<tr><td colspan="9">Chargement en cours...</td></tr>';

  try {
    if (isFirebaseConfigured && db) {
      const q = query(collection(db, "inscriptions_2027"), orderBy("createdAt", "desc"));
      const snap = await getDocs(q);
      allDossiers = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    } else {
      allDossiers = JSON.parse(localStorage.getItem("ccrv41_adherents_demo") || "[]");
    }

    const validIds = new Set(allDossiers.map((d) => d.id));
    selectedDocIds = new Set([...selectedDocIds].filter((id) => validIds.has(id)));

    renderTable();
  } catch (err) {
    console.error(err);
    tbody.innerHTML = `<tr><td colspan="9">Erreur de chargement : ${err.message}</td></tr>`;
  }
}

function parsePrice(str) {
  if (!str) return 0;
  const cleaned = String(str).replace(/[^0-9,.-]/g, "").replace(",", ".");
  return parseFloat(cleaned) || 0;
}

function formatDateFr(isoDate) {
  if (!isoDate) return "";
  const parts = String(isoDate).split("-");
  if (parts.length === 3) return `${parts[2]}/${parts[1]}/${parts[0]}`;
  return isoDate;
}

// ============================================================================
// GESTION DES DOUBLONS, DATE DE SAISIE ET RÉFÉRENCE LA PLUS RÉCENTE
// ============================================================================
function getPersonKey(d) {
  const nom = (d.nom || "").trim().toUpperCase();
  const prenom = (d.prenom || "").trim().toUpperCase();
  const dob = (d.dateNaissance || "").trim();
  if (nom || prenom || dob) {
    return `${nom}|${prenom}|${dob}`;
  }
  const lic = (d.numLicence || "").trim().toUpperCase();
  const mail = (d.email || "").trim().toLowerCase();
  return lic || mail || d.id;
}

function getEntryTimestamp(d) {
  if (d.createdAt) {
    if (typeof d.createdAt.toDate === "function") {
      return d.createdAt.toDate().getTime();
    }
    if (typeof d.createdAt.seconds === "number") {
      return d.createdAt.seconds * 1000;
    }
    const t = new Date(d.createdAt).getTime();
    if (!Number.isNaN(t)) return t;
  }
  if (d.faitLe) {
    const t = new Date(d.faitLe).getTime();
    if (!Number.isNaN(t)) return t;
  }
  return 0;
}

function formatSaisieDateTime(d) {
  const ts = getEntryTimestamp(d);
  if (ts > 0) {
    const dt = new Date(ts);
    const datePart = dt.toLocaleDateString("fr-FR");
    const timePart = dt.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
    return `${datePart} à ${timePart}`;
  }
  return formatDateFr(d.faitLe) || "—";
}

function enrichDossiersWithDuplicates(list) {
  const groups = new Map();

  list.forEach((d) => {
    const key = getPersonKey(d);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(d);
  });

  const latestByKey = new Map();
  const countByKey = new Map();

  groups.forEach((items, key) => {
    countByKey.set(key, items.length);
    const sorted = [...items].sort((a, b) => getEntryTimestamp(b) - getEntryTimestamp(a));
    latestByKey.set(key, sorted[0]?.id);
  });

  return list.map((d) => {
    const key = getPersonKey(d);
    const totalSamePerson = countByKey.get(key) || 1;
    const isDuplicateGroup = totalSamePerson > 1;
    const isLatestReference = latestByKey.get(key) === d.id;

    return {
      ...d,
      _personKey: key,
      _duplicateCount: totalSamePerson,
      _isDuplicateGroup: isDuplicateGroup,
      _isLatestReference: isLatestReference,
      _saisieLabel: formatSaisieDateTime(d)
    };
  });
}

function getFilteredDossiers() {
  const qText = (document.getElementById("filterSearch").value || "").toLowerCase().trim();
  const fType = document.getElementById("filterType").value;
  const fPay = document.getElementById("filterPaiement").value;

  return allDossiers.filter((d) => {
    if (fType && d.typeInscription !== fType) return false;
    if (fPay && d.modePaiement !== fPay) return false;
    if (qText) {
      const hay = `${d.nom || ""} ${d.prenom || ""} ${d.numLicence || ""} ${d.email || ""}`.toLowerCase();
      if (!hay.includes(qText)) return false;
    }
    return true;
  });
}

function updateBulkControls(visibleList) {
  const count = selectedDocIds.size;
  document.getElementById("selectedCountLabel").textContent = `${count} ligne(s) sélectionnée(s)`;
  document.getElementById("btnDeleteSelected").disabled = count === 0;

  const selectAllEl = document.getElementById("selectAllRows");
  if (!visibleList || visibleList.length === 0) {
    selectAllEl.checked = false;
    selectAllEl.indeterminate = false;
    return;
  }

  const visibleSelected = visibleList.filter((d) => selectedDocIds.has(d.id)).length;
  selectAllEl.checked = visibleSelected === visibleList.length;
  selectAllEl.indeterminate = visibleSelected > 0 && visibleSelected < visibleList.length;
}

function renderTable() {
  const enrichedAll = enrichDossiersWithDuplicates(allDossiers);
  const enrichedMap = new Map(enrichedAll.map((item) => [item.id, item]));

  const list = getFilteredDossiers().map((d) => enrichedMap.get(d.id) || d);
  const tbody = document.getElementById("dossiersBody");

  document.getElementById("statCount").textContent = list.length;
  document.getElementById("statRenewals").textContent = list.filter(
    (d) => d.typeInscription === "Renouvellement"
  ).length;

  const sum = list.reduce((acc, d) => acc + parsePrice(d.montantTotal), 0);
  document.getElementById("statTotal").textContent = sum.toFixed(2).replace(".", ",") + " €";

  if (list.length === 0) {
    tbody.innerHTML = '<tr><td colspan="9">Aucune inscription trouvée.</td></tr>';
    updateBulkControls([]);
    return;
  }

  tbody.innerHTML = list
    .map((d, idx) => {
      const acts = Array.isArray(d.activites) ? d.activites.join(", ") : "";
      const sigImg = d.signatureDataUrl
        ? `<img src="${d.signatureDataUrl}" alt="Signature" class="sig-thumb" />`
        : "—";
      const checkedAttr = selectedDocIds.has(d.id) ? "checked" : "";

      const duplicateBadge = d._isDuplicateGroup
        ? d._isLatestReference
          ? `<br/><span style="display:inline-block; margin-top:4px; background:#dcfce7; color:#166534; border:1px solid #86efac; border-radius:999px; padding:1px 7px; font-size:0.74rem; font-weight:700;">Référence récente (x${d._duplicateCount})</span>`
          : `<br/><span style="display:inline-block; margin-top:4px; background:#fef3c7; color:#92400e; border:1px solid #fcd34d; border-radius:999px; padding:1px 7px; font-size:0.74rem; font-weight:700;">Doublon (x${d._duplicateCount})</span>`
        : "";

      const saisieCell = d._isDuplicateGroup
        ? `<strong>${d._saisieLabel}</strong>${duplicateBadge}`
        : `<small>${d._saisieLabel}</small>`;

      const rowStyle =
        d._isDuplicateGroup && d._isLatestReference ? 'style="background:#f0fdf4;"' : "";

      return `
        <tr ${rowStyle}>
          <td style="text-align:center;">
            <input type="checkbox" class="row-select" data-doc-id="${d.id}" ${checkedAttr} />
          </td>
          <td>
            <strong>${(d.nom || "").toUpperCase()} ${d.prenom || ""}</strong><br/>
            <small>Né(e) le : ${formatDateFr(d.dateNaissance) || "—"}</small>
          </td>
          <td>
            Licence : <strong>${d.numLicence || "Nouveau"}</strong><br/>
            <small>${d.email || ""} • ${d.telephone || ""}</small>
          </td>
          <td>
            ${d.typeInscription || "—"}
            ${d.validationSansModification ? "<br/><small>✓ Sans modif.</small>" : ""}
          </td>
          <td>
            <small>Activités : ${acts || "—"}</small><br/>
            <small>Formule : ${d.formuleCotisation || "—"} (${d.formuleBraquet || ""})</small>
          </td>
          <td>
            <strong>${d.montantTotal || "0,00 €"}</strong><br/>
            <small>${d.modePaiement || "—"}</small>
          </td>
          <td>${saisieCell}</td>
          <td>${sigImg}</td>
          <td>
            <div class="action-group">
              <button type="button" class="btn-pdf" data-pdf-idx="${idx}">
                PDF Assurance
              </button>
              <button type="button" class="btn-delete" data-del-id="${d.id}">
                Supprimer
              </button>
            </div>
          </td>
        </tr>
      `;
    })
    .join("");

  tbody.querySelectorAll(".row-select").forEach((cb) => {
    cb.addEventListener("change", () => {
      const docId = cb.dataset.docId;
      if (cb.checked) selectedDocIds.add(docId);
      else selectedDocIds.delete(docId);
      updateBulkControls(list);
    });
  });

  tbody.querySelectorAll("[data-pdf-idx]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const dossier = list[Number(btn.dataset.pdfIdx)];
      if (dossier) generateInsurancePdf(dossier);
    });
  });

  tbody.querySelectorAll("[data-del-id]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const docId = btn.dataset.delId;
      const target = allDossiers.find((item) => item.id === docId);
      const label = target
        ? `${(target.nom || "").toUpperCase()} ${target.prenom || ""}`.trim()
        : docId;

      if (!confirm(`Supprimer définitivement l'inscription de ${label} ?`)) return;

      btn.disabled = true;
      await deleteDossiersByIds([docId]);
    });
  });

  updateBulkControls(list);
}

document.getElementById("selectAllRows").addEventListener("change", (e) => {
  const visibleList = getFilteredDossiers();
  if (e.target.checked) {
    visibleList.forEach((d) => selectedDocIds.add(d.id));
  } else {
    visibleList.forEach((d) => selectedDocIds.delete(d.id));
  }
  renderTable();
});

document.getElementById("btnDeleteSelected").addEventListener("click", async () => {
  const idsToDelete = [...selectedDocIds];
  if (idsToDelete.length === 0) return;

  if (!confirm(`Supprimer définitivement ${idsToDelete.length} inscription(s) sélectionnée(s) ?`)) {
    return;
  }

  const bulkBtn = document.getElementById("btnDeleteSelected");
  bulkBtn.disabled = true;
  await deleteDossiersByIds(idsToDelete);
});

async function deleteDossiersByIds(ids) {
  try {
    if (isFirebaseConfigured && db) {
      if (ids.length === 1) {
        await deleteDoc(doc(db, "inscriptions_2027", ids[0]));
      } else {
        const batch = writeBatch(db);
        ids.forEach((id) => {
          batch.delete(doc(db, "inscriptions_2027", id));
        });
        await batch.commit();
      }
    } else {
      const idSet = new Set(ids);
      const remaining = allDossiers.filter((d) => !idSet.has(d.id));
      localStorage.setItem("ccrv41_adherents_demo", JSON.stringify(remaining));
    }

    ids.forEach((id) => selectedDocIds.delete(id));
    allDossiers = allDossiers.filter((d) => !ids.includes(d.id));
    renderTable();
  } catch (err) {
    console.error("Erreur suppression Firestore :", err);
    alert("Erreur lors de la suppression : " + err.message);
    await loadDossiers();
  }
}

// ============================================================================
// GÉNÉRATION DU PDF SUR LE MODÈLE OFFICIEL VIA PDF-LIB
// ============================================================================
function splitDateParts(isoOrFrDate) {
  if (!isoOrFrDate) return { day: "", month: "", year: "" };
  const raw = String(isoOrFrDate).trim();

  const isoMatch = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoMatch) {
    return { year: isoMatch[1], month: isoMatch
