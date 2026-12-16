import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getFirestore,
  collection,
  addDoc,
  getDocs,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

// ============================================================================
// 1. CONFIGURATION FIREBASE, FICHIER D'IMPORT EXCEL & CODE ESPACE BUREAU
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
const DELETED_IDS_KEY = "ccrv41_deleted_ids_2027";
const IMPORT_XLSX_FILENAME = "Prise de licence 2027.xlsx";
const IMPORT_XLSX_URL = `./${encodeURI(IMPORT_XLSX_FILENAME)}`;
const XLSX_CDN_URL = "https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js";

const ADMIN_ACCESS_CODE = "CCRV41-2027";
const ADMIN_SESSION_KEY = "ccrv41_admin_unlocked";
const ADMIN_PAGE_URL = new URL("admin.html", window.location.href).href;

let db = null;
try {
  if (firebaseConfig.apiKey && firebaseConfig.projectId) {
    const app = initializeApp(firebaseConfig);
    db = getFirestore(app);
  }
} catch (err) {
  console.error("Initialisation Firebase :", err);
}

let uploadedXlsxRecords = null;
let serverXlsxRecords = null;

// ============================================================================
// 2. GRILLE TARIFAIRE CONSOLIDÉE (TABLEAU UNIQUE)
// ============================================================================
const TARIFS_CATALOG = [
  {
    formule: "Adhésion simple (licencié FFCT dans un autre club)",
    prices: { MB: 12.0, PB: 12.0, GB: 12.0 }
  },
  {
    formule: "EFV Mineurs - de 18 ans",
    prices: { MB: null, PB: 27.5, GB: 77.5 }
  },
  {
    formule: "Licence individuelle — Adultes plus de 25 ans",
    prices: { MB: 69.0, PB: 71.0, GB: 121.0 }
  },
  {
    formule: "Licence individuelle — Adultes 18 - 25 ans",
    prices: { MB: 52.5, PB: 54.5, GB: 104.5 }
  },
  {
    formule: "Licence famille — 1er adulte plus de 25 ans",
    prices: { MB: 69.0, PB: 71.0, GB: 121.0 }
  },
  {
    formule: "Licence famille — 2ème adulte plus de 25 ans",
    prices: { MB: 53.5, PB: 55.5, GB: 105.5 }
  },
  {
    formule: "Licence famille — Adultes 18 - 25 ans",
    prices: { MB: 52.5, PB: 54.5, GB: 104.5 }
  },
  {
    formule: "Licence famille — Mineurs 7 ans et plus",
    prices: { MB: 35.0, PB: 36.0, GB: 86.0 }
  },
  {
    formule: "Licence famille — Mineurs moins de 7 ans",
    prices: { MB: null, PB: 12.0, GB: 62.0 }
  }
];

const REVUE_PRICE = 35.0;

function formatEur(num) {
  if (typeof num !== "number" || Number.isNaN(num)) return "—";
  return num.toFixed(2).replace(".", ",") + " €";
}

function getSelectedFormulaPrice(formuleVal, braquetVal) {
  const entry = TARIFS_CATALOG.find((item) => item.formule === formuleVal);
  if (!entry) return 0;
  const b = (braquetVal || "PB").toUpperCase();
  if (typeof entry.prices[b] === "number") return entry.prices[b];
  if (typeof entry.prices.PB === "number") return entry.prices.PB;
  if (typeof entry.prices.GB === "number") return entry.prices.GB;
  if (typeof entry.prices.MB === "number") return entry.prices.MB;
  return 0;
}

// ============================================================================
// 3. CASES À COCHER OUI / NON EXCLUSIVES (UNE SEULE CASE POSSIBLE PAR GROUPE)
// ============================================================================
function setOuiNonGroupValue(groupName, value) {
  const boxes = [...document.querySelectorAll(`input.oui-non-group[data-group="${groupName}"]`)];
  if (boxes.length === 0) return;
  const targetVal = value === "NON" ? "NON" : "OUI";
  boxes.forEach((cb) => {
    cb.checked = cb.value === targetVal;
  });
}

function getOuiNonGroupValue(groupName, fallback = "OUI") {
  const checkedBox = document.querySelector(
    `input.oui-non-group[data-group="${groupName}"]:checked`
  );
  return checkedBox ? checkedBox.value : fallback;
}

document.querySelectorAll("input.oui-non-group").forEach((cb) => {
  cb.addEventListener("change", () => {
    const groupName = cb.dataset.group;
    const groupBoxes = [
      ...document.querySelectorAll(`input.oui-non-group[data-group="${groupName}"]`)
    ];
    if (cb.checked) {
      groupBoxes.forEach((other) => {
        if (other !== cb) other.checked = false;
      });
    } else {
      cb.checked = true;
    }
  });
});

