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
// 1. CONFIGURATION FIREBASE & FOND DE PLAN PNG HD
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

// Fond de plan PNG haute définition (A4 portrait conseillé : ex. 2480x3508 px à 300 DPI)
const BACKGROUND_PNG_CANDIDATES = [
  "./declaration-licencie-2027-hd.png",
  "./declaration-licencie-2027.png"
];
const CLUB_NAME_LABEL = "CCRV41 - Saint-Laurent-Nouan";
const PDF_CALIBRATION_GRID = false;

// Format A4 standard en points PDF (595.28 x 841.89 pt)
const A4_WIDTH = 595.28;
const A4_HEIGHT = 841.89;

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
  try {
    const set = getDeletedIdsSet();
    set.add(String(id));
    localStorage.setItem(DELETED_IDS_KEY, JSON.stringify([...set]));
  } catch (_) {}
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
  if (!Array.isArray(rawDocs) || rawDocs.length === 0) return [];

  const keptDocs = [];
  for (const d of rawDocs) {
    let data = null;
    try {
      data = { id: d.id, ...d.data() };
    } catch (_) {
      keptDocs.push(d);
      continue;
    }

    if (matchesPermanentPurgeTarget(data)) {
      addDeletedId(d.id);
      if (db && !String(d.id).startsWith("local_")) {
        try {
          await deleteDoc(doc(db, COLLECTION_NAME, d.id));
        } catch (err) {
          console.warn(`Suppression Firestore ignorée pour ${d.id} :`, err);
        }
      }
    } else {
      keptDocs.push(d);
    }
  }
  return keptDocs;
}

function getTimestampMs(item) {
  if (item?.createdAt) {
    if (typeof item.createdAt.toDate === "function") return item.createdAt.toDate().getTime();
    if (typeof item.createdAt.seconds === "number") return item.createdAt.seconds * 1000;
    const t = new Date(item.createdAt).getTime();
    if (!Number.isNaN(t)) return t;
  }
  if (item?.updatedAt) {
    if (typeof item.updatedAt.toDate === "function") return item.updatedAt.toDate().getTime();
    if (typeof item.updatedAt.seconds === "number") return item.updatedAt.seconds * 1000;
    const t = new Date(item.updatedAt).getTime();
    if (!Number.isNaN(t)) return t;
  }
  if (item?.faitLe) {
    const t = new Date(item.faitLe).getTime();
    if (!Number.isNaN(t)) return t;
  }
  return 0;
}

function normalizeIdentityKey(item) {
  const lic = String(item?.numLicence || "")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
  if (lic) return `LIC:${lic}`;

  const norm = (s) =>
    String(s || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .trim()
      .toLowerCase()
      .replace(/\s+/g, " ");
  return `PERS:${norm(item?.nom)}|${norm(item?.prenom)}|${String(item?.dateNaissance || "").trim()}`;
}

function computeLatestByAdherent(items) {
  const map = new Map();
  items.forEach((item) => {
    const key = normalizeIdentityKey(item);
    const currentLatest = map.get(key);
    if (!currentLatest || getTimestampMs(item) >= getTimestampMs(currentLatest)) {
      map.set(key, item);
    }
  });

  const latestIds = new Set();
  map.forEach((latestItem) => {
    if (latestItem && latestItem.id) latestIds.add(latestItem.id);
  });
  return latestIds;
}

function deduplicateLocalStorageInscriptions(deletedIds = new Set()) {
  try {
    const raw = JSON.parse(localStorage.getItem(LOCAL_STORAGE_KEY) || "[]");
    if (!Array.isArray(raw)) return [];

    const validItems = raw.filter((item) => {
      if (!item || typeof item !== "object") return false;
      if (item.id && deletedIds.has(String(item.id))) return false;
      if (matchesPermanentPurgeTarget(item)) return false;
      return true;
    });

    const latestByIdentity = new Map();
    validItems.forEach((item) => {
      const key = normalizeIdentityKey(item);
      const current = latestByIdentity.get(key);
      if (!current || getTimestampMs(item) >= getTimestampMs(current)) {
        latestByIdentity.set(key, item);
      }
    });

    const cleanedLatest = [...latestByIdentity.values()].sort(
      (a, b) => getTimestampMs(b) - getTimestampMs(a)
    );
    localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(cleanedLatest));
    return cleanedLatest;
  } catch (err) {
    console.warn("Nettoyage localStorage ignoré :", err);
    return [];
  }
}

