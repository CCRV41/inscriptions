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

const COLLECTION_NAME = "inscriptions_2027";
const LOCAL_STORAGE_KEY = "ccrv41_adherents_demo";
const TOMBSTONE_STORAGE_KEY = "ccrv41_deleted_ids_2027";
const TEMPLATE_PDF_URL = "./declaration-licencie-2027.pdf";
const PDFLIB_CDN_URL = "https://unpkg.com/pdf-lib@1.17.1/dist/pdf-lib.min.js";

let db = null;
try {
  if (firebaseConfig.apiKey && firebaseConfig.projectId) {
    const app = initializeApp(firebaseConfig);
    db = getFirestore(app);
  }
} catch (firebaseInitErr) {
  console.error("Initialisation Firebase :", firebaseInitErr);
}

let allDossiers = [];
let selectedDocIds = new Set();

const loginSection = document.getElementById("loginSection");
const dashboardSection = document.getElementById("dashboardSection");
const adminPassInput = document.getElementById("adminPass");
const loginError = document.getElementById("loginError");

function showDashboardView() {
  if (loginSection) {
    loginSection.classList.remove("active");
    loginSection.style.display = "none";
  }
  if (dashboardSection) {
    dashboardSection.classList.add("active");
    dashboardSection.style.display = "block";
  }
}

function showLoginView() {
  if (dashboardSection) {
    dashboardSection.classList.remove("active");
    dashboardSection.style.display = "none";
  }
  if (loginSection) {
    loginSection.classList.add("active");
    loginSection.style.display = "block";
  }
  if (adminPassInput) {
    adminPassInput.value = "";
  }
}

window.addEventListener("ccrv41:admin-unlocked", () => {
  loadDossiers();
});

const btnLogout = document.getElementById("btnLogout");
if (btnLogout) {
  btnLogout.addEventListener("click", () => {
    allDossiers = [];
    selectedDocIds.clear();
    if (loginError) loginError.textContent = "";
    showLoginView();
  });
}

function getTombstoneIds() {
  try {
    const raw = JSON.parse(localStorage.getItem(TOMBSTONE_STORAGE_KEY) || "[]");
    return new Set(Array.isArray(raw) ? raw : []);
  } catch (_) {
    return new Set();
  }
}

function addTombstoneIds(ids) {
  try {
    const set = getTombstoneIds();
    ids.forEach((id) => set.add(id));
    localStorage.setItem(TOMBSTONE_STORAGE_KEY, JSON.stringify([...set]));
  } catch (_) {}
}

function removeTombstoneIds(ids) {
  try {
    const set = getTombstoneIds();
    ids.forEach((id) => set.delete(id));
    localStorage.setItem(TOMBSTONE_STORAGE_KEY, JSON.stringify([...set]));
  } catch (_) {}
}

function clearTombstones() {
  try {
    localStorage.removeItem(TOMBSTONE_STORAGE_KEY);
  } catch (_) {}
}