// ============================================================================
// 4. SIGNATURE SUR CANVAS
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
// 5. ÉTATS DYNAMIQUES (RECHERCHE, TARIFS, PAIEMENT, MINEUR / EFV)
// ============================================================================
const typeInscriptionEl = document.getElementById("typeInscription");
const numLicenceInputEl = document.getElementById("numLicence");
const renewalLookupBoxEl = document.getElementById("renewalLookupBox");
const lookupLicenceEl = document.getElementById("lookupLicence");
const lookupNomEl = document.getElementById("lookupNom");
const lookupPrenomEl = document.getElementById("lookupPrenom");
const btnSearchDossierEl = document.getElementById("btnSearchDossier");
const btnClearLookupEl = document.getElementById("btnClearLookup");
const lookupStatusEl = document.getElementById("lookupStatus");
const lookupResultsListEl = document.getElementById("lookupResultsList");
const importXlsxFileEl = document.getElementById("importXlsxFile");
const xlsxSourceStatusEl = document.getElementById("xlsxSourceStatus");

const validationSansModificationBoxEl = document.getElementById("validationSansModificationBox");
const validationSansModificationEl = document.getElementById("validationSansModification");

const dateNaissanceEl = document.getElementById("dateNaissance");
const chkActiviteEfvEl = document.getElementById("chkActiviteEfv");
const formuleCotisationEl = document.getElementById("formuleCotisation");
const formuleBraquetEl = document.getElementById("formuleBraquet");
const modePaiementEl = document.getElementById("modePaiement");
const paiementVirementBoxEl = document.getElementById("paiementVirementBox");
const paiementChequeBoxEl = document.getElementById("paiementChequeBox");
const paiementEspecesBoxEl = document.getElementById("paiementEspecesBox");
const virementRecuEl = document.getElementById("virementRecu");
const chequeRecuEl = document.getElementById("chequeRecu");
const chequePoseBanqueEl = document.getElementById("chequePoseBanque");
const especesRecuEl = document.getElementById("especesRecu");

const abonnementRevueEl = document.getElementById("abonnementRevue");
const montantTotalEl = document.getElementById("montantTotal");
const tarifsTableBodyEl = document.getElementById("tarifsTableBody");

const sectionMineurAutorisationEl = document.getElementById("sectionMineurAutorisation");
const blocQuestionnaireSanteJeuneEl = document.getElementById("blocQuestionnaireSanteJeune");
const blocQuestionnaireSanteAdulteEl = document.getElementById("blocQuestionnaireSanteAdulte");
const questionnaireSanteAdulteEl = document.getElementById("questionnaireSanteAdulte");
const faitLeEl = document.getElementById("faitLe");

let matchedDossierLoaded = false;

if (faitLeEl && !faitLeEl.value) {
  faitLeEl.value = new Date().toISOString().slice(0, 10);
}

function syncPaymentStatusBoxes() {
  const mode = modePaiementEl?.value || "Virement";
  if (paiementVirementBoxEl) {
    paiementVirementBoxEl.style.display = mode === "Virement" ? "flex" : "none";
  }
  if (paiementChequeBoxEl) {
    paiementChequeBoxEl.style.display = mode === "Chèque" ? "flex" : "none";
  }
  if (paiementEspecesBoxEl) {
    paiementEspecesBoxEl.style.display = mode === "Espèces" ? "flex" : "none";
  }
}

if (modePaiementEl) {
  modePaiementEl.addEventListener("change", syncPaymentStatusBoxes);
}
syncPaymentStatusBoxes();

function setValidationSansModificationVisibility(visible, uncheck = true) {
  const shouldShow = Boolean(visible && typeInscriptionEl?.value === "Renouvellement");
  if (validationSansModificationBoxEl) {
    validationSansModificationBoxEl.style.display = shouldShow ? "block" : "none";
  }
  if ((!shouldShow || uncheck) && validationSansModificationEl) {
    validationSansModificationEl.checked = false;
  }
}

function syncLookupBoxVisibility() {
  const isRenewal = typeInscriptionEl?.value === "Renouvellement";
  const hasLicenceTyped = Boolean((numLicenceInputEl?.value || "").trim());
  const shouldShowBox = isRenewal || hasLicenceTyped;

  if (renewalLookupBoxEl) {
    renewalLookupBoxEl.style.display = shouldShowBox ? "block" : "none";
  }

  if (shouldShowBox && hasLicenceTyped && lookupLicenceEl && !lookupLicenceEl.value.trim()) {
    lookupLicenceEl.value = numLicenceInputEl.value.trim();
  }

  if (!isRenewal) {
    matchedDossierLoaded = false;
    setValidationSansModificationVisibility(false, true);
  } else {
    setValidationSansModificationVisibility(matchedDossierLoaded, false);
  }
}

if (typeInscriptionEl) {
  typeInscriptionEl.addEventListener("change", syncLookupBoxVisibility);
}
if (numLicenceInputEl) {
  numLicenceInputEl.addEventListener("input", () => {
    syncLookupBoxVisibility();
    if (validationSansModificationEl) validationSansModificationEl.checked = false;
  });
}
syncLookupBoxVisibility();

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