function isPaymentReceived(item) {
  const mode = item?.modePaiement || "Virement";
  if (mode === "Virement") return Boolean(item?.virementRecu);
  if (mode === "Chèque") return Boolean(item?.chequeRecu);
  if (mode === "Espèces") return Boolean(item?.especesRecu);
  return Boolean(item?.virementRecu || item?.chequeRecu || item?.especesRecu);
}

function getPaymentStatusBadgeHtml(item) {
  const mode = item?.modePaiement || "Virement";
  const received = isPaymentReceived(item);
  const chequePose = Boolean(item?.chequePoseBanque);

  const lines = [];
  if (received) {
    lines.push(
      `<span style="display:inline-block; background:#15803d; color:#fff; font-weight:700; font-size:0.75rem; padding:0.18rem 0.48rem; border-radius:999px;">✓ VALIDÉ COMPLÈTEMENT</span>`
    );
  } else {
    lines.push(
      `<span style="display:inline-block; background:#fef3c7; color:#92400e; border:1px solid #f59e0b; font-weight:700; font-size:0.75rem; padding:0.18rem 0.48rem; border-radius:999px;">⏳ Paiement à réceptionner</span>`
    );
  }

  if (mode === "Virement") {
    lines.push(
      `<div style="margin-top:0.25rem; font-size:0.78rem;">Virement reçu : <strong>${item.virementRecu ? "OUI" : "NON"}</strong></div>`
    );
  } else if (mode === "Chèque") {
    lines.push(
      `<div style="margin-top:0.25rem; font-size:0.78rem;">Chèque reçu : <strong>${item.chequeRecu ? "OUI" : "NON"}</strong></div>`
    );
    if (chequePose) {
      lines.push(
        `<span style="display:inline-block; margin-top:0.25rem; background:#dbeafe; color:#1e40af; border:1px solid #60a5fa; font-weight:700; font-size:0.74rem; padding:0.15rem 0.45rem; border-radius:999px;">🏦 Chèque posé à la banque</span>`
      );
    } else if (item.chequeRecu) {
      lines.push(
        `<span style="display:inline-block; margin-top:0.25rem; background:#fae8ff; color:#86198f; border:1px solid #e879f9; font-weight:700; font-size:0.74rem; padding:0.15rem 0.45rem; border-radius:999px;">📌 Chèque à poser à la banque</span>`
      );
    } else {
      lines.push(
        `<div style="margin-top:0.2rem; font-size:0.76rem;" class="hint">Chèque posé banque : NON</div>`
      );
    }
  } else if (mode === "Espèces") {
    lines.push(
      `<div style="margin-top:0.25rem; font-size:0.78rem;">Espèces reçu : <strong>${item.especesRecu ? "OUI" : "NON"}</strong></div>`
    );
  }

  return lines.join("");
}

function getPaymentPlainText(item) {
  const mode = item?.modePaiement || "Virement";
  const valideTxt = isPaymentReceived(item) ? "VALIDÉ COMPLÈTEMENT" : "EN ATTENTE PAIEMENT";
  if (mode === "Virement") return `${valideTxt} | Virement reçu: ${item?.virementRecu ? "OUI" : "NON"}`;
  if (mode === "Chèque") {
    return `${valideTxt} | Chèque reçu: ${item?.chequeRecu ? "OUI" : "NON"} | Chèque posé banque: ${item?.chequePoseBanque ? "OUI" : "NON"}`;
  }
  return `${valideTxt} | Espèces reçu: ${item?.especesRecu ? "OUI" : "NON"}`;
}

function parseAmount(montantStr) {
  if (!montantStr) return 0;
  const val = parseFloat(String(montantStr).replace(/[^\d,.-]/g, "").replace(",", "."));
  return Number.isNaN(val) ? 0 : val;
}

function formatDateDisplay(item) {
  const ms = getTimestampMs(item);
  if (ms > 0) return new Date(ms).toLocaleDateString("fr-FR");
  return item?.faitLe || "—";
}

