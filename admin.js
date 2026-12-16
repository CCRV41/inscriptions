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

document.getElementById("btnLockAdmin")?.addEventListener("click", (e) => {
  e.preventDefault();
  returnToPublicForm();
});

document.getElementById("btnBackToForm")?.addEventListener("click", (e) => {
  e.preventDefault();
  returnToPublicForm();
});

// ============================================================================
// 1. CONFIGURATION FIREBASE & COUPON ASSURANCE ORIGINAL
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
const PDF_LIB_CDN_URL = "https://cdn.jsdelivr.net/npm/pdf-lib@1.17.1/dist/pdf-lib.min.js";

const INSURANCE_PDF_URL = "./declaration-licencie-2027.pdf";
const CLUB_NAME_LABEL = "CCRV41 - Saint-Laurent-Nouan";

// Activez la grille (x, y) pour relever les positions exactes sur le PDF, puis repassez à false
const PDF_CALIBRATION_GRID = true;

// Purge définitive ciblée (à vider ou retirer quand vous ressaisirez l'inscription)
const PERMANENT_PURGE_TARGETS = [
  { licence: "871834", nom: "CHAMPIGNY", prenom: "KEVIN" }
];

let db = null;
try {
  const app = initializeApp(firebaseConfig);
  db = getFirestore(app);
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

function setStatusMessage(msg, type = "") {
  if (!adminStatusEl) return;
  adminStatusEl.textContent = msg;
  adminStatusEl.className = type ? `status-msg ${type}` : "status-msg";
}

// ============================================================================
// 3. UTILITAIRES : PAIEMENT, SUPPRESSION, PURGE CIBLÉE & DÉDUPLICATION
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

function normalizePersonNamePart(val) {
  return String(val || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
}

function matchesPermanentPurgeTarget(item) {
  if (!item || !Array.isArray(PERMANENT_PURGE_TARGETS) || PERMANENT_PURGE_TARGETS.length === 0) {
    return false;
  }
  const itemLic = String(item.numLicence || "")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
  const itemNom = normalizePersonNamePart(item.nom);
  const itemPrenom = normalizePersonNamePart(item.prenom);

  return PERMANENT_PURGE_TARGETS.some((target) => {
    const tLic = String(target.licence || "")
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, "");
    const tNom = normalizePersonNamePart(target.nom);
    const tPrenom = normalizePersonNamePart(target.prenom);

    if (tLic && itemLic && tLic === itemLic) return true;
    if (tNom && itemNom && tNom === itemNom && (!tPrenom || tPrenom === itemPrenom)) return true;
    return false;
  });
}

async function purgeTargetedInscriptionsFromFirestore(rawDocs) {
  if (!Array.isArray(rawDocs) || rawDocs.length === 0) return rawDocs;

  const keptDocs = [];
  for (const d of rawDocs) {
    const data = { id: d.id, ...d.data() };