function renderConsolidatedTariffsTable() {
  if (!tarifsTableBodyEl) return;
  const selectedFormule = formuleCotisationEl?.value || "";
  const selectedBraquet = (formuleBraquetEl?.value || "PB").toUpperCase();
  const revueAdd = abonnementRevueEl?.checked ? REVUE_PRICE : 0;

  tarifsTableBodyEl.innerHTML = TARIFS_CATALOG.map((row) => {
    const isSelected = row.formule === selectedFormule;
    const rawPrice = isSelected
      ? getSelectedFormulaPrice(row.formule, selectedBraquet) + revueAdd
      : null;

    return `
      <tr style="${isSelected ? "background:#f0f9ff; font-weight:700;" : ""}">
        <td>${row.formule}</td>
        <td>${formatEur(row.prices.MB)}</td>
        <td>${formatEur(row.prices.PB)}</td>
        <td>${formatEur(row.prices.GB)}</td>
        <td>${isSelected ? formatEur(rawPrice) : "—"}</td>
      </tr>
    `;
  }).join("");
}

function syncMinorAndHealthSections() {
  const dobValue = dateNaissanceEl?.value || "";
  const isMinor = isMinorForSeason2027(dobValue);
  const isEfvSelected = Boolean(chkActiviteEfvEl?.checked);

  if (sectionMineurAutorisationEl) {
    sectionMineurAutorisationEl.style.display = isMinor ? "block" : "none";
  }

  if (blocQuestionnaireSanteJeuneEl) {
    blocQuestionnaireSanteJeuneEl.style.display = isMinor && isEfvSelected ? "block" : "none";
  }

  if (blocQuestionnaireSanteAdulteEl) {
    blocQuestionnaireSanteAdulteEl.style.display = !isMinor ? "block" : "none";
  }
  if (isMinor && questionnaireSanteAdulteEl) {
    questionnaireSanteAdulteEl.checked = false;
  }
}

function updateTotalMontant() {
  const formuleVal = formuleCotisationEl?.value || "";
  const braquetVal = (formuleBraquetEl?.value || "PB").toUpperCase();
  const revueChecked = Boolean(abonnementRevueEl?.checked);

  let amount = getSelectedFormulaPrice(formuleVal, braquetVal);
  if (revueChecked) {
    amount += REVUE_PRICE;
  }

  if (montantTotalEl) {
    montantTotalEl.value = formatEur(amount);
  }
  renderConsolidatedTariffsTable();
}

[dateNaissanceEl, chkActiviteEfvEl, formuleCotisationEl, formuleBraquetEl, abonnementRevueEl].forEach(
  (el) => {
    if (!el) return;
    el.addEventListener("change", () => {
      syncMinorAndHealthSections();
      updateTotalMontant();
      if (validationSansModificationEl) validationSansModificationEl.checked = false;
    });
  }
);

["nom", "prenom", "email", "telephone", "adresse", "codePostal", "ville"].forEach((id) => {
  const el = document.getElementById(id);
  if (el) {
    el.addEventListener("input", () => {
      if (validationSansModificationEl) validationSansModificationEl.checked = false;
    });
  }
});

syncMinorAndHealthSections();
updateTotalMontant();

// ============================================================================
// 6. LECTURE DU FICHIER EXCEL "Prise de licence 2027.xlsx" & RECHERCHE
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

function pickValueByKeys(rowObj, candidateKeys) {
  const entries = Object.entries(rowObj || {});
  const normalizedMap = new Map(
    entries.map(([k, v]) => [normalizeText(k).replace(/[^a-z0-9]/g, ""), v])
  );

  for (const key of candidateKeys) {
    const cleanKey = normalizeText(key).replace(/[^a-z0-9]/g, "");
    if (normalizedMap.has(cleanKey)) {
      const val = normalizedMap.get(cleanKey);
      if (val !== undefined && val !== null && String(val).trim() !== "") {
        return val;
      }
    }
  }
  return "";
}

function formatExcelDateToIso(val) {
  if (!val) return "";
  if (typeof val === "number" && window.XLSX?.SSF?.parse_date_code) {
    const parsed = window.XLSX.SSF.parse_date_code(val);
    if (parsed && parsed.y && parsed.m && parsed.d) {
      return `${String(parsed.y).padStart(4, "0")}-${String(parsed.m).padStart(2, "0")}-${String(parsed.d).padStart(2, "0")}`;
    }
  }
  const str = String(val).trim();
  const isoMatch = str.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoMatch) return `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}`;
  const frMatch = str.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  if (frMatch) return `${frMatch[3]}-${frMatch[2]}-${frMatch[1]}`;
  return str;
}