function formatFrDateString(isoOrDate) {
  if (!isoOrDate) return "";
  const m = String(isoOrDate).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[3]}/${m[2]}/${m[1]}`;
  return String(isoOrDate);
}

/**
 * Décompose une date (AAAA-MM-JJ, JJ/MM/AAAA ou timestamp/Date) en { jj, mm, aaaa }
 * sans aucun caractère "/" afin d'alimenter séparément chaque case.
 */
function splitDatePartsWithoutSlash(isoOrDate) {
  if (!isoOrDate) return { jj: "", mm: "", aaaa: "" };
  const raw = String(isoOrDate).trim();

  const iso = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) {
    return {
      jj: iso[3].replace(/\D/g, ""),
      mm: iso[2].replace(/\D/g, ""),
      aaaa: iso[1].replace(/\D/g, "")
    };
  }

  const fr = raw.match(/^(\d{1,2})[\/\-\.\s](\d{1,2})[\/\-\.\s](\d{4})/);
  if (fr) {
    return {
      jj: fr[1].padStart(2, "0").replace(/\D/g, ""),
      mm: fr[2].padStart(2, "0").replace(/\D/g, ""),
      aaaa: fr[3].replace(/\D/g, "")
    };
  }

  const dt = new Date(raw);
  if (!Number.isNaN(dt.getTime())) {
    return {
      jj: String(dt.getDate()).padStart(2, "0"),
      mm: String(dt.getMonth() + 1).padStart(2, "0"),
      aaaa: String(dt.getFullYear())
    };
  }

  return { jj: "", mm: "", aaaa: "" };
}

function hasPractice(item, keyword) {
  const acts = Array.isArray(item?.activites) ? item.activites : [];
  return acts.some((a) => String(a || "").toLowerCase().includes(keyword.toLowerCase()));
}

function getPracticesSummary(item) {
  const flags = [
    hasPractice(item, "gravel") ? "Gravel" : null,
    hasPractice(item, "cyclo") ? "Cyclo" : null,
    hasPractice(item, "vtt") ? "VTT" : null,
    hasPractice(item, "efv") ? "EFV (7+ ans)" : null
  ].filter(Boolean);
  return flags.length > 0 ? flags.join(" • ") : "Aucune";
}

function getHealthAndEngagementsSummary(item) {
  const parts = [];
  if (item?.estMineur) {
    parts.push("Mineur (Auth. parentale)");
    if (item?.questionnaireSanteJeune) {
      parts.push(`Quest. jeune: ${item.questionnaireSanteJeune.resultat || "—"}`);
    }
  } else {
    parts.push(`Quest. adulte: ${item?.questionnaireSanteAdulte ? "OUI" : "NON"}`);
  }
  parts.push(
    `Assureur:${item?.noticeAssureur || "—"} • Honorab:${item?.honorabilite || "—"} • Image:${item?.droitImage || "—"}`
  );
  return parts.join(" | ");
}

// ============================================================================
// 4. GÉNÉRATION PDF A4 SUR FOND DE PLAN PNG HAUTE DÉFINITION
// ============================================================================
async function ensurePdfLibLoaded() {
  if (window.PDFLib) return window.PDFLib;
  await new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = PDF_LIB_CDN_URL;
    s.onload = resolve;
    s.onerror = () => reject(new Error("Chargement pdf-lib impossible."));
    document.head.appendChild(s);
  });
  return window.PDFLib;
}

async function fetchBackgroundPngBytes() {
  for (const url of BACKGROUND_PNG_CANDIDATES) {
    try {
      const resp = await fetch(url, { cache: "no-store" });
      if (resp.ok) {
        return await resp.arrayBuffer();
      }
    } catch (_) {}
  }
  throw new Error(
    `Aucun fond de plan PNG trouvé (${BACKGROUND_PNG_CANDIDATES.join(", ")}). Ajoutez l'image PNG HD à côté de admin.html.`
  );
}

/**
 * Coordonnées sur page A4 (595.28 x 841.89 pt, origine en bas à gauche).
 * Les dates sont placées par cases séparées (JJ, MM, AAAA) sans slash "/".
 */
