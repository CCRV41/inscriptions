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
// 1. CONFIGURATION FIREBASE (identique à celle de app.js)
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
// 2. MOT DE PASSE DE L'ESPACE BUREAU
// ============================================================================
const BUREAU_PASSWORD = "CCRV41-2027";

const isFirebaseConfigured = firebaseConfig.apiKey !== "VOTRE_API_KEY";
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

    // Nettoyage des sélections qui n'existent plus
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
  if (!isoDate) return "____/____/________";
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
            <small>Né(e) le : ${formatDateFr(d.dateNaissance)}</small>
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

  // Cases à cocher individuelles
  tbody.querySelectorAll(".row-select").forEach((cb) => {
    cb.addEventListener("change", () => {
      const docId = cb.dataset.docId;
      if (cb.checked) selectedDocIds.add(docId);
      else selectedDocIds.delete(docId);
      updateBulkControls(list);
    });
  });

  // Bouton PDF Assurance par ligne
  tbody.querySelectorAll("[data-pdf-idx]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const dossier = list[Number(btn.dataset.pdfIdx)];
      if (dossier) generateInsurancePdf(dossier);
    });
  });

  // Bouton Supprimer sur une ligne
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

// Sélectionner / désélectionner toutes les lignes affichées
document.getElementById("selectAllRows").addEventListener("change", (e) => {
  const visibleList = getFilteredDossiers();
  if (e.target.checked) {
    visibleList.forEach((d) => selectedDocIds.add(d.id));
  } else {
    visibleList.forEach((d) => selectedDocIds.delete(d.id));
  }
  renderTable();
});

// Suppression groupée des lignes cochées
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
    console.error(err);
    alert("Erreur lors de la suppression : " + err.message);
    renderTable();
  }
}

// ============================================================================
// GÉNÉRATION DU PDF « DÉCLARATION DU LICENCIÉ 2027 » (AIAC / FFVélo / Redion)
// ============================================================================
function drawCheckbox(doc, x, y, checked) {
  doc.setDrawColor(40, 40, 40);
  doc.setLineWidth(0.35);
  doc.rect(x, y - 3.2, 3.6, 3.6);
  if (checked) {
    doc.setLineWidth(0.55);
    doc.line(x + 0.5, y - 2.7, x + 3.1, y - 0.1);
    doc.line(x + 3.1, y - 2.7, x + 0.5, y - 0.1);
  }
}