function normalizeRecordFields(raw, sourceLabel) {
  const licence = pickValueByKeys(raw, [
    "numLicence",
    "numeroLicence",
    "numero_licence",
    "licence",
    "nlicence",
    "numlic"
  ]);
  const nom = pickValueByKeys(raw, ["nom", "lastName", "nomAdherent", "nom_adherent"]);
  const prenom = pickValueByKeys(raw, ["prenom", "firstName", "prenomAdherent", "prenom_adherent"]);
  const dobRaw = pickValueByKeys(raw, [
    "dateNaissance",
    "date_naissance",
    "naissance",
    "ddn",
    "datedenaissance"
  ]);
  const email = pickValueByKeys(raw, ["email", "mail", "courriel", "adresseMail"]);
  const telephone = pickValueByKeys(raw, [
    "telephone",
    "tel",
    "portable",
    "mobile",
    "numTel"
  ]);
  const adresse = pickValueByKeys(raw, ["adresse", "rue", "adressePostale", "voie"]);
  const codePostal = pickValueByKeys(raw, ["codePostal", "code_postal", "cp", "postal"]);
  const ville = pickValueByKeys(raw, ["ville", "commune", "localite"]);

  const activiteRaw = pickValueByKeys(raw, ["activites", "activite", "pratique", "discipline"]);
  const activites = Array.isArray(raw.activites)
    ? raw.activites
    : activiteRaw
      ? String(activiteRaw)
          .split(/[,;/]+/)
          .map((s) => s.trim())
          .filter(Boolean)
      : [];

  return {
    ...raw,
    _sourceLabel: sourceLabel,
    numLicence: String(licence || "").trim(),
    nom: String(nom || "").trim(),
    prenom: String(prenom || "").trim(),
    dateNaissance: formatExcelDateToIso(dobRaw),
    email: String(email || "").trim(),
    telephone: String(telephone || "").trim(),
    adresse: String(adresse || "").trim(),
    codePostal: String(codePostal || "").trim(),
    ville: String(ville || "").trim(),
    activites
  };
}

async function parseXlsxArrayBuffer(arrayBuffer, sourceLabel) {
  const XLSX = await ensureXlsxLoaded();
  const workbook = XLSX.read(arrayBuffer, { type: "array" });
  const firstSheetName = workbook.SheetNames[0];
  if (!firstSheetName) return [];
  const worksheet = workbook.Sheets[firstSheetName];
  const rows = XLSX.utils.sheet_to_json(worksheet, { defval: "" });
  return rows.map((row, index) =>
    normalizeRecordFields(
      {
        id: `xlsx_${firstSheetName}_${index + 1}`,
        ...row
      },
      sourceLabel
    )
  );
}

async function loadServerXlsxIfAvailable() {
  if (serverXlsxRecords !== null) return serverXlsxRecords;
  try {
    const resp = await fetch(IMPORT_XLSX_URL, { cache: "no-store" });
    if (!resp.ok) {
      serverXlsxRecords = [];
      return serverXlsxRecords;
    }
    const buf = await resp.arrayBuffer();
    serverXlsxRecords = await parseXlsxArrayBuffer(buf, IMPORT_XLSX_FILENAME);
    if (xlsxSourceStatusEl && serverXlsxRecords.length > 0 && !uploadedXlsxRecords) {
      xlsxSourceStatusEl.textContent = `${IMPORT_XLSX_FILENAME} chargé (${serverXlsxRecords.length} lignes)`;
    }
    return serverXlsxRecords;
  } catch (_) {
    serverXlsxRecords = [];
    return serverXlsxRecords;
  }
}

if (importXlsxFileEl) {
  importXlsxFileEl.addEventListener("change", async (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) {
      uploadedXlsxRecords = null;
      if (xlsxSourceStatusEl) {
        xlsxSourceStatusEl.textContent = `Fichier cible : ${IMPORT_XLSX_FILENAME}`;
      }
      return;
    }

    try {
      if (xlsxSourceStatusEl) {
        xlsxSourceStatusEl.textContent = `Lecture de ${file.name}...`;
      }
      const buf = await file.arrayBuffer();
      uploadedXlsxRecords = await parseXlsxArrayBuffer(buf, file.name);
      if (xlsxSourceStatusEl) {
        xlsxSourceStatusEl.textContent = `${file.name} chargé (${uploadedXlsxRecords.length} lignes)`;
      }
    } catch (err) {
      console.error("Erreur lecture fichier Excel :", err);
      uploadedXlsxRecords = null;
      if (xlsxSourceStatusEl) {
        xlsxSourceStatusEl.textContent = `Erreur lecture Excel : ${err.message}`;
      }
    }
  });
}

function getDossierTimestamp(d) {
  if (d.createdAt) {
    if (typeof d.createdAt.toDate === "function") return d.createdAt.toDate().getTime();
    if (typeof d.createdAt.seconds === "number") return d.createdAt.seconds * 1000;
    const t = new Date(d.createdAt).getTime();
    if (!Number.isNaN(t)) return t;
  }
  if (d.updatedAt) {
    if (typeof d.updatedAt.toDate === "function") return d.updatedAt.toDate().getTime();
    if (typeof d.updatedAt.seconds === "number") return d.updatedAt.seconds * 1000;
    const t = new Date(d.updatedAt).getTime();
    if (!Number.isNaN(t)) return t;
  }
  if (d.faitLe) {
    const t = new Date(d.faitLe).getTime();
    if (!Number.isNaN(t)) return t;
  }
  return 0;
}

function getDeletedIdsSet() {
  try {
    const arr = JSON.parse(localStorage.getItem(DELETED_IDS_KEY) || "[]");
    return new Set(Array.isArray(arr) ? arr : []);
  } catch (_) {
    return new Set();
  }
}