const COUPON_FIELD_MAP = {
  jeSoussigne: { x: 115, y: 503, size: 9.5, bold: true },
  soussigneJJ: { x: 81, y: 484, size: 9 },
  soussigneMM: { x: 116, y: 484, size: 9 },
  soussigneAAAA: { x: 145, y: 484, size: 9 },

  mineurNomPrenom: { x: 215, y: 460, size: 9.5, bold: true },
  mineurJJ: { x: 81, y: 440, size: 9 },
  mineurMM: { x: 116, y: 440, size: 9 },
  mineurAAAA: { x: 145, y: 440, size: 9 },

  nomClub: { x: 235, y: 426, size: 9, bold: true },

  chkNoticePriseConnaissance: { x: 56, y: 378, size: 8.5 },
  chkNoticeInteretGaranties: { x: 56, y: 351, size: 8.5 },
  chkChoixFormule: { x: 56, y: 311, size: 8.5 },

  chkMB: { x: 178.5, y: 311, size: 8.5 },
  chkPB: { x: 247.5, y: 311, size: 8.5 },
  chkGB: { x: 316.5, y: 311, size: 8.5 },

  chkAucuneOption: { x: 316.5, y: 284, size: 8.5 },

  faitA: { x: 78, y: 256, size: 9 },
  faitLeJJ: { x: 266, y: 256, size: 9 },
  faitLeMM: { x: 294, y: 256, size: 9 },
  faitLeAAAA: { x: 322, y: 256, size: 9 },

  signatureBox: { x: 65, y: 202, width: 170, height: 24 }
};

function drawCalibrationGridOnPage(page, font, rgb) {
  const { width, height } = page.getSize();
  const gridColor = rgb(0.85, 0.15, 0.15);

  for (let x = 0; x <= width; x += 25) {
    page.drawLine({
      start: { x, y: 0 },
      end: { x, y: height },
      thickness: x % 50 === 0 ? 0.5 : 0.2,
      color: gridColor,
      opacity: x % 50 === 0 ? 0.55 : 0.25
    });
    if (x % 50 === 0) {
      page.drawText(`${x}`, { x: x + 2, y: height - 12, size: 7, font, color: gridColor });
      page.drawText(`${x}`, { x: x + 2, y: 10, size: 7, font, color: gridColor });
    }
  }

  for (let y = 0; y <= height; y += 25) {
    page.drawLine({
      start: { x: 0, y },
      end: { x: width, y },
      thickness: y % 50 === 0 ? 0.5 : 0.2,
      color: gridColor,
      opacity: y % 50 === 0 ? 0.55 : 0.25
    });
    if (y % 50 === 0) {
      page.drawText(`${y}`, { x: 3, y: y + 2, size: 7, font, color: gridColor });
    }
  }
}

