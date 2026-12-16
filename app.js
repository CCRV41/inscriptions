import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getFirestore,
  collection,
  addDoc,
  getDocs,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

// ============================================================================
// 1. CONFIGURATION FIREBASE & FICHIER D'IMPORT EXCEL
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
const IMPORT_XLSX_FILENAME = "Prise de licence 2027.xlsx";
const IMPORT_XLSX_URL = `./${encodeURI(IMPORT_XLSX_FILENAME)}`;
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
      // Garantit qu'une seule case reste cochée par question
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
// 5. ÉTATS DYNAMIQUES (TARIFS, MINEUR / EFV, QUESTIONNAIRES, RENOUVELLEMENT)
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
const importXlsxFileEl = document.getElementById("importXlsxFile");
const xlsxSourceStatusEl = document.getElementById("xlsxSourceStatus");

const validationSansModificationBoxEl = document.getElementById("validationSansModificationBox");
const validationSansModificationEl = document.getElementById("validationSansModification");

const dateNaissanceEl = document.getElementById("dateNaissance");
const chkActiviteEfvEl = document.getElementById("chkActiviteEfv");
const formuleCotisationEl = document.getElementById("formuleCotisation");
const formuleBraquetEl = document.getElementById("formuleBraquet");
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

  // Questionnaire santé jeune uniquement si mineur ET pratique EFV sélectionnée
  if (blocQuestionnaireSanteJeuneEl) {
    blocQuestionnaireSanteJeuneEl.style.display = isMinor && isEfvSelected ? "block" : "none";
  }

  // Pour les non-mineurs : uniquement la case à cocher du questionnaire santé adulte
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
    return server
