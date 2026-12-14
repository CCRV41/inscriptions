// Importation officielle du SDK Firebase v10 (CDN) — aucune installation requise pour GitHub Pages
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getFirestore,
  collection,
  doc,
  setDoc,
  getDocs,
  query,
  where,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

// ============================================================================
// CONFIGURATION FIREBASE : Remplacez ces valeurs par celles de votre projet
// (Console Firebase -> Paramètres du projet -> Vos applications -> Config SDK)
// ============================================================================
const firebaseConfig = {
  apiKey: "AIzaSyCHvplXYUaCI3_vTEOgXX3CDamDoixT96o",
  authDomain: "ccrv41-c150f.firebaseapp.com",
  projectId: "ccrv41-c150f",
  storageBucket: "ccrv41-c150f.firebasestorage.app",
  messagingSenderId: "576192525543",
  appId: "1:576192525543:web:f82f0cb3fff046daef9e42",
};

let db = null;
const isFirebaseConfigured = firebaseConfig.apiKey !== "VOTRE_API_KEY";

if (isFirebaseConfigured) {
  const app = initializeApp(firebaseConfig);
  db = getFirestore(app);
}

// ============================================================================
// GESTION DE LA NAVIGATION MULTI-ÉTAPES
// ============================================================================
let currentStep = 0;
let existingMemberDocId = null;

const pages = document.querySelectorAll(".form-page");
const steps = document.querySelectorAll(".step");

function showStep(stepIndex) {
  currentStep = stepIndex;
  pages.forEach((p, idx) => p.classList.toggle("active", idx === stepIndex));
  steps.forEach((s, idx) => {
    s.classList.toggle("active", idx === stepIndex);
    s.classList.toggle("done", idx < stepIndex);
  });

  if (stepIndex === 5) {
    resizeSignatureCanvas();
    buildRecap();
  }
  window.scrollTo({ top: 0, behavior: "smooth" });
}

// Boutons Suivant / Précédent
document.querySelectorAll("[data-next]").forEach((btn) => {
  btn.addEventListener("click", () => {
    if (validateCurrentStep(currentStep)) {
      showStep(currentStep + 1);
    }
  });
});

document.querySelectorAll("[data-prev]").forEach((btn) => {
  btn.addEventListener("click", () => {
    showStep(Math.max(0, currentStep - 1));
  });
});

// ============================================================================
// ÉTAPE 0 : CHOIX NOUVEAU / RENOUVELLEMENT & RECHERCHE MULTI-CRITÈRES
// ============================================================================
const lookupBox = document.getElementById("lookupBox");
const lookupStatus = document.getElementById("lookupStatus");

document.getElementById("btnNewMember").addEventListener("click", () => {
  existingMemberDocId = null;
  document.getElementById("renewalBanner").classList.add("hidden");
  showStep(1);
});

document.getElementById("btnReturningMember").addEventListener("click", () => {
  lookupBox.classList.remove("hidden");
});

// Onglets de recherche (Licence / E-mail / Nom+Prénom+Naissance)
let activeLookupMode = "licence";
document.querySelectorAll(".tab-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".tab-btn").forEach((b) => b.classList.remove("active"));
    document.querySelectorAll(".lookup-panel").forEach((p) => p.classList.remove("active"));
    btn.classList.add("active");
    activeLookupMode = btn.dataset.lookup;
    document.getElementById(`panel-${activeLookupMode}`).classList.add("active");
    lookupStatus.textContent = "";
  });
});