async function generateInsuranceCouponPdf(item) {
  const pngBytes = await fetchBackgroundPngBytes();
  const { PDFDocument, StandardFonts, rgb } = await ensurePdfLibLoaded();

  const pdfDoc = await PDFDocument.create();
  const page = pdfDoc.addPage([A4_WIDTH, A4_HEIGHT]);

  const bgImage = await pdfDoc.embedPng(pngBytes);
  page.drawImage(bgImage, {
    x: 0,
    y: 0,
    width: A4_WIDTH,
    height: A4_HEIGHT
  });

  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const ink = rgb(0.05, 0.1, 0.25);

  if (PDF_CALIBRATION_GRID) {
    drawCalibrationGridOnPage(page, fontRegular, rgb);
  }

  const drawText = (cfg, val) => {
    const txt = String(val ?? "").replace(/—/g, "-").trim();
    if (!txt || !cfg) return;
    page.drawText(txt, {
      x: cfg.x,
      y: cfg.y,
      size: cfg.size || 9,
      font: cfg.bold ? fontBold : fontRegular,
      color: ink
    });
  };

  const drawX = (cfg, ok) => {
    if (!ok || !cfg) return;
    page.drawText("x", {
      x: cfg.x,
      y: cfg.y,
      size: cfg.size || 8.5,
      font: fontBold,
      color: ink
    });
  };

  const adherentFull = `${(item?.nom || "").toUpperCase()} ${item?.prenom || ""}`.trim();
  const repFull = `${(item?.rep1Nom || "").toUpperCase()} ${item?.rep1Prenom || ""}`.trim();

  if (item?.estMineur) {
    drawText(COUPON_FIELD_MAP.jeSoussigne, repFull || adherentFull);
    const rd = splitDatePartsWithoutSlash(item?.rep1DateNaissance);
    drawText(COUPON_FIELD_MAP.soussigneJJ, rd.jj);
    drawText(COUPON_FIELD_MAP.soussigneMM, rd.mm);
    drawText(COUPON_FIELD_MAP.soussigneAAAA, rd.aaaa);

    drawText(COUPON_FIELD_MAP.mineurNomPrenom, adherentFull);
    const md = splitDatePartsWithoutSlash(item?.dateNaissance);
    drawText(COUPON_FIELD_MAP.mineurJJ, md.jj);
    drawText(COUPON_FIELD_MAP.mineurMM, md.mm);
    drawText(COUPON_FIELD_MAP.mineurAAAA, md.aaaa);
  } else {
    drawText(COUPON_FIELD_MAP.jeSoussigne, adherentFull);
    const ad = splitDatePartsWithoutSlash(item?.dateNaissance);
    drawText(COUPON_FIELD_MAP.soussigneJJ, ad.jj);
    drawText(COUPON_FIELD_MAP.soussigneMM, ad.mm);
    drawText(COUPON_FIELD_MAP.soussigneAAAA, ad.aaaa);
  }

  drawText(COUPON_FIELD_MAP.nomClub, CLUB_NAME_LABEL);
  const noticeOk = item?.noticeAssureur !== "NON";
  drawX(COUPON_FIELD_MAP.chkNoticePriseConnaissance, noticeOk);
  drawX(COUPON_FIELD_MAP.chkNoticeInteretGaranties, noticeOk);
  drawX(COUPON_FIELD_MAP.chkChoixFormule, true);

  const braquet = (item?.formuleBraquet || "PB").toUpperCase();
  drawX(COUPON_FIELD_MAP.chkMB, braquet === "MB");
  drawX(COUPON_FIELD_MAP.chkPB, braquet === "PB");
  drawX(COUPON_FIELD_MAP.chkGB, braquet === "GB");
  drawX(COUPON_FIELD_MAP.chkAucuneOption, true);

  drawText(COUPON_FIELD_MAP.faitA, item?.faitA || "Saint-Laurent-Nouan");
  const faitDate = splitDatePartsWithoutSlash(item?.faitLe || formatDateDisplay(item));
  drawText(COUPON_FIELD_MAP.faitLeJJ, faitDate.jj);
  drawText(COUPON_FIELD_MAP.faitLeMM, faitDate.mm);
  drawText(COUPON_FIELD_MAP.faitLeAAAA, faitDate.aaaa);

  if (item?.signatureDataUrl && String(item.signatureDataUrl).startsWith("data:image/png;base64,")) {
    try {
      const png = await pdfDoc.embedPng(item.signatureDataUrl);
      const box = COUPON_FIELD_MAP.signatureBox;
      const scale = Math.min(box.width / png.width, box.height / png.height);
      const w = png.width * scale;
      const h = png.height * scale;
      page.drawImage(png, { x: box.x, y: box.y + (box.height - h) / 2, width: w, height: h });
    } catch (_) {}
  }

  const saved = await pdfDoc.save();
  const blob = new Blob([saved], { type: "application/pdf" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `declaration-licencie-2027_${(item?.nom || "Adherent").trim()}.pdf`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 3000);
}

// ============================================================================
// 5. CHARGEMENT DES DOSSIERS
// ============================================================================
async function loadInscriptions() {
  setStatusMessage("Chargement des dossiers 2027...");
  renderTable([]);

  let deletedIds = getDeletedIdsSet();
  let items = [];
  let firestoreError = "";

  if (db) {
    try {
      const snap = await getDocs(collection(db, COLLECTION_NAME));
      const cleanDocs = await purgeTargetedInscriptionsFromFirestore(snap.docs);
      deletedIds = getDeletedIdsSet();
      items = cleanDocs
        .filter((d) => !deletedIds.has(d.id))
        .map((d) => ({ id: d.id, ...d.data() }));
    } catch (fsErr) {
      console.error("Erreur lecture Firestore :", fsErr);
      firestoreError = fsErr?.message || "Erreur Firestore";
    }
  } else {
    firestoreError = "Firebase non initialisé";
  }

  try {
    const localLatestList = deduplicateLocalStorageInscriptions(deletedIds);
    if (Array.isArray(localLatestList) && localLatestList.length > 0) {
      const existingIds = new Set(items.map((x) => String(x.id)));
      const existingIdentities = new Set(items.map((x) => normalizeIdentityKey(x)));
      const remainingLocal = [];

      localLatestList.forEach((loc) => {
        const locId = String(loc.id || "");
        const locKey = normalizeIdentityKey(loc);
        const alreadyInFirestore =
          (locId && existingIds.has(locId)) ||
          (!locId.startsWith("local_") && existingIdentities.has(locKey));

        if (!alreadyInFirestore && !deletedIds.has(locId) && !matchesPermanentPurgeTarget(loc)) {
          items.push(loc);
          remainingLocal.push(loc);
        }
      });

      localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(remainingLocal));
    }
  } catch (locErr) {
    console.warn("Erreur traitement localStorage :", locErr);
  }

  items = items.filter((item) => !matchesPermanentPurgeTarget(item));
  items.sort((a, b) => getTimestampMs(b) - getTimestampMs(a));
  allInscriptions = items;
  latestIdByAdherent = computeLatestByAdherent(allInscriptions);

  updateStats(allInscriptions);
  renderTable(getFilteredInscriptions());

  if (firestoreError && allInscriptions.length === 0) {
    setStatusMessage(`Lecture Firestore bloquée (${firestoreError}).`, "err");
  } else if (firestoreError) {
    setStatusMessage(`${allInscriptions.length} dossier(s) local(aux) (${firestoreError}).`, "err");
  } else {
    setStatusMessage(`${allInscriptions.length} dossier(s) chargé(s).`, "ok");
  }
}