async function loadDossiers() {
  showDashboardView();
  const tbody = document.getElementById("dossiersBody");
  if (!tbody) return;
  tbody.innerHTML = '<tr><td colspan="9">Chargement en cours...</td></tr>';

  try {
    const deletedSet = getTombstoneIds();
    let loaded = [];

    if (db) {
      let snap;
      try {
        const q = query(collection(db, COLLECTION_NAME), orderBy("createdAt", "desc"));
        snap = await getDocs(q);
      } catch (_) {
        snap = await getDocs(collection(db, COLLECTION_NAME));
      }

      loaded = snap.docs.map((docSnap) => ({
        id: docSnap.id,
        ...docSnap.data()
      }));

      // Sécurité : si orderBy a filtré des documents sans createdAt, recharge la collection complète
      if (loaded.length === 0) {
        const allSnap = await getDocs(collection(db, COLLECTION_NAME));
        loaded = allSnap.docs.map((docSnap) => ({
          id: docSnap.id,
          ...docSnap.data()
        }));
      }
    } else {
      loaded = JSON.parse(localStorage.getItem(LOCAL_STORAGE_KEY) || "[]");
    }

    allDossiers = loaded.filter((d) => !deletedSet.has(d.id));
    allDossiers.sort((a, b) => getEntryTimestamp(b) - getEntryTimestamp(a));

    const validIds = new Set(allDossiers.map((d) => d.id));
    selectedDocIds = new Set([...selectedDocIds].filter((id) => validIds.has(id)));

    renderTable();
  } catch (err) {
    console.error("Erreur chargement dossiers :", err);
    tbody.innerHTML = `<tr><td colspan="9" style="color:#b91c1c;">Erreur de chargement Firestore : ${err.message}</td></tr>`;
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

function isYoungEfvDossier(d) {
  const estMineur = Boolean(
    d.estMineur ||
      d.efvMineur ||
      (d.formuleCotisation && String(d.formuleCotisation).toLowerCase().includes("efv")) ||
      (Array.isArray(d.activites) && d.activites.some((a) => String(a).toLowerCase().includes("efv"))) ||
      Boolean(d.ficheSanitaire || d.autorisationParentale || d.questionnaireSanteJeune || d.reglementEfvAccepte)
  );
  if (estMineur) return true;
  if (d.dateNaissance) {
    const birth = new Date(d.dateNaissance);
    if (!Number.isNaN(birth.getTime())) {
      const ref2027 = new Date("2027-01-01");
      let age = ref2027.getFullYear() - birth.getFullYear();
      const m = ref2027.getMonth() - birth.getMonth();
      if (m < 0 || (m === 0 && ref2027.getDate() < birth.getDate())) age--;
      if (age < 18) return true;
    }
  }
  return false;
}

// ============================================================================
// GESTION DES DOUBLONS / TRIPLONS, DATE DE SAISIE ET RÉFÉRENCE LA PLUS RÉCENTE
// ============================================================================
function getPersonKey(d) {
  const nom = (d.nom || "").trim().toUpperCase().replace(/\s+/g, " ");
  const prenom = (d.prenom || "").trim().toUpperCase().replace(/\s+/g, " ");
  const dob = (d.dateNaissance || "").trim();
  const lic = (d.numLicence || "").trim().toUpperCase().replace(/\s+/g, "");

  if (nom || prenom || dob || lic) {
    return `${nom}|${prenom}|${dob}|${lic}`;
  }
  const mail = (d.email || "").trim().toLowerCase();
  return mail || d.id;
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
  if (d.dateSignature) {
    const t = new Date(d.dateSignature).getTime();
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
  return formatDateFr(d.faitLe) || "Date non horodatée";
}

function getOccurrenceLabel(count) {
  if (count <= 1) return "";
  if (count === 2) return "Doublon (x2)";
  if (count === 3) return "Triplon (x3)";
  return `Multi-saisie (x${count})`;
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
      _saisieLabel: formatSaisieDateTime(d),
      _isYoungEfv: isYoungEfvDossier(d)
    };
  });
}

function getEnrichedFilteredDossiers() {
  const enrichedAll = enrichDossiersWithDuplicates(allDossiers);
  const enrichedMap = new Map(enrichedAll.map((item) => [item.id, item]));
  return getFilteredDossiers().map((d) => enrichedMap.get(d.id) || d);
}