async function fetchAllCandidateDossiers() {
  const deletedIds = getDeletedIdsSet();
  const records = [];

  if (Array.isArray(uploadedXlsxRecords) && uploadedXlsxRecords.length > 0) {
    records.push(...uploadedXlsxRecords.filter((r) => !deletedIds.has(r.id)));
  } else {
    const serverRows = await loadServerXlsxIfAvailable();
    if (Array.isArray(serverRows) && serverRows.length > 0) {
      records.push(...serverRows.filter((r) => !deletedIds.has(r.id)));
    }
  }

  if (db) {
    const [inscriptionsSnap, importedSnap] = await Promise.all([
      getDocs(collection(db, COLLECTION_NAME)).catch((err) => {
        console.warn("Lecture inscriptions_2027 :", err);
        return null;
      }),
      getDocs(collection(db, IMPORTED_COLLECTION_NAME)).catch((err) => {
        console.warn("Lecture collection importée :", err);
        return null;
      })
    ]);

    if (inscriptionsSnap) {
      inscriptionsSnap.docs.forEach((docSnap) => {
        if (!deletedIds.has(docSnap.id)) {
          records.push(
            normalizeRecordFields({ id: docSnap.id, ...docSnap.data() }, "Inscription 2027")
          );
        }
      });
    }

    if (importedSnap) {
      importedSnap.docs.forEach((docSnap) => {
        if (!deletedIds.has(docSnap.id)) {
          records.push(
            normalizeRecordFields({ id: docSnap.id, ...docSnap.data() }, "Base importée")
          );
        }
      });
    }
  }

  try {
    const localList = JSON.parse(localStorage.getItem(LOCAL_STORAGE_KEY) || "[]");
    if (Array.isArray(localList)) {
      const existingIds = new Set(records.map((r) => r.id));
      localList.forEach((item) => {
        if (!existingIds.has(item.id) && !deletedIds.has(item.id)) {
          records.push(normalizeRecordFields(item, "Local"));
        }
      });
    }
  } catch (_) {}

  records.sort((a, b) => getDossierTimestamp(b) - getDossierTimestamp(a));
  return records;
}

function setSelectValueIfExists(selectId, value) {
  const el = document.getElementById(selectId);
  if (!el || value === undefined || value === null || value === "") return;
  const optionExists = [...el.options].some((opt) => opt.value === value);
  if (optionExists) {
    el.value = value;
  }
}

function fillFormFromDossier(d) {
  const setVal = (id, val) => {
    const el = document.getElementById(id);
    if (el && val !== undefined && val !== null) el.value = val;
  };

  setVal("numLicence", d.numLicence || "");
  setVal("nom", d.nom || "");
  setVal("prenom", d.prenom || "");
  setVal("dateNaissance", d.dateNaissance || "");
  setVal("email", d.email || "");
  setVal("telephone", d.telephone || "");
  setVal("adresse", d.adresse || "");
  setVal("codePostal", d.codePostal || "");
  setVal("ville", d.ville || "");

  const acts = Array.isArray(d.activites) ? d.activites : [];
  document.querySelectorAll('input[name="activites"]').forEach((cb) => {
    cb.checked = acts.includes(cb.value);
  });

  setSelectValueIfExists("formuleCotisation", d.formuleCotisation);
  setSelectValueIfExists("formuleBraquet", d.formuleBraquet || "PB");
  setSelectValueIfExists("modePaiement", d.modePaiement || "Virement");
  syncPaymentStatusBoxes();

  if (virementRecuEl) virementRecuEl.checked = Boolean(d.virementRecu);
  if (chequeRecuEl) chequeRecuEl.checked = Boolean(d.chequeRecu);
  if (chequePoseBanqueEl) chequePoseBanqueEl.checked = Boolean(d.chequePoseBanque);
  if (especesRecuEl) especesRecuEl.checked = Boolean(d.especesRecu);

  const revueEl = document.getElementById("abonnementRevue");
  if (revueEl) revueEl.checked = Boolean(d.abonnementRevue);

  setVal("rep1Nom", d.rep1Nom || "");
  setVal("rep1Prenom", d.rep1Prenom || "");
  setVal("rep1DateNaissance", d.rep1DateNaissance || "");

  if (d.autorisationParentale && typeof d.autorisationParentale === "object") {
    setOuiNonGroupValue("efvAuthActivites", d.autorisationParentale.activitesEncadrees || "OUI");
    setOuiNonGroupValue("efvAuthSoins", d.autorisationParentale.soinsUrgence || "OUI");
    setOuiNonGroupValue("efvAuthTrajetAutonome", d.autorisationParentale.trajetAutonome || "NON");
    setOuiNonGroupValue(
      "efvAuthVehiculeEncadrant",
      d.autorisationParentale.vehiculeEncadrant || "OUI"
    );
    setOuiNonGroupValue(
      "efvHonneurSanteReglements",
      d.autorisationParentale.honneurSanteReglements || "OUI"
    );
  }

  if (d.questionnaireSanteJeune && typeof d.questionnaireSanteJeune === "object") {
    setSelectValueIfExists("qSanteReponses", d.questionnaireSanteJeune.resultat);
    setOuiNonGroupValue(
      "qSanteAttestationHonneur",
      d.questionnaireSanteJeune.attestationHonneur || "OUI"
    );
  }

  setOuiNonGroupValue("noticeAssureur", d.noticeAssureur || "OUI");
  setOuiNonGroupValue("honorabilite", d.honorabilite || "OUI");
  setOuiNonGroupValue("droitImage", d.droitImage || "OUI");
  setOuiNonGroupValue("respectCodeStatuts", d.respectCodeStatuts || "OUI");
  setOuiNonGroupValue("respectReglement", d.respectReglement || "OUI");
  setOuiNonGroupValue("commCoordonnees", d.commCoordonnees || "OUI");

  if (questionnaireSanteAdulteEl) {
    questionnaireSanteAdulteEl.checked = Boolean(d.questionnaireSanteAdulte);
  }

  setVal("faitA", d.faitA || "Saint-Laurent-Nouan");

  matchedDossierLoaded = true;
  setValidationSansModificationVisibility(true, true);
  syncLookupBoxVisibility();
  syncMinorAndHealthSections();
  updateTotalMontant();
}

