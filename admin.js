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
  tbody.innerHTML = '<tr><td colspan="8">Chargement en cours...</td></tr>';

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
    tbody.innerHTML = `<tr><td colspan="8">Erreur de chargement : ${err.message}</td></tr>`;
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
  const list = getFilteredDossiers();
  const tbody = document.getElementById("dossiersBody");

  document.getElementById("statCount").textContent = list.length;
  document.getElementById("statRenewals").textContent = list.filter(
    (d) => d.typeInscription === "Renouvellement"
  ).length;

  const sum = list.reduce((acc, d) => acc + parsePrice(d.montantTotal), 0);
  document.getElementById("statTotal").textContent = sum.toFixed(2).replace(".", ",") + " €";

  if (list.length === 0) {
    tbody.innerHTML = '<tr><td colspan="8">Aucune inscription trouvée.</td></tr>';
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

      return `
        <tr>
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
// Note : dans pdf-lib, l'origine (0, 0) est en BAS à GAUCHE de la page A4
// (largeur ~ 595.28 pt, hauteur ~ 841.89 pt). Ajustez les coordonnées x / y
// si votre PDF vierge a des marges légèrement différentes.
function splitDateParts(isoOrFrDate) {
  if (!isoOrFrDate) return { day: "", month: "", year: "" };
  const raw = String(isoOrFrDate).trim();

  // Format ISO AAAA-MM-JJ (éventuellement avec heure)
  const isoMatch = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoMatch) {
    return { year: isoMatch[1], month: isoMatch[2], day: isoMatch[3] };
  }

  // Format FR JJ/MM/AAAA
  const frMatch = raw.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  if (frMatch) {
    return { day: frMatch[1], month: frMatch[2], year: frMatch[3] };
  }

  // Objet Date ou timestamp Firestore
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
    if (!window.PDFLib) {
      alert("La bibliothèque pdf-lib n'est pas chargée. Vérifiez la balise script dans admin.html.");
      return;
    }

    const response = await fetch(TEMPLATE_PDF_URL, { cache: "no-store" });
    if (!response.ok) {
      throw new Error(
        `Impossible de charger le modèle PDF (${TEMPLATE_PDF_URL}, statut ${response.status}). Vérifiez qu'il est bien déposé à la racine du site.`
      );
    }

    const existingPdfBytes = await response.arrayBuffer();
    const { PDFDocument, StandardFonts, rgb } = window.PDFLib;
    const pdfDoc = await PDFDocument.load(existingPdfBytes);
    const pages = pdfDoc.getPages();
    const page = pages[pages.length - 1];

    const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
    const textColor = rgb(0.08, 0.12, 0.22);

    const fullName = `${(d.nom || "").toUpperCase()} ${d.prenom || ""}`.trim();

    // 1. Je soussigné(e) : _______________________
    if (fullName) {
      page.drawText(fullName, { x: 118, y: 506, size: 9.5, font: fontBold, color: textColor });
    }

    // 2. né(e) le : [JJ] / [MM] / [AAAA] (sans slash dans les valeurs)
    drawDateInSlashes(page, d.dateNaissance, 69, 94, 118, 486, fontBold, textColor);

    // 3. Pour le mineur représentant légal de _______________________
    const hasRep = Boolean((d.rep1Nom || "").trim() || (d.rep1Prenom || "").trim());
    const repFullName = hasRep ? `${(d.rep1Nom || "").toUpperCase()} ${d.rep1Prenom || ""}`.trim() : "";

    if (repFullName) {
      page.drawText(repFullName, { x: 210, y: 458, size: 9.5, font: fontBold, color: textColor });
    }

    // 4. Né(e) le : [JJ] / [MM] / [AAAA]
    if (hasRep && d.rep1DateNaissance) {
      drawDateInSlashes(page, d.rep1DateNaissance, 69, 94, 118, 438, fontBold, textColor);
    }

    // 5. Licencié de la Fédération à (nom du Club) : CCRV41 uniquement
    page.drawText("CCRV41", { x: 235, y: 414, size: 9.5, font: fontBold, color: textColor });

    // 6. Cases à cocher principales de déclaration
    drawPdfMark(page, 35.5, 382.5, true);
    drawPdfMark(page, 35.5, 356.5, true);

    // 7. Formule : MB [ ]   PB [ ]   GB [ ]
    const braquet = (d.formuleBraquet || "").toUpperCase();
    drawPdfMark(page, 35.5, 320.5, Boolean(braquet));
    drawPdfMark(page, 161.5, 320.5, braquet === "MB");
    drawPdfMark(page, 218.5, 320.5, braquet === "PB");
    drawPdfMark(page, 275.5, 320.5, braquet === "GB");

    // 8. Options : Indemnité Journalière forfaitaire | Complément Décès/Invalidité | Ne retenir aucune option...
    const opts = Array.isArray(d.optionsAssurance) ? d.optionsAssurance : [];
    const hasIJ = opts.some((o) => o.includes("Indemnite Journaliere") || o.includes("Indemnité Journalière"));
    const hasDeces = opts.some((o) => o.includes("Complement Deces") || o.includes("Complément Décès"));
    const hasAucune = opts.some((o) => o.includes("Aucune")) || (!hasIJ && !hasDeces);

    drawPdfMark(page, 35.5, 291.5, hasIJ);
    drawPdfMark(page, 173.5, 291.5, hasDeces);
    drawPdfMark(page, 302.5, 291.5, hasAucune);

    // 9. Fait à ___________________ le [date de saisie / signature du licencié]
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

    // 10. Signature du licencié souscripteur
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
  document.getElementById(id).addEventListener("input", renderTable);
  document.getElementById(id).addEventListener("change", renderTable);
});

document.getElementById("btnExportCsv").addEventListener("click", () => {
  const list = getFilteredDossiers();
  if (list.length === 0) {
    alert("Aucune donnée à exporter.");
    return;
  }

  const headers = [
    "Type", "Nom", "Prenom", "Date de naissance", "N Licence", "E-mail", "Telephone",
    "Adresse", "Code postal", "Ville", "Activites", "Formule cotisation", "Revue",
    "Montant total", "Mode paiement", "Braquet", "Honorabilite", "Droit image",
    "Code/Statuts", "Reglement interieur", "Comm. coordonnees", "Fait a", "Le"
  ];

  const escapeCsv = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;

  const rows = list.map((d) => [
    d.typeInscription,
    d.nom,
    d.prenom,
    d.dateNaissance,
    d.numLicence,
    d.email,
    d.telephone,
    d.adresse,
    d.codePostal,
    d.ville,
    Array.isArray(d.activites) ? d.activites.join(" / ") : "",
    d.formuleCotisation,
    d.abonnementRevue ? "Oui" : "Non",
    d.montantTotal,
    d.modePaiement,
    d.formuleBraquet,
    d.honorabilite,
    d.droitImage,
    d.respectCodeStatuts,
    d.respectReglement,
    d.commCoordonnees,
    d.faitA,
    d.faitLe
  ]);

  const csvContent =
    "\uFEFF" +
    [headers.map(escapeCsv).join(";"), ...rows.map((r) => r.map(escapeCsv).join(";"))].join("\n");

  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `CCRV41_inscriptions_${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
});
