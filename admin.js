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

const btnLockAdminEl = document.getElementById("btnLockAdmin");
if (btnLockAdminEl) {
  btnLockAdminEl.addEventListener("click", (e) => {
    e.preventDefault();
    returnToPublicForm();
  });
}

const btnBackToFormEl = document.getElementById("btnBackToForm");
if (btnBackToFormEl) {
  btnBackToFormEl.addEventListener("click", (e) => {
    e.preventDefault();
    returnToPublicForm();
  });
}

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
const CLUB_NAME_LABEL = "CCRV41 — Saint-Laurent-Nouan";
// Passez à true temporairement pour imprimer une grille (x, y) si vous voulez affiner au millimètre
const PDF_CALIBRATION_GRID = false;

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

// ============================================================================
// 3. UTILITAIRES : PAIEMENT, VALIDATION, SUPPRESSION & INSCRIPTION PLUS RÉCENTE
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

function getTimestampMs(item) {
  if (item.createdAt) {
    if (typeof item.createdAt.toDate === "function") return item.createdAt.toDate().getTime();
    if (typeof item.createdAt.seconds === "number") return item.createdAt.seconds * 1000;
    const t = new Date(item.createdAt).getTime();
    if (!Number.isNaN(t)) return t;
  }
  if (item.updatedAt) {
    if (typeof item.updatedAt.toDate === "function") return item.updatedAt.toDate().getTime();
    if (typeof item.updatedAt.seconds === "number") return item.updatedAt.seconds * 1000;
    const t = new Date(item.updatedAt).getTime();
    if (!Number.isNaN(t)) return t;
  }
  if (item.faitLe) {
    const t = new Date(item.faitLe).getTime();
    if (!Number.isNaN(t)) return t;
  }
  return 0;
}