function updateStats(list) {
  if (statTotalEl) statTotalEl.textContent = String(list.length);
  if (statEfvEl) {
    statEfvEl.textContent = String(list.filter((x) => x.efvMineur || hasPractice(x, "efv")).length);
  }
  if (statValidesEl) {
    statValidesEl.textContent = String(list.filter((x) => isPaymentReceived(x)).length);
  }
  if (statMontantEl) {
    const total = list.reduce((acc, x) => acc + parseAmount(x.montantTotal), 0);
    statMontantEl.textContent = total.toFixed(2).replace(".", ",") + " €";
  }
}

function getFilteredInscriptions() {
  const q = (searchInputEl?.value || "").trim().toLowerCase();
  const typeFilter = filterTypeEl?.value || "ALL";
  const payFilter = filterPaiementEl?.value || "ALL";

  return allInscriptions.filter((item) => {
    if (typeFilter !== "ALL" && item.typeInscription !== typeFilter) return false;
    const received = isPaymentReceived(item);
    const isCheque = (item.modePaiement || "Virement") === "Chèque";
    if (payFilter === "VALIDE" && !received) return false;
    if (payFilter === "EN_ATTENTE" && received) return false;
    if (payFilter === "CHEQUE_A_POSER" && !(isCheque && item.chequeRecu && !item.chequePoseBanque)) return false;
    if (payFilter === "CHEQUE_POSE" && !(isCheque && item.chequePoseBanque)) return false;
    if (q) {
      const hay = [
        item.nom,
        item.prenom,
        item.email,
        item.telephone,
        item.numLicence,
        item.ville,
        item.formuleCotisation,
        item.modePaiement,
        getPracticesSummary(item)
      ]
        .join(" ")
        .toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

// ============================================================================
// 6. AFFICHAGE TABLEAU, PAIEMENT, PDF & SUPPRESSION
// ============================================================================
function renderTable(rows) {
  if (!tbodyEl) return;

  if (!rows || rows.length === 0) {
    tbodyEl.innerHTML = `<tr><td colspan="11" style="text-align:center; padding:1.25rem;">Aucun dossier trouvé.</td></tr>`;
    return;
  }

  tbodyEl.innerHTML = rows
    .map((item) => {
      const isLatest = latestIdByAdherent.has(item.id);
      const rowStyle = isLatest ? "background:#dcfce7; border-left:4px solid #16a34a;" : "";
      const badge = isLatest
        ? `<span style="display:inline-block; margin-left:0.35rem; background:#16a34a; color:#fff; font-size:0.7rem; font-weight:700; padding:0.1rem 0.42rem; border-radius:999px;">Plus récente</span>`
        : "";
      const formuleCourt = `${item.formuleCotisation || "—"} (${item.formuleBraquet || "PB"}${
        item.abonnementRevue ? " + Revue 35€" : ""
      })`;

      return `
        <tr style="${rowStyle}">
          <td>${formatDateDisplay(item)}</td>
          <td>${item.typeInscription || "Nouvelle adhésion"}${badge}</td>
          <td>${item.numLicence || "—"}</td>
          <td><strong>${(item.nom || "").toUpperCase()}</strong> ${item.prenom || ""}<br/><small class="hint">${item.email || ""}</small></td>
          <td>${item.estMineur ? "Mineur" : "Adulte"}<br/><small class="hint">${item.dateNaissance || "—"}</small></td>
          <td>${getPracticesSummary(item)}</td>
          <td>${formuleCourt}</td>
          <td><strong>${item.montantTotal || "0,00 €"}</strong><br/><small class="hint">${item.modePaiement || ""}</small></td>
          <td>${getPaymentStatusBadgeHtml(item)}</td>
          <td><small>${getHealthAndEngagementsSummary(item)}</small></td>
          <td style="white-space:nowrap;">
            <button type="button" class="btn btn-outline btn-detail" data-id="${item.id}" style="padding:0.25rem 0.55rem; min-height:32px; font-size:0.8rem;">Voir / Paiement</button>
            <button type="button" class="btn btn-outline btn-pdf-row" data-id="${item.id}" style="padding:0.25rem 0.55rem; min-height:32px; font-size:0.8rem;">PDF</button>
            <button type="button" class="btn btn-outline btn-delete" data-id="${item.id}" style="padding:0.25rem 0.55rem; min-height:32px; font-size:0.8rem; color:#b91c1c; border-color:#fca5a5;">Suppr.</button>
          </td>
        </tr>
      `;
    })
    .join("");

  tbodyEl.querySelectorAll(".btn-detail").forEach((btn) => {
    btn.addEventListener("click", () => {
      const found = allInscriptions.find((x) => x.id === btn.dataset.id);
      if (found) openDetailModal(found);
    });
  });

  tbodyEl.querySelectorAll(".btn-pdf-row").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const found = allInscriptions.find((x) => x.id === btn.dataset.id);
      if (!found) return;
      try {
        await generateInsuranceCouponPdf(found);
        setStatusMessage(`Coupon PDF généré pour ${(found.nom || "").toUpperCase()} ${found.prenom || ""}.`, "ok");
      } catch (err) {
        alert("Erreur PDF : " + err.message);
      }
    });
  });

  tbodyEl.querySelectorAll(".btn-delete").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const id = btn.dataset.id;
      const found = allInscriptions.find((x) => x.id === id);
      const label = found ? `${found.nom || ""} ${found.prenom || ""}`.trim() : id;
      if (!confirm(`Supprimer le dossier de ${label} ?`)) return;

      btn.disabled = true;
      try {
        if (db && !String(id).startsWith("local_")) {
          await deleteDoc(doc(db, COLLECTION_NAME, id));
        }
        addDeletedId(id);

        const localList = JSON.parse(localStorage.getItem(LOCAL_STORAGE_KEY) || "[]");
        if (Array.isArray(localList)) {
          localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(localList.filter((x) => x.id !== id)));
        }

        allInscriptions = allInscriptions.filter((x) => x.id !== id);
        latestIdByAdherent = computeLatestByAdherent(allInscriptions);
        updateStats(allInscriptions);
        renderTable(getFilteredInscriptions());
        setStatusMessage(`Dossier supprimé (${label}).`, "ok");
      } catch (err) {
        console.error("Échec suppression Firestore :", err);
        btn.disabled = false;
        setStatusMessage(`Suppression impossible : ${err.message}`, "err");
        alert(`Suppression impossible (${err.message}). Vérifiez les règles Firestore (allow delete).`);
      }
    });
  });
}