function renderLookupMatches(matches) {
  if (!lookupResultsListEl) return;
  if (!matches || matches.length <= 1) {
    lookupResultsListEl.style.display = "none";
    lookupResultsListEl.innerHTML = "";
    return;
  }

  lookupResultsListEl.style.display = "block";
  lookupResultsListEl.innerHTML =
    `<div style="font-size:0.85rem; font-weight:600; margin-bottom:0.35rem;">Plusieurs fiches trouvées (la plus récente est appliquée par défaut) :</div>` +
    matches
      .map((item, idx) => {
        const dtLabel = getDossierTimestamp(item)
          ? new Date(getDossierTimestamp(item)).toLocaleString("fr-FR")
          : item._sourceLabel || "Source";
        return `
          <button type="button" class="btn btn-outline" data-match-idx="${idx}" style="margin:0 0.4rem 0.4rem 0; font-size:0.82rem; min-height:34px; padding:0.3rem 0.65rem;">
            ${(item.nom || "").toUpperCase()} ${item.prenom || ""} — Licence ${item.numLicence || "—"} (${item._sourceLabel} • ${dtLabel})
          </button>
        `;
      })
      .join("");

  lookupResultsListEl.querySelectorAll("[data-match-idx]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const chosen = matches[Number(btn.dataset.matchIdx)];
      if (chosen) {
        fillFormFromDossier(chosen);
        if (lookupStatusEl) {
          lookupStatusEl.textContent = `Fiche importée (${chosen._sourceLabel}) : ${(chosen.nom || "").toUpperCase()} ${chosen.prenom || ""} — Licence ${chosen.numLicence || "—"}`;
          lookupStatusEl.className = "status-msg ok";
        }
      }
    });
  });
}

async function handleSearchDossier() {
  const licQuery = normalizeLicence(
    lookupLicenceEl?.value || numLicenceInputEl?.value || ""
  );
  const nomQuery = normalizeText(
    lookupNomEl?.value || document.getElementById("nom")?.value || ""
  );
  const prenomQuery = normalizeText(
    lookupPrenomEl?.value || document.getElementById("prenom")?.value || ""
  );

  const hasFullName = Boolean(nomQuery && prenomQuery);

  if (!licQuery && !hasFullName) {
    matchedDossierLoaded = false;
    setValidationSansModificationVisibility(false, true);
    if (lookupStatusEl) {
      lookupStatusEl.textContent = "Saisissez un numéro de licence ou l'ensemble Nom et Prénom.";
      lookupStatusEl.className = "status-msg err";
    }
    return;
  }

  if (lookupStatusEl) {
    lookupStatusEl.textContent = `Recherche dans ${IMPORT_XLSX_FILENAME} et les dossiers enregistrés...`;
    lookupStatusEl.className = "status-msg";
  }

  try {
    const all = await fetchAllCandidateDossiers();

    let matches = [];
    if (licQuery) {
      matches = all.filter((d) => normalizeLicence(d.numLicence) === licQuery);
    }

    if (matches.length === 0 && hasFullName) {
      matches = all.filter(
        (d) => normalizeText(d.nom) === nomQuery && normalizeText(d.prenom) === prenomQuery
      );
    }

    if (matches.length === 0) {
      matchedDossierLoaded = false;
      setValidationSansModificationVisibility(false, true);
      renderLookupMatches([]);
      if (lookupStatusEl) {
        lookupStatusEl.textContent = "Aucune fiche trouvée avec ce numéro de licence ou ce nom/prénom.";
        lookupStatusEl.className = "status-msg err";
      }
      return;
    }

    const latest = matches[0];
    fillFormFromDossier(latest);
    renderLookupMatches(matches);

    if (lookupStatusEl) {
      const suffix =
        matches.length > 1 ? ` (${matches.length} fiches trouvées, version la plus récente importée)` : "";
      lookupStatusEl.textContent = `Fiche importée (${latest._sourceLabel}) : ${(latest.nom || "").toUpperCase()} ${latest.prenom || ""} — Licence ${latest.numLicence || "—"}${suffix}`;
      lookupStatusEl.className = "status-msg ok";
    }
  } catch (err) {
    console.error("Erreur recherche fiche :", err);
    matchedDossierLoaded = false;
    setValidationSansModificationVisibility(false, true);
    if (lookupStatusEl) {
      lookupStatusEl.textContent = "Erreur lors de la recherche : " + err.message;
      lookupStatusEl.className = "status-msg err";
    }
  }
}