function getFilteredDossiers() {
  const qText = (document.getElementById("filterSearch")?.value || "").toLowerCase().trim();
  const fType = document.getElementById("filterType")?.value || "";
  const fPay = document.getElementById("filterPaiement")?.value || "";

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
  const countLabel = document.getElementById("selectedCountLabel");
  const deleteSelectedBtn = document.getElementById("btnDeleteSelected");
  const selectAllEl = document.getElementById("selectAllRows");

  if (countLabel) countLabel.textContent = `${count} ligne(s) sélectionnée(s)`;
  if (deleteSelectedBtn) deleteSelectedBtn.disabled = count === 0;

  if (!selectAllEl) return;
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
  const list = getEnrichedFilteredDossiers();
  const tbody = document.getElementById("dossiersBody");
  if (!tbody) return;

  const statCount = document.getElementById("statCount");
  const statRenewals = document.getElementById("statRenewals");
  const statTotal = document.getElementById("statTotal");

  if (statCount) statCount.textContent = list.length;
  if (statRenewals) {
    statRenewals.textContent = list.filter((d) => d.typeInscription === "Renouvellement").length;
  }
  if (statTotal) {
    const sum = list.reduce((acc, d) => acc + parsePrice(d.montantTotal), 0);
    statTotal.textContent = sum.toFixed(2).replace(".", ",") + " €";
  }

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

      const efvBadge = d._isYoungEfv
        ? `<br/><span style="display:inline-block; margin-top:4px; background:#e0f2fe; color:#0369a1; border:1px solid #7dd3fc; border-radius:999px; padding:1px 7px; font-size:0.74rem; font-weight:700;">EFV Jeune</span>`
        : "";

      const occText = getOccurrenceLabel(d._duplicateCount);
      const duplicateBadge = d._isDuplicateGroup
        ? d._isLatestReference
          ? `<br/><span style="display:inline-block; margin-top:4px; background:#dcfce7; color:#166534; border:1px solid #86efac; border-radius:999px; padding:1px 7px; font-size:0.74rem; font-weight:700;">Référence récente • ${occText}</span>`
          : `<br/><span style="display:inline-block; margin-top:4px; background:#fef3c7; color:#92400e; border:1px solid #fcd34d; border-radius:999px; padding:1px 7px; font-size:0.74rem; font-weight:700;">${occText}</span>`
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
            <strong>${(d.nom || "").toUpperCase()} ${d.prenom || ""}</strong>${efvBadge}<br/>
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

      if (!confirm(`Supprimer définitivement cette ligne d'inscription (${label}) ?`)) return;

      btn.disabled = true;
      await deleteDossiersByIds([docId]);
    });
  });

  updateBulkControls(list);
}

const selectAllRowsEl = document.getElementById("selectAllRows");
if (selectAllRowsEl) {
  selectAllRowsEl.addEventListener("change", (e) => {
    const visibleList = getFilteredDossiers();
    if (e.target.checked) {
      visibleList.forEach((d) => selectedDocIds.add(d.id));
    } else {
      visibleList.forEach((d) => selectedDocIds.delete(d.id));
    }
    renderTable();
  });
}

const btnDeleteSelectedEl = document.getElementById("btnDeleteSelected");
if (btnDeleteSelectedEl) {
  btnDeleteSelectedEl.addEventListener("click", async () => {
    const idsToDelete = [...selectedDocIds];
    if (idsToDelete.length === 0) return;

    if (!confirm(`Supprimer définitivement ${idsToDelete.length} ligne(s) sélectionnée(s) ?`)) {
      return;
    }

    btnDeleteSelectedEl.disabled = true;
    await deleteDossiersByIds(idsToDelete);
  });
}