function openDetailModal(item) {
  if (!detailModalEl || !detailBodyEl) return;

  detailBodyEl.innerHTML = `
    <h2>${(item.nom || "").toUpperCase()} ${item.prenom || ""}</h2>
    <p><strong>Type :</strong> ${item.typeInscription || "—"} • <strong>N° Licence :</strong> ${item.numLicence || "—"}</p>
    <p><strong>Naissance :</strong> ${formatFrDateString(item.dateNaissance) || "—"} • <strong>Tél :</strong> ${item.telephone || "—"} • <strong>Email :</strong> ${item.email || "—"}</p>
    <p><strong>Adresse :</strong> ${item.adresse || "—"}, ${item.codePostal || ""} ${item.ville || ""}</p>
    <p><strong>Pratiques :</strong> ${getPracticesSummary(item)}</p>
    <p><strong>Formule :</strong> ${item.formuleCotisation || "—"} • <strong>Total :</strong> <strong>${item.montantTotal || "0,00 €"}</strong> (${item.modePaiement || ""})</p>
    <div class="info-box" style="margin:1rem 0;">
      <h3>Suivi du paiement</h3>
      <div class="checkbox-group" style="display:flex; flex-direction:column; gap:0.5rem; margin-top:0.4rem;">
        <label><input type="checkbox" id="modalVirementRecu" ${item.virementRecu ? "checked" : ""} /> <span>Virement reçu</span></label>
        <label><input type="checkbox" id="modalChequeRecu" ${item.chequeRecu ? "checked" : ""} /> <span>Chèque reçu</span></label>
        <label><input type="checkbox" id="modalChequePoseBanque" ${item.chequePoseBanque ? "checked" : ""} /> <span>Chèque posé à la banque</span></label>
        <label><input type="checkbox" id="modalEspecesRecu" ${item.especesRecu ? "checked" : ""} /> <span>Paiement espèces reçu</span></label>
      </div>
      <div style="margin-top:0.75rem; display:flex; gap:0.6rem; flex-wrap:wrap; align-items:center;">
        <button type="button" id="btnSavePaymentStatus" class="btn btn-primary">Enregistrer l'état du paiement</button>
        <button type="button" id="btnGenerateInsurancePdf" class="btn btn-outline">📄 Générer PDF assurance</button>
        <span id="modalPaymentStatusMsg" class="status-msg"></span>
      </div>
    </div>
  `;
  detailModalEl.style.display = "flex";

  document.getElementById("btnGenerateInsurancePdf")?.addEventListener("click", async () => {
    try {
      await generateInsuranceCouponPdf(item);
    } catch (err) {
      alert("Erreur PDF : " + err.message);
    }
  });

  document.getElementById("btnSavePaymentStatus")?.addEventListener("click", async () => {
    const updatedFields = {
      virementRecu: Boolean(document.getElementById("modalVirementRecu")?.checked),
      chequeRecu: Boolean(document.getElementById("modalChequeRecu")?.checked),
      chequePoseBanque: Boolean(document.getElementById("modalChequePoseBanque")?.checked),
      especesRecu: Boolean(document.getElementById("modalEspecesRecu")?.checked),
      updatedAt: new Date().toISOString()
    };
    try {
      if (db && !String(item.id).startsWith("local_")) {
        await updateDoc(doc(db, COLLECTION_NAME, item.id), updatedFields);
      }
      Object.assign(item, updatedFields);
      updateStats(allInscriptions);
      renderTable(getFilteredInscriptions());
      const msg = document.getElementById("modalPaymentStatusMsg");
      if (msg) {
        msg.textContent = "État du paiement enregistré.";
        msg.className = "status-msg ok";
      }
    } catch (err) {
      alert("Erreur sauvegarde paiement : " + err.message);
    }
  });
}

