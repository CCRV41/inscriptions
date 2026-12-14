import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getFirestore,
  collection,
  getDocs,
  query,
  orderBy
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

// Reprenez exactement la même configuration Firebase que dans app.js
const firebaseConfig = {
 apiKey: "AIzaSyCHvplXYUaCI3_vTEOgXX3CDamDoixT96o",
  authDomain: "ccrv41-c150f.firebaseapp.com",
  projectId: "ccrv41-c150f",
  storageBucket: "ccrv41-c150f.firebasestorage.app",
  messagingSenderId: "576192525543",
  appId: "1:576192525543:web:f82f0cb3fff046daef9e42",
};

// Mot de passe du bureau (vous pouvez le personnaliser avant mise en ligne)
const BUREAU_PASSWORD = "CCRV41-BUREAU-2027";

const isFirebaseConfigured = firebaseConfig.apiKey !== "VOTRE_API_KEY";
let db = null;
if (isFirebaseConfigured) {
  const app = initializeApp(firebaseConfig);
  db = getFirestore(app);
}

let allDossiers = [];

const loginSection = document.getElementById("loginSection");
const dashboardSection = document.getElementById("dashboardSection");
const loginError = document.getElementById("loginError");

if (sessionStorage.getItem("ccrv41_admin_auth") === "1") {
  openDashboard();
}

document.getElementById("loginForm").addEventListener("submit", (e) => {
  e.preventDefault();
  const pass = document.getElementById("adminPass").value;
  if (pass === BUREAU_PASSWORD) {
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
  tbody.innerHTML = '<tr><td colspan="6">Chargement en cours...</td></tr>';

  try {
    if (isFirebaseConfigured && db) {
      const q = query(collection(db, "inscriptions_2027"), orderBy("createdAt", "desc"));
      const snap = await getDocs(q);
      allDossiers = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    } else {
      allDossiers = JSON.parse(localStorage.getItem("ccrv41_adherents_demo") || "[]");
    }

    renderTable();
  } catch (err) {
    console.error(err);
    tbody.innerHTML = `<tr><td colspan="6">Erreur de chargement : ${err.message}</td></tr>`;
  }
}

function parsePrice(str) {
  if (!str) return 0;
  const cleaned = str.replace(/[^0-9,.-]/g, "").replace(",", ".");
  return parseFloat(cleaned) || 0;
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

function renderTable() {
  const list = getFilteredDossiers();
  const tbody = document.getElementById("dossiersBody");

  // Statistiques
  document.getElementById("statCount").textContent = list.length;
  document.getElementById("statRenewals").textContent = list.filter(
    (d) => d.typeInscription === "Renouvellement"
  ).length;

  const sum = list.reduce((acc, d) => acc + parsePrice(d.montantTotal), 0);
  document.getElementById("statTotal").textContent = sum.toFixed(2).replace(".", ",") + " €";

  if (list.length === 0) {
    tbody.innerHTML = '<tr><td colspan="6">Aucune inscription trouvée.</td></tr>';
    return;
  }

  tbody.innerHTML = list
    .map((d) => {
      const acts = Array.isArray(d.activites) ? d.activites.join(", ") : "";
      const sigImg = d.signatureDataUrl
        ? `<img src="${d.signatureDataUrl}" alt="Signature" class="sig-thumb" />`
        : "—";

      return `
        <tr>
          <td>
            <strong>${(d.nom || "").toUpperCase()} ${d.prenom || ""}</strong><br/>
            <small>Né(e) le : ${d.dateNaissance || "—"}</small>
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
        </tr>
      `;
    })
    .join("");
}

["filterSearch", "filterType", "filterPaiement"].forEach((id) => {
  document.getElementById(id).addEventListener("input", renderTable);
  document.getElementById(id).addEventListener("change", renderTable);
});

// Export CSV avec BOM UTF-8 pour ouverture directe propre dans Excel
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
