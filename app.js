import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getFirestore,
  collection,
  addDoc,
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
// 3. CALCUL DU TARIF & DÉTECTION PROFIL JEUNE / EFV
// ============================================================================
const dateNaissanceEl = document.getElementById("dateNaissance");
const chkActiviteEfvEl = document.getElementById("chkActiviteEfv");
const formuleCotisationEl = document.getElementById("formuleCotisation");
const formuleBraquetEl = document.getElementById("formuleBraquet");
const abonnementRevueEl = document.getElementById("abonnementRevue");
const montantTotalEl = document.getElementById("montantTotal");
const sectionEfvJeuneEl = document.getElementById("sectionEfvJeune");
const faitLeEl = document.getElementById("faitLe");

if (faitLeEl && !faitLeEl.value) {
  faitLeEl.value = new Date().toISOString().slice(0, 10);
}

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
    else amount = 27.5; // Petit braquet (ou défaut EFV mineur)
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
    });
  }
);

syncEfvSectionVisibility();
updateTotalMontant();

// ============================================================================
// 4. ENREGISTREMENT DE L'INSCRIPTION / DU RENOUVELLEMENT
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
    const optionsAssurance = [
      ...document.querySelectorAll('input[name="optionsAssurance"]:checked')
    ].map((cb) => cb.value);

    const dobValue = document.getElementById("dateNaissance")?.value || "";
    const estMineur = isMinorForSeason2027(dobValue);
    const showEfv =
      estMineur ||
      activites.some((a) => a.toLowerCase().includes("efv")) ||
      (document.getElementById("formuleCotisation")?.value || "").toLowerCase().includes("efv");

    const autorisationParentale = showEfv
      ? {
          activitesEncadrees: document.getElementById("efvAuthActivites")?.value || "OUI",
          soinsUrgence: document.getElementById("efvAuthSoins")?.value || "OUI",
          trajetAutonome: document.getElementById("efvAuthTrajetAutonome")?.value || "NON",
          vehiculeEncadrant: document.getElementById("efvAuthVehiculeEncadrant")?.value || "OUI",
          honneurSanteReglements:
            document.getElementById("efvHonneurSanteReglements")?.value || "OUI",
          codeRoute: document.getElementById("efvCodeRoute")?.value || "OUI",
          reglementClubEfv: document.getElementById("efvReglementClubEfv")?.value || "OUI",
          commCoordonnees: document.getElementById("efvCommCoordonnees")?.value || "OUI"
        }
      : null;

    const questionnaireSanteJeune = showEfv
      ? {
          resultat: document.getElementById("qSanteReponses")?.value || "",
          attestationHonneur: document.getElementById("qSanteAttestationHonneur")?.value || "OUI"
        }
      : null;

    const ficheSanitaire = showEfv
      ? {
          sexe: document.getElementById("fsSexe")?.value || "",
          vaccinationsDates: document.getElementById("fsVaccinsDates")?.value?.trim() || "",
          motifNonVaccination:
            document.getElementById("fsMotifNonVaccination")?.value?.trim() || "",
          maladiesEues: document.getElementById("fsMaladiesEues")?.value?.trim() || "",
          asthme: document.getElementById("fsAsthme")?.value?.trim() || "",
          pathologie: document.getElementById("fsPathologie")?.value?.trim() || "",
          allergies: document.getElementById("fsAllergies")?.value?.trim() || "",
          traitement: document.getElementById("fsTraitement")?.value?.trim() || "",
          antecedents: document.getElementById("fsAntecedents")?.value?.trim() || "",
          contactNomPrenom: document.getElementById("fsContactNomPrenom")?.value?.trim() || "",
          telFixe: document.getElementById("fsTelFixe")?.value?.trim() || "",
          telPortable: document.getElementById("fsTelPortable")?.value?.trim() || "",
          adresseSejour: document.getElementById("fsAdresseSejour")?.value?.trim() || ""
        }
      : null;

    const payload = {
      typeInscription: document.getElementById("typeInscription")?.value || "Nouvelle adhésion",
      numLicence: document.getElementById("numLicence")?.value?.trim() || "",
      validationSansModification: Boolean(
        document.getElementById("validationSansModification")?.checked
      ),
      nom: document.getElementById("nom")?.value?.trim() || "",
      prenom: document.getElementById("prenom")?.value?.trim() || "",
      dateNaissance: dobValue,
      estMineur,
      efvMineur: showEfv,
      email: document.getElementById("email")?.value?.trim() || "",
      telephone: document.getElementById("telephone")?.value?.trim() || "",
      adresse: document.getElementById("adresse")?.value?.trim() || "",
      codePostal: document.getElementById("codePostal")?.value?.trim() || "",
      ville: document.getElementById("ville")?.value?.trim() || "",
      activites,
      formuleCotisation: document.getElementById("formuleCotisation")?.value || "",
      formuleBraquet: document.getElementById("formuleBraquet")?.value || "PB",
      modePaiement: document.getElementById("modePaiement")?.value || "Virement",
      abonnementRevue: Boolean(abonnementRevueEl?.checked),
      montantTotal: montantTotalEl?.value || "0,00 €",
      optionsAssurance,
      rep1Nom: document.getElementById("rep1Nom")?.value?.trim() || "",
      rep1Prenom: document.getElementById("rep1Prenom")?.value?.trim() || "",
      rep1DateNaissance: document.getElementById("rep1DateNaissance")?.value || "",
      autorisationParentale,
      questionnaireSanteJeune,
      ficheSanitaire,
      reglementEfvAccepte: showEfv ? document.getElementById("art22Accepte")?.value || "OUI" : "",
      art22ParentMention: showEfv
        ? document.getElementById("art22ParentMention")?.value?.trim() || ""
        : "",
      art22AdherentMention: showEfv
        ? document.getElementById("art22AdherentMention")?.value?.trim() || ""
        : "",
      honorabilite: document.getElementById("honorabilite")?.value || "Conforme",
      droitImage: document.getElementById("droitImage")?.value || "Accepté",
      respectCodeStatuts: document.getElementById("respectCodeStatuts")?.value || "OUI",
      respectReglement: document.getElementById("respectReglement")?.value || "OUI",
      commCoordonnees: document.getElementById("commCoordonnees")?.value || "Autorisée",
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
      if (faitLeEl) faitLeEl.value = new Date().toISOString().slice(0, 10);
      if (ctx && canvas) {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        hasSignature = false;
      }
      syncEfvSectionVisibility();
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