if (btnSearchDossierEl) {
  btnSearchDossierEl.addEventListener("click", handleSearchDossier);
}

[lookupLicenceEl, lookupNomEl, lookupPrenomEl].forEach((el) => {
  if (!el) return;
  el.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      handleSearchDossier();
    }
  });
});

if (btnClearLookupEl) {
  btnClearLookupEl.addEventListener("click", () => {
    if (lookupLicenceEl) lookupLicenceEl.value = "";
    if (lookupNomEl) lookupNomEl.value = "";
    if (lookupPrenomEl) lookupPrenomEl.value = "";
    if (lookupStatusEl) lookupStatusEl.textContent = "";
    matchedDossierLoaded = false;
    setValidationSansModificationVisibility(false, true);
    renderLookupMatches([]);
  });
}

// ============================================================================
// 7. ENREGISTREMENT DE L'INSCRIPTION / DU RENOUVELLEMENT
// ============================================================================
const inscriptionForm = document.getElementById("inscriptionForm");
const formStatusEl = document.getElementById("formStatus");

if (inscriptionForm) {
  inscriptionForm.addEventListener("submit", async (e) => {
    e.preventDefault();

    if (!hasSignature || !canvas) {
      if (formStatusEl) {
        formStatusEl.textContent = "Veuillez apposer une signature avant de valider.";
        formStatusEl.className = "status-msg err";
      }
      return;
    }

    const activites = [...document.querySelectorAll('input[name="activites"]:checked')].map(
      (cb) => cb.value
    );

    const dobValue = document.getElementById("dateNaissance")?.value || "";
    const estMineur = isMinorForSeason2027(dobValue);
    const isEfvSelected = activites.some((a) => a.toLowerCase().includes("efv"));
    const showQuestionnaireJeune = Boolean(estMineur && isEfvSelected);

    const isRenewal = typeInscriptionEl?.value === "Renouvellement";
    const canValidateUnchanged = Boolean(isRenewal && matchedDossierLoaded);

    const autorisationParentale = estMineur
      ? {
          activitesEncadrees: getOuiNonGroupValue("efvAuthActivites", "OUI"),
          soinsUrgence: getOuiNonGroupValue("efvAuthSoins", "OUI"),
          trajetAutonome: getOuiNonGroupValue("efvAuthTrajetAutonome", "NON"),
          vehiculeEncadrant: getOuiNonGroupValue("efvAuthVehiculeEncadrant", "OUI"),
          honneurSanteReglements: getOuiNonGroupValue("efvHonneurSanteReglements", "OUI")
        }
      : null;

    const questionnaireSanteJeune = showQuestionnaireJeune
      ? {
          resultat: document.getElementById("qSanteReponses")?.value || "",
          attestationHonneur: getOuiNonGroupValue("qSanteAttestationHonneur", "OUI")
        }
      : null;

    const payload = {
      typeInscription: typeInscriptionEl?.value || "Nouvelle adhésion",
      numLicence: numLicenceInputEl?.value?.trim() || "",
      validationSansModification: Boolean(
        canValidateUnchanged && validationSansModificationEl?.checked
      ),
      nom: document.getElementById("nom")?.value?.trim() || "",
      prenom: document.getElementById("prenom")?.value?.trim() || "",
      dateNaissance: dobValue,
      estMineur,
      efvMineur: showQuestionnaireJeune,
      email: document.getElementById("email")?.value?.trim() || "",
      telephone: document.getElementById("telephone")?.value?.trim() || "",
      adresse: document.getElementById("adresse")?.value?.trim() || "",
      codePostal: document.getElementById("codePostal")?.value?.trim() || "",
      ville: document.getElementById("ville")?.value?.trim() || "",
      activites,
      formuleCotisation: formuleCotisationEl?.value || "",
      formuleBraquet: formuleBraquetEl?.value || "PB",
      modePaiement: modePaiementEl?.value || "Virement",
      virementRecu: Boolean(virementRecuEl?.checked),
      chequeRecu: Boolean(chequeRecuEl?.checked),
      chequePoseBanque: Boolean(chequePoseBanqueEl?.checked),
      especesRecu: Boolean(especesRecuEl?.checked),
      abonnementRevue: Boolean(abonnementRevueEl?.checked),
      montantTotal: montantTotalEl?.value || "0,00 €",
      rep1Nom: document.getElementById("rep1Nom")?.value?.trim() || "",
      rep1Prenom: document.getElementById("rep1Prenom")?.value?.trim() || "",
      rep1DateNaissance: document.getElementById("rep1DateNaissance")?.value || "",
      autorisationParentale,
      questionnaireSanteJeune,
      questionnaireSanteAdulte: !estMineur
        ? Boolean(questionnaireSanteAdulteEl?.checked)
        : false,
      noticeAssureur: getOuiNonGroupValue("noticeAssureur", "OUI"),
      honorabilite: getOuiNonGroupValue("honorabilite", "OUI"),
      droitImage: getOuiNonGroupValue("droitImage", "OUI"),
      respectCodeStatuts: getOuiNonGroupValue("respectCodeStatuts", "OUI"),
      respectReglement: getOuiNonGroupValue("respectReglement", "OUI"),
      commCoordonnees: getOuiNonGroupValue("commCoordonnees", "OUI"),
      faitA: document.getElementById("faitA")?.value?.trim() || "Saint-Laurent-Nouan",
      faitLe: document.getElementById("faitLe")?.value || new Date().toISOString().slice(0, 10),
      signatureDataUrl: canvas.toDataURL("image/png"),
      createdAt: serverTimestamp()
    };

    const submitBtn = document.getElementById("btnSubmitInscription");
    if (submitBtn) submitBtn.disabled = true;

    try {
      if (db) {
        await addDoc(collection(db, COLLECTION_NAME), payload);
      } else {
        const localList = JSON.parse(localStorage.getItem(LOCAL_STORAGE_KEY) || "[]");
        localList.push({
          id: "local_" + Date.now(),
          ...payload,
          createdAt: new Date().toISOString()
        });
        localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(localList));
      }

      if (formStatusEl) {
        formStatusEl.textContent = "Inscription 2027 enregistrée avec succès.";
        formStatusEl.className = "status-msg ok";
      }

      inscriptionForm.reset();
      setOuiNonGroupValue("efvAuthActivites", "OUI");
      setOuiNonGroupValue("efvAuthSoins", "OUI");
      setOuiNonGroupValue("efvAuthTrajetAutonome", "NON");
      setOuiNonGroupValue("efvAuthVehiculeEncadrant", "OUI");
      setOuiNonGroupValue("efvHonneurSanteReglements", "OUI");
      setOuiNonGroupValue("qSanteAttestationHonneur", "OUI");
      setOuiNonGroupValue("noticeAssureur", "OUI");
      setOuiNonGroupValue("honorabilite", "OUI");
      setOuiNonGroupValue("droitImage", "OUI");
      setOuiNonGroupValue("respectCodeStatuts", "OUI");
      setOuiNonGroupValue("respectReglement", "OUI");
      setOuiNonGroupValue("commCoordonnees", "OUI");

      if (faitLeEl) faitLeEl.value = new Date().toISOString().slice(0, 10);
      if (ctx && canvas) {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        hasSignature = false;
      }
      matchedDossierLoaded = false;
      if (lookupStatusEl) lookupStatusEl.textContent = "";
      renderLookupMatches([]);
      setValidationSansModificationVisibility(false, true);
      syncLookupBoxVisibility();
      syncPaymentStatusBoxes();
      syncMinorAndHealthSections();
      updateTotalMontant();
    } catch (err) {
      console.error("Erreur enregistrement inscription :", err);
      if (formStatusEl) {
        formStatusEl.textContent = "Erreur lors de l'enregistrement : " + err.message;
        formStatusEl.className = "status-msg err";
      }
    } finally {
      if (submitBtn) submitBtn.disabled = false;
    }
  });
}

