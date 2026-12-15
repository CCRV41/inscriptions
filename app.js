import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getFirestore,
  collection,
  addDoc,
  getDocs,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

// ============================================================================
// 1. CONFIGURATION FIREBASE & COLLECTIONS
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
const IMPORTED_COLLECTION_NAME = "adherents_importes";
const LOCAL_STORAGE_KEY = "ccrv41_adherents_demo";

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
// 2. GESTION DE LA SIGNATURE SUR CANVAS
// ============================================================================
const canvas = document.getElementById("signaturePad");
const ctx = canvas ? canvas.getContext("2d") : null;
let isDrawing = false;
let hasSignature = false;

if (canvas && ctx) {
  ctx.strokeStyle = "#0f172a";
  ctx.lineWidth = 2.2;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  function getPos(e) {
    const rect = canvas.getBoundingClientRect();
    const clientX = e.touches && e.touches.length > 0 ? e.touches[0].clientX : e.clientX;
    const clientY = e.touches && e.touches.length > 0 ? e.touches[0].clientY : e.clientY;
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    return {
      x: (clientX - rect.left) * scaleX,
      y: (clientY - rect.top) * scaleY
    };
  }

  function startDraw(e) {
    e.preventDefault();
    isDrawing = true;
    const pos = getPos(e);
    ctx.beginPath();
    ctx.moveTo(pos.x, pos.y);
  }

  function moveDraw(e) {
    if (!isDrawing) return;
    e.preventDefault();
    const pos = getPos(e);
    ctx.lineTo(pos.x, pos.y);
    ctx.stroke();
    hasSignature = true;
  }

  function endDraw(e) {
    if (!isDrawing) return;
    e.preventDefault();
    isDrawing = false;
    ctx.closePath();
  }

  canvas.addEventListener("mousedown", startDraw);
  canvas.addEventListener("mousemove", moveDraw);
  window.addEventListener("mouseup", endDraw);

  canvas.addEventListener("touchstart", startDraw, { passive: false });
  canvas.addEventListener("touchmove", moveDraw, { passive: false });
  window.addEventListener("touchend", endDraw, { passive: false });
}

const btnClearSignature = document.getElementById("btnClearSignature");
if (btnClearSignature && canvas && ctx) {
  btnClearSignature.addEventListener("click", () => {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    hasSignature = false;
  });
}

// ============================================================================
// 3. CALCUL DU TARIF, PROFIL JEUNE / EFV & VISIBILITÉ VALIDATION SANS MODIF
// ============================================================================
const typeInscriptionEl = document.getElementById("typeInscription");
const renewalLookupBoxEl = document.getElementById("renewalLookupBox");
const lookupLicenceEl = document.getElementById("lookupLicence");
const lookupNomEl = document.getElementById("lookupNom");
const lookupPrenomEl = document.getElementById("lookupPrenom");
const btnSearchDossierEl = document.getElementById("btnSearchDossier");
const btnClearLookupEl = document.getElementById("btnClearLookup");
const lookupStatusEl = document.getElementById("lookupStatus");
const lookupResultsListEl = document.getElementById("lookupResultsList");

const validationSansModificationBoxEl = document.getElementById("validationSansModificationBox");
const validationSansModificationEl = document.getElementById("validationSansModification");

const dateNaissanceEl = document.getElementById("dateNaissance");
const chkActiviteEfvEl = document.getElementById("chkActiviteEfv");
const formuleCotisationEl = document.getElementById("formuleCotisation");
const formuleBraquetEl = document.getElementById("formuleBraquet");
const abonnementRevueEl = document.getElementById("abonnementRevue");
const montantTotalEl = document.getElementById("montantTotal");
const sectionEfvJeuneEl = document.getElementById("sectionEfvJeune");
const faitLeEl = document.getElementById("faitLe");

let matchedDossierLoaded = false;

if (faitLeEl && !faitLeEl.value) {
  faitLeEl.value = new Date().toISOString().slice(0, 10);
}

function setValidationSansModificationVisibility(visible, uncheck = true) {
  const shouldShow = Boolean(visible && typeInscriptionEl?.value === "Renouvellement");
  if (validationSansModificationBoxEl) {
    validationSansModificationBoxEl.style.display = shouldShow ? "block" : "none";
  }
  if ((!shouldShow || uncheck) && validationSansModificationEl) {
    validationSansModificationEl.checked = false;
  }
}

function syncRenewalLookupVisibility() {
  const isRenewal = typeInscriptionEl?.value === "Renouvellement";
  if (renewalLookupBoxEl) {
    renewalLookupBoxEl.style.display = isRenewal ? "block" : "none";
  }
  if (!isRenewal) {
    matchedDossierLoaded = false;
    if (lookupStatusEl) lookupStatusEl.textContent = "";
    renderLookupMatches([]);
    setValidationSansModificationVisibility(false, true);
  } else {
    setValidationSansModificationVisibility(matchedDossierLoaded, false);
  }
}