function generateInsurancePdf(d) {
  const { jsPDF } = window.jspdf;
  const pdf = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });

  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(13);
  pdf.setTextColor(120, 120, 120);
  pdf.text("Vos contacts", 15, 16);

  pdf.setTextColor(15, 76, 129);
  pdf.setFontSize(16);
  pdf.text("aiac", 15, 26);
  pdf.setFontSize(7);
  pdf.text("COURTAGE", 15, 29.5);

  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(7.5);
  pdf.setTextColor(190, 50, 30);
  const sinistreLines = pdf.splitTextToSize(
    "Faites votre déclaration d'accident dans les 5 jours à l'aide du formulaire de déclaration d'accident que vous trouverez en ligne dans votre espace licencié.",
    55
  );
  pdf.text(sinistreLines, 15, 35);

  pdf.setFont("helvetica", "normal");
  pdf.setTextColor(40, 40, 40);
  const infoAiac = pdf.splitTextToSize(
    "Lorsque vous souhaitez obtenir des précisions sur les clauses d'application de votre contrat notamment à la souscription, contactez aiac courtage :",
    55
  );
  pdf.text(infoAiac, 15, 50);
  pdf.setFont("helvetica", "bold");
  pdf.text("N° VERT : 0 800 886 486", 15, 62);
  pdf.setFont("helvetica", "normal");
  pdf.text("Email : assurance-ffvelo@aiac.fr", 15, 66);

  pdf.setFillColor(220, 38, 38);
  pdf.circle(92, 24, 7, "F");
  pdf.setTextColor(255, 255, 255);
  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(8.5);
  pdf.text("FF", 89.5, 23);
  pdf.text("vélo", 88.5, 27);

  pdf.setTextColor(40, 40, 40);
  pdf.setFont("helvetica", "normal");
  pdf.setFontSize(8.5);
  pdf.text("12 Rue Louis Bertrand", 78, 36);
  pdf.text("CS 80045", 78, 40);
  pdf.text("94207 IVRY SUR SEINE CEDEX", 78, 44);
  pdf.text("Téléphone : 01 56 20 88 82", 78, 51);
  pdf.text("Email : l.blondeau@ffvelo.fr", 78, 56);
  pdf.text("www.ffvelo.fr", 78, 60.5);

  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(15);
  pdf.setTextColor(150, 30, 30);
  pdf.text("Redion", 142, 26);

  pdf.setTextColor(40, 40, 40);
  pdf.setFont("helvetica", "normal");
  pdf.setFontSize(8.5);
  pdf.text("Convention n° 58 225 249", 142, 36);
  pdf.text("Ligne dédiée 24/7", 142, 43);
  pdf.text("Depuis la France : 01 41 85 95 26", 142, 47.5);
  pdf.text("Depuis l'étranger : (+33) 1 41 85 95 26", 142, 52);

  pdf.setDrawColor(120, 120, 120);
  pdf.setLineDashPattern([2, 2], 0);
  pdf.line(12, 74, 198, 74);
  pdf.setLineDashPattern([], 0);

  pdf.setFillColor(241, 243, 245);
  pdf.rect(12, 77, 186, 152, "F");

  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(13.5);
  pdf.setTextColor(110, 115, 120);
  pdf.text("Déclaration du licencié 2027", 16, 85);

  pdf.setFont("helvetica", "normal");
  pdf.setFontSize(9.5);
  pdf.setTextColor(30, 30, 30);
  pdf.text("À retourner obligatoirement au Club (ou à la Fédération pour les membres individuels)", 16, 91);

  const fullName = `${(d.nom || "").toUpperCase()} ${d.prenom || ""}`.trim();
  const dobFr = formatDateFr(d.dateNaissance);

  pdf.text("Je soussigné(e) :", 16, 100);
  pdf.setFont("helvetica", "bold");
  pdf.text(fullName, 46, 100);
  pdf.line(45, 101, 192, 101);

  pdf.setFont("helvetica", "normal");
  pdf.text("né(e) le :", 16, 108);
  pdf.setFont("helvetica", "bold");
  pdf.text(dobFr, 33, 108);
  pdf.line(32, 109, 75, 109);

  const hasRep = Boolean((d.rep1Nom || "").trim() || (d.rep1Prenom || "").trim());
  const repFullName = hasRep ? `${(d.rep1Nom || "").toUpperCase()} ${d.rep1Prenom || ""}`.trim() : "";
  const repDobFr = hasRep && d.rep1DateNaissance ? formatDateFr(d.rep1DateNaissance) : "";

  pdf.setFont("helvetica", "normal");
  pdf.text("Pour le mineur représentant légal de :", 16, 118);
  if (repFullName) {
    pdf.setFont("helvetica", "bold");
    pdf.text(repFullName, 76, 118);
  }
  pdf.line(75, 119, 192, 119);

  pdf.setFont("helvetica", "normal");
  pdf.text("Né(e) le :", 16, 126);
  if (repDobFr) {
    pdf.setFont("helvetica", "bold");
    pdf.text(repDobFr, 33, 126);
  }
  pdf.line(32, 127, 75, 127);

  pdf.setFont("helvetica", "normal");
  pdf.text("Licencié de la Fédération à (nom du Club) :", 16, 134);
  pdf.setFont("helvetica", "bold");
  const clubInfo = `CCRV41${d.numLicence ? "  (N° Licence : " + d.numLicence + ")" : ""}`;
  pdf.text(clubInfo, 84, 134);
  pdf.line(83, 135, 192, 135);

  pdf.setFont("helvetica", "bold");
  pdf.text("Déclare :", 16, 144);

  pdf.setFont("helvetica", "normal");
  pdf.setFontSize(9);
  drawCheckbox(pdf, 16, 151, true);
  pdf.text("Avoir pris connaissance du contenu du présent résumé de la notice d'information relative au contrat", 22, 151);
  pdf.text("d'assurance souscrit par la Fédération auprès d'Areas et Redion pour le compte de ses adhérents ;", 22, 155.5);

  drawCheckbox(pdf, 16, 162, true);
  pdf.text("Avoir été informé par la présente notice de l'intérêt que présente la souscription de garanties d'indemnités", 22, 162);
  pdf.text("contractuelles (Décès, Invalidité permanente, Frais médicaux et Assistance) pour les personnes pratiquant une activité sportive", 22, 166.5);
  pdf.text("relevant de la Fédération ;", 22, 171);

  const braquet = (d.formuleBraquet || "").toUpperCase();
  drawCheckbox(pdf, 16, 178, Boolean(braquet));
  pdf.text("Avoir choisi la formule :", 22, 178);

  pdf.text("MB", 62, 178);
  drawCheckbox(pdf, 69, 178, braquet === "MB");

  pdf.text("PB", 88, 178);
  drawCheckbox(pdf, 94, 178, braquet === "PB");

  pdf.text("GB", 114, 178);
  drawCheckbox(pdf, 120, 178, braquet === "GB");

  pdf.text("et les options suivantes :", 16, 184);

  const opts = Array.isArray(d.optionsAssurance) ? d.optionsAssurance : [];
  const hasIJ = opts.some((o) => o.includes("Indemnité Journalière"));
  const hasDeces = opts.some((o) => o.includes("Complément Décès"));
  const hasAucune = opts.some((o) => o.includes("Aucune")) || (!hasIJ && !hasDeces);

  drawCheckbox(pdf, 16, 191, hasIJ);
  pdf.text("Indemnité Journalière forfaitaire", 21.5, 191);

  drawCheckbox(pdf, 72, 191, hasDeces);
  pdf.text("Complément Décès/Invalidité", 77.5, 191);

  drawCheckbox(pdf, 126, 191, hasAucune);
  pdf.text("Ne retenir aucune option complémentaire proposée", 131.5, 191);

  pdf.setFontSize(9.5);
  pdf.text("Fait à", 16, 202);
  pdf.setFont("helvetica", "bold");
  pdf.text(d.faitA || "Saint-Laurent-Nouan", 28, 202);
  pdf.line(27, 203, 92, 203);

  pdf.setFont("helvetica", "normal");
  pdf.text("le", 97, 202);
  pdf.setFont("helvetica", "bold");
  pdf.text(formatDateFr(d.faitLe), 103, 202);
  pdf.line(102, 203, 145, 203);

  pdf.setFont("helvetica", "normal");
  pdf.text("Signature du licencié souscripteur (ou du représentant légal pour le mineur)", 16, 210);

  if (d.signatureDataUrl && d.signatureDataUrl.startsWith("data:image")) {
    try {
      pdf.addImage(d.signatureDataUrl, "PNG", 24, 211, 65, 17);
    } catch (e) {
      console.warn("Impossible d'insérer l'image de signature :", e);
    }
  }

  pdf.setFont("helvetica", "normal");
  pdf.setFontSize(6.5);
  pdf.setTextColor(70, 70, 70);
  const legalText =
    "Nous vous informons que les données à caractère personnel recueillies sont nécessaires pour la prise en compte de votre adhésion et la gestion de votre contrat d'assurance. Dans ce cadre, ces données peuvent être transmises à l'assureur et peuvent également être communiquées à des experts, à nos conseils, à nos prestataires et sous-traitants. Conformément au RGPD, vous disposez des droits d'accès, de rectification, de limitation du traitement et d'opposition auprès du Délégué à la Protection des Données : AIAC Courtage, 14 rue de Clichy, 75009 PARIS (contact@aiac.fr) ou auprès de la CNIL.";
  const legalLines = pdf.splitTextToSize(legalText, 186);
  pdf.text(legalLines, 12, 236);

  pdf.setFontSize(7.5);
  pdf.text("Notice d'information assurances FFVélo — Page 3/3 (Document généré par CCRV41)", 12, 286);

  const safeNom = (d.nom || "ADHERENT").toUpperCase().replace(/[^A-Z0-9]/g, "_");
  const safePrenom = (d.prenom || "").toUpperCase().replace(/[^A-Z0-9]/g, "_");
  pdf.save(`Declaration_Assurance_2027_${safeNom}_${safePrenom}.pdf`);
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
    "Type", "Nom", "Prénom", "Date de naissance", "N° Licence", "E-mail", "Téléphone",
    "Adresse", "Code postal", "Ville", "Activités", "Formule cotisation", "Revue",
    "Montant total", "Mode paiement", "Braquet", "Honorabilité", "Droit image",
    "Code/Statuts", "Règlement intérieur", "Comm. coordonnées", "Fait à", "Le"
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