const btnResetInscriptionsEl = document.getElementById("btnResetInscriptions");
if (btnResetInscriptionsEl) {
  btnResetInscriptionsEl.addEventListener("click", async () => {
    if (
      !confirm(
        "Attention : vous allez supprimer toutes les inscriptions saisies (et leurs signatures) pour repartir à 0. Votre base importée reste intacte. Confirmer ?"
      )
    ) {
      return;
    }
    if (
      !confirm(
        "Deuxième confirmation : cette action supprime définitivement toutes les inscriptions enregistrées. Continuer ?"
      )
    ) {
      return;
    }

    btnResetInscriptionsEl.disabled = true;
    try {
      if (db) {
        const snap = await getDocs(collection(db, COLLECTION_NAME));
        const docs = snap.docs;
        for (let i = 0; i < docs.length; i += 400) {
          const batch = writeBatch(db);
          docs.slice(i, i + 400).forEach((d) => batch.delete(d.ref));
          await batch.commit();
        }
      }
      try {
        localStorage.removeItem(LOCAL_STORAGE_KEY);
      } catch (_) {}
      clearTombstones();
      allDossiers = [];
      selectedDocIds.clear();
      renderTable();
      alert("Toutes les inscriptions saisies ont été supprimées. Vous pouvez repartir à 0.");
    } catch (err) {
      console.error("Erreur purge inscriptions :", err);
      alert("Erreur lors de la suppression : " + err.message);
      await loadDossiers();
    } finally {
      btnResetInscriptionsEl.disabled = false;
    }
  });
}

async function deleteDossiersByIds(ids) {
  const cleanIds = ids.filter(Boolean);
  if (cleanIds.length === 0) return;

  try {
    addTombstoneIds(cleanIds);

    if (db) {
      if (cleanIds.length === 1) {
        await deleteDoc(doc(db, COLLECTION_NAME, cleanIds[0]));
      } else {
        const batch = writeBatch(db);
        cleanIds.forEach((id) => {
          batch.delete(doc(db, COLLECTION_NAME, id));
        });
        await batch.commit();
      }
    }

    try {
      const idSet = new Set(cleanIds);
      const localList = JSON.parse(localStorage.getItem(LOCAL_STORAGE_KEY) || "[]");
      if (Array.isArray(localList)) {
        const remainingLocal = localList.filter((d) => !idSet.has(d.id));
        localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(remainingLocal));
      }
    } catch (_) {}

    cleanIds.forEach((id) => selectedDocIds.delete(id));
    allDossiers = allDossiers.filter((d) => !cleanIds.includes(d.id));
    renderTable();
  } catch (err) {
    console.error("Erreur suppression définitive :", err);
    removeTombstoneIds(cleanIds);
    alert("Erreur lors de la suppression définitive : " + err.message);
    await loadDossiers();
  }
}

// ============================================================================
// GÉNÉRATION DU PDF SUR LE MODÈLE OFFICIEL VIA PDF-LIB (CHARGEMENT À LA DEMANDE)
// ============================================================================
function ensurePdfLibLoaded() {
  return new Promise((resolve, reject) => {
    if (window.PDFLib) {
      resolve(window.PDFLib);
      return;
    }
    const existing = document.querySelector('script[data-pdflib-loader="1"]');
    if (existing) {
      existing.addEventListener("load", () => resolve(window.PDFLib));
      existing.addEventListener("error", () => reject(new Error("Impossible de charger pdf-lib.")));
      return;
    }
    const script = document.createElement("script");
    script.src = PDFLIB_CDN_URL;
    script.async = true;
    script.dataset.pdflibLoader = "1";
    script.onload = () => {
      if (window.PDFLib) resolve(window.PDFLib);
      else reject(new Error("pdf-lib indisponible après chargement."));
    };
    script.onerror = () => reject(new Error("Échec du téléchargement de pdf-lib."));
    document.head.appendChild(script);
  });
}

function splitDateParts(isoOrFrDate) {
  if (!isoOrFrDate) return { day: "", month: "", year: "" };
  const raw = String(isoOrFrDate).trim();

  const isoMatch = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoMatch) {
    return { year: isoMatch[1], month: isoMatch[2], day: isoMatch[3] };
  }

  const frMatch = raw.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  if (frMatch) {
    return { day: frMatch[1], month: frMatch[2], year: frMatch[3] };
  }

  const dateObj =
    typeof raw === "object" && typeof isoOrFrDate?.toDate === "function"
      ? isoOrFrDate.toDate()
      : new Date(raw);

  if (!Number.isNaN(dateObj.getTime())) {
    return {
      day: String(dateObj.getDate()).padStart(2, "0"),
      month: String(dateObj.getMonth() + 1).padStart(2, "0"),
      year: String(dateObj.getFullYear())
    };
  }

  return { day: "", month: "", year: "" };
}