// Normalisation de texte pour comparer proprement (sans accents ni casse)
function normalizeStr(val) {
  return (val || "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

document.getElementById("btnSearchMember").addEventListener("click", async () => {
  lookupStatus.style.color = "#0f4c81";
  lookupStatus.textContent = "Recherche du dossier dans la base du club...";

  try {
    let foundMember = null;

    if (isFirebaseConfigured && db) {
      const adherentsRef = collection(db, "adherents");
      let q = null;

      if (activeLookupMode === "licence") {
        const lic = document.getElementById("searchLicence").value.trim();
        if (!lic) throw new Error("Veuillez saisir votre numéro de licence.");
        q = query(adherentsRef, where("numLicence", "==", lic));
      } else if (activeLookupMode === "email") {
        const mail = normalizeStr(document.getElementById("searchEmail").value);
        if (!mail) throw new Error("Veuillez saisir votre adresse e-mail.");
        q = query(adherentsRef, where("emailNormalized", "==", mail));
      } else {
        const nom = normalizeStr(document.getElementById("searchNom").value);
        const prenom = normalizeStr(document.getElementById("searchPrenom").value);
        const dob = document.getElementById("searchDob").value;
        if (!nom || !prenom || !dob) {
          throw new Error("Veuillez renseigner votre nom, prénom et date de naissance.");
        }
        q = query(
          adherentsRef,
          where("nomNormalized", "==", nom),
          where("prenomNormalized", "==", prenom),
          where("dateNaissance", "==", dob)
        );
      }

      const snap = await getDocs(q);
      if (!snap.empty) {
        const docSnap = snap.docs[0];
        existingMemberDocId = docSnap.id;
        foundMember = docSnap.data();
      }
    } else {
      // Mode démonstration local (localStorage) tant que Firebase n'est pas encore configuré
      const localList = JSON.parse(localStorage.getItem("ccrv41_adherents_demo") || "[]");
      foundMember = localList.find((m) => {
        if (activeLookupMode === "licence") {
          return m.numLicence === document.getElementById("searchLicence").value.trim();
        }
        if (activeLookupMode === "email") {
          return normalizeStr(m.email) === normalizeStr(document.getElementById("searchEmail").value);
        }
        return (
          normalizeStr(m.nom) === normalizeStr(document.getElementById("searchNom").value) &&
          normalizeStr(m.prenom) === normalizeStr(document.getElementById("searchPrenom").value) &&
          m.dateNaissance === document.getElementById("searchDob").value
        );
      });
      if (foundMember) existingMemberDocId = foundMember.id;
    }

    if (!foundMember) {
      lookupStatus.style.color = "#b91c1c";
      lookupStatus.textContent =
        "Aucun dossier trouvé avec ces informations. Vérifiez la saisie ou cliquez sur « Nouvelle inscription ».";
      return;
    }

    prefillMemberForm(foundMember);
    document.getElementById("renewalBanner").classList.remove("hidden");
    showStep(1);
  } catch (err) {
    lookupStatus.style.color = "#b91c1c";
    lookupStatus.textContent = err.message || "Erreur lors de la recherche.";
  }
});

// Pré-remplissage automatique des données de l'année précédente
function prefillMemberForm(data) {
  const textFields = [
    "nom", "prenom", "numLicence", "nomNaissance", "dateNaissance",
    "communeNaissance", "departementNaissance", "email", "telephone",
    "adresse", "codePostal", "ville", "urgencePersonne", "urgenceTel1", "urgenceTel2",
    "rep1Nom", "rep1Prenom", "rep1NomNaissance", "rep1DateNaissance",
    "rep1CommuneNaissance", "rep1DeptNaissance", "rep1Email", "rep1Tel",
    "rep1Adresse", "rep1Cp", "rep1Ville",
    "rep2Nom", "rep2Prenom", "rep2NomNaissance", "rep2DateNaissance",
    "rep2CommuneNaissance", "rep2DeptNaissance", "rep2Email", "rep2Tel",
    "rep2Adresse", "rep2Cp", "rep2Ville"
  ];

  textFields.forEach((id) => {
    const el = document.getElementById(id);
    if (el && data[id] !== undefined) el.value = data[id];
  });

  // Activités
  if (Array.isArray(data.activites)) {
    document.querySelectorAll('input[name="activites"]').forEach((cb) => {
      cb.checked = data.activites.includes(cb.value);
    });
  }

  // Préférences engagements antérieures
  ["honorabilite", "droitImage", "respectCodeStatuts", "respectReglement", "commCoordonnees"].forEach((name) => {
    if (data[name]) {
      const radio = document.querySelector(`input[name="${name}"][value="${data[name]}"]`);
      if (radio) radio.checked = true;
    }
  });
}

// ============================================================================
// ÉTAPE 2 : CALCUL AUTOMATIQUE DE LA COTISATION & SYNCHRONISATION BRAQUET
// ============================================================================
const totalDisplay = document.getElementById("totalAmount");
const revueCheckbox = document.getElementById("abonnementRevue");
const braquetSelect = document.getElementById("formuleBraquet");

function updateTotal() {
  const selectedTarif = document.querySelector('input[name="tarifOption"]:checked');
  let total = selectedTarif ? parseFloat(selectedTarif.dataset.price || "0") : 0;
  if (revueCheckbox.checked) total += 35.0;

  totalDisplay.textContent = total.toFixed(2).replace(".", ",") + " €";

  if (selectedTarif && selectedTarif.dataset.braquet) {
    braquetSelect.value = selectedTarif.dataset.braquet;
  }
}

document.querySelectorAll('input[name="tarifOption"]').forEach((r) => {
  r.addEventListener("change", updateTotal);
});
revueCheckbox.addEventListener("change", updateTotal);

// Date du jour par défaut sur la déclaration
document.getElementById("faitLe").valueAsDate = new Date();

// ============================================================================
// VALIDATION DE CHAQUE ÉTAPE
// ============================================================================
function validateCurrentStep(step) {
  const page = document.querySelector(`.form-page[data-page="${step}"]`);
  const requiredInputs = page.querySelectorAll("[required]");

  for (const input of requiredInputs) {
    if (!input.checkValidity()) {
      input.reportValidity();
      return false;
    }
  }

  if (step === 2) {
    const selectedTarif = document.querySelector('input[name="tarifOption"]:checked');
    if (!selectedTarif) {
      alert("Veuillez sélectionner une formule de cotisation / licence.");
      return false;
    }
  }

  return true;
}

// ============================================================================
// ÉTAPE 5 : RÉCAPITULATIF & SIGNATURE TACTILE MOBILE / SOURIS
// ============================================================================
function buildRecap() {
  const nom = document.getElementById("nom").value;
  const prenom = document.getElementById("prenom").value;
  const selectedTarif = document.querySelector('input[name="tarifOption"]:checked');
  const formuleLabel = selectedTarif ? selectedTarif.value : "Non sélectionnée";
  const total = totalDisplay.textContent;
  const mode = document.getElementById("modePaiement").value;
  const isRenewal = Boolean(existingMemberDocId);

  document.getElementById("recapSummary").innerHTML = `
    <strong>Récapitulatif du dossier (${isRenewal ? "Renouvellement" : "Nouvelle adhésion"}) :</strong><br/>
    • <strong>Adhérent :</strong> ${prenom} ${nom.toUpperCase()}<br/>
    • <strong>Formule choisie :</strong> ${formuleLabel}<br/>
    • <strong>Montant total :</strong> ${total} (Règlement : ${mode})<br/>
    • <strong>Questionnaire santé :</strong> Attestation sur l'honneur validée (aucune donnée médicale enregistrée)
  `;
}

const canvas = document.getElementById("signaturePad");
const ctx = canvas.getContext("2d");
const sigStatus = document.getElementById("sigStatus");
let isDrawing = false;
let hasSigned = false;

function resizeSignatureCanvas() {
  const ratio = Math.max(window.devicePixelRatio || 1, 1);
  const rect = canvas.getBoundingClientRect();
  canvas.width = rect.width * ratio;
  canvas.height = rect.height * ratio;
  ctx.scale(ratio, ratio);
  ctx.lineWidth = 2.5;
  ctx.lineCap = "round";
  ctx.strokeStyle = "#0f172a";
}

function getPointerPos(e) {
  const rect = canvas.getBoundingClientRect();
  const clientX = e.touches ? e.touches[0].clientX : e.clientX;
  const clientY = e.touches ? e.touches[0].clientY : e.clientY;
  return { x: clientX - rect.left, y: clientY - rect.top };
}

function startDraw(e) {
  e.preventDefault();
  isDrawing = true;
  const pos = getPointerPos(e);
  ctx.beginPath();
  ctx.moveTo(pos.x, pos.y);
}

function moveDraw(e) {
  if (!isDrawing) return;
  e.preventDefault();
  const pos = getPointerPos(e);
  ctx.lineTo(pos.x, pos.y);
  ctx.stroke();
  hasSigned = true;
  sigStatus.textContent = "Signature enregistrée ✓";
  sigStatus.style.color = "#1b7f46";
}

function endDraw() {
  isDrawing = false;
}

canvas.addEventListener("mousedown", startDraw);
canvas.addEventListener("mousemove", moveDraw);
window.addEventListener("mouseup", endDraw);

canvas.addEventListener("touchstart", startDraw, { passive: false });
canvas.addEventListener("touchmove", moveDraw, { passive: false });
canvas.addEventListener("touchend", endDraw);

document.getElementById("clearSignature").addEventListener("click", () => {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  hasSigned = false;
  sigStatus.textContent = "En attente de signature";
  sigStatus.style.color = "#64748b";
});

// ============================================================================
// ENREGISTREMENT FINAL DANS FIREBASE FIRESTORE
// ============================================================================
document.getElementById("inscriptionForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!validateCurrentStep(5)) return;

  if (!hasSigned) {
    alert("Veuillez signer dans le cadre prévu avant de valider votre dossier.");
    return;
  }

  const submitBtn = document.getElementById("btnSubmitForm");
  submitBtn.disabled = true;
  submitBtn.textContent = "Enregistrement en cours...";

  const formData = new FormData(e.target);
  const selectedTarif = document.querySelector('input[name="tarifOption"]:checked');

  const nom = formData.get("nom").trim();
  const prenom = formData.get("prenom").trim();
  const email = formData.get("email").trim();
  const numLicence = formData.get("numLicence").trim();

  // Identifiant unique de fiche adhérent (permet de retrouver et mettre à jour facilement l'année suivante)
  const memberId =
    existingMemberDocId ||
    (numLicence ? `lic_${numLicence}` : `${normalizeStr(nom)}_${normalizeStr(prenom)}_${formData.get("dateNaissance")}`);

  const dossierPayload = {
    id: memberId,
    saison: "2027",
    typeInscription: existingMemberDocId ? "Renouvellement" : "Nouvelle adhésion",
    validationSansModification: document.getElementById("noChangeConfirm").checked,

    // Champs indexés pour la recherche rapide l'an prochain
    numLicence,
    email,
    emailNormalized: normalizeStr(email),
    nom,
    nomNormalized: normalizeStr(nom),
    prenom,
    prenomNormalized: normalizeStr(prenom),
    dateNaissance: formData.get("dateNaissance"),

    // Informations personnelles
    activites: formData.getAll("activites"),
    nomNaissance: formData.get("nomNaissance"),
    communeNaissance: formData.get("communeNaissance"),
    departementNaissance: formData.get("departementNaissance"),
    telephone: formData.get("telephone"),
    adresse: formData.get("adresse"),
    codePostal: formData.get("codePostal"),
    ville: formData.get("ville"),

    // Urgence
    urgencePersonne: formData.get("urgencePersonne"),
    urgenceTel1: formData.get("urgenceTel1"),
    urgenceTel2: formData.get("urgenceTel2"),

    // Représentants légaux
    rep1Nom: formData.get("rep1Nom"),
    rep1Prenom: formData.get("rep1Prenom"),
    rep1NomNaissance: formData.get("rep1NomNaissance"),
    rep1DateNaissance: formData.get("rep1DateNaissance"),
    rep1CommuneNaissance: formData.get("rep1CommuneNaissance"),
    rep1DeptNaissance: formData.get("rep1DeptNaissance"),
    rep1Email: formData.get("rep1Email"),
    rep1Tel: formData.get("rep1Tel"),
    rep1Adresse: formData.get("rep1Adresse"),
    rep1Cp: formData.get("rep1Cp"),
    rep1Ville: formData.get("rep1Ville"),

    rep2Nom: formData.get("rep2Nom"),
    rep2Prenom: formData.get("rep2Prenom"),
    rep2NomNaissance: formData.get("rep2NomNaissance"),
    rep2DateNaissance: formData.get("rep2DateNaissance"),
    rep2CommuneNaissance: formData.get("rep2CommuneNaissance"),
    rep2DeptNaissance: formData.get("rep2DeptNaissance"),
    rep2Email: formData.get("rep2Email"),
    rep2Tel: formData.get("rep2Tel"),
    rep2Adresse: formData.get("rep2Adresse"),
    rep2Cp: formData.get("rep2Cp"),
    rep2Ville: formData.get("rep2Ville"),

    // Cotisation
    formuleCotisation: selectedTarif ? selectedTarif.value : "",
    abonnementRevue: document.getElementById("abonnementRevue").checked,
    montantTotal: totalDisplay.textContent,
    modePaiement: formData.get("modePaiement"),

    // Santé (uniquement attestation sur l'honneur, 0 donnée médicale)
    attestationSanteHonneur: true,

    // Engagements
    honorabilite: formData.get("honorabilite"),
    droitImage: formData.get("droitImage"),
    respectCodeStatuts: formData.get("respectCodeStatuts"),
    respectReglement: formData.get("respectReglement"),
    commCoordonnees: formData.get("commCoordonnees"),

    // Assurance & Signature
    formuleBraquet: formData.get("formuleBraquet"),
    optionsAssurance: formData.getAll("optionsAssurance"),
    faitA: formData.get("faitA"),
    faitLe: formData.get("faitLe"),
    signatureDataUrl: canvas.toDataURL("image/png")
  };

  try {
    if (isFirebaseConfigured && db) {
      // 1. Mise à jour / création de la fiche maître de l'adhérent (pour pré-remplissage futur)
      await setDoc(
        doc(db, "adherents", memberId),
        { ...dossierPayload, updatedAt: serverTimestamp() },
        { merge: true }
      );

      // 2. Archivage horodaté de l'inscription de la saison 2027
      const inscriptionId = `${memberId}_2027_${Date.now()}`;
      await setDoc(doc(db, "inscriptions_2027", inscriptionId), {
        ...dossierPayload,
        createdAt: serverTimestamp()
      });
    } else {
      // Sauvegarde locale de secours si Firebase n'est pas encore renseigné
      const list = JSON.parse(localStorage.getItem("ccrv41_adherents_demo") || "[]");
      const idx = list.findIndex((item) => item.id === memberId);
      if (idx >= 0) list[idx] = dossierPayload;
      else list.push(dossierPayload);
      localStorage.setItem("ccrv41_adherents_demo", JSON.stringify(list));
    }

    document.getElementById("confirmationDetails").innerHTML = `
      Merci <strong>${prenom} ${nom}</strong>. Votre dossier d'inscription 2027 au <strong>CCRV41</strong> a bien été validé et signé.<br/>
      Montant à régler (${dossierPayload.modePaiement}) : <strong>${dossierPayload.montantTotal}</strong>.
    `;
    showStep(6);
  } catch (err) {
    console.error(err);
    alert("Une erreur est survenue lors de l'enregistrement : " + err.message);
    submitBtn.disabled = false;
    submitBtn.textContent = "Valider et enregistrer mon inscription";
  }
});