btnCloseModalEl?.addEventListener("click", () => {
  if (detailModalEl) detailModalEl.style.display = "none";
});

async function handleExportXlsx() {
  const rows = getFilteredInscriptions();
  if (!rows.length) {
    alert("Aucune donnée à exporter.");
    return;
  }
  if (!window.XLSX) {
    await new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = XLSX_CDN_URL;
      s.onload = resolve;
      s.onerror = () => reject(new Error("Chargement Excel impossible."));
      document.head.appendChild(s);
    });
  }
  const ws = window.XLSX.utils.json_to_sheet(
    rows.map((r) => ({
      Date: formatDateDisplay(r),
      Plus_Recente: latestIdByAdherent.has(r.id) ? "OUI" : "NON",
      Type: r.typeInscription || "",
      Licence: r.numLicence || "",
      Nom: r.nom || "",
      Prenom: r.prenom || "",
      Naissance: r.dateNaissance || "",
      Email: r.email || "",
      Formule: r.formuleCotisation || "",
      Montant: r.montantTotal || "",
      Mode_Paiement: r.modePaiement || "",
      Paye: isPaymentReceived(r) ? "OUI" : "NON"
    }))
  );
  const wb = window.XLSX.utils.book_new();
  window.XLSX.utils.book_append_sheet(wb, ws, "Inscriptions_2027");
  window.XLSX.writeFile(wb, "CCRV41_Inscriptions_2027.xlsx");
}

[searchInputEl, filterTypeEl, filterPaiementEl].forEach((el) => {
  el?.addEventListener("input", () => renderTable(getFilteredInscriptions()));
  el?.addEventListener("change", () => renderTable(getFilteredInscriptions()));
});
btnRefreshEl?.addEventListener("click", loadInscriptions);
btnExportXlsxEl?.addEventListener("click", handleExportXlsx);

loadInscriptions();
