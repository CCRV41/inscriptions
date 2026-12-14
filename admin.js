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
// 2. MOT DE PASSE DE L'ESPACE BUREAU
// ============================================================================
const BUREAU_PASSWORD = "CCRV41";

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
  document.getElementById("statTotal").textContent = sum
