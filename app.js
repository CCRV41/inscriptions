import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getFirestore,
  collection,
  addDoc,
  getDocs,
  serverTimestamp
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

const COLLECTION_NAME = "inscriptions_2027";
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
// 4. RECHERCHE & PRÉ-REMPLISSAGE D'UN DOSSIER EXISTANT (LICENCE OU NOM + PRÉNOM)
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

function getDossierTimestamp(d) {
  if (d.createdAt) {
    if (typeof d.createdAt.toDate === "function") return d.createdAt.toDate().getTime();
    if (typeof d.createdAt.seconds === "number") return d.createdAt.seconds * 1000;
    const t = new Date(d.createdAt).getTime();
    if (!Number.isNaN(t)) return t;
  }
  if (d.faitLe) {
    const t = new Date(d.faitLe).getTime();
    if (!Number.isNaN(t)) return t;
  }
  return 0;
}

async function fetchAllCandidateDossiers() {
  let records = [];
  if (db) {
    const snap = await getDocs(collection(db, COLLECTION_NAME));
    records = snap.docs.map((docSnap) => ({ id: docSnap.id, ...docSnap.data() }));
  }
  try {
    const localList = JSON.parse(localStorage.getItem(LOCAL_STORAGE_KEY) || "[]");
    if (Array.isArray(localList)) {
      const existingIds = new Set(records.map((r) => r.id));
      localList.forEach((item) => {
        if (!existingIds.has(item.id)) records.push(item);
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

  const revueEl = document.getElementById("abonnementRevue");
  if (revueEl) revueEl.checked = Boolean(d.abonnementRevue);

  const opts = Array.isArray(d.optionsAssurance) ? d.optionsAssurance : [];
  document.querySelectorAll('input[name="optionsAssurance"]').forEach((cb) => {
    cb.checked = opts.includes(cb.value);
  });

  setVal("rep1Nom", d.rep1Nom || "");
  setVal("rep1Prenom", d.rep1Prenom || "");
  setVal("rep1DateNaissance", d.rep1DateNaissance || "");

  if (d.autorisationParentale && typeof d.autorisationParentale === "object") {
    setSelectValueIfExists("efvAuthActivites", d.autorisationParentale.activitesEncadrees);
    setSelectValueIfExists("efvAuthSoins", d.autorisationParentale.soinsUrgence);
    setSelectValueIfExists("efvAuthTrajetAutonome", d.autorisationParentale.trajetAutonome);
    setSelectValueIfExists("efvAuthVehiculeEncadrant", d.autorisationParentale.vehiculeEncadrant);
    setSelectValueIfExists(
      "efvHonneurSanteReglements",
      d.autorisationParentale.honneurSanteReglements
    );
    setSelectValueIfExists("efvCodeRoute", d.autorisationParentale.codeRoute);
    setSelectValueIfExists("efvReglementClubEfv", d.autorisationParentale.reglementClubEfv);
    setSelectValueIfExists("efvCommCoordonnees", d.autorisationParentale.commCoordonnees);
  }

  if (d.questionnaireSanteJeune && typeof d.questionnaireSanteJeune === "object") {
    setSelectValueIfExists("qSanteReponses", d.questionnaireSanteJeune.resultat);
    setSelectValueIfExists("qSanteAttestationHonneur", d.questionnaireSanteJeune.attestationHonneur);
  }

  if (d.ficheSanitaire && typeof d.ficheSanitaire === "object") {
    setSelectValueIfExists("fsSexe", d.ficheSanitaire.sexe);
    setVal("fsVaccinsDates", d.ficheSanitaire.vaccinationsDates || "");
    setVal("fsMotifNonVaccination", d.ficheSanitaire.motifNonVaccination || "");
    setVal("fsMaladiesEues", d.ficheSanitaire.maladiesEues || "");
    setVal("fsAsthme", d.ficheSanitaire.asthme || "");
    setVal("fsPathologie", d.ficheSanitaire.pathologie || "");
    setVal("fsAllergies", d.ficheSanitaire.allergies || "");
    setVal("fsTraitement", d.ficheSanitaire.traitement || "");
    setVal("fsAntecedents", d.ficheSanitaire.antecedents || "");
    setVal("fsContactNomPrenom", d.ficheSanitaire.contactNomPrenom || "");
    setVal("fsTelFixe", d.ficheSanitaire.telFixe || "");
    setVal("fsTelPortable", d.ficheSanitaire.telPortable || "");
    setVal("fsAdresseSejour", d.ficheSanitaire.adresseSejour || "");
  }

  setSelectValueIfExists("art22Accepte", d.reglementEfvAccepte);
  setVal("art22ParentMention", d.art22ParentMention || "");
  setVal("art22AdherentMention", d.art22AdherentMention || "");

  setSelectValueIfExists("honorabilite", d.honorabilite || "Conforme");
  setSelectValueIfExists("droitImage", d.droitImage || "Accepté");
  setSelectValueIfExists("respectCodeStatuts", d.respectCodeStatuts || "OUI");
  setSelectValueIfExists("respectReglement", d.respectReglement || "OUI");
  setSelectValueIfExists("commCoordonnees", d.commCoordonnees || "Autorisée");
  setVal("faitA", d.faitA || "Saint-Laurent-Nouan");

  matchedDossierLoaded = true;
  setValidationSansModificationVisibility(true, true);
  syncEfvSectionVisibility();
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
    `<div style="font-size:0.85rem; font-weight:600; margin-bottom:0.35rem;">Plusieurs saisies trouvées (la plus récente est appliquée par défaut) :</div>` +
    matches
      .map((item, idx) => {
        const dtLabel = getDossierTimestamp(item)
          ? new Date(getDossierTimestamp(item)).toLocaleString("fr-FR")
          : "Date inconnue";
        return `
          <button type="button" class="btn btn-outline" data-match-idx="${idx}" style="margin:0 0.4rem 0.4rem 0; font-size:0.82rem; min-height:34px; padding:0.3rem 0.65rem;">
            ${(item.nom || "").toUpperCase()} ${item.prenom || ""} — Licence ${item.numLicence || "—"} (${dtLabel})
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
          lookupStatusEl.textContent = `Dossier sélectionné : ${(chosen.nom || "").toUpperCase()} ${chosen.prenom || ""} (Licence ${chosen.numLicence || "—"})`;
          lookupStatusEl.className = "status-msg ok";
        }
      }
    });
  });
}

async function handleSearchDossier() {
  const licQuery = normalizeLicence(lookupLicenceEl?.value || "");
  const nomQuery = normalizeText(lookupNomEl?.value || "");
  const prenomQuery = normalizeText(lookupPrenomEl?.value || "");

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
    lookupStatusEl.textContent = "Recherche en cours...";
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
        lookupStatusEl.textContent = "Aucun dossier trouvé avec ces critères.";
        lookupStatusEl.className = "status-msg err";
      }
      return;
    }

    const latest = matches[0];
    fillFormFromDossier(latest);
    renderLookupMatches(matches);

    if (lookupStatusEl) {
      const suffix =
        matches.length > 1 ? ` (${matches.length} saisies trouvées, version la plus récente chargée)` : "";
      lookupStatusEl.textContent = `Dossier chargé : ${(latest.nom || "").toUpperCase()} ${latest.prenom || ""} — Licence ${latest.numLicence || "—"}${suffix}`;
      lookupStatusEl.className = "status-msg ok";
    }
  } catch (err) {
    console.error("Erreur recherche dossier :", err);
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
// 5. ENREGISTREMENT DE L'INSCRIPTION / DU RENOUVELLEMENT
// ============================================================================
const inscriptionForm = document.getElementById("inscriptionForm");
const formStatusEl = document.getElementById("formStatus");

if (inscriptionForm) {
  inscriptionForm.addEventListener("submit", async (e) => {
    e.preventDefault();

    if (!hasSignature || !canvas) {
      if (formStatusEl) {
        formStatusEl