function normalizeIdentityKey(item) {
  const lic = String(item.numLicence || "")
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
  return `PERS:${norm(item.nom)}|${norm(item.prenom)}|${String(item.dateNaissance || "").trim()}`;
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

/**
 * Nettoie les doublons dans localStorage en conservant uniquement la ligne
 * la plus récente pour chaque inscrit (et en excluant les IDs supprimés).
 */
function deduplicateLocalStorageInscriptions(deletedIds = new Set()) {
  try {
    const raw = JSON.parse(localStorage.getItem(LOCAL_STORAGE_KEY) || "[]");
    if (!Array.isArray(raw)) return [];

    const validItems = raw.filter((item) => {
      if (!item || typeof item !== "object") return false;
      if (item.id && deletedIds.has(String(item.id))) return false;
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
    console.warn("Nettoyage des doublons localStorage ignoré :", err);
    return [];
  }
}

function isPaymentReceived(item) {
  const mode = item.modePaiement || "Virement";
  if (mode === "Virement") return Boolean(item.virementRecu);
  if (mode === "Chèque") return Boolean(item.chequeRecu);
  if (mode === "Espèces") return Boolean(item.especesRecu);
  return Boolean(item.virementRecu || item.chequeRecu || item.especesRecu);
}

function getPaymentStatusBadgeHtml(item) {
  const mode = item.modePaiement || "Virement";
  const received = isPaymentReceived(item);
  const chequePose = Boolean(item.chequePoseBanque);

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
  const mode = item.modePaiement || "Virement";
  const valideTxt = isPaymentReceived(item) ? "VALIDÉ COMPLÈTEMENT" : "EN ATTENTE PAIEMENT";
  if (mode === "Virement") {
    return `${valideTxt} | Virement reçu: ${item.virementRecu ? "OUI" : "NON"}`;
  }
  if (mode === "Chèque") {
    return `${valideTxt} | Chèque reçu: ${item.chequeRecu ? "OUI" : "NON"} | Chèque posé banque: ${item.chequePoseBanque ? "OUI" : "NON"}`;
  }
  return `${valideTxt} | Espèces reçu: ${item.especesRecu ? "OUI" : "NON"}`;
}

function parseAmount(montantStr) {
  if (!montantStr) return 0;
  const cleaned = String(montantStr)
    .replace(/[^\d,.-]/g, "")
    .replace(",", ".");
  const val = parseFloat(cleaned);
  return Number.isNaN(val) ? 0 : val;
}

function formatDateDisplay(item) {
  const ms = getTimestampMs(item);
  if (ms > 0) {
    return new Date(ms).toLocaleDateString("fr-FR");
  }
  return item.faitLe || "—";
}

function formatFrDateString(isoOrDate) {
  if (!isoOrDate) return "";
  const m = String(isoOrDate).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[3]}/${m[2]}/${m[1]}`;
  const d = new Date(isoOrDate);
  if (!Number.isNaN(d.getTime())) return d.toLocaleDateString("fr-FR");
  return String(isoOrDate);
}

function splitDateParts(isoOrDate) {
  if (!isoOrDate) return { jj: "", mm: "", aaaa: "" };
  const iso = String(isoOrDate).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return { jj: iso[3], mm: iso[2], aaaa: iso[1] };
  const fr = String(isoOrDate).match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  if (fr) return { jj: fr[1], mm: fr[2], aaaa: fr[3] };
  const d = new Date(isoOrDate);
  if (!Number.isNaN(d.getTime())) {
    return {
      jj: String(d.getDate()).padStart(2, "0"),
      mm: String(d.getMonth() + 1).padStart(2, "0"),
      aaaa: String(d.getFullYear())
    };
  }
  return { jj: "", mm: "", aaaa: "" };
}

function hasPractice(item, keyword) {
  const acts = Array.isArray(item.activites) ? item.activites : [];
  const target = keyword.toLowerCase();
  return acts.some((a) => String(a || "").toLowerCase().includes(target));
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
  if (item.estMineur) {
    parts.push("Mineur (Auth. parentale)");
    if (item.questionnaireSanteJeune) {
      parts.push(`Quest. jeune: ${item.questionnaireSanteJeune.resultat || "—"}`);
    }
  } else {
    parts.push(`Quest. adulte: ${item.questionnaireSanteAdulte ? "OUI" : "NON"}`);
  }
  parts.push(
    `Assureur:${item.noticeAssureur || "—"} • Honorab:${item.honorabilite || "—"} • Image:${item.droitImage || "—"} • Code:${item.respectCodeStatuts || "—"} • Règl:${item.respectReglement || "—"} • Coord:${item.commCoordonnees || "—"}`
  );
  if (item.validationSansModification) {
    parts.push("Sans modif");
  }
  return parts.join(" | ");
}

// ============================================================================
// 4. REPORT SUR LE COUPON "declaration-licencie-2027.pdf" (A4 PORTRAIT, 1 PAGE)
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
    script.src = PDF_LIB_CDN_URL;
    script.async = true;
    script.dataset.pdflibLoader = "1";
    script.onload = () => {
      if (window.PDFLib) resolve(window.PDFLib);
      else reject(new Error("pdf-lib indisponible après chargement."));
    };
    script.onerror = () => reject(new Error("Échec du chargement de pdf-lib."));
    document.head.appendChild(script);
  });
}

function safePdfText(val) {
  return String(val ?? "")
    .replace(/—/g, "-")
    .replace(/–/g, "-")
    .replace(/’/g, "'")
    .replace(/€/g, "EUR")
    .replace(/[\u0000-\u001F]/g, " ")
    .trim();
}

const COUPON_FIELD_MAP = {
  jeSoussigne: { x: 112, y: 502, size: 10, bold: true },
  soussigneJJ: { x: 76, y: 485, size: 9.5 },
  soussigneMM: { x: 115, y: 485, size: 9.5 },
  soussigneAAAA: { x: 148, y: 485, size: 9.5 },

  mineurNomPrenom: { x: 205, y: 458, size: 10, bold: true },
  mineurJJ: { x: 78, y: 440, size: 9.5 },
  mineurMM: { x: 118, y: 440, size: 9.5 },
  mineurAAAA: { x: 152, y: 440, size: 9.5 },

  nomClub: { x: 232, y: 421, size: 9.5, bold: true },

  chkNoticePriseConnaissance: { x: 35, y: 378, size: 10 },
  chkNoticeInteretGaranties: { x: 35, y: 351, size: 10 },
  chkChoixFormule: { x: 35, y: 311, size: 10 },

  chkMB: { x: 168, y: 311, size: 10 },
  chkPB: { x: 236, y: 311, size: 10 },
  chkGB: { x: 304, y: 311, size: 10 },

  chkAucuneOption: { x: 312, y: 284, size: 10 },

  faitA: { x: 68, y: 258, size: 9.5 },
  faitLe: { x: 252, y: 258, size: 9.5 },

  signatureBox: { x: 40, y: 180, width: 220, height: 55 }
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
  const pdfResp = await fetch(INSURANCE_PDF_URL, { cache: "no-store" });
  if (!pdfResp.ok) {
    throw new Error(
      `Impossible de charger le modèle original "${INSURANCE_PDF_URL}" (HTTP ${pdfResp.status}). Vérifiez qu'il est présent dans le dépôt GitHub.`
    );
  }

  const existingPdfBytes = await pdfResp.arrayBuffer();
  const { PDFDocument, StandardFonts, rgb } = await ensurePdfLibLoaded();

  const pdfDoc = await PDFDocument.load(existingPdfBytes);
  const pages = pdfDoc.getPages();
  if (!pages || pages.length === 0) {
    throw new Error("Le fichier PDF original ne contient aucune page.");
  }

  const page = pages[0];
  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const inkColor = rgb(0.05, 0.1, 0.25);

  const drawTextAt = (cfg, value) => {
    const txt = safePdfText(value);
    if (!txt || !cfg) return;
    page.drawText(txt, {
      x: cfg.x,
      y: cfg.y,
      size: cfg.size || 9.5,
      font: cfg.bold ? fontBold : fontRegular,
      color: inkColor
    });
  };

  const drawCheckAt = (cfg, checked) => {
    if (!checked || !cfg) return;
    page.drawText("X", {
      x: cfg.x,
      y: cfg.y,
      size: cfg.size || 10,
      font: fontBold,
      color: inkColor
    });
  };

  if (PDF_CALIBRATION_GRID) {
    drawCalibrationGridOnPage(page, fontRegular, rgb);
  }

  const adherentFull = `${(item.nom || "").toUpperCase()} ${item.prenom || ""}`.trim();
  const repFull = `${(item.rep1Nom || "").toUpperCase()} ${item.rep1Prenom || ""}`.trim();

  if (item.estMineur) {
    drawTextAt(COUPON_FIELD_MAP.jeSoussigne, repFull || adherentFull);
    const repDate = splitDateParts(item.rep1DateNaissance);
    drawTextAt(COUPON_FIELD_MAP.soussigneJJ, repDate.jj);
    drawTextAt(COUPON_FIELD_MAP.soussigneMM, repDate.mm);
    drawTextAt(COUPON_FIELD_MAP.soussigneAAAA, repDate.aaaa);

    drawTextAt(COUPON_FIELD_MAP.mineurNomPrenom, adherentFull);
    const minDate = splitDateParts(item.dateNaissance);
    drawTextAt(COUPON_FIELD_MAP.mineurJJ, minDate.jj);
    drawTextAt(COUPON_FIELD_MAP.mineurMM, minDate.mm);
    drawTextAt(COUPON_FIELD_MAP.mineurAAAA, minDate.aaaa);
  } else {
    drawTextAt(COUPON_FIELD_MAP.jeSoussigne, adherentFull);
    const adDate = splitDateParts(item.dateNaissance);
    drawTextAt(COUPON_FIELD_MAP.soussigneJJ, adDate.jj);
    drawTextAt(COUPON_FIELD_MAP.soussigneMM, adDate.mm);
    drawTextAt(COUPON_FIELD_MAP.soussigneAAAA, adDate.aaaa);
  }

  drawTextAt(COUPON_FIELD_MAP.nomClub, CLUB_NAME_LABEL);

  const noticeOk = item.noticeAssureur !== "NON";
  drawCheckAt(COUPON_FIELD_MAP.chkNoticePriseConnaissance, noticeOk);
  drawCheckAt(COUPON_FIELD_MAP.chkNoticeInteretGaranties, noticeOk);
  drawCheckAt(COUPON_FIELD_MAP.chkChoixFormule, true);

  const braquet = (item.formuleBraquet || "PB").toUpperCase();
  drawCheckAt(COUPON_FIELD_MAP.chkMB, braquet === "MB");
  drawCheckAt(COUPON_FIELD_MAP.chkPB, braquet === "PB");
  drawCheckAt(COUPON_FIELD_MAP.chkGB, braquet === "GB");

  drawCheckAt(COUPON_FIELD_MAP.chkAucuneOption, true);

  drawTextAt(COUPON_FIELD_MAP.faitA, item.faitA || "Saint-Laurent-Nouan");
  drawTextAt(COUPON_FIELD_MAP.faitLe, formatFrDateString(item.faitLe || formatDateDisplay(item)));

  if (
    item.signatureDataUrl &&
    String(item.signatureDataUrl).startsWith("data:image/png;base64,") &&
    COUPON_FIELD_MAP.signatureBox
  ) {
    try {
      const sigPng = await pdfDoc.embedPng(item.signatureDataUrl);
      const box = COUPON_FIELD_MAP.signatureBox;
      const scale = Math.min(box.width / sigPng.width, box.height / sigPng.height);
      const drawW = sigPng.width * scale;
      const drawH = sigPng.height * scale;
      page.drawImage(sigPng, {
        x: box.x,
        y: box.y + (box.height - drawH) / 2,
        width: drawW,
        height: drawH
      });
    } catch (sigErr) {
      console.warn("Intégration signature PNG ignorée :", sigErr);
    }
  }

  const savedBytes = await pdfDoc.save();
  const blob = new Blob([savedBytes], { type: "application/pdf" });
  const url = URL.createObjectURL(blob);

  const safeNom = String(item.nom || "Adherent")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Za-z0-9_-]/g, "_");
  const safePrenom = String(item.prenom || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Za-z0-9_-]/g, "_");

  const link = document.createElement("a");
  link.href = url;
  link.download = `declaration-licencie-2027_${safeNom}_${safePrenom}.pdf`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 3000);
}