if (typeInscriptionEl) {
  typeInscriptionEl.addEventListener("change", syncRenewalLookupVisibility);
}
syncRenewalLookupVisibility();

function isMinorForSeason2027(dobStr) {
  if (!dobStr) return false;
  const birth = new Date(dobStr);
  if (Number.isNaN(birth.getTime())) return false;
  const refDate = new Date("2027-01-01");
  let age = refDate.getFullYear() - birth.getFullYear();
  const monthDiff = refDate.getMonth() - birth.getMonth();
  if (monthDiff < 0 || (monthDiff === 0 && refDate.getDate() < birth.getDate())) {
    age--;
  }
  return age < 18;
}

function syncEfvSectionVisibility() {
  const formuleVal = (formuleCotisationEl?.value || "").toLowerCase();
  const isEfvFormule = formuleVal.includes("efv");
  const isEfvAct = Boolean(chkActiviteEfvEl?.checked);
  const isMinor = isMinorForSeason2027(dateNaissanceEl?.value || "");

  const showEfv = isEfvFormule || isEfvAct || isMinor;
  if (sectionEfvJeuneEl) {
    sectionEfvJeuneEl.style.display = showEfv ? "block" : "none";
  }
}

function updateTotalMontant() {
  const formuleVal = formuleCotisationEl?.value || "";
  const braquetVal = (formuleBraquetEl?.value || "PB").toUpperCase();
  const revueChecked = Boolean(abonnementRevueEl?.checked);

  let amount = 0;

  if (formuleVal.includes("EFV Mineurs")) {
    if (braquetVal === "GB") amount = 77.5;
    else amount = 27.5;
  } else if (formuleVal.includes("Adhésion simple")) {
    amount = 12.0;
  } else {
    amount = braquetVal === "GB" ? 115.0 : 65.0;
  }

  if (revueChecked) {
    amount += 15.0;
  }

  if (montantTotalEl) {
    montantTotalEl.value = amount.toFixed(2).replace(".", ",") + " €";
  }
}

[dateNaissanceEl, chkActiviteEfvEl, formuleCotisationEl, formuleBraquetEl, abonnementRevueEl].forEach(
  (el) => {
    if (!el) return;
    el.addEventListener("change", () => {
      syncEfvSectionVisibility();
      updateTotalMontant();
      if (validationSansModificationEl) validationSansModificationEl.checked = false;
    });
  }
);

["numLicence", "nom", "prenom", "email", "telephone", "adresse", "codePostal", "ville"].forEach(
  (id) => {
    const el = document.getElementById(id);
    if (el) {
      el.addEventListener("input", () => {
        if (validationSansModificationEl) validationSansModificationEl.checked = false;
      });
    }
  }
);

syncEfvSectionVisibility();
updateTotalMontant();

// ============================================================================
// 4. RECHERCHE (INSCRIPTIONS_2027 + BASE IMPORTÉE) & PRÉ-REMPLISSAGE
// ============================================================================
function normalizeText(str) {
  return String(str || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
}

function normalizeLicence(lic) {
  return String(lic || "")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
}

function normalizeRecordFields(raw, sourceLabel) {
  const licence =
    raw.numLicence ?? raw.numeroLicence ?? raw.numero_licence ?? raw.licence ?? "";
  const dobRaw = raw.dateNaissance ?? raw.date_naissance ?? raw.naissance ?? "";
  let dobFormatted = "";
  if (dobRaw) {
    const str = String(dobRaw).trim();
    const isoMatch = str.match(/^(\d{4})-(\d{2})-(\d{2})/);
    const frMatch = str.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
    if (isoMatch) dobFormatted = `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}`;
    else if (frMatch) dobFormatted = `${frMatch[3]}-${frMatch[2]}-${frMatch[1]}`;
    else dobFormatted = str;
  }

  return {
    ...raw,
    _sourceLabel: sourceLabel,
    numLicence: String(licence || "").trim(),
    nom: String(raw.nom ?? raw.lastName ?? "").trim(),
    prenom: String(raw.prenom ?? raw.firstName ?? "").trim(),
    dateNaissance: dobFormatted,
    email: String(raw.email ?? raw.mail ?? "").trim(),
    telephone: String(raw.telephone ?? raw.tel ?? raw.portable ?? "").trim(),
    adresse: String(raw.adresse ?? raw.rue ?? "").trim(),
    codePostal: String(raw.codePostal ?? raw.code_postal ?? raw.cp ?? "").trim(),
    ville: String(raw.ville ?? raw.commune ?? "").trim()
  };
}

function getDossierTimestamp(d) {
  if (d.createdAt) {
    if (typeof d.createdAt.