// ============================================================================
// 8. VERROUILLAGE DE L'ACCÈS DIRECT À L'ESPACE BUREAU
// ============================================================================
const btnOpenAdminEl = document.getElementById("btnOpenAdmin");
const adminPinModalEl = document.getElementById("adminPinModal");
const adminPinInputEl = document.getElementById("adminPinInput");
const adminPinErrorEl = document.getElementById("adminPinError");
const btnCancelAdminPinEl = document.getElementById("btnCancelAdminPin");
const btnValidateAdminPinEl = document.getElementById("btnValidateAdminPin");

function openAdminPinModal() {
  if (!adminPinModalEl) return;
  if (adminPinInputEl) adminPinInputEl.value = "";
  if (adminPinErrorEl) adminPinErrorEl.textContent = "";
  adminPinModalEl.style.display = "flex";
  setTimeout(() => adminPinInputEl?.focus(), 50);
}

function closeAdminPinModal() {
  if (adminPinModalEl) adminPinModalEl.style.display = "none";
}

function verifyAdminPin() {
  const entered = (adminPinInputEl?.value || "").trim();
  if (entered === ADMIN_ACCESS_CODE) {
    sessionStorage.setItem(ADMIN_SESSION_KEY, "1");
    window.location.assign(ADMIN_PAGE_URL);
  } else {
    if (adminPinErrorEl) adminPinErrorEl.textContent = "Code incorrect. Veuillez réessayer.";
    if (adminPinInputEl) {
      adminPinInputEl.value = "";
      adminPinInputEl.focus();
    }
  }
}

if (btnOpenAdminEl) {
  btnOpenAdminEl.addEventListener("click", (e) => {
    e.preventDefault();
    openAdminPinModal();
  });
}

if (btnCancelAdminPinEl) {
  btnCancelAdminPinEl.addEventListener("click", closeAdminPinModal);
}

if (btnValidateAdminPinEl) {
  btnValidateAdminPinEl.addEventListener("click", verifyAdminPin);
}

if (adminPinInputEl) {
  adminPinInputEl.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      verifyAdminPin();
    } else if (e.key === "Escape") {
      closeAdminPinModal();
    }
  });
}

if (adminPinModalEl) {
  adminPinModalEl.addEventListener("click", (e) => {
    if (e.target === adminPinModalEl) closeAdminPinModal();
  });
}