// ============================================================================
// 5. CHARGEMENT DES DOSSIERS + DÉDUPLICATION (GARDE LE PLUS RÉCENT)
// ============================================================================
async function loadInscriptions() {
  if (adminStatusEl) {
    adminStatusEl.textContent = "Chargement des dossiers 2027...";
    adminStatusEl.className = "status-msg";
  }

  const deletedIds = getDeletedIdsSet();

  try {
    let items = [];
    if (db) {
      const snap = await getDocs(collection(db, COLLECTION_NAME));
      items = snap.docs
        .filter((d) => !deletedIds.has(d.id))
        .map((d) => ({ id: d.id, ...d.data() }));
    }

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

        if (!alreadyInFirestore && !deletedIds.has(locId)) {
          items.push(loc);
          remainingLocal.push(loc);
        }
      });

      localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(remainingLocal));
    }

    items.sort((a, b) => getTimestampMs(b) - getTimestampMs(a));

    allInscriptions = items;
    latestIdByAdherent = computeLatestByAdherent(allInscriptions);

    updateStats(allInscriptions);
    renderTable(getFilteredInscriptions());

    if (adminStatusEl) {
      adminStatusEl.textContent = `${allInscriptions.length} dossier(s) chargé(s).`;
      adminStatusEl.className = "status-msg ok";
    }
  } catch (err) {
    console.error("Erreur chargement inscriptions :", err);
    if (adminStatusEl) {
      adminStatusEl.textContent = "Erreur chargement : " + err.message;
      adminStatusEl.className = "status-msg err";
    }
  }
}