function drawDateInSlashes(page, dateValue, xDay, xMonth, xYear, y, font, color) {
  const { day, month, year } = splitDateParts(dateValue);
  const opts = { size: 9, font, color };
  if (day) page.drawText(day, { x: xDay, y, ...opts });
  if (month) page.drawText(month, { x: xMonth, y, ...opts });
  if (year) page.drawText(year, { x: xYear, y, ...opts });
}

function drawPdfMark(page, x, y, checked) {
  if (!checked) return;
  page.drawLine({
    start: { x: x + 1, y: y + 1 },
    end: { x: x + 6.5, y: y + 6.5 },
    thickness: 1.35
  });
  page.drawLine({
    start: { x: x + 6.5, y: y + 1 },
    end: { x: x + 1, y: y + 6.5 },
    thickness: 1.35
  });
}

async function generateInsurancePdf(d) {
  try {
    const PDFLib = await ensurePdfLibLoaded();
    const response = await fetch(TEMPLATE_PDF_URL, { cache: "no-store" });
    if (!response.ok) {
      throw new Error(
        `Impossible de charger le modèle PDF (${TEMPLATE_PDF_URL}, statut ${response.status}). Vérifiez qu'il est bien déposé à la racine du site.`
      );
    }

    const existingPdfBytes = await response.arrayBuffer();
    const { PDFDocument, StandardFonts, rgb } = PDFLib;
    const pdfDoc = await PDFDocument.load(existingPdfBytes);
    const pages = pdfDoc.getPages();
    const page = pages[pages.length - 1];

    const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
    const textColor = rgb(0.08, 0.12, 0.22);

    const fullName = `${(d.nom || "").toUpperCase()} ${d.prenom || ""}`.trim();

    if (fullName) {
      page.drawText(fullName, { x: 118, y: 506, size: 9.5, font: fontBold, color: textColor });
    }

    drawDateInSlashes(page, d.dateNaissance, 82, 106, 130, 487.5, fontBold, textColor);

    const hasRep = Boolean((d.rep1Nom || "").trim() || (d.rep1Prenom || "").trim());
    const repFullName = hasRep ? `${(d.rep1Nom || "").toUpperCase()} ${d.rep1Prenom || ""}`.trim() : "";

    if (repFullName) {
      page.drawText(repFullName, { x: 210, y: 458, size: 9.5, font: fontBold, color: textColor });
    }

    if (hasRep && d.rep1DateNaissance) {
      drawDateInSlashes(page, d.rep1DateNaissance, 82, 106, 130, 439.5, fontBold, textColor);
    }

    page.drawText("CCRV41", { x: 242, y: 417.5, size: 9.5, font: fontBold, color: textColor });

    drawPdfMark(page, 35.5, 382.5, true);
    drawPdfMark(page, 35.5, 356.5, true);

    const braquet = (d.formuleBraquet || "").toUpperCase();
    drawPdfMark(page, 36.5, 318.5, Boolean(braquet));
    drawPdfMark(page, 162, 318.5, braquet === "MB");
    drawPdfMark(page, 219, 318.5, braquet === "PB");
    drawPdfMark(page, 276, 318.5, braquet === "GB");

    const opts = Array.isArray(d.optionsAssurance) ? d.optionsAssurance : [];
    const hasIJ = opts.some((o) => o.includes("Indemnite Journaliere") || o.includes("Indemnité Journalière"));
    const hasDeces = opts.some((o) => o.includes("Complement Deces") || o.includes("Complément Décès"));
    const hasAucune = opts.some((o) => o.includes("Aucune")) || (!hasIJ && !hasDeces);

    drawPdfMark(page, 36.5, 289.5, hasIJ);
    drawPdfMark(page, 174, 289.5, hasDeces);
    drawPdfMark(page, 303.5, 289.5, hasAucune);

    page.drawText(d.faitA || "Saint-Laurent-Nouan", {
      x: 66,
      y: 261,
      size: 9,
      font: fontBold,
      color: textColor
    });

    const dateSignatureSource =
      d.faitLe || d.dateSignature || d.createdAt || new Date().toISOString().slice(0, 10);
    const { day: sDay, month: sMonth, year: sYear } = splitDateParts(dateSignatureSource);
    const dateSignatureText =
      sDay && sMonth && sYear ? `${sDay}/${sMonth}/${sYear}` : formatDateFr(dateSignatureSource);

    page.drawText(dateSignatureText, {
      x: 248,
      y: 261,
      size: 9,
      font: fontBold,
      color: textColor
    });

    if (d.signatureDataUrl && d.signatureDataUrl.startsWith("data:image")) {
      try {
        const isJpeg =
          d.signatureDataUrl.startsWith("data:image/jpeg") ||
          d.signatureDataUrl.startsWith("data:image/jpg");
        const sigImage = isJpeg
          ? await pdfDoc.embedJpg(d.signatureDataUrl)
          : await pdfDoc.embedPng(d.signatureDataUrl);

        page.drawImage(sigImage, {
          x: 60,
          y: 205,
          width: 145,
          height: 32
        });
      } catch (sigErr) {
        console.warn("Impossible d'insérer la signature dans le PDF :", sigErr);
      }
    }

    const pdfBytes = await pdfDoc.save();
    const blob = new Blob([pdfBytes], { type: "application/pdf" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const safeNom = (d.nom || "ADHERENT").toUpperCase().replace(/[^A-Z0-9]/g, "_");
    const safePrenom = (d.prenom || "").toUpperCase().replace(/[^A-Z0-9]/g, "_");
    a.href = url;
    a.download = `Declaration_Assurance_2027_${safeNom}_${safePrenom}.pdf`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch (err) {
    console.error("Erreur génération PDF :", err);
    alert("Erreur lors de la génération du PDF : " + err.message);
  }
}

["filterSearch", "filterType", "filterPaiement"].forEach((id) => {
  const el = document.getElementById(id);
  if (el) {
    el.addEventListener("input", renderTable);
    el.addEventListener("change", renderTable);
  }
});

// ============================================================================
// EXPORT COMPLET EXCEL (.XLS) & CSV (INCLUANT DONNÉES EFV JEUNES)
// ============================================================================
function buildFullExportHeaders() {
  return [
    "ID Dossier",
    "Date et heure de saisie",
    "Statut doublon / référence",
    "Profil EFV Jeune",
    "Type d'inscription",
    "Validation sans modification",
    "Nom",
    "Prénom",
    "Date de naissance",
    "N° Licence",
    "E-mail",
    "Téléphone",
    "Adresse",
    "Code postal",
    "Ville",
    "Activités",
    "Formule cotisation",
    "Abonnement revue",
    "Montant total",
    "Mode de paiement",
    "Formule braquet",
    "Options assurance",
    "Honorabilité",
    "Droit à l'image",
    "Respect code / statuts",
    "Respect règlement intérieur",
    "Communication coordonnées",
    "Représentant 1 Nom",
    "Représentant 1 Prénom",
    "Représentant 1 Date naissance",
    "Autorisation parentale EFV",
    "Questionnaire santé jeune",
    "Fiche sanitaire de liaison",
    "Règlement intérieur EFV (Art. 22)",
    "Fait à",
    "Date signature / Fait le",
    "Signature enregistrée"
  ];
}

function buildFullExportRow(d) {
  const statutDoublon = d._isDuplicateGroup
    ? d._isLatestReference
      ? `Référence récente (${getOccurrenceLabel(d._duplicateCount)})`
      : getOccurrenceLabel(d._duplicateCount)
    : "Unique";

  return [
    d.id || "",
    d._saisieLabel || formatSaisieDateTime(d),
    statutDoublon,
    d._isYoungEfv ? "Oui (EFV Jeune)" : "Non",
    d.typeInscription || "",
    d.validationSansModification ? "Oui" : "Non",
    d.nom || "",
    d.prenom || "",
    formatDateFr(d.dateNaissance) || d.dateNaissance || "",
    d.numLicence || "",
    d.email || "",
    d.telephone || "",
    d.adresse || "",
    d.codePostal || "",
    d.ville || "",
    Array.isArray(d.activites) ? d.activites.join(" / ") : d.activites || "",
    d.formuleCotisation || "",
    d.abonnementRevue ? "Oui" : "Non",
    d.montantTotal || "0,00 €",
    d.modePaiement || "",
    d.formuleBraquet || "",
    Array.isArray(d.optionsAssurance) ? d.optionsAssurance.join(" / ") : d.optionsAssurance || "",
    d.honorabilite ?? "",
    d.droitImage ?? "",
    d.respectCodeStatuts ?? "",
    d.respectReglement ?? "",
    d.commCoordonnees ?? "",
    d.rep1Nom || "",
    d.rep1Prenom || "",
    formatDateFr(d.rep1DateNaissance) || d.rep1DateNaissance || "",
    typeof d.autorisationParentale === "object"
      ? JSON.stringify(d.autorisationParentale)
      : d.autorisationParentale || "",
    typeof d.questionnaireSanteJeune === "object"
      ? JSON.stringify(d.questionnaireSanteJeune)
      : d.questionnaireSanteJeune || "",
    typeof d.ficheSanitaire === "object"
      ? JSON.stringify(d.ficheSanitaire)
      : d.ficheSanitaire || "",
    d.reglementEfvAccepte ?? "",
    d.faitA || "",
    formatDateFr(d.faitLe) || d.faitLe || "",
    d.signatureDataUrl ? "Oui" : "Non"
  ];
}

function escapeXml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

const btnExportExcelEl = document.getElementById("btnExportExcel");
if (btnExportExcelEl) {
  btnExportExcelEl.addEventListener("click", () => {
    const list = getEnrichedFilteredDossiers();
    if (list.length === 0) {
      alert("Aucune donnée à exporter.");
      return;
    }

    const headers = buildFullExportHeaders();
    const rows = list.map(buildFullExportRow);

    const headerXml = `<Row>${headers
      .map((h) => `<Cell><Data ss:Type="String">${escapeXml(h)}</Data></Cell>`)
      .join("")}</Row>`;

    const rowsXml = rows
      .map(
        (r) =>
          `<Row>${r
            .map((val) => `<Cell><Data ss:Type="String">${escapeXml(val)}</Data></Cell>`)
            .join("")}</Row>`
      )
      .join("\n");

    const xmlContent = `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
  xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
  <Worksheet ss:Name="Inscriptions 2027">
    <Table>
      ${headerXml}
      ${rowsXml}
    </Table>
  </Worksheet>
</Workbook>`;

    const blob = new Blob(["\uFEFF" + xmlContent], {
      type: "application/vnd.ms-excel;charset=utf-8;"
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `CCRV41_inscriptions_complet_${new Date().toISOString().slice(0, 10)}.xls`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
}

const btnExportCsvEl = document.getElementById("btnExportCsv");
if (btnExportCsvEl) {
  btnExportCsvEl.addEventListener("click", () => {
    const list = getEnrichedFilteredDossiers();
    if (list.length === 0) {
      alert("Aucune donnée à exporter.");
      return;
    }

    const headers = buildFullExportHeaders();
    const rows = list.map(buildFullExportRow);
    const escapeCsv = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;

    const csvContent =
      "\uFEFF" +
      [headers.map(escapeCsv).join(";"), ...rows.map((r) => r.map(escapeCsv).join(";"))].join("\n");

    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `CCRV41_inscriptions_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
}