function updateStats(list) {
  if (statTotalEl) statTotalEl.textContent = String(list.length);

  const efvCount = list.filter(
    (x) => Boolean(x.efvMineur) || hasPractice(x, "efv")
  ).length;
  if (statEfvEl) statEfvEl.textContent = String(efvCount);

  const validesCount = list.filter((x) => isPaymentReceived(x)).length;
  if (statValidesEl) statValidesEl.textContent = String(validesCount);

  const totalEur = list.reduce((acc, x) => acc + parseAmount(x.montantTotal), 0);
  if (statMontantEl) {
    statMontantEl.textContent = totalEur.toFixed(2).replace(".", ",") + " €";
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
    if (payFilter === "CHEQUE_A_POSER" && !(isCheque && item.chequeRecu && !item.chequePoseBanque)) {
      return false;
    }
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
// 6. AFFICHAGE TABLEAU, MISE À JOUR PAIEMENT, PDF & SUPPRESSION DÉFINITIVE
// ============================================================================
function renderTable(rows) {
  if (!tbodyEl) return;

  if (!rows || rows.length === 0) {
    tbodyEl.innerHTML = `<tr><td colspan="11" style="text-align:center; padding:1.25rem;">Aucun dossier trouvé.</td></tr>`;
    return;
  }

  tbodyEl.innerHTML = rows
    .map((item) => {
      const isLatestForPerson = latestIdByAdherent.has(item.id);
      const rowStyle = isLatestForPerson
        ? "background:#dcfce7; border-left:4px solid #16a34a;"
        : "";
      const latestBadge = isLatestForPerson
        ? `<span style="display:inline-block; margin-left:0.35rem; background:#16a34a; color:#fff; font-size:0.7rem; font-weight:700; padding:0.1rem 0.42rem; border-radius:999px;">Plus récente</span>`
        : "";

      const statutAge = item.estMineur ? "Mineur" : "Adulte / Non-mineur";
      const formuleCourt = `${item.formuleCotisation || "—"} (${item.formuleBraquet || "PB"}${
        item.abonnementRevue ? " + Revue 35€" : ""
      })`;

      return `
        <tr style="${rowStyle}">
          <td>${formatDateDisplay(item)}</td>
          <td>${item.typeInscription || "Nouvelle adhésion"}${latestBadge}</td>
          <td>${item.numLicence || "—"}</td>
          <td><strong>${(item.nom || "").toUpperCase()}</strong> ${item.prenom || ""}<br/><small class="hint">${item.email || ""}</small></td>
          <td>${statutAge}<br/><small class="hint">${item.dateNaissance || "—"}</small></td>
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
        if (adminStatusEl) {
          adminStatusEl.textContent = `Coupon PDF généré pour ${(found.nom || "").toUpperCase()} ${found.prenom || ""}.`;
          adminStatusEl.className = "status-msg ok";
        }
      } catch (err) {
        console.error("Erreur génération PDF :", err);
        if (adminStatusEl) {
          adminStatusEl.textContent = "Erreur PDF : " + err.message;
          adminStatusEl.className = "status-msg err";
        }
        alert("Erreur lors de la génération du PDF assurance : " + err.message);
      }
    });
  });

  tbodyEl.querySelectorAll(".btn-delete").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const id = btn.dataset.id;
      const found = allInscriptions.find((x) => x.id === id);
      const label = found ? `${found.nom || ""} ${found.prenom || ""}`.trim() : id;
      if (!confirm(`Supprimer définitivement le dossier de ${label} ?`)) return;

      btn.disabled = true;
      try {
        if (db && !String(id).startsWith("local_")) {
          await deleteDoc(doc(db, COLLECTION_NAME, id));
        }

        addDeletedId(id);

        const localList = JSON.parse(localStorage.getItem(LOCAL_STORAGE_KEY) || "[]");
        if (Array.isArray(localList)) {
          const nextLocal = localList.filter((x) => x.id !== id);
          localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(nextLocal));
        }

        allInscriptions = allInscriptions.filter((x) => x.id !== id);
        latestIdByAdherent = computeLatestByAdherent(allInscriptions);
        updateStats(allInscriptions);
        renderTable(getFilteredInscriptions());

        if (adminStatusEl) {
          adminStatusEl.textContent = `Dossier supprimé définitivement (${label}).`;
          adminStatusEl.className = "status-msg ok";
        }
      } catch (err) {
        console.error("Échec suppression Firestore :", err);
        btn.disabled = false;
        if (adminStatusEl) {
          adminStatusEl.textContent = `Suppression impossible dans Firestore : ${err.message}`;
          adminStatusEl.className = "status-msg err";
        }
        alert(
          `La suppression dans la base de données a échoué (${err.message}).\nVérifiez que "allow delete" est bien publié dans les règles Firestore.`
        );
      }
    });
  });
}

function openDetailModal(item) {
  if (!detailModalEl || !detailBodyEl) return;

  const mode = item.modePaiement || "Virement";

  const authBlock = item.autorisationParentale
    ? `
      <h3>Autorisation parentale pour les mineurs</h3>
      <ul>
        <li>Activités encadrées (jamais seul) : <strong>${item.autorisationParentale.activitesEncadrees || "—"}</strong></li>
        <li>Soins d'urgence / hospitalisation (PSC1 ou SST) : <strong>${item.autorisationParentale.soinsUrgence || "—"}</strong></li>
        <li>Trajet autonome point RDV : <strong>${item.autorisationParentale.trajetAutonome || "—"}</strong></li>
        <li>Trajets véhicule encadrant EFV : <strong>${item.autorisationParentale.vehiculeEncadrant || "—"}</strong></li>
        <li>Déclaration honneur / santé / règlements : <strong>${item.autorisationParentale.honneurSanteReglements || "—"}</strong></li>
      </ul>
    `
    : `<p class="hint">Non-mineur : autorisation parentale mineur non applicable.</p>`;

  const healthBlock = item.estMineur
    ? item.questionnaireSanteJeune
      ? `
        <h3>Questionnaire santé jeune (EFV — Mineur)</h3>
        <p>Résultat : <strong>${item.questionnaireSanteJeune.resultat || "—"}</strong> • Attestation sur l'honneur : <strong>${item.questionnaireSanteJeune.attestationHonneur || "—"}</strong></p>
      `
      : `<p class="hint">Mineur sans pratique EFV sélectionnée : questionnaire santé jeune non requis.</p>`
    : `
      <h3>Questionnaire santé adulte</h3>
      <p>Case cochée : <strong>${item.questionnaireSanteAdulte ? "OUI" : "NON"}</strong></p>
    `;

  const sigHtml = item.signatureDataUrl
    ? `<div style="margin-top:0.75rem;"><strong>Signature :</strong><br/><img src="${item.signatureDataUrl}" alt="Signature" style="max-width:340px; border:1px solid #cbd5e1; border-radius:6px; background:#fff; margin-top:0.25rem;" /></div>`
    : "";

  detailBodyEl.innerHTML = `
    <h2>${(item.nom || "").toUpperCase()} ${item.prenom || ""}</h2>
    <p><strong>Type :</strong> ${item.typeInscription || "—"} • <strong>N° Licence :</strong> ${item.numLicence || "—"} • <strong>Validation sans modif :</strong> ${item.validationSansModification ? "OUI" : "NON"}</p>
    <p><strong>Naissance :</strong> ${formatFrDateString(item.dateNaissance) || "—"} (${item.estMineur ? "Mineur" : "Non-mineur"}) • <strong>Tél :</strong> ${item.telephone || "—"} • <strong>Email :</strong> ${item.email || "—"}</p>
    <p><strong>Adresse :</strong> ${item.adresse || "—"}, ${item.codePostal || ""} ${item.ville || ""}</p>
    <p><strong>Pratiques :</strong> ${getPracticesSummary(item)}</p>
    <p><strong>Formule :</strong> ${item.formuleCotisation || "—"} • <strong>Braquet :</strong> ${item.formuleBraquet || "—"} • <strong>Revue fédérale :</strong> ${item.abonnementRevue ? "OUI (+35,00 €)" : "NON"} • <strong>Total :</strong> <strong>${item.montantTotal || "0,00 €"}</strong></p>

    <div class="info-box" style="margin:1rem 0;">
      <h3>Suivi du paiement — Mode : ${mode}</h3>
      <div class="checkbox-group" style="display:flex; flex-direction:column; gap:0.5rem; margin-top:0.4rem;">
        <label>
          <input type="checkbox" id="modalVirementRecu" ${item.virementRecu ? "checked" : ""} />
          <span>Virement reçu</span>
        </label>
        <label>
          <input type="checkbox" id="modalChequeRecu" ${item.chequeRecu ? "checked" : ""} />
          <span>Chèque reçu</span>
        </label>
        <label>
          <input type="checkbox" id="modalChequePoseBanque" ${item.chequePoseBanque ? "checked" : ""} />
          <span>Chèque posé à la banque</span>
        </label>
        <label>
          <input type="checkbox" id="modalEspecesRecu" ${item.especesRecu ? "checked" : ""} />
          <span>Paiement espèces reçu</span>
        </label>
      </div>
      <div style="margin-top:0.75rem; display:flex; align-items:center; gap:0.6rem; flex-wrap:wrap;">
        <button type="button" id="btnSavePaymentStatus" class="btn btn-primary">Enregistrer l'état du paiement</button>
        <button type="button" id="btnGenerateInsurancePdf" class="btn btn-outline">📄 Générer PDF assurance</button>
        <span id="modalPaymentStatusMsg" class="status-msg"></span>
      </div>
    </div>

    ${
      item.rep1Nom || item.rep1Prenom
        ? `<p><strong>Représentant légal :</strong> ${item.rep1Nom || ""} ${item.rep1Prenom || ""} (${formatFrDateString(item.rep1DateNaissance) || "—"})</p>`
        : ""
    }
    ${authBlock}
    ${healthBlock}
    <h3>Déclarations & Engagements</h3>
    <ul>
      <li>Notice assureur : <strong>${item.noticeAssureur || "—"}</strong></li>
      <li>Honorabilité : <strong>${item.honorabilite || "—"}</strong></li>
      <li>Droit à l'image : <strong>${item.droitImage || "—"}</strong></li>
      <li>Respect Code de la route / statuts / règlements : <strong>${item.respectCodeStatuts || "—"}</strong></li>
      <li>Respect règlement intérieur : <strong>${item.respectReglement || "—"}</strong></li>
      <li>Communication coordonnées : <strong>${item.commCoordonnees || "—"}</strong></li>
    </ul>
    <p><strong>Fait à :</strong> ${item.faitA || "—"} <strong>le :</strong> ${formatFrDateString(item.faitLe) || "—"}</p>
    ${sigHtml}
  `;

  detailModalEl.style.display = "flex";

  const btnPdf = document.getElementById("btnGenerateInsurancePdf");
  const modalMsgEl = document.getElementById("modalPaymentStatusMsg");

  if (btnPdf) {
    btnPdf.addEventListener("click", async () => {
      btnPdf.disabled = true;
      try {
        const currentSnapshot = {
          ...item,
          virementRecu: Boolean(document.getElementById("modalVirementRecu")?.checked),
          chequeRecu: Boolean(document.getElementById("modalChequeRecu")?.checked),
          chequePoseBanque: Boolean(document.getElementById("modalChequePoseBanque")?.checked),
          especesRecu: Boolean(document.getElementById("modalEspecesRecu")?.checked)
        };
        await generateInsuranceCouponPdf(currentSnapshot);
        if (modalMsgEl) {
          modalMsgEl.textContent = "PDF du coupon assurance généré sur le modèle 2027.";
          modalMsgEl.className = "status-msg ok";
        }
      } catch (err) {
        console.error("Erreur génération PDF assurance :", err);
        if (modalMsgEl) {
          modalMsgEl.textContent = "Erreur PDF : " + err.message;
          modalMsgEl.className = "status-msg err";
        }
      } finally {
        btnPdf.disabled = false;
      }
    });
  }

  const btnSavePayment = document.getElementById("btnSavePaymentStatus");

  if (btnSavePayment) {
    btnSavePayment.addEventListener("click", async () => {
      const updatedFields = {
        virementRecu: Boolean(document.getElementById("modalVirementRecu")?.checked),
        chequeRecu: Boolean(document.getElementById("modalChequeRecu")?.checked),
        chequePoseBanque: Boolean(document.getElementById("modalChequePoseBanque")?.checked),
        especesRecu: Boolean(document.getElementById("modalEspecesRecu")?.checked),
        updatedAt: new Date().toISOString()
      };

      btnSavePayment.disabled = true;
      try {
        let firestoreSaved = false;
        if (db && !String(item.id).startsWith("local_")) {
          try {
            await updateDoc(doc(db, COLLECTION_NAME, item.id), updatedFields);
            firestoreSaved = true;
          } catch (fsErr) {
            console.warn("Firestore updateDoc refusé :", fsErr);
          }
        }

        const localList = JSON.parse(localStorage.getItem(LOCAL_STORAGE_KEY) || "[]");
        if (Array.isArray(localList)) {
          const idx = localList.findIndex((x) => x.id === item.id);
          if (idx !== -1) {
            localList[idx] = { ...localList[idx], ...updatedFields };
          } else {
            localList.push({ ...item, ...updatedFields });
          }
          localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(localList));
        }

        Object.assign(item, updatedFields);
        updateStats(allInscriptions);
        renderTable(getFilteredInscriptions());

        if (modalMsgEl) {
          if (firestoreSaved) {
            modalMsgEl.textContent = "État du paiement enregistré dans Firestore.";
            modalMsgEl.className = "status-msg ok";
          } else {
            modalMsgEl.textContent =
              "Enregistré localement uniquement (Firestore a refusé updateDoc : vérifiez les règles Firestore).";
            modalMsgEl.className = "status-msg err";
          }
        }
      } catch (err) {
        console.error("Erreur mise à jour paiement :", err);
        if (modalMsgEl) {
          modalMsgEl.textContent = "Erreur : " + err.message;
          modalMsgEl.className = "status-msg err";
        }
      } finally {
        btnSavePayment.disabled = false;
      }
    });
  }
}

if (btnCloseModalEl && detailModalEl) {
  btnCloseModalEl.addEventListener("click", () => {
    detailModalEl.style.display = "none";
  });
  detailModalEl.addEventListener("click", (e) => {
    if (e.target === detailModalEl) detailModalEl.style.display = "none";
  });
}

// ============================================================================
// 7. EXPORT EXCEL (.XLSX)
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

function buildExportRows(rows) {
  return rows.map((item) => ({
    Date_Inscription: formatDateDisplay(item),
    Inscription_Plus_Recente: latestIdByAdherent.has(item.id) ? "OUI" : "NON",
    Dossier_Valide_Completement: isPaymentReceived(item) ? "OUI" : "NON",
    Type_Dossier: item.typeInscription || "Nouvelle adhésion",
    Validation_Sans_Modif: item.validationSansModification ? "OUI" : "NON",
    Num_Licence: item.numLicence || "",
    Nom: item.nom || "",
    Prenom: item.prenom || "",
    Date_Naissance: item.dateNaissance || "",
    Est_Mineur: item.estMineur ? "OUI" : "NON",
    Email: item.email || "",
    Telephone: item.telephone || "",
    Adresse: item.adresse || "",
    Code_Postal: item.codePostal || "",
    Ville: item.ville || "",
    Pratique_Gravel: hasPractice(item, "gravel") ? "OUI" : "NON",
    Pratique_Cyclo: hasPractice(item, "cyclo") ? "OUI" : "NON",
    Pratique_VTT: hasPractice(item, "vtt") ? "OUI" : "NON",
    Pratique_EFV_7_ans_et_plus: hasPractice(item, "efv") ? "OUI" : "NON",
    Formule_Cotisation: item.formuleCotisation || "",
    Formule_Braquet: item.formuleBraquet || "",
    Abonnement_Revue_35E: item.abonnementRevue ? "OUI" : "NON",
    Montant_Total: item.montantTotal || "",
    Mode_Paiement: item.modePaiement || "",
    Virement_Recu: item.virementRecu ? "OUI" : "NON",
    Cheque_Recu: item.chequeRecu ? "OUI" : "NON",
    Cheque_Pose_Banque: item.chequePoseBanque ? "OUI" : "NON",
    Especes_Recu: item.especesRecu ? "OUI" : "NON",
    Suivi_Paiement_Resume: getPaymentPlainText(item),
    Representant_Nom: item.rep1Nom || "",
    Representant_Prenom: item.rep1Prenom || "",
    Representant_Date_Naissance: item.rep1DateNaissance || "",
    Auth_Parentale_Activites: item.autorisationParentale?.activitesEncadrees || "",
    Auth_Parentale_Soins_Urgence: item.autorisationParentale?.soinsUrgence || "",
    Auth_Parentale_Trajet_Autonome: item.autorisationParentale?.trajetAutonome || "",
    Auth_Parentale_Vehicule_Encadrant: item.autorisationParentale?.vehiculeEncadrant || "",
    Auth_Parentale_Honneur_Sante: item.autorisationParentale?.honneurSanteReglements || "",
    Questionnaire_Sante_Jeune: item.questionnaireSanteJeune?.resultat || "",
    Attestation_Honneur_Jeune: item.questionnaireSanteJeune?.attestationHonneur || "",
    Questionnaire_Sante_Adulte: item.estMineur
      ? ""
      : item.questionnaireSanteAdulte
        ? "OUI"
        : "NON",
    Notice_Assureur: item.noticeAssureur || "",
    Honorabilite: item.honorabilite || "",
    Droit_Image: item.droitImage || "",
    Respect_Code_Statuts: item.respectCodeStatuts || "",
    Respect_Reglement: item.respectReglement || "",
    Comm_Coordonnees: item.commCoordonnees || "",
    Fait_A: item.faitA || "",
    Fait_Le: item.faitLe || ""
  }));
}

async function handleExportXlsx() {
  const rowsToExport = getFilteredInscriptions();
  if (!rowsToExport || rowsToExport.length === 0) {
    alert("Aucune donnée à exporter.");
    return;
  }

  try {
    const XLSX = await ensureXlsxLoaded();
    const sheetData = buildExportRows(rowsToExport);
    const worksheet = XLSX.utils.json_to_sheet(sheetData);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, "Inscriptions_2027");
    XLSX.writeFile(workbook, "CCRV41_Inscriptions_2027.xlsx");
  } catch (err) {
    console.error("Erreur export Excel :", err);
    alert("Erreur lors de l'export Excel : " + err.message);
  }
}

// ============================================================================
// 8. ÉVÉNEMENTS & INITIALISATION
// ============================================================================
[searchInputEl, filterTypeEl, filterPaiementEl].forEach((el) => {
  if (!el) return;
  el.addEventListener("input", () => renderTable(getFilteredInscriptions()));
  el.addEventListener("change", () => renderTable(getFilteredInscriptions()));
});

if (btnRefreshEl) {
  btnRefreshEl.addEventListener("click", loadInscriptions);
}

if (btnExportXlsxEl) {
  btnExportXlsxEl.addEventListener("click", handleExportXlsx);
}

loadInscriptions();
```[cite: 2]
