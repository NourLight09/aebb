import { useEffect, useRef, useState } from "react";
import {
  collection,
  deleteField,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from "firebase/firestore";
import { db } from "./firebase.js";

const roleLabels = {
  etudiant: "Étudiant",
  commission: "Commission",
  admin: "Administrateur",
};

const directoryCategories = [
  { id: "hebergement", label: "Hébergement temporaire" },
  { id: "colocation", label: "Colocation / logement" },
  { id: "emploi", label: "Recherche de job étudiant" },
];

function directoryCategoryLabel(type, categories = directoryCategories) {
  return categories.find((category) => category.id === type)?.label
    || type
    || "Catégorie inconnue";
}

function isStudentSideChat(chat, userId, isPrivileged) {
  return !isPrivileged || chat.etudiantId === userId;
}

function unreadMessageCount(chat, isPrivileged, legacyCount, userId) {
  const studentSide = isStudentSideChat(chat, userId, isPrivileged);
  const countField = studentSide
    ? "etudiantMessagesNonLus"
    : "commissionMessagesNonLus";
  const unreadCount = chat[countField];
  if (typeof unreadCount === "number" && Number.isFinite(unreadCount)) {
    return Math.max(0, Math.floor(unreadCount));
  }
  if (typeof legacyCount === "number" && Number.isFinite(legacyCount)) {
    return Math.max(0, Math.floor(legacyCount));
  }

  const incomingSender = studentSide ? "commission" : "etudiant";
  const readField = studentSide
    ? "etudiantDerniereLectureAt"
    : "commissionDerniereLectureAt";
  const updatedAt = chat.dernierMessageAt?.toMillis?.() || 0;
  const readAt = chat[readField]?.toMillis?.() || 0;
  return chat.dernierExpediteur === incomingSender && updatedAt > readAt ? 1 : 0;
}

function isChatUnread(chat, isPrivileged, userId) {
  return unreadMessageCount(chat, isPrivileged, undefined, userId) > 0;
}

const tabs = [
  { id: "accueil", label: "Accueil", icon: "⌂" },
  { id: "entraide", label: "Entraide", icon: "♡" },
  { id: "services", label: "Services étudiants", icon: "✦" },
  { id: "animation", label: "Atchô Night", icon: "◉" },
  { id: "ecoute", label: "Écoute", icon: "◌" },
  { id: "messagerie", label: "Messagerie", icon: "✉" },
  { id: "espace", label: "Mon espace", icon: "▣" },
  { id: "annuaire", label: "Annuaire privé", icon: "⌕" },
  { id: "membres", label: "Membres", icon: "♙", private: true },
  { id: "ressources", label: "Infos utiles", icon: "＋" },
  { id: "admin", label: "Administration", icon: "⚙", admin: true },
];

const demoAnnouncementSeed = [
  {
    id: "demo-vaisselle",
    titre: "Vaisselle et ustensiles à donner",
    description: "Quelques assiettes, bols et couverts en bon état. À récupérer près du centre-ville.",
    imageUrl: "https://upload.wikimedia.org/wikipedia/commons/a/ad/Glasses_dishes_art.jpg",
    type: "don",
    estAnonyme: false,
    auteurAffiche: "Exemple · Aïcha",
    contactPublic: null,
    statut: "actif",
  },
  {
    id: "demo-manteau",
    titre: "Manteau d’hiver taille M",
    description: "Manteau chaud en bon état, disponible pour une personne qui en a besoin.",
    imageUrl: "https://upload.wikimedia.org/wikipedia/commons/7/71/2017_Thom_Browne_man%27s_coat%2C_wool_twill_with_multiple_buttons%2C_Fall-Winter_04.jpg",
    type: "don",
    estAnonyme: true,
    auteurAffiche: "Membre anonyme AEBB",
    contactPublic: null,
    statut: "actif",
  },
  {
    id: "demo-demenagement",
    titre: "Un coup de main pour un déménagement",
    description: "Je cherche une ou deux personnes disponibles samedi matin. Je peux offrir le déjeuner !",
    imageUrl: "https://thumb.wikimedia.org/wikipedia/commons/thumb/8/81/Open_Cardboard_Moving_Box_%2832067347137%29.jpg/960px-Open_Cardboard_Moving_Box_%2832067347137%29.jpg",
    type: "demande",
    estAnonyme: false,
    auteurAffiche: "Exemple · Jonas",
    contactPublic: null,
    statut: "actif",
  },
  {
    id: "demo-cours",
    titre: "Échange d’aide en mathématiques",
    description: "Je peux aider en mathématiques et cherche un peu de soutien en rédaction française.",
    imageUrl: "https://thumb.wikimedia.org/wikipedia/commons/thumb/7/71/Cozy_study_space_with_an_open_book%2C_fresh_apple%2C_and_laptop_on_a_desk_in_bright_natural_light.jpg/960px-Cozy_study_space_with_an_open_book%2C_fresh_apple%2C_and_laptop_on_a_desk_in_bright_natural_light.jpg",
    type: "demande",
    estAnonyme: false,
    auteurAffiche: "Exemple · Grâce",
    contactPublic: null,
    statut: "actif",
  },
  {
    id: "demo-meubles",
    titre: "Petite table et lampe disponibles",
    description: "À récupérer gratuitement cette semaine. La table est démontable et la lampe fonctionne.",
    imageUrl: "https://thumb.wikimedia.org/wikipedia/commons/thumb/4/4e/Table_lamp_by_Omega_Workshops.jpg/960px-Table_lamp_by_Omega_Workshops.jpg",
    type: "don",
    estAnonyme: false,
    auteurAffiche: "Exemple · Emmanuel",
    contactPublic: null,
    statut: "actif",
  },
];

const demoCommissionSeed = [
  { id: "demo-logement", nom: "Exemple · Référente logement", fonction: "Logement et hébergement" },
  { id: "demo-ecoute", nom: "Exemple · Référent écoute", fonction: "Écoute et accompagnement" },
  { id: "demo-emploi", nom: "Exemple · Référente emploi", fonction: "Emploi étudiant et insertion" },
];

function getDemoAnnouncements(records) {
  const seedById = new Map(demoAnnouncementSeed.map((item) => [item.id, item]));
  if (!records.length) {
    return demoAnnouncementSeed.map((item) => ({ ...item, demo: true }));
  }
  return records.map((item) => {
    const seed = seedById.get(item.id);
    return {
      ...seed,
      ...item,
      demo: true,
      imageUrl: item.imageUrl || seed?.imageUrl,
    };
  });
}

const publicEmergencyNumbers = [
  { number: "112", title: "Urgences européennes", detail: "Numéro d’urgence général" },
  { number: "15", title: "SAMU", detail: "Urgence médicale" },
  { number: "17", title: "Police / gendarmerie", detail: "Danger ou infraction" },
  { number: "18", title: "Pompiers", detail: "Incendie et secours" },
  { number: "114", title: "Urgences par SMS / visio", detail: "Personnes sourdes ou malentendantes" },
  { number: "115", title: "Hébergement d’urgence", detail: "Mise à l’abri" },
  { number: "3114", title: "Prévention du suicide", detail: "Écoute gratuite, 24 h/24 et 7 j/7" },
];

const publicResourceLinks = [
  {
    title: "CROUS Bourgogne–Franche-Comté",
    detail: "Logement, aides sociales, restauration et accompagnement étudiant",
    url: "https://www.crous-bfc.fr/",
  },
  {
    title: "CAF du Doubs",
    detail: "Prestations, logement et rendez-vous",
    url: "https://www.caf.fr/allocataires/caf-du-doubs",
  },
  {
    title: "Préfecture du Doubs",
    detail: "Démarches et informations officielles",
    url: "https://www.doubs.gouv.fr/",
  },
  {
    title: "Nightline",
    detail: "Écoute étudiante — consultez le site pour les horaires et le service disponible",
    url: "https://nightline.fr/",
  },
  {
    title: "AGORAé",
    detail: "Épiceries solidaires étudiantes — informations et accès",
    url: "https://agorae.fage.org/",
  },
];

const publicHeroSlides = [
  {
    image: "/site-amazone-cc0.jpg",
    imageAlt: "La statue de l’Amazone à Cotonou",
    position: "center 50%",
    title: "La solidarité commence par une rencontre.",
    description: "Un espace d’entraide pour les étudiants béninois de Besançon : explorez librement, puis participez quand vous le souhaitez.",
  },
  {
    image: "/mairie-cotonou-cc0.jpg",
    imageAlt: "Une rue animée de Cotonou",
    position: "center 60%",
    title: "Un objet à donner, une aide à demander.",
    description: "Vaisselle, vêtements, mobilier, services : partagez ce qui peut aider quelqu’un près de vous.",
  },
  {
    image: "/plage-fidjrosse.jpg",
    imageAlt: "La plage de Fidjrossè à Cotonou, au Bénin",
    position: "center 56%",
    title: "Le Bénin en partage, à Besançon.",
    description: "Un réseau accueillant pour se soutenir, échanger et trouver les bonnes ressources.",
  },
];

function errorText(error) {
  if (error.code === "permission-denied") {
    return "Accès refusé par Firestore. Vérifiez le rôle du compte et le déploiement des règles de sécurité.";
  }
  return error.message || "Une erreur est survenue. Réessayez.";
}

function phoneToWhatsApp(phone) {
  let digits = (phone || "").replace(/\D/g, "");
  if (digits.startsWith("0")) digits = `33${digits.slice(1)}`;
  return digits ? `https://wa.me/${digits}` : null;
}

function phoneToTelephone(phone) {
  const value = (phone || "").replace(/[^\d+]/g, "");
  return value ? `tel:${value}` : null;
}

function imageFileError(file) {
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
    return "Choisissez une image JPG, PNG ou WebP.";
  }
  if (file.size > 5 * 1024 * 1024) {
    return "L’image ne doit pas dépasser 5 Mo.";
  }
  return "";
}

async function requestCloudinaryImage(user, payload) {
  const idToken = await user.getIdToken();
  const response = await fetch("/api/cloudinary-image", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${idToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(result?.error || "Impossible de gérer cette image.");
  }
  return result;
}

async function uploadCloudinaryImage(user, file, purpose, assetId) {
  const signedUpload = await requestCloudinaryImage(user, {
    action: "sign-upload",
    purpose,
    assetId,
  });
  const formData = new FormData();
  formData.append("file", file);
  formData.append("api_key", signedUpload.apiKey);
  formData.append("timestamp", signedUpload.timestamp);
  formData.append("public_id", signedUpload.publicId);
  formData.append("upload_preset", signedUpload.uploadPreset);
  formData.append("overwrite", "false");
  formData.append("signature", signedUpload.signature);

  const response = await fetch(
    `https://api.cloudinary.com/v1_1/${encodeURIComponent(signedUpload.cloudName)}/image/upload`,
    { method: "POST", body: formData },
  );
  const result = await response.json().catch(() => null);
  if (!response.ok || typeof result?.secure_url !== "string") {
    throw new Error(result?.error?.message || "L’envoi de l’image a échoué.");
  }
  return result.secure_url;
}

async function deleteCloudinaryImage(user, purpose, assetId, ownership) {
  await requestCloudinaryImage(user, {
    action: "delete",
    purpose,
    assetId,
    ...ownership,
  });
}

function isCloudinaryImageUrl(value) {
  try {
    return new URL(value).hostname === "res.cloudinary.com";
  } catch {
    return false;
  }
}

function formatDate(value) {
  if (!value?.toDate) return "À l’instant";
  return new Intl.DateTimeFormat("fr-FR", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(value.toDate());
}

function formatMessageTime(value) {
  if (!value?.toDate) return "";
  return new Intl.DateTimeFormat("fr-FR", {
    hour: "2-digit",
    minute: "2-digit",
  }).format(value.toDate());
}

function FormError({ children }) {
  return children ? <p className="error-message" role="alert">{children}</p> : null;
}

function memberFullName(member) {
  return [member?.prenom, member?.nom]
    .map((part) => (typeof part === "string" ? part.trim() : ""))
    .filter(Boolean)
    .join(" ");
}

function memberInitials(member) {
  const name = memberFullName(member) || member?.pseudoAnonyme || "AEBB";
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => Array.from(part)[0] || "")
    .join("")
    .toLocaleUpperCase("fr");
}

function chatAvatarLabel(pseudo) {
  const number = typeof pseudo === "string" ? pseudo.match(/\d+/)?.[0] : "";
  return number ? number.slice(-2) : "ET";
}

function AnnouncementDetailsDialog({
  item,
  onClose,
  onNavigate,
  isPrivileged = false,
  isOwn = false,
  reservedContact = "",
  reservedName = "",
}) {
  useEffect(() => {
    if (!item) return undefined;
    const handleKeyDown = (event) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [item, onClose]);

  if (!item) return null;

  const resolved = item.statut === "resolu";
  const telephone = !isOwn && !item.estAnonyme && !resolved && item.contactPublic
    ? phoneToTelephone(item.contactPublic)
    : null;
  const whatsapp = !isOwn && !item.estAnonyme && !resolved && item.contactPublic
    ? phoneToWhatsApp(item.contactPublic)
    : null;

  return (
    <div
      className="announcement-dialog-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        aria-labelledby="announcement-dialog-title"
        aria-modal="true"
        className="announcement-dialog"
        role="dialog"
      >
        <button
          aria-label="Fermer les détails"
          className="announcement-dialog-close"
          onClick={onClose}
          type="button"
        >
          ×
        </button>
        <div className="announcement-topline">
          <span className={`category-pill ${item.type}`}>
            {item.type === "don" ? "Don" : "Demande"}
          </span>
          <span className={`status-pill ${item.statut}`}>
            {resolved ? "Résolu" : item.statut === "en_attente" ? "En attente" : "Disponible"}
          </span>
        </div>
        <h2 id="announcement-dialog-title">{item.titre}</h2>
        {item.imageUrl && (
          <div className="announcement-image">
            <img alt={`Photo : ${item.titre}`} src={item.imageUrl} />
          </div>
        )}
        <p className="announcement-description">{item.description}</p>
        <div className="announcement-dialog-author">
          <span>Publié par</span>
          <strong>{isOwn ? "Votre annonce" : item.estAnonyme ? "Membre anonyme AEBB" : item.auteurAffiche || "Membre AEBB"}</strong>
          <span>{item.demo ? "Annonce fictive" : formatDate(item.createdAt)}</span>
        </div>
        {isOwn ? (
          <p className="muted">Vous êtes l’auteur de cette annonce : votre propre numéro de contact n’est pas affiché ici.</p>
        ) : item.estAnonyme ? (
          item.demo ? (
            <p className="muted">Cette annonce d’exemple n’a pas de contact réel.</p>
          ) : isPrivileged && reservedContact ? (
            <div className="reserved-contact">
              <strong>Contact réservé à la commission</strong>
              {reservedName && <span>{reservedName}</span>}
              <a href={`tel:${reservedContact}`}>{reservedContact}</a>
              {phoneToWhatsApp(reservedContact) && (
                <a href={phoneToWhatsApp(reservedContact)} rel="noreferrer" target="_blank">
                  Écrire sur WhatsApp
                </a>
              )}
            </div>
          ) : isPrivileged ? (
            <p className="muted">Les coordonnées sont réservées à la commission.</p>
          ) : (
            <div className="announcement-dialog-contact">
              <p>Pour préserver son anonymat, l’auteur ne peut pas être contacté directement.</p>
              <button
                className="button button-secondary"
                onClick={() => {
                  onClose();
                  onNavigate("/ecoute");
                }}
                type="button"
              >
                Contacter un membre de la commission
              </button>
            </div>
          )
        ) : resolved ? (
          <p className="muted">Cette annonce est résolue; le contact direct n’est plus proposé.</p>
        ) : telephone || whatsapp ? (
          <div className="announcement-dialog-contact">
            <strong>Contacter {item.auteurAffiche || "l’auteur"}</strong>
            {item.contactPublic && <span>{item.contactPublic}</span>}
            <div className="card-actions">
              {telephone && <a className="button button-small button-secondary" href={telephone}>Appeler</a>}
              {whatsapp && (
                <a className="button button-small button-primary" href={whatsapp} rel="noreferrer" target="_blank">
                  Écrire sur WhatsApp
                </a>
              )}
            </div>
          </div>
        ) : (
          <p className="muted">
            {item.demo ? "Cette annonce d’exemple n’a pas de contact réel." : "Aucun contact n’a été communiqué."}
          </p>
        )}
      </section>
    </div>
  );
}

function ServiceDetailsDialog({ service, onClose }) {
  useEffect(() => {
    if (!service) return undefined;
    const handleKeyDown = (event) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [service, onClose]);

  if (!service) return null;

  const telephone = phoneToTelephone(service.telephone);
  const whatsapp = phoneToWhatsApp(service.telephone);
  const gallery = Array.isArray(service.galerie) ? service.galerie : [];

  return (
    <div
      className="announcement-dialog-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        aria-labelledby="service-dialog-title"
        aria-modal="true"
        className="announcement-dialog service-dialog"
        role="dialog"
      >
        <button aria-label="Fermer les détails" className="announcement-dialog-close" onClick={onClose} type="button">×</button>
        <span className="category-pill">Service étudiant</span>
        <h2 id="service-dialog-title">{service.nom}</h2>
        {service.couvertureUrl && (
          <div className="service-detail-cover">
            <img alt={`Couverture : ${service.nom}`} src={service.couvertureUrl} />
          </div>
        )}
        <p className="service-tagline">{service.accroche}</p>
        <p className="announcement-description">{service.description}</p>
        {service.tarifs && (
          <div className="service-pricing">
            <strong>Tarifs / informations pratiques</strong>
            <p>{service.tarifs}</p>
          </div>
        )}
        {gallery.length > 0 && (
          <section className="service-gallery-section">
            <h3>Quelques réalisations</h3>
            <div className="service-gallery">
              {gallery.map((image, index) => (
                <img alt={`${service.nom} · réalisation ${index + 1}`} key={service.galerieIds?.[index] || image} loading="lazy" src={image} />
              ))}
            </div>
          </section>
        )}
        <div className="announcement-dialog-author">
          <span>Proposé par</span>
          <strong>{service.nomPrestataire}</strong>
        </div>
        <div className="announcement-dialog-contact">
          <strong>Contacter {service.nomPrestataire}</strong>
          <span>{service.telephone}</span>
          <div className="card-actions">
            {telephone && <a className="button button-small button-secondary" href={telephone}>Appeler</a>}
            {whatsapp && <a className="button button-small button-primary" href={whatsapp} rel="noreferrer" target="_blank">Écrire sur WhatsApp</a>}
          </div>
        </div>
      </section>
    </div>
  );
}

function AnnouncementResolutionDialog({
  item,
  isBackfill,
  person,
  onPersonChange,
  onClose,
  onSubmit,
  busy,
  error,
}) {
  useEffect(() => {
    if (!item) return undefined;
    const handleKeyDown = (event) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [item, onClose]);

  if (!item) return null;

  const isDonation = item.type === "don";
  return (
    <div
      className="announcement-dialog-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        aria-labelledby="announcement-resolution-title"
        aria-modal="true"
        className="announcement-dialog"
        role="dialog"
      >
        <button
          aria-label="Fermer"
          className="announcement-dialog-close"
          onClick={onClose}
          type="button"
        >
          ×
        </button>
        <p className="eyebrow">Suivi de l’entraide</p>
        <h2 id="announcement-resolution-title">
          {isBackfill
            ? "Compléter le suivi de l’annonce"
            : isDonation
              ? "Confirmer le don effectué"
              : "Confirmer l’aide reçue"}
        </h2>
        <p className="muted">
          {isBackfill
            ? "Cette annonce est déjà clôturée. Ajoutez la personne concernée pour compléter son suivi."
            : isDonation
              ? "À qui avez-vous donné ce bien ?"
              : "Qui vous a donné le bien ou apporté l’aide ?"}
        </p>
        <form className="portal-form" onSubmit={onSubmit}>
          <label>
            {isDonation ? "Prénom, pseudo ou repère du bénéficiaire" : "Prénom, pseudo ou repère du donateur"}
            <input
              autoComplete="off"
              maxLength={100}
              onChange={(event) => onPersonChange(event.target.value)}
              placeholder="Ex. Aïcha ou étudiant rencontré à la résidence"
              required
              value={person}
            />
          </label>
          <small className="muted">
              Seuls les membres de la commission peuvent consulter le nom renseigné dans ce suivi.
            {!isBackfill && " Pour retirer l’annonce sans échange, annulez et choisissez « Supprimer » dans Mon espace."}
          </small>
          {error && <FormError>{error}</FormError>}
          <div className="card-actions">
            <button className="button button-primary" disabled={busy} type="submit">
              {busy ? "Enregistrement…" : isBackfill ? "Enregistrer le suivi" : "Confirmer et clôturer"}
            </button>
            <button className="button button-secondary" disabled={busy} onClick={onClose} type="button">
              Annuler
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}

function PanelHeading({ eyebrow, title, description, action }) {
  return (
    <div className="panel-heading">
      <div>
        <p className="eyebrow">{eyebrow}</p>
        <h2>{title}</h2>
        {description && <p className="muted">{description}</p>}
      </div>
      {action}
    </div>
  );
}

function PublicResourceContent() {
  return (
    <>
      <section className="emergency-grid">
        {publicEmergencyNumbers.map((item) => (
          <a className="emergency-card" href={`tel:${item.number}`} key={item.number}>
            <span className="emergency-number">{item.number}</span>
            <span className="emergency-title">{item.title}</span>
            <span className="muted">{item.detail}</span>
          </a>
        ))}
      </section>
      <section className="card resource-links-card">
        <PanelHeading
          eyebrow="Services et accompagnement"
          title="Les ressources utiles"
          description="Consultez les sites officiels pour vérifier les horaires, conditions et coordonnées à jour."
        />
        <div className="resource-link-list">
          {publicResourceLinks.map((resource) => (
            <a href={resource.url} key={resource.title} rel="noreferrer" target="_blank">
              <span><strong>{resource.title}</strong><small>{resource.detail}</small></span>
              <span aria-hidden="true">↗</span>
            </a>
          ))}
        </div>
      </section>
      <p className="resource-disclaimer">
        En cas de danger immédiat, appelez les services d’urgence. Les liens externes
        renvoient vers leurs sites officiels; leurs contenus et horaires peuvent évoluer.
      </p>
    </>
  );
}

function EmptyState({ title, text }) {
  return (
    <div className="empty-state">
      <span className="empty-state-icon" aria-hidden="true">✦</span>
      <h3>{title}</h3>
      <p className="muted">{text}</p>
    </div>
  );
}

function PublicHeroCarousel({ onSignup, onExplore }) {
  const [activeIndex, setActiveIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const activeSlide = publicHeroSlides[activeIndex];

  useEffect(() => {
    if (paused || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      return undefined;
    }
    const timer = window.setInterval(() => {
      setActiveIndex((current) => (current + 1) % publicHeroSlides.length);
    }, 6500);
    return () => window.clearInterval(timer);
  }, [paused]);

  function moveSlide(direction) {
    setActiveIndex((current) =>
      (current + direction + publicHeroSlides.length) % publicHeroSlides.length,
    );
  }

  return (
    <section
      aria-label="Présentation du portail"
      className="public-carousel"
      id="public-accueil"
      onBlurCapture={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setPaused(false);
      }}
      onFocusCapture={() => setPaused(true)}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
    >
      <div className="public-carousel-images" aria-hidden="true">
        {publicHeroSlides.map((slide, index) => (
          <img
            alt=""
            className={`public-carousel-image ${index === activeIndex ? "active" : ""}`}
            fetchPriority={index === 0 ? "high" : "auto"}
            key={slide.image}
            loading={index === 0 ? "eager" : "lazy"}
            src={slide.image}
            style={{ objectPosition: slide.position }}
          />
        ))}
      </div>
      <div className="public-carousel-shade" aria-hidden="true" />
      <div className="public-carousel-inner">
        <div className="public-carousel-copy" key={activeSlide.title}>
          <p className="eyebrow">AEBB · Besançon</p>
          <h1>{activeSlide.title}</h1>
          <p>{activeSlide.description}</p>
          <div className="public-hero-actions">
            <button className="button button-light" onClick={onExplore} type="button">Explorer l’entraide</button>
            <button className="public-outline-button" onClick={onSignup} type="button">Créer un compte</button>
          </div>
        </div>
        <div className="public-carousel-controls" aria-label="Commandes du carrousel">
          <button aria-label="Image précédente" onClick={() => moveSlide(-1)} type="button">‹</button>
          <div className="public-carousel-dots">
            {publicHeroSlides.map((slide, index) => (
              <button
                aria-current={index === activeIndex ? "true" : undefined}
                aria-label={`Afficher l’image ${index + 1} : ${slide.imageAlt}`}
                className={index === activeIndex ? "active" : ""}
                key={slide.image}
                onClick={() => setActiveIndex(index)}
                type="button"
              />
            ))}
          </div>
          <button aria-label="Image suivante" onClick={() => moveSlide(1)} type="button">›</button>
        </div>
      </div>
    </section>
  );
}

export function PublicPortal({
  page,
  isAuthenticated,
  userId,
  canInstallApp,
  onInstallApp,
  onNavigate,
  onLogin,
  onSignup,
}) {
  const [announcements, setAnnouncements] = useState([]);
  const [services, setServices] = useState([]);
  const [myAnnouncementIds, setMyAnnouncementIds] = useState([]);
  const [selectedAnnouncement, setSelectedAnnouncement] = useState(null);
  const [selectedService, setSelectedService] = useState(null);
  const [demoAnnouncementRecords, setDemoAnnouncementRecords] = useState([]);
  const [commissionProfiles, setCommissionProfiles] = useState([]);
  const [demoCommissionRecords, setDemoCommissionRecords] = useState([]);
  const [demoEnabled, setDemoEnabled] = useState(true);
  const [error, setError] = useState("");
  const demoAnnouncements = demoEnabled
    ? getDemoAnnouncements(demoAnnouncementRecords)
    : [];
  const demoCommissionProfiles = demoEnabled
    ? (demoCommissionRecords.length
        ? demoCommissionRecords
        : demoCommissionSeed.map((item) => ({ ...item, demo: true })))
    : [];
  const publicAnnouncements = [...announcements, ...demoAnnouncements]
    .filter((item) => item.statut === "actif")
    .sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));
  const publicCommission = [...commissionProfiles, ...demoCommissionProfiles]
    .sort((a, b) => (a.nom || "").localeCompare(b.nom || "", "fr"));
  const joinAction = isAuthenticated
    ? () => onNavigate("/dashboard")
    : onSignup;
  const animationJoinAction = isAuthenticated
    ? () => onNavigate("/dashboard/animation")
    : () => onSignup("/dashboard/animation");

  useEffect(() => {
    if (!db) return undefined;
    const subscriptions = [
      [
        query(collection(db, "annonces"), where("statut", "in", ["actif", "resolu"])),
        setAnnouncements,
      ],
      [
        query(collection(db, "services"), where("statut", "==", "actif")),
        setServices,
        false,
      ],
      [collection(db, "demo_annonces"), setDemoAnnouncementRecords, true],
      [collection(db, "commission_public"), setCommissionProfiles, false],
      [collection(db, "demo_commission_public"), setDemoCommissionRecords, true],
    ].map(([reference, setItems, isDemo]) =>
      onSnapshot(
        reference,
        (snapshot) => {
          setItems(snapshot.docs.map((item) => ({
            id: item.id,
            ...(isDemo ? { demo: true } : {}),
            ...item.data(),
          })));
        },
        (snapshotError) => {
          setError(errorText(snapshotError));
        },
      ),
    );
    subscriptions.push(onSnapshot(
      doc(db, "demo_settings", "seed"),
      (snapshot) => {
        setDemoEnabled(!snapshot.exists() || snapshot.data().enabled !== false);
      },
      (snapshotError) => setError(errorText(snapshotError)),
    ));
    return () => subscriptions.forEach((unsubscribe) => unsubscribe());
  }, []);

  useEffect(() => {
    if (!db || !userId) {
      setMyAnnouncementIds([]);
      return undefined;
    }
    return onSnapshot(
      collection(db, "users", userId, "mes_annonces"),
      (snapshot) => setMyAnnouncementIds(snapshot.docs.map((item) => item.id)),
      (snapshotError) => setError(errorText(snapshotError)),
    );
  }, [userId]);

  function navigateToSection(id) {
    const destinations = {
      annonces: "/entraide",
      ecoute: "/ecoute",
      ressources: "/infos-utiles",
    };
    onNavigate(destinations[id] || "/");
  }

  function renderPublicAnnouncement(item) {
    const own = !item.demo && myAnnouncementIds.includes(item.id);
    const whatsapp = !item.estAnonyme && item.contactPublic
      ? phoneToWhatsApp(item.contactPublic)
      : null;
    return (
      <article className="announcement-card" key={`${item.demo ? "demo" : "live"}-${item.id}`}>
        <div className="announcement-topline">
          <span className={`category-pill ${item.type}`}>{item.type === "don" ? "Don" : "Demande"}</span>
          {item.demo && <span className="demo-pill">Exemple</span>}
        </div>
        {item.imageUrl && (
          <div className="announcement-image">
            <img alt={`Photo : ${item.titre}`} loading="lazy" src={item.imageUrl} />
          </div>
        )}
        <h3>{item.titre}</h3>
        <p className="announcement-description">{item.description}</p>
        <div className="announcement-meta">
          <span>{own ? "Votre annonce" : item.estAnonyme ? "Membre anonyme AEBB" : item.auteurAffiche || "Membre AEBB"}</span>
          <span>{item.demo ? "Annonce fictive" : formatDate(item.createdAt)}</span>
        </div>
        <button
          className="text-button announcement-details-button"
          onClick={() => setSelectedAnnouncement(item)}
          type="button"
        >
          {own ? "Lire la suite" : "Lire la suite · détails et contact"}
        </button>
        {whatsapp && !own && (
          <a className="contact-link" href={whatsapp} rel="noreferrer" target="_blank">
            Contacter sur WhatsApp <span aria-hidden="true">↗</span>
          </a>
        )}
      </article>
    );
  }

  function renderServiceCard(service) {
    return (
      <article className="service-card" key={service.id}>
        <div className="service-card-cover">
          {service.couvertureUrl && <img alt={`Couverture : ${service.nom}`} loading="lazy" src={service.couvertureUrl} />}
        </div>
        <div className="service-card-content">
          <span className="category-pill">Service étudiant</span>
          <h3>{service.nom}</h3>
          <p className="service-tagline">{service.accroche}</p>
          <div className="announcement-meta"><span>{service.nomPrestataire}</span></div>
          <button className="text-button announcement-details-button" onClick={() => setSelectedService(service)} type="button">
            Découvrir le service →
          </button>
        </div>
      </article>
    );
  }

  function navigateLink(destination) {
    return (event) => {
      event.preventDefault();
      onNavigate(destination);
    };
  }

  return (
    <main className="page-shell public-shell">
      <header className="topbar">
        <a className="wordmark" href="/" aria-label="Accueil AEBB" onClick={navigateLink("/")}>
          <span className="brand-mark small" aria-hidden="true">A</span>
          Portail solidaire
        </a>
        <div className="public-actions">
          {canInstallApp && (
            <button
              aria-label="Installer l’application AEBB"
              className="button button-small button-secondary pwa-install-button"
              onClick={onInstallApp}
              type="button"
            >
              <span aria-hidden="true">↓</span>
              <span className="pwa-install-label">Installer</span>
            </button>
          )}
          {isAuthenticated ? (
            <button className="button button-small button-primary" onClick={joinAction} type="button">
              Mon tableau de bord
            </button>
          ) : (
            <>
              <button className="text-button" onClick={onLogin} type="button">Connexion</button>
              <button className="button button-small button-primary" onClick={onSignup} type="button">Rejoindre</button>
            </>
          )}
        </div>
      </header>
      <nav className="public-nav" aria-label="Navigation publique">
        <a aria-current={page === "/" ? "page" : undefined} className={page === "/" ? "active" : ""} href="/" onClick={navigateLink("/")}>Accueil</a>
        <a aria-current={page === "/atcho-night" ? "page" : undefined} className={page === "/atcho-night" ? "active" : ""} href="/atcho-night" onClick={navigateLink("/atcho-night")}>Atchô Night</a>
        <a aria-current={page === "/entraide" ? "page" : undefined} className={page === "/entraide" ? "active" : ""} href="/entraide" onClick={navigateLink("/entraide")}>Dons & demandes</a>
        <a aria-current={page === "/services" ? "page" : undefined} className={page === "/services" ? "active" : ""} href="/services" onClick={navigateLink("/services")}>Services</a>
        <a aria-current={page === "/ecoute" ? "page" : undefined} className={page === "/ecoute" ? "active" : ""} href="/ecoute" onClick={navigateLink("/ecoute")}>La commission</a>
        <a aria-current={page === "/infos-utiles" ? "page" : undefined} className={page === "/infos-utiles" ? "active" : ""} href="/infos-utiles" onClick={navigateLink("/infos-utiles")}>Infos utiles</a>
      </nav>

      {page === "/" && (
        <>
          <PublicHeroCarousel
            onExplore={() => navigateToSection("annonces")}
            onSignup={joinAction}
          />
          <section className="public-callout atcho-public-callout">
            <div>
              <p className="eyebrow">Animation spéciale</p>
              <h2>Atchô Night : choisis ton ruban et tente ta chance.</h2>
            </div>
            <button className="button button-primary" onClick={() => onNavigate("/atcho-night")} type="button">
              Découvrir l’animation
            </button>
          </section>
          <div className="public-feature-row">
            <article><span aria-hidden="true">♡</span><h2>Entraide</h2><p>Objets, services et coups de main partagés entre étudiants.</p></article>
            <article><span aria-hidden="true">◌</span><h2>Écoute</h2><p>Une commission disponible pour accompagner chacun avec bienveillance.</p></article>
            <article><span aria-hidden="true">⌕</span><h2>Confidentialité</h2><p>Les données personnelles et l’annuaire restent protégés.</p></article>
          </div>
          <section className="public-section public-listing">
            <PanelHeading
              eyebrow="Talents étudiants"
              title="Services proposés par la communauté"
              description="Coiffure, couture, cuisine, crochet et autres savoir-faire."
              action={<a className="text-button" href="/services" onClick={navigateLink("/services")}>Tout voir →</a>}
            />
            {services.length ? (
              <div className="service-grid">{services.slice(0, 3).map(renderServiceCard)}</div>
            ) : (
              <EmptyState title="Les services arrivent bientôt" text="Les propositions apparaîtront ici après validation par l’équipe AEBB." />
            )}
          </section>
          <section className="public-section public-listing">
            <PanelHeading
              eyebrow="Consultation libre"
              title="Dernières annonces"
              description="Parcourez les dons et demandes publiés par la communauté."
              action={<a className="text-button" href="/entraide" onClick={navigateLink("/entraide")}>Tout voir →</a>}
            />
            {error && <FormError>{error}</FormError>}
            {publicAnnouncements.length ? (
              <div className="announcement-grid">
                {publicAnnouncements.slice(0, 3).map(renderPublicAnnouncement)}
              </div>
            ) : (
              <EmptyState title="Aucune annonce pour le moment" text="Revenez bientôt ou créez un compte pour lancer un premier échange." />
            )}
          </section>
          <div className="public-shortcuts">
            <a href="/ecoute" onClick={navigateLink("/ecoute")}>
              <span className="eyebrow">À votre écoute</span>
              <strong>Rencontrer la commission</strong>
              <span aria-hidden="true">→</span>
            </a>
            <a href="/infos-utiles" onClick={navigateLink("/infos-utiles")}>
              <span className="eyebrow">Besançon</span>
              <strong>Consulter les infos utiles</strong>
              <span aria-hidden="true">→</span>
            </a>
          </div>
          <section className="public-callout">
            <div><p className="eyebrow">Rejoindre l’entraide</p><h2>Pour publier, proposer votre aide ou discuter avec la commission, créez un compte.</h2></div>
            <button className="button button-secondary" onClick={joinAction} type="button">
              {isAuthenticated ? "Mon tableau de bord" : "Créer un compte"}
            </button>
          </section>
        </>
      )}

      {page === "/atcho-night" && (
        <section className="public-section public-route-content atcho-public-page">
          <div className="atcho-hero">
            <img
              alt="Affiche officielle de la soirée Atchô Night"
              className="atcho-poster"
              src="/atcho-night-affiche.jpg"
            />
            <div className="atcho-hero-copy">
              <p className="eyebrow">Une soirée · une surprise</p>
              <h1>Atchô Night</h1>
              <p>Inscris-toi à l’animation, choisis l’un des trois rubans et découvre ton numéro unique entre 1 et 100.</p>
              <div className="public-event-actions">
                <button className="button button-primary" onClick={animationJoinAction} type="button">
                  Je veux participer
                </button>
                {!isAuthenticated && (
                  <button className="public-outline-button" onClick={() => onLogin("/dashboard/animation")} type="button">
                    J’ai déjà un compte
                  </button>
                )}
              </div>
              <small>Une seule participation par compte. L’inscription nécessite un compte AEBB.</small>
            </div>
          </div>
          <div className="public-feature-row">
            <article><span aria-hidden="true">①</span><h2>Inscris-toi</h2><p>Connecte-toi ou crée un compte, puis confirme ta participation.</p></article>
            <article><span aria-hidden="true">②</span><h2>Choisis un ruban</h2><p>Trois rubans, chacun révélant un numéro encore disponible.</p></article>
            <article><span aria-hidden="true">100</span><h2>Un numéro unique</h2><p>Chaque numéro de 1 à 100 ne peut être tiré qu’une seule fois.</p></article>
          </div>
        </section>
      )}

      {page === "/entraide" && (
        <section className="public-section public-listing public-route-content">
          <PanelHeading
            eyebrow="Consultation libre"
            title="Dons & demandes"
            description="Vous pouvez parcourir les annonces sans compte. Pour publier ou gérer une annonce, créez un compte."
            action={<button className="button button-small button-primary" onClick={joinAction} type="button">Participer</button>}
          />
          {error && <FormError>{error}</FormError>}
          {publicAnnouncements.length ? (
            <div className="announcement-grid">
              {publicAnnouncements.map(renderPublicAnnouncement)}
            </div>
          ) : (
            <EmptyState title="Aucune annonce pour le moment" text="Revenez bientôt ou créez un compte pour lancer un premier échange." />
          )}
        </section>
      )}

      {page === "/services" && (
        <section className="public-section public-listing public-route-content">
          <PanelHeading
            eyebrow="Talents étudiants · Besançon"
            title="Services proposés par les étudiants"
            description="Découvrez les savoir-faire de la communauté : coiffure, couture, crochet, cuisine et bien d’autres."
            action={<button className="button button-small button-primary" onClick={isAuthenticated ? () => onNavigate("/dashboard/services") : onSignup} type="button">Proposer un service</button>}
          />
          {error && <FormError>{error}</FormError>}
          {services.length ? (
            <div className="service-grid">{services.map(renderServiceCard)}</div>
          ) : (
            <EmptyState title="Aucun service publié pour le moment" text="Les services proposés par les étudiants apparaîtront après validation." />
          )}
        </section>
      )}

      {page === "/ecoute" && (
        <section className="public-section public-route-content">
          <PanelHeading
            eyebrow="AEBB · Besançon"
            title="La commission sociale"
            description="Retrouvez les contacts WhatsApp des membres. Sur le site, les messages anonymes arrivent à la commission entière, sans choisir de destinataire."
            action={(
              <button
                className="button button-small button-primary"
                onClick={isAuthenticated ? () => onNavigate("/dashboard/ecoute") : onLogin}
                type="button"
              >
                {isAuthenticated ? "Accéder au chat anonyme" : "Se connecter pour écrire anonymement"}
              </button>
            )}
          />
          {error && <FormError>{error}</FormError>}
          {publicCommission.length ? (
            <div className="commission-grid">
              {publicCommission.map((member) => (
                <article className="commission-card" key={member.id}>
                  {member.photoUrl ? (
                    <img className="commission-portrait" alt={`Portrait de ${member.nom}`} loading="lazy" src={member.photoUrl} />
                  ) : (
                    <div className="avatar-circle" aria-hidden="true">{(member.nom || "A").trim().charAt(0).toUpperCase()}</div>
                  )}
                  <div className="commission-info">
                    <h3>{member.nom}</h3>
                    <p className="muted">{member.fonction}</p>
                  </div>
                  {member.demo ? (
                    <span className="demo-pill commission-demo-tag">Exemple · non joignable</span>
                  ) : (
                    <div className="commission-actions">
                      {phoneToTelephone(member.telephoneWhatsApp) && (
                        <a className="commission-phone" href={phoneToTelephone(member.telephoneWhatsApp)}>
                          {member.telephoneWhatsApp}
                        </a>
                      )}
                      {phoneToWhatsApp(member.telephoneWhatsApp) && (
                        <a className="button button-small button-secondary" href={phoneToWhatsApp(member.telephoneWhatsApp)} rel="noreferrer" target="_blank">Écrire sur WhatsApp</a>
                      )}
                    </div>
                  )}
                </article>
              ))}
            </div>
          ) : (
            <EmptyState title="La commission publiera bientôt ses coordonnées" text="Les informations et numéros d’urgence restent disponibles sans compte." />
          )}
        </section>
      )}

      {page === "/infos-utiles" && (
        <section className="public-section public-resources-section public-route-content">
          <PanelHeading
            eyebrow="Besançon · accès libre"
            title="Besoin d’aide maintenant ?"
            description="Les numéros d’urgence et les ressources essentielles restent accessibles sans compte."
          />
          <PublicResourceContent />
        </section>
      )}

      <AnnouncementDetailsDialog
        isOwn={Boolean(selectedAnnouncement && !selectedAnnouncement.demo && myAnnouncementIds.includes(selectedAnnouncement.id))}
        item={selectedAnnouncement}
        onClose={() => setSelectedAnnouncement(null)}
        onNavigate={onNavigate}
      />
      <ServiceDetailsDialog service={selectedService} onClose={() => setSelectedService(null)} />
      <footer className="portal-footer">
        <span>AEBB · Besançon</span>
        <span>Consultation libre · Participation avec compte.</span>
      </footer>
    </main>
  );
}

export default function Portal({
  user,
  profile,
  route,
  onNavigate,
  onSignOut,
  members,
  membersError,
  membersLoading,
  onRoleChange,
  canInstallApp,
  onInstallApp,
  signupNotice,
}) {
  const routeTab = route === "/dashboard"
    ? "accueil"
    : route.replace(/^\/dashboard\//, "");
  const activeTab = tabs.some((tab) => tab.id === routeTab) ? routeTab : "accueil";
  const [announcements, setAnnouncements] = useState([]);
  const [serviceRecords, setServiceRecords] = useState([]);
  const [ownedServiceRecords, setOwnedServiceRecords] = useState([]);
  const [servicesLoading, setServicesLoading] = useState(true);
  const [servicesError, setServicesError] = useState("");
  const [ownedAnnouncements, setOwnedAnnouncements] = useState([]);
  const [demoAnnouncementRecords, setDemoAnnouncementRecords] = useState([]);
  const [myAnnouncementIds, setMyAnnouncementIds] = useState([]);
  const [announcementsLoading, setAnnouncementsLoading] = useState(true);
  const [announcementsError, setAnnouncementsError] = useState("");
  const [selectedAnnouncement, setSelectedAnnouncement] = useState(null);
  const [selectedService, setSelectedService] = useState(null);
  const [resolutionItem, setResolutionItem] = useState(null);
  const [resolutionPerson, setResolutionPerson] = useState("");
  const [memberForm, setMemberForm] = useState({
    prenom: profile.prenom || "",
    nom: profile.nom || "",
  });
  const [privateContacts, setPrivateContacts] = useState({});
  const [privateContactsError, setPrivateContactsError] = useState("");
  const [privateContactsLoading, setPrivateContactsLoading] = useState(true);
  const [commissionProfiles, setCommissionProfiles] = useState([]);
  const [demoCommissionRecords, setDemoCommissionRecords] = useState([]);
  const [demoEnabled, setDemoEnabled] = useState(true);
  const [commissionProfilesError, setCommissionProfilesError] = useState("");
  const [chats, setChats] = useState([]);
  const [legacyUnreadMessageCounts, setLegacyUnreadMessageCounts] = useState({});
  const [chatsError, setChatsError] = useState("");
  const [chatsLoading, setChatsLoading] = useState(true);
  const [selectedChatId, setSelectedChatId] = useState("");
  const [mobileChatOpen, setMobileChatOpen] = useState(false);
  const [isMobileChatLayout, setIsMobileChatLayout] = useState(
    () => window.matchMedia("(max-width: 760px)").matches,
  );
  const [messages, setMessages] = useState([]);
  const [messagesError, setMessagesError] = useState("");
  const [messagesLoadError, setMessagesLoadError] = useState("");
  const [messagesLoading, setMessagesLoading] = useState(false);
  const [messagesLoadedChatId, setMessagesLoadedChatId] = useState("");
  const [messageSending, setMessageSending] = useState(false);
  const messageListRef = useRef(null);
  const [directoryEntries, setDirectoryEntries] = useState([]);
  const [myDirectoryEntries, setMyDirectoryEntries] = useState([]);
  const [directoryError, setDirectoryError] = useState("");
  const [customDirectoryCategories, setCustomDirectoryCategories] = useState([]);
  const [directoryCategoriesError, setDirectoryCategoriesError] = useState("");
  const [directoryCategoryName, setDirectoryCategoryName] = useState("");
  const [directoryCategoryActionError, setDirectoryCategoryActionError] = useState("");
  const [directoryCategoryActionNotice, setDirectoryCategoryActionNotice] = useState("");
  const [directoryLoading, setDirectoryLoading] = useState(false);
  const [actionError, setActionError] = useState("");
  const [actionNotice, setActionNotice] = useState("");
  const [animationParticipant, setAnimationParticipant] = useState(null);
  const [animationParticipants, setAnimationParticipants] = useState([]);
  const [animationAvailableNumbers, setAnimationAvailableNumbers] = useState([]);
  const [animationLoading, setAnimationLoading] = useState(false);
  const [animationBusy, setAnimationBusy] = useState(false);
  const [animationError, setAnimationError] = useState("");
  const [animationNotice, setAnimationNotice] = useState("");
  const [selectedRibbon, setSelectedRibbon] = useState(null);
  const [announcementType, setAnnouncementType] = useState("all");
  const [directoryTypeFilter, setDirectoryTypeFilter] = useState("all");
  const [announcementImageFile, setAnnouncementImageFile] = useState(null);
  const [announcementImagePreview, setAnnouncementImagePreview] = useState("");
  const [announcementImageError, setAnnouncementImageError] = useState("");
  const announcementImageInput = useRef(null);
  const [serviceCoverFile, setServiceCoverFile] = useState(null);
  const [serviceCoverPreview, setServiceCoverPreview] = useState("");
  const [serviceGalleryFiles, setServiceGalleryFiles] = useState([]);
  const [serviceGalleryPreviews, setServiceGalleryPreviews] = useState([]);
  const [serviceImageError, setServiceImageError] = useState("");
  const serviceCoverInput = useRef(null);
  const serviceGalleryInput = useRef(null);
  const [commissionPhotoFile, setCommissionPhotoFile] = useState(null);
  const [commissionPhotoPreview, setCommissionPhotoPreview] = useState("");
  const [commissionPhotoError, setCommissionPhotoError] = useState("");
  const commissionPhotoInput = useRef(null);
  const [editingAnnouncement, setEditingAnnouncement] = useState(null);
  const [removeExistingAnnouncementImage, setRemoveExistingAnnouncementImage] = useState(false);
  const [deletingMemberId, setDeletingMemberId] = useState("");
  const [memberDeleteError, setMemberDeleteError] = useState("");
  const [announcementForm, setAnnouncementForm] = useState({
    titre: "",
    type: "don",
    description: "",
    estAnonyme: false,
  });
  const [commissionForm, setCommissionForm] = useState({
    nom: "",
    fonction: "",
    telephoneWhatsApp: "",
    photoUrl: "",
    photoId: "",
  });
  const [directoryForm, setDirectoryForm] = useState({
    type: "hebergement",
    nom: "",
    telephone: "",
    quartier: "",
    details: "",
    disponible: true,
  });
  const [serviceForm, setServiceForm] = useState({
    nom: "",
    accroche: "",
    description: "",
    tarifs: "",
  });
  const readReceiptInFlight = useRef(new Set());
  const [messageDraft, setMessageDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const demoAnnouncements = demoEnabled
    ? getDemoAnnouncements(demoAnnouncementRecords)
    : [];
  const demoCommissionProfiles = demoEnabled
    ? (demoCommissionRecords.length
        ? demoCommissionRecords
        : demoCommissionSeed.map((item) => ({ ...item, demo: true })))
    : [];
  const allCommissionProfiles = [...commissionProfiles, ...demoCommissionProfiles]
    .sort((a, b) => (a.nom || "").localeCompare(b.nom || "", "fr"));
  const allDirectoryCategories = [...directoryCategories, ...customDirectoryCategories];
  const serviceById = new Map(
    [...ownedServiceRecords, ...serviceRecords].map((item) => [item.id, item]),
  );
  const allServices = [...serviceById.values()].sort(
    (a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0),
  );
  const activeServices = allServices.filter((service) => service.statut === "actif");
  const pendingServices = allServices.filter((service) => service.statut === "en_attente");
  const myServices = allServices.filter((service) => service.userId === user.uid);
  const isPrivileged = ["commission", "admin"].includes(profile.role);
  const isAdmin = profile.role === "admin";
  const visibleTabs = tabs.filter(
    (tab) => (!tab.private || isPrivileged) && (!tab.admin || isAdmin),
  );
  const selectedChat = chats.find((chat) => chat.id === selectedChatId);

  const unreadChatCount = chats.filter((chat) =>
    isChatUnread(chat, isPrivileged, user.uid),
  ).length;

  useEffect(() => {
    setMemberForm({
      prenom: profile.prenom || "",
      nom: profile.nom || "",
    });
  }, [profile.prenom, profile.nom]);

  useEffect(() => {
    if (activeTab !== "animation") return undefined;
    let active = true;
    setAnimationLoading(true);
    setAnimationError("");
    loadAnimationOverview()
      .catch((error) => {
        if (active) setAnimationError(errorText(error));
      })
      .finally(() => {
        if (active) setAnimationLoading(false);
      });
    return () => {
      active = false;
    };
  }, [activeTab, isPrivileged, user.uid]);

  useEffect(() => {
    if (activeTab !== "messagerie") setMobileChatOpen(false);
  }, [activeTab]);

  useEffect(() => {
    const mediaQuery = window.matchMedia("(max-width: 760px)");
    const updateLayout = () => setIsMobileChatLayout(mediaQuery.matches);
    updateLayout();
    mediaQuery.addEventListener("change", updateLayout);
    return () => mediaQuery.removeEventListener("change", updateLayout);
  }, []);

  function setActiveTab(tabId) {
    showActionMessage("");
    setSelectedAnnouncement(null);
    setResolutionItem(null);
    onNavigate(tabId === "accueil" ? "/dashboard" : `/dashboard/${tabId}`);
  }

  useEffect(() => {
    const ownProfile = commissionProfiles.find((item) => item.id === user.uid);
    if (ownProfile) {
      setCommissionForm({
        nom: ownProfile.nom || "",
        fonction: ownProfile.fonction || "",
        telephoneWhatsApp: ownProfile.telephoneWhatsApp || "",
        photoUrl: ownProfile.photoUrl || "",
        photoId: ownProfile.photoId || "",
      });
    }
  }, [commissionProfiles, user.uid]);

  useEffect(() => {
    if (!announcementImageFile) {
      setAnnouncementImagePreview("");
      return undefined;
    }
    const previewUrl = URL.createObjectURL(announcementImageFile);
    setAnnouncementImagePreview(previewUrl);
    return () => URL.revokeObjectURL(previewUrl);
  }, [announcementImageFile]);

  useEffect(() => {
    if (!commissionPhotoFile) {
      setCommissionPhotoPreview("");
      return undefined;
    }
    const previewUrl = URL.createObjectURL(commissionPhotoFile);
    setCommissionPhotoPreview(previewUrl);
    return () => URL.revokeObjectURL(previewUrl);
  }, [commissionPhotoFile]);

  useEffect(() => {
    if (!serviceCoverFile) {
      setServiceCoverPreview("");
      return undefined;
    }
    const previewUrl = URL.createObjectURL(serviceCoverFile);
    setServiceCoverPreview(previewUrl);
    return () => URL.revokeObjectURL(previewUrl);
  }, [serviceCoverFile]);

  useEffect(() => {
    const previews = serviceGalleryFiles.map((file) => URL.createObjectURL(file));
    setServiceGalleryPreviews(previews);
    return () => previews.forEach((url) => URL.revokeObjectURL(url));
  }, [serviceGalleryFiles]);

  useEffect(() => {
    const announcementsQuery = isPrivileged
      ? collection(db, "annonces")
      : query(collection(db, "annonces"), where("statut", "in", ["actif", "resolu"]));
    const unsubscribe = onSnapshot(
      announcementsQuery,
      (snapshot) => {
        const nextAnnouncements = snapshot.docs
          .map((item) => ({ id: item.id, ...item.data() }))
          .sort((a, b) => {
            const aTime = a.createdAt?.toMillis?.() || 0;
            const bTime = b.createdAt?.toMillis?.() || 0;
            return bTime - aTime;
          });
        setAnnouncements(nextAnnouncements);
        setAnnouncementsLoading(false);
        setAnnouncementsError("");
      },
      (error) => {
        setAnnouncementsError(errorText(error));
        setAnnouncementsLoading(false);
      },
    );
    return unsubscribe;
  }, [isPrivileged]);

  useEffect(() => {
    setServicesLoading(true);
    setServicesError("");
    if (isPrivileged) {
      setOwnedServiceRecords([]);
      return onSnapshot(
        collection(db, "services"),
        (snapshot) => {
          setServiceRecords(snapshot.docs.map((item) => ({ id: item.id, ...item.data() })));
          setServicesLoading(false);
        },
        (error) => {
          setServicesError(errorText(error));
          setServicesLoading(false);
        },
      );
    }

    setServiceRecords([]);
    let activeLoaded = false;
    let ownedLoaded = false;
    const finishLoading = () => {
      if (activeLoaded && ownedLoaded) setServicesLoading(false);
    };
    const unsubscribeActive = onSnapshot(
      query(collection(db, "services"), where("statut", "==", "actif")),
      (snapshot) => {
        setServiceRecords(snapshot.docs.map((item) => ({ id: item.id, ...item.data() })));
        activeLoaded = true;
        finishLoading();
      },
      (error) => {
        setServicesError(errorText(error));
        activeLoaded = true;
        finishLoading();
      },
    );
    const unsubscribeOwned = onSnapshot(
      query(collection(db, "services"), where("userId", "==", user.uid)),
      (snapshot) => {
        setOwnedServiceRecords(snapshot.docs.map((item) => ({ id: item.id, ...item.data() })));
        ownedLoaded = true;
        finishLoading();
      },
      (error) => {
        setServicesError(errorText(error));
        ownedLoaded = true;
        finishLoading();
      },
    );
    return () => {
      unsubscribeActive();
      unsubscribeOwned();
    };
  }, [isPrivileged, user.uid]);

  useEffect(() => {
    const unsubscribe = onSnapshot(
      collection(db, "demo_annonces"),
      (snapshot) => setDemoAnnouncementRecords(
        snapshot.docs.map((item) => ({ id: item.id, demo: true, ...item.data() })),
      ),
      (error) => setAnnouncementsError(errorText(error)),
    );
    return unsubscribe;
  }, []);

  useEffect(() => onSnapshot(
    doc(db, "demo_settings", "seed"),
    (snapshot) => setDemoEnabled(!snapshot.exists() || snapshot.data().enabled !== false),
    (error) => setAnnouncementsError(errorText(error)),
  ), []);

  useEffect(() => {
    const unsubscribe = onSnapshot(
      collection(db, "users", user.uid, "mes_annonces"),
      (snapshot) => setMyAnnouncementIds(snapshot.docs.map((item) => item.id)),
      (error) => setAnnouncementsError(errorText(error)),
    );
    return unsubscribe;
  }, [user.uid]);

  useEffect(() => {
    if (isPrivileged || myAnnouncementIds.length === 0) {
      setOwnedAnnouncements([]);
      return undefined;
    }

    let cancelled = false;
    Promise.all(
      myAnnouncementIds.map(async (announcementId) => {
        const snapshot = await getDoc(doc(db, "annonces", announcementId));
        return snapshot.exists()
          ? { id: snapshot.id, ...snapshot.data() }
          : null;
      }),
    ).then((items) => {
      if (!cancelled) {
        setOwnedAnnouncements(items.filter(Boolean));
        setAnnouncementsError("");
      }
    }).catch((error) => {
      if (!cancelled) setAnnouncementsError(errorText(error));
    });

    return () => {
      cancelled = true;
    };
  }, [isPrivileged, myAnnouncementIds]);

  useEffect(() => {
    const unsubscribe = onSnapshot(
      collection(db, "users", user.uid, "mes_inscriptions"),
      (snapshot) => setMyDirectoryEntries(
        snapshot.docs.map((item) => ({ id: item.id, userId: user.uid, ...item.data() })),
      ),
      (error) => setDirectoryError(errorText(error)),
    );
    return unsubscribe;
  }, [user.uid]);

  useEffect(() => onSnapshot(
    collection(db, "categories_aide"),
    (snapshot) => {
      setCustomDirectoryCategories(snapshot.docs.map((categoryDoc) => ({
        id: categoryDoc.id,
        label: categoryDoc.data().label,
        custom: true,
      })));
      setDirectoryCategoriesError("");
    },
    (error) => setDirectoryCategoriesError(errorText(error)),
  ), []);

  useEffect(() => {
    if (!isPrivileged) {
      setPrivateContacts({});
      setPrivateContactsError("");
      setPrivateContactsLoading(false);
      return undefined;
    }

    const contactItems = announcements;
    if (contactItems.length === 0) {
      setPrivateContacts({});
      setPrivateContactsError("");
      setPrivateContactsLoading(false);
      return undefined;
    }

    let active = true;
    setPrivateContactsLoading(true);
    Promise.all(
      contactItems.filter((item) => !item.demo).map(async (item) => {
        const snapshot = await getDoc(
          doc(db, "annonces", item.id, "prive", "contact"),
        );
        const followup = await getDoc(
          doc(db, "annonces", item.id, "prive", "suivi"),
        );
        return [
          item.id,
          snapshot.exists()
            ? {
                ...snapshot.data(),
                ...(followup.exists() ? followup.data() : {}),
              }
            : null,
        ];
      }),
    )
      .then((entries) => {
        if (active) {
          setPrivateContacts(Object.fromEntries(entries));
          setPrivateContactsError("");
          setPrivateContactsLoading(false);
        }
      })
      .catch((error) => {
        if (active) {
          setPrivateContactsError(errorText(error));
          setPrivateContactsLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, [announcements, isPrivileged]);

  useEffect(() => {
    const unsubscribe = onSnapshot(
      collection(db, "commission_public"),
      (snapshot) => {
        setCommissionProfiles(
          snapshot.docs
            .map((item) => ({ id: item.id, ...item.data() }))
            .sort((a, b) => (a.nom || "").localeCompare(b.nom || "", "fr")),
        );
        setCommissionProfilesError("");
      },
      (error) => setCommissionProfilesError(errorText(error)),
    );
    return unsubscribe;
  }, []);

  useEffect(() => {
    const unsubscribe = onSnapshot(
      collection(db, "demo_commission_public"),
      (snapshot) => setDemoCommissionRecords(
        snapshot.docs.map((item) => ({ id: item.id, demo: true, ...item.data() })),
      ),
      (error) => setCommissionProfilesError(errorText(error)),
    );
    return unsubscribe;
  }, []);

  useEffect(() => {
    setChatsLoading(true);
    const chatsQuery = profile.role === "etudiant"
      ? query(collection(db, "chats"), where("etudiantId", "==", user.uid))
      : collection(db, "chats");
    const unsubscribe = onSnapshot(
      chatsQuery,
      (snapshot) => {
        const nextChats = snapshot.docs
          .map((item) => ({ id: item.id, ...item.data() }))
          .sort((a, b) => {
            const aTime = a.updatedAt?.toMillis?.() || 0;
            const bTime = b.updatedAt?.toMillis?.() || 0;
            return bTime - aTime;
          });
        setChats(nextChats);
        setChatsError("");
        setChatsLoading(false);
        setSelectedChatId((current) =>
          current && nextChats.some((chat) => chat.id === current)
            ? current
            : isMobileChatLayout ? "" : nextChats[0]?.id || "",
        );
      },
      (error) => {
        setChatsError(errorText(error));
        setChatsLoading(false);
      },
    );
    return unsubscribe;
  }, [isAdmin, isMobileChatLayout, profile.role, user.uid]);

  useEffect(() => {
    if (activeTab !== "messagerie" || !chats.length) return undefined;
    let active = true;
    const legacyUnreadChats = chats.filter((chat) => {
      const studentSide = isStudentSideChat(chat, user.uid, isPrivileged);
      const countField = studentSide
        ? "etudiantMessagesNonLus"
        : "commissionMessagesNonLus";
      return (!Number.isFinite(chat[countField]) || chat[countField] === 0)
        && isChatUnread(chat, isPrivileged, user.uid);
    });
    if (!legacyUnreadChats.length) return undefined;

    Promise.all(legacyUnreadChats.map(async (chat) => {
      const studentSide = isStudentSideChat(chat, user.uid, isPrivileged);
      const readField = studentSide
        ? "etudiantDerniereLectureAt"
        : "commissionDerniereLectureAt";
      const incomingSender = studentSide ? "commission" : "etudiant";
      const messageCollection = collection(db, "chats", chat.id, "messages");
      const readAt = chat[readField];
      const unreadQuery = readAt
        ? query(messageCollection, where("createdAt", ">", readAt))
        : messageCollection;
      const snapshot = await getDocs(unreadQuery);
      const count = snapshot.docs.filter((message) => {
        const data = message.data();
        const senderType = data.senderType
          || (data.senderId === chat.etudiantId ? "etudiant" : "commission");
        return senderType === incomingSender;
      }).length;
      return {
        chatId: chat.id,
        count: Math.max(count, 1),
      };
    }))
      .then((counts) => {
        if (!active) return;
        setLegacyUnreadMessageCounts((current) => counts.reduce(
          (next, item) => ({ ...next, [item.chatId]: item.count }),
          current,
        ));
      })
      .catch((error) => {
        if (active) setChatsError(`Impossible de compter les messages non lus : ${errorText(error)}`);
      });

    return () => {
      active = false;
    };
  }, [activeTab, chats, isPrivileged, user.uid]);

  useEffect(() => {
    if (!selectedChatId || (isMobileChatLayout && !mobileChatOpen)) {
      setMessages([]);
      setMessagesError("");
      setMessagesLoadError("");
      setMessagesLoadedChatId("");
      return undefined;
    }
    setMessages([]);
    setMessagesError("");
    setMessagesLoadError("");
    setMessagesLoadedChatId("");
    setMessagesLoading(true);
    const messagesQuery = query(
      collection(db, "chats", selectedChatId, "messages"),
      orderBy("createdAt", "asc"),
      limit(100),
    );
    const unsubscribe = onSnapshot(
      messagesQuery,
      (snapshot) => {
        setMessages(snapshot.docs.map((item) => ({ id: item.id, ...item.data() })));
        setMessagesLoadedChatId(selectedChatId);
        setMessagesLoading(false);
      },
      (error) => {
        setMessagesLoadError(errorText(error));
        setMessagesLoading(false);
      },
    );
    return unsubscribe;
  }, [isMobileChatLayout, mobileChatOpen, selectedChatId]);

  useEffect(() => {
    const messageList = messageListRef.current;
    if (messageList) messageList.scrollTop = messageList.scrollHeight;
  }, [messages, selectedChatId]);

  useEffect(() => {
    if (
      activeTab !== "messagerie"
      || !selectedChat
      || (isMobileChatLayout && !mobileChatOpen)
      || messagesLoading
      || messagesLoadedChatId !== selectedChat.id
      || messagesLoadError
      || !isChatUnread(selectedChat, isPrivileged, user.uid)
      || readReceiptInFlight.current.has(selectedChat.id)
    ) return undefined;

    const chatId = selectedChat.id;
    const studentSide = isStudentSideChat(selectedChat, user.uid, isPrivileged);
    const readField = studentSide
      ? "etudiantDerniereLectureAt"
      : "commissionDerniereLectureAt";
    const unreadCountField = studentSide
      ? "etudiantMessagesNonLus"
      : "commissionMessagesNonLus";
    readReceiptInFlight.current.add(chatId);
    updateDoc(doc(db, "chats", chatId), {
      [readField]: serverTimestamp(),
      [unreadCountField]: 0,
    })
      .catch((error) => {
        setMessagesError(`Impossible de marquer cette conversation comme lue : ${errorText(error)}`);
      })
      .finally(() => readReceiptInFlight.current.delete(chatId));
    return undefined;
  }, [
    activeTab,
    isPrivileged,
    isMobileChatLayout,
    mobileChatOpen,
    messagesLoadError,
    messagesLoadedChatId,
    messagesLoading,
    selectedChat,
    user.uid,
  ]);

  useEffect(() => {
    if (activeTab !== "annuaire" || !isPrivileged) return undefined;
    setDirectoryLoading(true);
    const unsubscribe = onSnapshot(
      collection(db, "annuaire_solidaire"),
      (snapshot) => {
        setDirectoryEntries(
          snapshot.docs
            .map((item) => ({ id: item.id, ...item.data() }))
            .sort((a, b) => (a.nom || "").localeCompare(b.nom || "", "fr")),
        );
        setDirectoryError("");
        setDirectoryLoading(false);
      },
      (error) => {
        setDirectoryError(errorText(error));
        setDirectoryLoading(false);
      },
    );
    return unsubscribe;
  }, [activeTab, isPrivileged]);

  const announcementById = new Map(
    [...ownedAnnouncements, ...announcements, ...demoAnnouncements]
      .map((item) => [`${item.demo ? "demo" : "live"}-${item.id}`, item]),
  );
  const allAnnouncements = [...announcementById.values()].sort(
    (a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0),
  );
  const activeAnnouncements = allAnnouncements.filter((item) => item.statut === "actif");
  const pendingAnnouncements = announcements.filter((item) => item.statut === "en_attente");
  const filteredAnnouncements = allAnnouncements.filter(
    (item) =>
      (announcementType === "all" || item.type === announcementType) &&
      item.statut === "actif",
  );
  const myAnnouncementIdSet = new Set(myAnnouncementIds);
  const myAnnouncements = allAnnouncements.filter(
    (item) => !item.demo && myAnnouncementIdSet.has(item.id),
  );
  const activeDirectoryEntries = directoryEntries.filter((item) => item.disponible);
  const filteredDirectoryEntries = activeDirectoryEntries.filter(
    (item) => directoryTypeFilter === "all" || item.type === directoryTypeFilter,
  );

  function showActionMessage(message, error = false) {
    setActionNotice(error ? "" : message);
    setActionError(error ? message : "");
  }

  async function saveMemberProfile(event) {
    event.preventDefault();
    showActionMessage("");
    const prenom = memberForm.prenom.trim();
    const nom = memberForm.nom.trim();
    if (!prenom || !nom || prenom.length > 80 || nom.length > 80) {
      showActionMessage("Saisissez un prénom et un nom de 80 caractères maximum.", true);
      return;
    }

    setBusy(true);
    try {
      await updateDoc(doc(db, "users", user.uid), { prenom, nom });
      setMemberForm({ prenom, nom });
      showActionMessage("Vos informations ont été enregistrées.");
    } catch (error) {
      showActionMessage(errorText(error), true);
    } finally {
      setBusy(false);
    }
  }

  function selectAnnouncementImage(event) {
    const file = event.currentTarget.files?.[0];
    setAnnouncementImageError("");
    if (!file) {
      setAnnouncementImageFile(null);
      return;
    }
    const validationError = imageFileError(file);
    if (validationError) {
      setAnnouncementImageFile(null);
      event.currentTarget.value = "";
      setAnnouncementImageError(validationError);
      return;
    }
    setAnnouncementImageFile(file);
  }

  async function notifyCommission(eventType, documentId, messageId) {
    const response = await fetch("/api/notify", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${await user.getIdToken()}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        eventType,
        documentId,
        ...(messageId ? { messageId } : {}),
      }),
    });
    const result = await response.json().catch(() => null);
    if (!response.ok || result?.sent !== true) {
      throw new Error(result?.error || "Le courriel de notification n’a pas pu être envoyé.");
    }
  }

  async function requestAnimation(action, ribbon) {
    const response = await fetch("/api/animation", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${await user.getIdToken()}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ action, ...(ribbon ? { ribbon } : {}) }),
    });
    const result = await response.json().catch(() => null);
    if (!response.ok) {
      throw new Error(result?.error || "Impossible de charger l’animation Atchô Night.");
    }
    return result;
  }

  async function loadAnimationOverview() {
    const result = await requestAnimation("overview");
    if (isPrivileged) {
      setAnimationParticipant(result.participant || null);
      setAnimationParticipants(result.participants || []);
      setAnimationAvailableNumbers(result.availableNumbers || []);
    } else {
      setAnimationParticipant(result.participant || null);
    }
  }

  async function refreshAnimationOverview() {
    setAnimationLoading(true);
    setAnimationError("");
    try {
      await loadAnimationOverview();
    } catch (error) {
      setAnimationError(errorText(error));
    } finally {
      setAnimationLoading(false);
    }
  }

  function downloadAnimationParticipants() {
    if (!isAdmin || animationParticipants.length === 0) return;
    const csvCell = (value) => {
      const text = String(value ?? "");
      const safeText = /^[=+\-@]/.test(text) ? `'${text}` : text;
      return `"${safeText.replace(/"/g, '""')}"`;
    };
    const rows = [
      ["Nom", "Téléphone", "Numéro tiré", "Ruban", "Inscrit le"],
      ...animationParticipants.map((participant) => [
        participant.displayName,
        participant.telephone || "",
        Number.isInteger(participant.number) ? participant.number : "",
        Number.isInteger(participant.ribbon) ? participant.ribbon : "",
        participant.registeredAt
          ? new Date(participant.registeredAt).toLocaleString("fr-FR")
          : "",
      ]),
    ];
    const csv = `\uFEFF${rows.map((row) => row.map(csvCell).join(";")).join("\r\n")}`;
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "participants-atcho-night.csv";
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function registerForAnimation() {
    setAnimationError("");
    setAnimationNotice("");
    setAnimationBusy(true);
    try {
      const result = await requestAnimation("register");
      setAnimationParticipant(result.participant);
      setAnimationNotice("Tu es inscrit·e ! Choisis l’un des trois rubans pour découvrir ton numéro.");
    } catch (error) {
      setAnimationError(errorText(error));
    } finally {
      setAnimationBusy(false);
    }
  }

  async function drawAnimationNumber(ribbon) {
    if (animationParticipant?.number) return;
    setAnimationError("");
    setAnimationNotice("");
    setSelectedRibbon(ribbon);
    setAnimationBusy(true);
    try {
      const result = await requestAnimation("draw", ribbon);
      setAnimationParticipant(result.participant);
      setAnimationNotice("Ton numéro est enregistré. Il ne pourra pas être attribué à une autre personne.");
      if (isPrivileged) {
        const overview = await requestAnimation("overview");
        setAnimationParticipants(overview.participants || []);
        setAnimationAvailableNumbers(overview.availableNumbers || []);
      }
    } catch (error) {
      setAnimationError(errorText(error));
    } finally {
      setAnimationBusy(false);
      setSelectedRibbon(null);
    }
  }

  function selectServiceCover(event) {
    const file = event.currentTarget.files?.[0];
    setServiceImageError("");
    if (!file) {
      setServiceCoverFile(null);
      return;
    }
    const validationError = imageFileError(file);
    if (validationError) {
      setServiceCoverFile(null);
      event.currentTarget.value = "";
      setServiceImageError(validationError);
      return;
    }
    setServiceCoverFile(file);
  }

  function selectServiceGallery(event) {
    const files = Array.from(event.currentTarget.files || []);
    setServiceImageError("");
    if (files.length > 6) {
      event.currentTarget.value = "";
      setServiceImageError("Ajoutez au maximum 6 photos à la galerie.");
      return;
    }
    const validationError = files.map(imageFileError).find(Boolean);
    if (validationError) {
      event.currentTarget.value = "";
      setServiceImageError(validationError);
      return;
    }
    setServiceGalleryFiles(files);
  }

  async function createService(event) {
    event.preventDefault();
    showActionMessage("");
    if (!memberFullName(profile)) {
      showActionMessage("Complétez votre prénom et votre nom dans Mon espace avant de proposer un service.", true);
      return;
    }
    if (!serviceCoverFile) {
      showActionMessage("Ajoutez une photo de couverture pour présenter votre service.", true);
      return;
    }
    if (serviceGalleryFiles.length > 6) {
      showActionMessage("La galerie peut contenir au maximum 6 photos.", true);
      return;
    }
    if (serviceImageError) {
      showActionMessage(serviceImageError, true);
      return;
    }

    setBusy(true);
    const uploadedAssetIds = [];
    let serviceSaved = false;
    const serviceRef = doc(collection(db, "services"));
    try {
      const coverId = doc(collection(db, "services")).id;
      const coverUrl = await uploadCloudinaryImage(user, serviceCoverFile, "service", coverId);
      uploadedAssetIds.push(coverId);
      const gallery = [];
      const galleryIds = [];
      for (const file of serviceGalleryFiles) {
        const imageId = doc(collection(db, "services")).id;
        const url = await uploadCloudinaryImage(user, file, "service", imageId);
        uploadedAssetIds.push(imageId);
        gallery.push(url);
        galleryIds.push(imageId);
      }

      await setDoc(serviceRef, {
        nom: serviceForm.nom.trim(),
        accroche: serviceForm.accroche.trim(),
        description: serviceForm.description.trim(),
        tarifs: serviceForm.tarifs.trim(),
        userId: user.uid,
        nomPrestataire: memberFullName(profile),
        telephone: profile.telephone,
        couvertureUrl: coverUrl,
        couvertureId: coverId,
        galerie: gallery,
        galerieIds: galleryIds,
        statut: "en_attente",
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      serviceSaved = true;
      setServiceForm({ nom: "", accroche: "", description: "", tarifs: "" });
      setServiceCoverFile(null);
      setServiceGalleryFiles([]);
      if (serviceCoverInput.current) serviceCoverInput.current.value = "";
      if (serviceGalleryInput.current) serviceGalleryInput.current.value = "";

      try {
        await notifyCommission("new-service", serviceRef.id);
        showActionMessage("Votre service a été envoyé. Il sera affiché après validation par l’équipe AEBB.");
      } catch (notificationError) {
        showActionMessage(
          `Votre service est enregistré, mais l’alerte par courriel n’a pas pu être envoyée : ${errorText(notificationError)}`,
          true,
        );
      }
    } catch (error) {
      let message = errorText(error);
      if (!serviceSaved) {
        for (const assetId of uploadedAssetIds) {
          try {
            await deleteCloudinaryImage(user, "service", assetId);
          } catch (cleanupError) {
            message = `${message} Le nettoyage d’une image temporaire a aussi échoué : ${errorText(cleanupError)}`;
          }
        }
      }
      showActionMessage(message, true);
    } finally {
      setBusy(false);
    }
  }

  async function updateServiceStatus(service, status) {
    if (!isPrivileged || service.statut !== "en_attente" || status !== "actif") return;
    setBusy(true);
    try {
      await updateDoc(doc(db, "services", service.id), { statut: "actif" });
      showActionMessage("Service validé et publié.");
    } catch (error) {
      showActionMessage(errorText(error), true);
    } finally {
      setBusy(false);
    }
  }

  async function deleteService(service, allowModeration = false) {
    const ownsService = service.userId === user.uid;
    if (!ownsService && !(isPrivileged && allowModeration)) return;
    const prompt = allowModeration
      ? "Refuser et supprimer définitivement ce service ?"
      : "Supprimer définitivement votre service ?";
    if (!window.confirm(prompt)) return;
    setBusy(true);
    const imageIds = [
      service.couvertureId,
      ...(Array.isArray(service.galerieIds) ? service.galerieIds : []),
    ].filter((assetId) => typeof assetId === "string" && assetId);
    try {
      for (const assetId of imageIds) {
        await deleteCloudinaryImage(
          user,
          "service",
          assetId,
          ownsService ? {} : { ownerId: service.userId, serviceId: service.id },
        );
      }
      await deleteDoc(doc(db, "services", service.id));
      showActionMessage("Service supprimé.");
    } catch (error) {
      showActionMessage(errorText(error), true);
    } finally {
      setBusy(false);
    }
  }

  function selectCommissionPhoto(event) {
    const file = event.currentTarget.files?.[0];
    setCommissionPhotoError("");
    if (!file) {
      setCommissionPhotoFile(null);
      return;
    }
    const validationError = imageFileError(file);
    if (validationError) {
      setCommissionPhotoFile(null);
      event.currentTarget.value = "";
      setCommissionPhotoError(validationError);
      return;
    }
    setCommissionPhotoFile(file);
  }

  function removeAnnouncementImage() {
    setAnnouncementImageFile(null);
    setAnnouncementImageError("");
    if (announcementImageInput.current) announcementImageInput.current.value = "";
  }

  function beginAnnouncementEdit(item) {
    setEditingAnnouncement(item);
    setAnnouncementForm({
      titre: item.titre || "",
      type: item.type || "don",
      description: item.description || "",
      estAnonyme: Boolean(item.estAnonyme),
    });
    setAnnouncementImageFile(null);
    setRemoveExistingAnnouncementImage(false);
    setAnnouncementImageError("");
    showActionMessage("");
    setActiveTab("entraide");
  }

  function cancelAnnouncementEdit() {
    setEditingAnnouncement(null);
    setAnnouncementForm({
      titre: "",
      type: "don",
      description: "",
      estAnonyme: false,
    });
    setRemoveExistingAnnouncementImage(false);
    removeAnnouncementImage();
  }

  function removeCommissionPhoto() {
    setCommissionPhotoFile(null);
    setCommissionPhotoError("");
    if (commissionPhotoInput.current) commissionPhotoInput.current.value = "";
  }

  async function createAnnouncement(event) {
    event.preventDefault();
    showActionMessage("");
    const authorFirstName = typeof profile.prenom === "string" ? profile.prenom.trim() : "";
    const authorLastName = typeof profile.nom === "string" ? profile.nom.trim() : "";
    const publicName = [authorFirstName, authorLastName].filter(Boolean).join(" ");
    if (!authorFirstName || !authorLastName) {
      showActionMessage(
        "Ajoutez votre prénom et votre nom dans Mon espace avant de publier, y compris en mode anonyme. Ces informations resteront visibles uniquement par la commission.",
        true,
      );
      return;
    }
    if (announcementImageError) {
      showActionMessage(announcementImageError, true);
      return;
    }
    setBusy(true);
    let uploadedImageId = null;
    let imageCleanupError = "";
    try {
      const announcementRef = editingAnnouncement
        ? doc(db, "annonces", editingAnnouncement.id)
        : doc(collection(db, "annonces"));
      let imageUrl = editingAnnouncement?.imageUrl || "";
      let imageId = editingAnnouncement?.imageId || editingAnnouncement?.id || "";
      if (announcementImageFile) {
        imageId = doc(collection(db, "annonces")).id;
        imageUrl = await uploadCloudinaryImage(
          user,
          announcementImageFile,
          "announcement",
          imageId,
        );
        uploadedImageId = imageId;
      }
      const batch = writeBatch(db);
      const announcementData = {
        titre: announcementForm.titre.trim(),
        description: announcementForm.description.trim(),
        type: announcementForm.type,
        estAnonyme: announcementForm.estAnonyme,
        statut: "en_attente",
        auteurAffiche: announcementForm.estAnonyme
          ? "Membre anonyme AEBB"
          : publicName,
        contactPublic: announcementForm.estAnonyme ? null : profile.telephone,
        updatedAt: serverTimestamp(),
      };
      if (announcementImageFile) {
        announcementData.imageUrl = imageUrl;
        announcementData.imageId = imageId;
      } else if (removeExistingAnnouncementImage) {
        announcementData.imageUrl = deleteField();
        announcementData.imageId = deleteField();
      }

      if (editingAnnouncement) {
        batch.update(announcementRef, announcementData);
        batch.update(doc(db, "annonces", announcementRef.id, "prive", "contact"), {
          auteurPrenom: authorFirstName,
          auteurNom: authorLastName,
          telephoneReel: profile.telephone,
        });
      } else {
        batch.set(announcementRef, {
          ...announcementData,
          createdAt: serverTimestamp(),
          ...(imageUrl ? { imageUrl, imageId } : {}),
        });
        batch.set(doc(db, "annonces", announcementRef.id, "prive", "contact"), {
          auteurId: user.uid,
          auteurPrenom: authorFirstName,
          auteurNom: authorLastName,
          telephoneReel: profile.telephone,
        });
        batch.set(doc(db, "users", user.uid, "mes_annonces", announcementRef.id), {
          createdAt: serverTimestamp(),
        });
      }
      await batch.commit();
      uploadedImageId = null;
      if (editingAnnouncement && (announcementImageFile || removeExistingAnnouncementImage)
        && editingAnnouncement.imageUrl
        && isCloudinaryImageUrl(editingAnnouncement.imageUrl)) {
        try {
          await deleteCloudinaryImage(
            user,
            "announcement",
            editingAnnouncement.imageId || editingAnnouncement.id,
          );
        } catch (cleanupError) {
          imageCleanupError = errorText(cleanupError);
        }
      }
      setAnnouncementForm({
        titre: "",
        type: "don",
        description: "",
        estAnonyme: false,
      });
      setEditingAnnouncement(null);
      setRemoveExistingAnnouncementImage(false);
      removeAnnouncementImage();
      if (!editingAnnouncement) {
        try {
          await notifyCommission("new-announcement", announcementRef.id);
          showActionMessage("Annonce envoyée. Elle sera visible après validation.");
        } catch (notificationError) {
          showActionMessage(
            `Votre annonce est enregistrée et en attente de validation, mais le courriel n’a pas été envoyé : ${errorText(notificationError)}`,
            true,
          );
        }
      } else {
        let notificationError = "";
        try {
          await notifyCommission("new-announcement", announcementRef.id);
        } catch (error) {
          notificationError = ` L’alerte à la commission n’a pas été envoyée : ${errorText(error)}`;
        }
        const warning = [imageCleanupError, notificationError].filter(Boolean).join(".");
        showActionMessage(warning
          ? `Annonce modifiée et renvoyée en validation. ${warning}`
          : "Annonce modifiée et renvoyée en validation.", Boolean(warning));
      }
    } catch (error) {
      let message = errorText(error);
      if (uploadedImageId) {
        try {
          await deleteCloudinaryImage(user, "announcement", uploadedImageId);
        } catch (cleanupError) {
          message = `${message} Le nettoyage de l’image temporaire a aussi échoué : ${errorText(cleanupError)}`;
        }
      }
      showActionMessage(message, true);
    } finally {
      setBusy(false);
    }
  }

  async function updateAnnouncementStatus(item, status) {
    showActionMessage("");
    if (status !== "actif") {
      showActionMessage("Une annonce doit être clôturée avec son suivi.", true);
      return;
    }
    try {
      await updateDoc(doc(db, "annonces", item.id), { statut: status });
      showActionMessage(
        item.statut === "en_attente"
          ? "Annonce validée et publiée."
          : "Annonce réactivée.",
      );
    } catch (error) {
      showActionMessage(errorText(error), true);
    }
  }

  async function saveAnnouncementResolution(event) {
    event.preventDefault();
    showActionMessage("");
    if (!resolutionItem) return;
    const person = resolutionPerson.trim();
    if (!person || person.length > 100) {
      showActionMessage("Indiquez qui a reçu le don ou apporté l’aide.", true);
      return;
    }
    const contact = privateContacts[resolutionItem.id];
    const isBackfill = resolutionItem.statut === "resolu";
    if (isBackfill) {
      if (!isPrivileged) {
        showActionMessage("Seule la commission peut compléter le suivi d’une annonce déjà clôturée.", true);
        return;
      }
      if (contact?.suiviPersonne) {
        showActionMessage("Le suivi de cette annonce est déjà enregistré.", true);
        return;
      }
    }

    setBusy(true);
    try {
      const batch = writeBatch(db);
      if (!isBackfill) {
        batch.update(doc(db, "annonces", resolutionItem.id), { statut: "resolu" });
      }
      batch.set(doc(db, "annonces", resolutionItem.id, "prive", "suivi"), {
        suiviResultat: resolutionItem.type === "don" ? "don_effectue" : "aide_recue",
        suiviPersonne: person,
        suiviPar: user.uid,
        suiviAt: serverTimestamp(),
      });
      await batch.commit();
      setResolutionItem(null);
      setResolutionPerson("");
      showActionMessage(isBackfill
        ? "Le suivi manquant a été ajouté."
        : "L’annonce est clôturée. Le nom renseigné est réservé à la commission.");
    } catch (error) {
      showActionMessage(errorText(error), true);
    } finally {
      setBusy(false);
    }
  }

  async function deleteAnnouncement(item, allowModeration = false) {
    const ownAnnouncement = myAnnouncementIdSet.has(item.id);
    if (item.demo || (!ownAnnouncement && !(isPrivileged && allowModeration))) {
      showActionMessage("Vous ne pouvez supprimer que vos annonces ou une annonce à modérer.", true);
      return;
    }
    const actionLabel = item.statut === "en_attente" && isPrivileged && allowModeration
      ? "Refuser et supprimer"
      : "Supprimer";
    if (!window.confirm(`${actionLabel} définitivement « ${item.titre} » ?`)) return;
    const authorId = ownAnnouncement
      ? user.uid
      : privateContacts[item.id]?.auteurId;
    if (!authorId) {
      showActionMessage("Impossible d’identifier l’auteur de cette annonce. Rechargez la page et réessayez.", true);
      return;
    }
    showActionMessage("");
    setBusy(true);
    let moderationPhotoDeleted = false;
    try {
      if (!ownAnnouncement && isCloudinaryImageUrl(item.imageUrl)) {
        await deleteCloudinaryImage(
          user,
          "announcement",
          item.imageId || item.id,
          { ownerId: authorId, announcementId: item.id },
        );
        moderationPhotoDeleted = true;
      }
      const batch = writeBatch(db);
      batch.delete(doc(db, "annonces", item.id));
      batch.delete(doc(db, "annonces", item.id, "prive", "contact"));
      batch.delete(doc(db, "annonces", item.id, "prive", "suivi"));
      batch.delete(doc(db, "users", authorId, "mes_annonces", item.id));
      await batch.commit();
      setPrivateContacts((current) => {
        const next = { ...current };
        delete next[item.id];
        return next;
      });
      setSelectedAnnouncement(null);
      if (isCloudinaryImageUrl(item.imageUrl) && !moderationPhotoDeleted) {
        try {
          await deleteCloudinaryImage(
            user,
            "announcement",
            item.imageId || item.id,
          );
        } catch (error) {
          showActionMessage(
            `L’annonce a été supprimée, mais sa photo n’a pas pu l’être : ${errorText(error)}`,
            true,
          );
          return;
        }
      }
      showActionMessage("Votre annonce a été supprimée.");
    } catch (error) {
      showActionMessage(
        moderationPhotoDeleted
          ? `La photo a été supprimée, mais l’annonce n’a pas pu être retirée : ${errorText(error)}`
          : errorText(error),
        true,
      );
    } finally {
      setBusy(false);
    }
  }

  async function startChat() {
    showActionMessage("");
    setBusy(true);
    try {
      const chatRef = doc(collection(db, "chats"));
      await setDoc(chatRef, {
        etudiantId: user.uid,
        etudiantPseudo: profile.pseudoAnonyme,
        createdAt: serverTimestamp(),
        destinataireType: "commission",
        referentId: null,
        referentNom: "Commission sociale",
        identiteRevelee: false,
        telephoneRevele: null,
        dernierMessage: "",
        dernierMessageAt: null,
        dernierMessageId: null,
        dernierExpediteur: null,
        etudiantMessagesNonLus: 0,
        commissionMessagesNonLus: 0,
        etudiantDerniereLectureAt: serverTimestamp(),
        commissionDerniereLectureAt: null,
        updatedAt: serverTimestamp(),
      });
      setSelectedChatId(chatRef.id);
      setMobileChatOpen(true);
      setActiveTab("messagerie");
      showActionMessage("Conversation créée. Envoyez votre message pour prévenir la commission par courriel.");
    } catch (error) {
      const message = error.code === "permission-denied"
        ? "Firebase a refusé la création. Vérifiez que le compte étudiant possède un profil Firestore et que les règles Firestore sont publiées sur le projet aebb-78847."
        : errorText(error);
      showActionMessage(message, true);
    } finally {
      setBusy(false);
    }
  }

  async function sendMessage(event) {
    event.preventDefault();
    if (!selectedChat || !messageDraft.trim()) return;
    const studentSide = isStudentSideChat(selectedChat, user.uid, isPrivileged);
    if (messageSending) return;
    if (messagesLoadError) return;
    if (messagesLoading || messagesLoadedChatId !== selectedChat.id) {
      setMessagesError("Attendez le chargement de la conversation avant d’envoyer votre message.");
      return;
    }
    const text = messageDraft.trim();
    if (text.length > 4000) {
      setMessagesError("Votre message ne peut pas dépasser 4 000 caractères.");
      return;
    }
    const shouldNotifyCommission = studentSide && messages.length === 0;
    setMessagesError("");
    setMessageDraft("");
    setMessageSending(true);
    try {
      const batch = writeBatch(db);
      const messageRef = doc(collection(db, "chats", selectedChat.id, "messages"));
      const messageData = {
        senderType: studentSide ? "etudiant" : "commission",
        texte: text,
        createdAt: serverTimestamp(),
      };
      if (studentSide) messageData.senderId = user.uid;
      batch.set(messageRef, messageData);
      batch.update(doc(db, "chats", selectedChat.id), {
        dernierMessage: text,
        dernierMessageAt: serverTimestamp(),
        dernierMessageId: messageRef.id,
        dernierExpediteur: messageData.senderType,
        [studentSide
          ? "commissionMessagesNonLus"
          : "etudiantMessagesNonLus"]: increment(1),
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
      if (shouldNotifyCommission) {
        try {
          await notifyCommission("new-message", selectedChat.id, messageRef.id);
        } catch (notificationError) {
          setMessagesError(
            `Votre message est envoyé, mais le courriel de notification n’a pas été envoyé : ${errorText(notificationError)}`,
          );
        }
      }
    } catch (error) {
      setMessageDraft(text);
      setMessagesError(errorText(error));
    } finally {
      setMessageSending(false);
    }
  }

  async function revealIdentity() {
    if (!selectedChat) return;
    setMessagesError("");
    try {
      await updateDoc(doc(db, "chats", selectedChat.id), {
        identiteRevelee: true,
        telephoneRevele: profile.telephone,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      setMessagesError(errorText(error));
    }
  }

  async function saveCommissionProfile(event) {
    event.preventDefault();
    showActionMessage("");
    if (commissionPhotoError) {
      showActionMessage(commissionPhotoError, true);
      return;
    }
    if (!commissionPhotoFile && !commissionForm.photoUrl) {
      showActionMessage("Ajoutez un portrait pour publier votre fiche de contact.", true);
      return;
    }
    setBusy(true);
    let uploadedPhotoId = null;
    let photoUrl = commissionForm.photoUrl;
    let photoId = commissionForm.photoId;
    try {
      if (commissionPhotoFile) {
        photoId = doc(collection(db, "commission_public")).id;
        photoUrl = await uploadCloudinaryImage(
          user,
          commissionPhotoFile,
          "commission",
          photoId,
        );
        uploadedPhotoId = photoId;
      }
      await setDoc(doc(db, "commission_public", user.uid), {
        nom: commissionForm.nom.trim(),
        fonction: commissionForm.fonction.trim(),
        telephoneWhatsApp: commissionForm.telephoneWhatsApp.trim(),
        photoUrl,
        photoId,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      let message = errorText(error);
      if (uploadedPhotoId) {
        try {
          await deleteCloudinaryImage(user, "commission", uploadedPhotoId);
        } catch (cleanupError) {
          message = `${message} Le nettoyage du nouveau portrait a aussi échoué : ${errorText(cleanupError)}`;
        }
      }
      setBusy(false);
      showActionMessage(message, true);
      return;
    }

    const previousProfile = commissionProfiles.find((item) => item.id === user.uid);
    const previousPhotoId = previousProfile?.photoId;
    setCommissionForm((current) => ({ ...current, photoUrl, photoId }));
    setCommissionPhotoFile(null);
    if (commissionPhotoInput.current) commissionPhotoInput.current.value = "";

    if (previousPhotoId
      && previousPhotoId !== photoId
      && isCloudinaryImageUrl(previousProfile?.photoUrl)) {
      try {
        await deleteCloudinaryImage(user, "commission", previousPhotoId);
      } catch (error) {
        setBusy(false);
        showActionMessage(
          `La fiche est publiée, mais l’ancien portrait n’a pas pu être supprimé : ${errorText(error)}`,
          true,
        );
        return;
      }
    }
    setBusy(false);
    showActionMessage("Votre fiche de contact est publiée.");
  }

  async function deleteOwnCommissionProfile() {
    const ownProfile = commissionProfiles.find((item) => item.id === user.uid);
    if (!ownProfile || !window.confirm("Retirer votre fiche publique de la commission ?")) return;
    showActionMessage("");
    setBusy(true);
    try {
      await deleteDoc(doc(db, "commission_public", user.uid));
      setCommissionForm({
        nom: "",
        fonction: "",
        telephoneWhatsApp: "",
        photoUrl: "",
        photoId: "",
      });
      setCommissionPhotoFile(null);
      if (commissionPhotoInput.current) commissionPhotoInput.current.value = "";
      if (ownProfile.photoId && isCloudinaryImageUrl(ownProfile.photoUrl)) {
        await deleteCloudinaryImage(user, "commission", ownProfile.photoId);
      }
      showActionMessage("Votre fiche publique a été retirée.");
    } catch (error) {
      showActionMessage(
        `La fiche n’a pas pu être complètement retirée : ${errorText(error)}`,
        true,
      );
    } finally {
      setBusy(false);
    }
  }

  async function seedDemoData() {
    showActionMessage("");
    setBusy(true);
    try {
      const batch = writeBatch(db);
      demoAnnouncementSeed.forEach(({ id, ...announcement }) => {
        const announcementData = { ...announcement };
        delete announcementData.imageUrl;
        batch.set(doc(db, "demo_annonces", id), {
          ...announcementData,
          demo: true,
          createdAt: serverTimestamp(),
        });
      });
      demoCommissionSeed.forEach(({ id, ...member }) => {
        batch.set(doc(db, "demo_commission_public", id), {
          ...member,
          demo: true,
        });
      });
      batch.set(doc(db, "demo_settings", "seed"), {
        enabled: true,
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
      showActionMessage("Les exemples de démonstration sont en ligne.");
    } catch (error) {
      showActionMessage(errorText(error), true);
    } finally {
      setBusy(false);
    }
  }

  async function clearDemoData() {
    showActionMessage("");
    setBusy(true);
    try {
      const [announcementSnapshot, commissionSnapshot] = await Promise.all([
        getDocs(collection(db, "demo_annonces")),
        getDocs(collection(db, "demo_commission_public")),
      ]);
      const demoDocs = [
        ...announcementSnapshot.docs.filter((item) => item.data().demo === true),
        ...commissionSnapshot.docs.filter((item) => item.data().demo === true),
      ];
      const batch = writeBatch(db);
      demoDocs.forEach((item) => batch.delete(item.ref));
      batch.set(doc(db, "demo_settings", "seed"), {
        enabled: false,
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
      showActionMessage("Les exemples ont été supprimés et masqués sur le portail.");
    } catch (error) {
      showActionMessage(errorText(error), true);
    } finally {
      setBusy(false);
    }
  }

  async function submitDirectoryEntry(event) {
    event.preventDefault();
    showActionMessage("");
    setBusy(true);
    try {
      const entryRef = doc(collection(db, "annuaire_solidaire"));
      const entry = {
        ...directoryForm,
        nom: directoryForm.nom.trim(),
        telephone: profile.telephone,
        quartier: directoryForm.quartier.trim(),
        details: directoryForm.details.trim(),
        userId: user.uid,
      };
      const batch = writeBatch(db);
      batch.set(entryRef, entry);
      batch.set(doc(db, "users", user.uid, "mes_inscriptions", entryRef.id), {
        type: entry.type,
        quartier: entry.quartier,
        details: entry.details,
        disponible: entry.disponible,
        createdAt: serverTimestamp(),
      });
      await batch.commit();
      setDirectoryForm({
        type: "hebergement",
        nom: "",
        telephone: "",
        quartier: "",
        details: "",
        disponible: true,
      });
      showActionMessage("Votre proposition a été transmise à la commission.");
    } catch (error) {
      showActionMessage(errorText(error), true);
    } finally {
      setBusy(false);
    }
  }

  async function createDirectoryCategory(event) {
    event.preventDefault();
    setDirectoryCategoryActionError("");
    setDirectoryCategoryActionNotice("");
    const label = directoryCategoryName.trim();
    if (!label || label.length > 80) {
      setDirectoryCategoryActionError("Le nom de la catégorie doit contenir entre 1 et 80 caractères.");
      return;
    }
    if (allDirectoryCategories.some(
      (category) => category.label.toLocaleLowerCase("fr") === label.toLocaleLowerCase("fr"),
    )) {
      setDirectoryCategoryActionError("Cette catégorie existe déjà.");
      return;
    }

    setBusy(true);
    try {
      const categoryRef = doc(collection(db, "categories_aide"));
      await setDoc(categoryRef, {
        label,
        createdAt: serverTimestamp(),
      });
      setDirectoryCategoryName("");
      setDirectoryCategoryActionNotice("La catégorie est disponible dans les propositions d’aide.");
    } catch (error) {
      setDirectoryCategoryActionError(errorText(error));
    } finally {
      setBusy(false);
    }
  }

  async function toggleDirectoryEntry(entry) {
    setDirectoryError("");
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, "annuaire_solidaire", entry.id), {
        disponible: !entry.disponible,
      });
      if (entry.userId === user.uid) {
        batch.update(doc(db, "users", user.uid, "mes_inscriptions", entry.id), {
          disponible: !entry.disponible,
        });
      }
      await batch.commit();
    } catch (error) {
      setDirectoryError(errorText(error));
    }
  }

  async function deleteDirectoryEntry(entry) {
    if (!window.confirm("Supprimer cette fiche de l’annuaire ?")) return;
    setDirectoryError("");
    try {
      const batch = writeBatch(db);
      batch.delete(doc(db, "annuaire_solidaire", entry.id));
      batch.delete(doc(db, "users", user.uid, "mes_inscriptions", entry.id));
      await batch.commit();
    } catch (error) {
      setDirectoryError(errorText(error));
    }
  }

  function renderAnnouncementCard(item, own = false) {
    const isOwn = own || (!item.demo && myAnnouncementIdSet.has(item.id));
    const whatsapp = item.estAnonyme
      ? null
      : phoneToWhatsApp(item.contactPublic);
    const reservedContact = privateContacts[item.id]?.telephoneReel;
    const followup = privateContacts[item.id];
    const reservedName = [
      privateContacts[item.id]?.auteurPrenom,
      privateContacts[item.id]?.auteurNom,
    ].filter(Boolean).join(" ");
    return (
      <article className="announcement-card" key={`${item.demo ? "demo" : "annonce"}-${item.id}`}>
        <div className="announcement-topline">
          <span className={`category-pill ${item.type}`}>
            {item.type === "don" ? "Don" : "Demande"}
          </span>
          {item.demo && <span className="demo-pill">Exemple</span>}
          <span className={`status-pill ${item.statut}`}>
            {item.statut === "en_attente"
              ? "En attente de validation"
              : item.statut === "resolu"
                ? "Résolu"
                : "Disponible"}
          </span>
        </div>
        {item.imageUrl && (
          <div className="announcement-image">
            <img alt={`Photo : ${item.titre}`} loading="lazy" src={item.imageUrl} />
          </div>
        )}
        <h3>{item.titre}</h3>
        <p className="announcement-description">{item.description}</p>
        <div className="announcement-meta">
          <span>{isOwn ? "Votre annonce" : item.estAnonyme ? "Membre anonyme AEBB" : item.auteurAffiche || "Membre AEBB"}</span>
          <span>{item.demo ? "Annonce fictive" : formatDate(item.createdAt)}</span>
        </div>
        {isPrivileged && followup?.suiviPersonne && (
          <div className="announcement-followup">
            <strong>Dernier suivi enregistré</strong>
            <span>
              {item.type === "don" ? "Don remis à" : "Aide reçue de"}{" "}
              {followup.suiviPersonne}
            </span>
            {followup.suiviAt && <small>Clôturé le {formatDate(followup.suiviAt)}</small>}
          </div>
        )}
        <button
          className="text-button announcement-details-button"
          onClick={() => setSelectedAnnouncement(item)}
          type="button"
        >
          {isOwn ? "Lire la suite" : "Lire la suite · détails et contact"}
        </button>
        {isPrivileged && item.estAnonyme && reservedContact && (
          <div className="reserved-contact">
            <span>Contact réservé à la commission</span>
            {reservedName && <strong>{reservedName}</strong>}
            <a href={`tel:${reservedContact}`}>{reservedContact}</a>
            {phoneToWhatsApp(reservedContact) && (
              <a
                href={phoneToWhatsApp(reservedContact)}
                rel="noreferrer"
                target="_blank"
              >
                WhatsApp
              </a>
            )}
          </div>
        )}
        {!item.estAnonyme && whatsapp && item.statut !== "resolu" && (
          <a className="contact-link" href={whatsapp} rel="noreferrer" target="_blank">
            Contacter sur WhatsApp <span aria-hidden="true">↗</span>
          </a>
        )}
        {!item.demo && isPrivileged && (
          <div className="card-actions">
            {item.statut === "en_attente" ? (
              <>
                <button
                  className="button button-small button-primary"
                  onClick={() => updateAnnouncementStatus(item, "actif")}
                  type="button"
                >
                  Valider et publier
                </button>
                <button
                  className="button button-small button-secondary danger-button"
                  disabled={busy}
                  onClick={() => deleteAnnouncement(item, true)}
                  type="button"
                >
                  Refuser et supprimer
                </button>
              </>
            ) : item.statut === "resolu" ? (
              <>
                {isPrivileged && !followup?.suiviPersonne && !privateContactsLoading && !privateContactsError && (
                  <button
                    className="button button-small button-primary"
                    onClick={() => {
                      setResolutionItem(item);
                      setResolutionPerson("");
                      showActionMessage("");
                    }}
                    type="button"
                  >
                    Ajouter le suivi manquant
                  </button>
                )}
                <button
                  className="button button-small button-secondary"
                  onClick={() => updateAnnouncementStatus(item, "actif")}
                  type="button"
                >
                  Réactiver
                </button>
              </>
            ) : (
              <button
                className="button button-small button-secondary"
                onClick={() => {
                  setResolutionItem(item);
                  setResolutionPerson("");
                  showActionMessage("");
                }}
                type="button"
              >
                Clôturer avec suivi
              </button>
            )}
          </div>
        )}
        {isOwn && (
          <div className="card-actions">
            <button
              className="button button-small button-secondary"
              disabled={busy}
              onClick={() => beginAnnouncementEdit(item)}
              type="button"
            >
              Modifier
            </button>
            <button
              className="text-button danger-button"
              disabled={busy}
              onClick={() => deleteAnnouncement(item)}
              type="button"
            >
              Supprimer l’annonce
            </button>
          </div>
        )}
        {!item.demo && isPrivileged && !isOwn && item.statut !== "en_attente" && (
          <div className="card-actions">
            <button
              className="text-button danger-button"
              disabled={busy}
              onClick={() => deleteAnnouncement(item, true)}
              type="button"
            >
              Supprimer l’annonce
            </button>
          </div>
        )}
      </article>
    );
  }

  function renderAnnouncements() {
    return (
      <div className="page-content">
        <PanelHeading
          eyebrow="Mur d’entraide"
          title="Dons & demandes"
          description="Un objet, un coup de main ou un besoin ? La communauté est là."
          action={<span className="count-pill">{activeAnnouncements.length} annonce(s)</span>}
        />
        {privateContactsError && <FormError>{privateContactsError}</FormError>}
        {isPrivileged && (
          <section className="card space-section moderation-queue">
            <div className="space-section-heading">
              <div>
                <h3>Annonces en attente de validation</h3>
                <span className="muted">{pendingAnnouncements.length} à examiner</span>
              </div>
            </div>
            {pendingAnnouncements.length ? (
              <div className="announcement-grid">
                {pendingAnnouncements.map((item) => renderAnnouncementCard(item))}
              </div>
            ) : (
              <p className="muted">Aucune annonce à valider pour le moment.</p>
            )}
          </section>
        )}
        {isPrivileged && (
          <section className="card space-section">
            <div className="space-section-heading">
              <div>
                <h3>Suivi des dons</h3>
                <span className="muted">
                  {announcements.filter((item) => item.type === "don").length} don(s) ·{" "}
                  {announcements.filter((item) =>
                    item.type === "don" && item.statut === "en_attente",
                  ).length} à valider
                </span>
              </div>
            </div>
            {announcements.some((item) => item.type === "don") ? (
              <div className="member-list">
                {announcements
                  .filter((item) => item.type === "don")
                  .map((item) => {
                    const contact = privateContacts[item.id] || {};
                    const authorName = [
                      contact.auteurPrenom,
                      contact.auteurNom,
                    ].filter(Boolean).join(" ") || item.auteurAffiche;
                    return (
                      <div className="member-row" key={`don-${item.id}`}>
                        <div className="member-identity">
                          <span className="member-identity-copy">
                            <strong className="member-name">{item.titre}</strong>
                            <span className="member-contact">
                              Donateur : {authorName || "Identité indisponible"}
                            </span>
                            <small className="member-pseudo">
                              {contact.suiviPersonne
                                ? `Bénéficiaire : ${contact.suiviPersonne}`
                                : item.statut === "resolu"
                                  ? "Don clôturé · suivi à compléter"
                                  : "Bénéficiaire à confirmer"}
                            </small>
                          </span>
                        </div>
                        <span className={`status-pill ${item.statut}`}>
                          {item.statut === "en_attente"
                            ? "À valider"
                            : item.statut === "resolu"
                              ? "Résolu"
                              : "Disponible"}
                        </span>
                      </div>
                    );
                  })}
              </div>
            ) : (
              <p className="muted">Les dons publiés apparaîtront ici pour leur suivi.</p>
            )}
          </section>
        )}
        <section className="card form-card">
          <h3>{editingAnnouncement ? "Modifier mon annonce" : "Partager avec la communauté"}</h3>
          {editingAnnouncement && (
            <p className="muted">
              Toute modification renvoie l’annonce en attente de validation par la commission.
            </p>
          )}
          <form className="portal-form" onSubmit={createAnnouncement}>
            <label>
              Titre
              <input
                maxLength={100}
                onChange={(event) => setAnnouncementForm({ ...announcementForm, titre: event.target.value })}
                placeholder="Ex. Vaisselle à donner"
                required
                value={announcementForm.titre}
              />
            </label>
            <label>
              Type d’annonce
              <select
                onChange={(event) => setAnnouncementForm({ ...announcementForm, type: event.target.value })}
                value={announcementForm.type}
              >
                <option value="don">Je propose un don</option>
                <option value="demande">Je cherche de l’aide / un objet</option>
              </select>
            </label>
            <p className="muted">
              Les dons et demandes sont publiés après validation. En mode anonyme, seul le nom et les coordonnées réservés à la commission permettent d’organiser le contact.
            </p>
            <label>
              Description
              <textarea
                maxLength={2000}
                onChange={(event) => setAnnouncementForm({ ...announcementForm, description: event.target.value })}
                placeholder="Donnez quelques détails utiles…"
                required
                rows={4}
                value={announcementForm.description}
              />
            </label>
            <label className="image-upload-label">
              Photo du bien (facultative)
              <input
                accept="image/jpeg,image/png,image/webp"
                onChange={selectAnnouncementImage}
                ref={announcementImageInput}
                type="file"
              />
              <small>JPG, PNG ou WebP · 5 Mo maximum. La photo sera publique, même pour une annonce anonyme.</small>
            </label>
            {announcementImageError && <FormError>{announcementImageError}</FormError>}
            {announcementImagePreview && (
              <div className="announcement-image-preview">
                <img alt="Aperçu de la photo choisie" src={announcementImagePreview} />
                <button className="text-button" onClick={removeAnnouncementImage} type="button">Retirer la photo</button>
              </div>
            )}
            {editingAnnouncement?.imageUrl && !announcementImagePreview && (
              <div className="announcement-image-preview">
                {!removeExistingAnnouncementImage && (
                  <img alt="Photo actuelle de l’annonce" src={editingAnnouncement.imageUrl} />
                )}
                <button
                  className="text-button"
                  onClick={() => setRemoveExistingAnnouncementImage((current) => !current)}
                  type="button"
                >
                  {removeExistingAnnouncementImage ? "Conserver la photo actuelle" : "Retirer la photo actuelle"}
                </button>
              </div>
            )}
            <label className="checkbox-row">
              <input
                checked={announcementForm.estAnonyme}
                onChange={(event) => setAnnouncementForm({ ...announcementForm, estAnonyme: event.target.checked })}
                type="checkbox"
              />
              <span>
                <strong>Publier en mode anonyme</strong>
                <small>Votre nom et votre numéro seront visibles uniquement par la commission.</small>
              </span>
            </label>
            <FormError>{actionError}</FormError>
            {actionNotice && <p className="success-message" role="status">{actionNotice}</p>}
            <div className="card-actions">
              {editingAnnouncement && (
                <button
                  className="button button-secondary"
                  disabled={busy}
                  onClick={cancelAnnouncementEdit}
                  type="button"
                >
                  Annuler la modification
                </button>
              )}
              <button className="button button-primary" disabled={busy} type="submit">
                {busy
                  ? "Enregistrement…"
                  : editingAnnouncement
                    ? "Enregistrer et renvoyer en validation"
                    : "Envoyer pour validation"}
              </button>
            </div>
          </form>
        </section>

        <div className="filter-row">
          <span className="filter-label">Afficher</span>
          {[
            ["all", "Tout"],
            ["don", "Dons"],
            ["demande", "Demandes"],
          ].map(([value, label]) => (
            <button
              className={`filter-button ${announcementType === value ? "selected" : ""}`}
              key={value}
              onClick={() => setAnnouncementType(value)}
              type="button"
            >
              {label}
            </button>
          ))}
        </div>
        {announcementsError && <FormError>{announcementsError}</FormError>}
        {announcementsLoading ? (
          <p className="muted">Chargement des annonces…</p>
        ) : filteredAnnouncements.length ? (
          <div className="announcement-grid">
            {filteredAnnouncements.map((item) => renderAnnouncementCard(item))}
          </div>
        ) : (
          <EmptyState title="Pas encore d’annonce" text="Soyez la première personne à proposer ou demander un coup de main." />
        )}
      </div>
    );
  }

  function renderServiceCard(service) {
    const ownsService = service.userId === user.uid;
    return (
      <article className="service-card" key={service.id}>
        <button className="service-card-open" onClick={() => setSelectedService(service)} type="button">
          <div className="service-card-cover">
            {service.couvertureUrl && <img alt={`Couverture : ${service.nom}`} loading="lazy" src={service.couvertureUrl} />}
          </div>
          <div className="service-card-content">
            <div className="announcement-topline">
              <span className="category-pill">Service étudiant</span>
              {service.statut !== "actif" && (
                <span className={`status-pill ${service.statut}`}>
                  {service.statut === "en_attente" ? "À valider" : service.statut}
                </span>
              )}
            </div>
            <h3>{service.nom}</h3>
            <p className="service-tagline">{service.accroche}</p>
            <div className="announcement-meta"><span>{service.nomPrestataire}</span></div>
            <span className="text-button announcement-details-button">Voir les détails et la galerie →</span>
          </div>
        </button>
        {isPrivileged && service.statut === "en_attente" && (
          <div className="card-actions service-card-actions">
            <button className="button button-small button-primary" disabled={busy} onClick={() => updateServiceStatus(service, "actif")} type="button">
              Valider et publier
            </button>
            <button className="button button-small button-secondary danger-button" disabled={busy} onClick={() => deleteService(service, true)} type="button">
              Refuser et supprimer
            </button>
          </div>
        )}
        {ownsService && (
          <div className="card-actions service-card-actions">
            <button className="text-button danger-button" disabled={busy} onClick={() => deleteService(service)} type="button">
              Supprimer mon service
            </button>
          </div>
        )}
        {isPrivileged && !ownsService && service.statut === "actif" && (
          <div className="card-actions service-card-actions">
            <button className="text-button danger-button" disabled={busy} onClick={() => deleteService(service, true)} type="button">
              Supprimer ce service
            </button>
          </div>
        )}
      </article>
    );
  }

  function renderServices() {
    return (
      <div className="page-content">
        <PanelHeading
          eyebrow="Talents étudiants · Besançon"
          title="Services étudiants"
          description="Présentez vos savoir-faire et découvrez les services proposés par la communauté."
          action={<span className="count-pill">{activeServices.length} service(s) publié(s)</span>}
        />
        {isPrivileged && (
          <section className="card space-section moderation-queue">
            <div className="space-section-heading">
              <div><h3>Services en attente de validation</h3><span className="muted">{pendingServices.length} à examiner</span></div>
            </div>
            {pendingServices.length ? (
              <div className="service-grid">{pendingServices.map(renderServiceCard)}</div>
            ) : (
              <p className="muted">Aucun service à valider pour le moment.</p>
            )}
          </section>
        )}
        <section className="card form-card">
          <h3>Proposer mon service</h3>
          <p className="muted">Votre proposition et vos coordonnées seront examinées par l’équipe AEBB. Le service ne sera visible qu’après validation.</p>
          <form className="portal-form service-form" onSubmit={createService}>
            <label>
              Nom du service
              <input maxLength={100} onChange={(event) => setServiceForm({ ...serviceForm, nom: event.target.value })} placeholder="Ex. Coiffure à domicile" required value={serviceForm.nom} />
            </label>
            <label>
              Phrase de présentation
              <input maxLength={180} onChange={(event) => setServiceForm({ ...serviceForm, accroche: event.target.value })} placeholder="Ex. Tresses et coiffures protectrices, sur rendez-vous" required value={serviceForm.accroche} />
              <small>Cette phrase apparaîtra sur la carte du service.</small>
            </label>
            <label>
              Description détaillée
              <textarea maxLength={2000} onChange={(event) => setServiceForm({ ...serviceForm, description: event.target.value })} placeholder="Présentez votre expérience, les prestations proposées et les modalités…" required rows={5} value={serviceForm.description} />
            </label>
            <label>
              Tarifs et informations pratiques (facultatif)
              <textarea maxLength={1000} onChange={(event) => setServiceForm({ ...serviceForm, tarifs: event.target.value })} placeholder="Ex. À partir de 15 €, matériel à préciser au moment du rendez-vous." rows={3} value={serviceForm.tarifs} />
            </label>
            <label className="image-upload-label">
              Photo de couverture
              <input accept="image/jpeg,image/png,image/webp" onChange={selectServiceCover} ref={serviceCoverInput} required type="file" />
              <small>JPG, PNG ou WebP · 5 Mo maximum. Cette photo sera affichée publiquement après validation.</small>
            </label>
            {serviceCoverPreview && (
              <div className="announcement-image-preview"><img alt="Aperçu de la couverture" src={serviceCoverPreview} /></div>
            )}
            <label className="image-upload-label">
              Galerie de réalisations (facultatif)
              <input accept="image/jpeg,image/png,image/webp" multiple onChange={selectServiceGallery} ref={serviceGalleryInput} type="file" />
              <small>Jusqu’à 6 photos supplémentaires · 5 Mo par image.</small>
            </label>
            {serviceGalleryPreviews.length > 0 && (
              <div className="service-gallery service-gallery-preview">
                {serviceGalleryPreviews.map((url, index) => <img alt={`Aperçu de la réalisation ${index + 1}`} key={url} src={url} />)}
              </div>
            )}
            {serviceImageError && <FormError>{serviceImageError}</FormError>}
            <p className="muted">Publié sous le nom de {memberFullName(profile) || "votre profil"}. Votre numéro ({profile.telephone}) sera visible sur la fiche après validation.</p>
            <FormError>{actionError}</FormError>
            {actionNotice && <p className="success-message" role="status">{actionNotice}</p>}
            <button className="button button-primary" disabled={busy} type="submit">{busy ? "Envoi en cours…" : "Envoyer pour validation"}</button>
          </form>
        </section>
        <section className="space-section">
          <div className="space-section-heading"><div><h3>Services publiés</h3><span className="muted">{activeServices.length} service(s)</span></div></div>
          {servicesError && <FormError>{servicesError}</FormError>}
          {servicesLoading ? (
            <p className="muted">Chargement des services…</p>
          ) : activeServices.length ? (
            <div className="service-grid">{activeServices.map(renderServiceCard)}</div>
          ) : (
            <EmptyState title="Aucun service publié pour le moment" text="Les propositions apparaîtront ici après validation par l’équipe AEBB." />
          )}
        </section>
        {!isPrivileged && myServices.some((service) => service.statut === "en_attente") && (
          <section className="space-section">
            <div className="space-section-heading"><div><h3>Mes propositions en attente</h3></div></div>
            <div className="service-grid">
              {myServices.filter((service) => service.statut === "en_attente").map(renderServiceCard)}
            </div>
          </section>
        )}
      </div>
    );
  }

  function renderEcoute() {
    const ownPublicProfile = commissionProfiles.find((item) => item.id === user.uid);
    return (
      <div className="page-content">
        <PanelHeading
          eyebrow="Un espace pour parler"
          title="Coin écoute"
          description="Les coordonnées des membres servent aux contacts directs. Les messages envoyés ici arrivent à la commission entière, sans destinataire nominatif."
          action={(
            <button
              className="button button-small button-primary"
              disabled={busy}
              onClick={startChat}
              type="button"
            >
              {busy ? "Création…" : "M’écrire anonymement à la commission"}
            </button>
          )}
        />
        {commissionProfilesError && <FormError>{commissionProfilesError}</FormError>}
        {!isPrivileged && (
          <div className="notice-card">
            <strong>Une boîte anonyme, partagée avec la commission.</strong>
            <p>
              Votre pseudo étudiant sera visible par les membres habilités, mais
              pas votre nom ni votre numéro, sauf si vous choisissez de le révéler.
              N’importe quel membre de la commission pourra répondre sous le nom
              « Commission sociale ». Pour joindre une personne précise, utilisez
              son contact WhatsApp sur sa fiche.
            </p>
          </div>
        )}
        {(profile.role === "commission" || isAdmin) && !ownPublicProfile && (
          <div className="notice-card">
            <strong>Votre fiche publique est facultative pour répondre aux chats.</strong>
            <p>
              Enregistrez votre nom, votre rôle, votre contact et votre portrait
              ci-dessous si vous souhaitez apparaître dans l’annuaire et être
              contacté directement sur WhatsApp.
            </p>
          </div>
        )}
        {profile.role === "commission" || isAdmin ? (
          <section className="card form-card commission-setup">
            <h3>{ownPublicProfile ? "Mettre à jour ma fiche publique" : "Créer ma fiche de contact"}</h3>
            <p className="muted">Votre nom, votre portrait et votre numéro WhatsApp seront visibles publiquement.</p>
            <form className="portal-form" onSubmit={saveCommissionProfile}>
              <label>
                Prénom / nom affiché
                <input
                  onChange={(event) => setCommissionForm({ ...commissionForm, nom: event.target.value })}
                  placeholder="Ex. Aïcha"
                  required
                  value={commissionForm.nom}
                />
              </label>
              <label>
                Rôle dans la commission
                <input
                  onChange={(event) => setCommissionForm({ ...commissionForm, fonction: event.target.value })}
                  placeholder="Ex. Référente logement"
                  required
                  value={commissionForm.fonction}
                />
              </label>
              <label className="image-upload-label">
                Portrait de la commission
                <input
                  accept="image/jpeg,image/png,image/webp"
                  onChange={selectCommissionPhoto}
                  ref={commissionPhotoInput}
                  type="file"
                />
                <small>Obligatoire pour publier la fiche. JPG, PNG ou WebP · 5 Mo maximum. La photo sera publique.</small>
              </label>
              {commissionPhotoError && <FormError>{commissionPhotoError}</FormError>}
              {(commissionPhotoPreview || commissionForm.photoUrl) && (
                <div className="announcement-image-preview">
                  <img
                    className="commission-photo-preview"
                    alt="Aperçu du portrait"
                    src={commissionPhotoPreview || commissionForm.photoUrl}
                  />
                  {commissionPhotoPreview && (
                    <button className="text-button" onClick={removeCommissionPhoto} type="button">
                      Annuler le nouveau portrait
                    </button>
                  )}
                </div>
              )}
              <label>
                Numéro WhatsApp de contact
                <input
                  autoComplete="tel"
                  inputMode="tel"
                  onChange={(event) => setCommissionForm({ ...commissionForm, telephoneWhatsApp: event.target.value })}
                  placeholder="06 12 34 56 78"
                  required
                  value={commissionForm.telephoneWhatsApp}
                />
              </label>
              <FormError>{actionError}</FormError>
              {actionNotice && <p className="success-message" role="status">{actionNotice}</p>}
              <button className="button button-primary" disabled={busy} type="submit">
                {busy ? "Enregistrement…" : "Enregistrer ma fiche"}
              </button>
            </form>
            {ownPublicProfile && (
              <button
                className="text-button danger-button"
                disabled={busy}
                onClick={deleteOwnCommissionProfile}
                type="button"
              >
                Retirer ma fiche publique
              </button>
            )}
          </section>
        ) : null}
        {allCommissionProfiles.length ? (
          <div className="commission-grid">
            {allCommissionProfiles.map((member) => {
              const whatsapp = phoneToWhatsApp(member.telephoneWhatsApp);
              const telephone = phoneToTelephone(member.telephoneWhatsApp);
              return (
                <article className="commission-card" key={member.id}>
                  {member.photoUrl ? (
                    <img className="commission-portrait" alt={`Portrait de ${member.nom}`} loading="lazy" src={member.photoUrl} />
                  ) : (
                    <div className="avatar-circle" aria-hidden="true">
                      {(member.nom || "A").trim().charAt(0).toUpperCase()}
                    </div>
                  )}
                  <div className="commission-info">
                    <h3>{member.nom}</h3>
                    <p className="muted">{member.fonction}</p>
                  </div>
                  <div className="commission-actions">
                    {member.demo && <small className="muted">Exemple fictif · non joignable</small>}
                    {telephone && (
                      <a className="commission-phone" href={telephone}>
                        {member.telephoneWhatsApp}
                      </a>
                    )}
                    {whatsapp && !member.demo && member.id !== user.uid && (
                      <a className="button button-small button-secondary" href={whatsapp} rel="noreferrer" target="_blank">
                        Écrire sur WhatsApp
                      </a>
                    )}
                    {isAdmin && member.id !== user.uid && !member.demo && (
                      <button
                        className="text-button danger-button"
                        onClick={async () => {
                          try {
                            await deleteDoc(doc(db, "commission_public", member.id));
                          } catch (error) {
                            setCommissionProfilesError(errorText(error));
                          }
                        }}
                        type="button"
                      >
                        Retirer la fiche
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        ) : (
          <EmptyState
            title="La commission arrive bientôt"
            text="Aucun membre n’a encore publié sa fiche de contact. Pour une aide urgente, consultez les ressources utiles."
          />
        )}
      </div>
    );
  }

  function renderMessages() {
    const selectedStudentSide = selectedChat
      ? isStudentSideChat(selectedChat, user.uid, isPrivileged)
      : false;
    return (
      <div className="page-content">
        <PanelHeading
          eyebrow={isPrivileged ? "Commission sociale" : "Votre suivi"}
          title={isPrivileged ? "Boîte de réception" : "Messagerie"}
          description={isPrivileged
            ? "Les conversations anonymes des étudiants arrivent ici. Toute la commission peut les consulter et y répondre."
            : "Votre conversation privée avec la commission sociale."}
          action={(
            <button className="button button-small button-primary" disabled={busy} onClick={startChat} type="button">
              {busy ? "Création…" : "Nouvelle conversation anonyme"}
            </button>
          )}
        />
        <section className="card space-section">
          <div className="space-section-heading">
            <div>
              <h3>{isPrivileged ? "Boîte de réception et ma conversation" : "Ma conversation"}</h3>
              <span className="muted">{chats.length} conversation(s)</span>
            </div>
          </div>
          <FormError>{chatsError}</FormError>
          {chatsLoading ? (
            <p className="muted">Chargement des conversations…</p>
          ) : chats.length === 0 ? (
            <p className="muted">
              {isPrivileged
                ? "Aucune conversation reçue pour le moment."
                : "Aucune conversation pour le moment. Utilisez « Écrire anonymement » pour contacter la commission."}
            </p>
          ) : (
            <div className={`chat-layout ${mobileChatOpen ? "mobile-chat-open" : ""}`}>
              <div aria-label="Liste des conversations" className="chat-list" role="region">
                {chats.map((chat) => {
                  const unreadCount = unreadMessageCount(
                    chat,
                    isPrivileged,
                    legacyUnreadMessageCounts[chat.id],
                    user.uid,
                  );
                  const ownStudentChat = chat.etudiantId === user.uid;
                  const selected = selectedChatId === chat.id
                    && (!isMobileChatLayout || mobileChatOpen);
                  return (
                    <button
                      aria-current={selected ? "true" : undefined}
                      className={`chat-list-item ${selected ? "selected" : ""}`}
                      key={chat.id}
                      onClick={() => {
                        setSelectedChatId(chat.id);
                        setMobileChatOpen(true);
                      }}
                      type="button"
                    >
                      <span className="chat-avatar" aria-hidden="true">
                        {isPrivileged && !ownStudentChat ? chatAvatarLabel(chat.etudiantPseudo) : "A"}
                      </span>
                      <span className="chat-list-item-content">
                        <span className="chat-list-item-heading">
                          <strong>
                            {isPrivileged && !ownStudentChat
                              ? chat.etudiantPseudo
                              : "Ma conversation anonyme"}
                          </strong>
                          {unreadCount > 0 && (
                            <span
                              aria-label={`${unreadCount} message(s) non lu(s)`}
                              className="chat-unread-badge"
                              role="status"
                            >
                              {unreadCount}
                            </span>
                          )}
                        </span>
                        <span className="chat-list-preview">{chat.dernierMessage || "Conversation démarrée"}</span>
                        <small>{formatDate(chat.updatedAt)}</small>
                      </span>
                    </button>
                  );
                })}
              </div>
              {selectedChat ? (
                <div className="chat-window">
                  <div className="chat-window-heading">
                    <button
                      aria-label="Revenir à la liste des conversations"
                      className="chat-back-button"
                      onClick={() => setMobileChatOpen(false)}
                      type="button"
                    >
                      ‹ <span>Conversations</span>
                    </button>
                    <span className="chat-avatar chat-window-avatar" aria-hidden="true">
                      {isPrivileged && !selectedStudentSide ? chatAvatarLabel(selectedChat.etudiantPseudo) : "A"}
                    </span>
                    <div>
                      <strong>{selectedStudentSide ? "Commission sociale" : selectedChat.etudiantPseudo}</strong>
                      <small>
                        {selectedStudentSide
                          ? "Votre conversation anonyme"
                          : selectedChat.identiteRevelee
                            ? `Identité révélée · ${selectedChat.telephoneRevele}`
                            : "Conversation anonyme"}
                      </small>
                    </div>
                    {selectedStudentSide && !selectedChat.identiteRevelee && (
                      <button className="text-button" onClick={revealIdentity} type="button">Révéler mon numéro</button>
                    )}
                  </div>
                  {isPrivileged && !selectedStudentSide && selectedChat.identiteRevelee && (
                    <p className="revealed-notice">Numéro communiqué avec l’accord de l’étudiant : {selectedChat.telephoneRevele}</p>
                  )}
                  <div aria-live="polite" className="message-list" ref={messageListRef}>
                    {messagesLoading && <p className="muted">Chargement des messages…</p>}
                    {!messagesLoading && messages.length === 0 && (
                      <p className="muted">
                        {!selectedStudentSide
                          ? "Répondez à l’étudiant sous le nom « Commission sociale »."
                          : "Écrivez à la commission. Un membre habilité vous répondra ici."}
                      </p>
                    )}
                    {messages.map((message) => {
                      const senderType = message.senderType
                        || (message.senderId === selectedChat.etudiantId ? "etudiant" : "commission");
                      const isOwnStudentMessage = selectedStudentSide
                        && senderType === "etudiant"
                        && message.senderId === user.uid;
                      const senderLabel = isOwnStudentMessage
                        ? "Vous"
                        : senderType === "etudiant"
                          ? selectedChat.etudiantPseudo
                          : "Commission sociale";
                      const isOwnMessage = selectedStudentSide
                        ? isOwnStudentMessage
                        : senderType === "commission";
                      return (
                        <div className={`message-bubble ${isOwnMessage ? "mine" : ""}`} key={message.id}>
                          {isPrivileged && !selectedStudentSide && <span>{isOwnMessage ? "Vous · Commission" : senderLabel}</span>}
                          <p>{message.texte}</p>
                          <small>{formatMessageTime(message.createdAt)}</small>
                        </div>
                      );
                    })}
                  </div>
                  <FormError>{messagesLoadError || messagesError}</FormError>
                  <form className="message-form" onSubmit={sendMessage}>
                    <label className="sr-only" htmlFor="chat-message">Votre message</label>
                    <textarea
                      id="chat-message"
                      maxLength={4000}
                      onChange={(event) => setMessageDraft(event.target.value)}
                      placeholder="Écrivez votre message…"
                      required
                      rows={1}
                      value={messageDraft}
                    />
                    <button
                      className="button button-primary"
                      disabled={messageSending
                        || messagesLoading
                        || messagesLoadedChatId !== selectedChat.id
                        || Boolean(messagesLoadError)
                        || !messageDraft.trim()}
                      type="submit"
                    >
                      <span className="send-button-label">{messageSending ? "Envoi…" : "Envoyer"}</span>
                      <span aria-hidden="true" className="send-button-icon">➤</span>
                    </button>
                  </form>
                </div>
              ) : (
                <div className="chat-placeholder"><p className="muted">Sélectionnez une conversation pour afficher les messages.</p></div>
              )}
            </div>
          )}
        </section>
      </div>
    );
  }

  function renderMySpace() {
    return (
      <div className="page-content">
        <PanelHeading
          eyebrow="Votre suivi"
          title="Mon espace"
          description="Modifiez vos informations et retrouvez vos annonces et propositions solidaires."
          action={<button className="button button-small button-primary" onClick={() => setActiveTab("messagerie")} type="button">
            Ouvrir la messagerie
          </button>}
        />
        {privateContactsError && <FormError>{privateContactsError}</FormError>}
        <section className="card space-section">
          <div className="space-section-heading">
            <div>
              <h3>Mes informations</h3>
              <span className="muted">Ces informations servent à vous reconnaître et à signer vos annonces publiques.</span>
            </div>
          </div>
          <form className="portal-form profile-form" onSubmit={saveMemberProfile}>
            <label>
              Prénom
              <input
                autoComplete="given-name"
                maxLength={80}
                onChange={(event) => setMemberForm({ ...memberForm, prenom: event.target.value })}
                required
                value={memberForm.prenom}
              />
            </label>
            <label>
              Nom
              <input
                autoComplete="family-name"
                maxLength={80}
                onChange={(event) => setMemberForm({ ...memberForm, nom: event.target.value })}
                required
                value={memberForm.nom}
              />
            </label>
            {actionNotice && <p className="success-message" role="status">{actionNotice}</p>}
            <button className="button button-primary" disabled={busy} type="submit">
              {busy ? "Enregistrement…" : "Enregistrer mes informations"}
            </button>
          </form>
        </section>
        <section className="card space-section">
          <div className="space-section-heading">
            <div><h3>Mes annonces</h3><span className="muted">{myAnnouncements.length} au total</span></div>
            <button className="text-button" onClick={() => setActiveTab("entraide")} type="button">Nouvelle annonce →</button>
          </div>
          {myAnnouncements.length ? (
            <div className="announcement-grid">
              {myAnnouncements.map((item) => renderAnnouncementCard(item, true))}
            </div>
          ) : (
            <p className="muted">Vous n’avez pas encore publié d’annonce.</p>
          )}
        </section>

        <section className="card space-section">
          <div className="space-section-heading">
            <div>
              <h3>Messagerie</h3>
              <span className="muted">{chats.length} conversation(s)</span>
            </div>
            <button className="button button-small button-secondary" onClick={() => setActiveTab("messagerie")} type="button">
              Ouvrir les messages
            </button>
          </div>
          {chatsError && <FormError>{chatsError}</FormError>}
          {!chatsError && chats.length === 0 && (
            <p className="muted">
              {isPrivileged
                ? "Les messages anonymes des étudiants apparaîtront ici."
                : "Votre conversation avec la commission apparaîtra ici."}
            </p>
          )}
        </section>

        <section className="card privacy-callout">
          <div>
            <h3>Mes propositions solidaires</h3>
            <p className="muted">Vos coordonnées ne sont consultables que par la commission. Vous pouvez suspendre une fiche à tout moment.</p>
            {myDirectoryEntries.length ? (
              <div className="my-entry-list">
                {myDirectoryEntries.map((entry) => (
                  <div className="my-entry-row" key={entry.id}>
                    <div>
                      <strong>{directoryCategoryLabel(entry.type, allDirectoryCategories)}</strong>
                      <span>{entry.quartier || "Besançon"} · {entry.disponible ? "Disponible" : "Suspendue"}</span>
                      <small>{entry.details}</small>
                    </div>
                    <button className="text-button" onClick={() => toggleDirectoryEntry(entry)} type="button">
                      {entry.disponible ? "Suspendre" : "Réactiver"}
                    </button>
                  </div>
                ))}
              </div>
            ) : <p className="muted">Aucune proposition envoyée pour le moment.</p>}
          </div>
          <button className="button button-secondary" onClick={() => setActiveTab("annuaire")} type="button">Proposer une aide / un besoin</button>
        </section>
      </div>
    );
  }

  function renderDirectory() {
    return (
      <div className="page-content">
        <PanelHeading
          eyebrow={isPrivileged ? "Confidentiel · commission" : "Votre proposition"}
          title={isAdmin ? "Proposer mon aide et annuaire privé" : isPrivileged ? "Annuaire solidaire" : "Proposer mon aide"}
          description={isAdmin
            ? "Comme tout étudiant, vous pouvez proposer votre aide; vous gardez aussi l’accès aux fiches confidentielles de la commission."
            : isPrivileged
            ? "Les coordonnées et détails des volontaires sont réservés aux membres habilités."
            : "Transmettez vos disponibilités à la commission. Votre fiche et vos coordonnées ne seront pas visibles par les autres étudiants."}
          action={isPrivileged ? <span className="role-pill">Accès commission</span> : null}
        />
        {directoryCategoriesError && <FormError>{directoryCategoriesError}</FormError>}
        <section className="card form-card">
          <h3>Proposer une aide ou signaler un besoin</h3>
          <p className="muted">Votre fiche sera consultable uniquement par la commission. Ne partagez que les informations nécessaires.</p>
          <form className="portal-form" onSubmit={submitDirectoryEntry}>
            <label>
              Type de proposition
              <select onChange={(event) => setDirectoryForm((current) => ({ ...current, type: event.target.value }))} value={directoryForm.type}>
                {allDirectoryCategories.map((category) => (
                  <option key={category.id} value={category.id}>{category.label}</option>
                ))}
              </select>
            </label>
            <label>
              Prénom / nom
              <input onChange={(event) => setDirectoryForm((current) => ({ ...current, nom: event.target.value }))} required value={directoryForm.nom} />
            </label>
            <label>
              Téléphone associé à votre compte
              <input autoComplete="tel" readOnly value={profile.telephone} />
            </label>
            <label>
              Quartier ou secteur (facultatif)
              <input onChange={(event) => setDirectoryForm((current) => ({ ...current, quartier: event.target.value }))} value={directoryForm.quartier} />
            </label>
            <label>
              Détails utiles
              <textarea
                maxLength={2000}
                onChange={(event) => setDirectoryForm((current) => ({ ...current, details: event.target.value }))}
                placeholder="Disponibilités, durée, compétences, horaires…"
                required
                rows={4}
                value={directoryForm.details}
              />
            </label>
            <label className="checkbox-row">
              <input checked={directoryForm.disponible} onChange={(event) => setDirectoryForm((current) => ({ ...current, disponible: event.target.checked }))} type="checkbox" />
              <span><strong>Je suis disponible</strong><small>Vous pourrez suspendre votre fiche depuis Mon espace.</small></span>
            </label>
            <FormError>{actionError}</FormError>
            {actionNotice && <p className="success-message" role="status">{actionNotice}</p>}
            <button className="button button-primary" disabled={busy} type="submit">{busy ? "Envoi…" : "Transmettre à la commission"}</button>
          </form>
        </section>

        {isPrivileged && <section className="card directory-list-card">
          <div className="space-section-heading">
            <div><h3>Fiches disponibles</h3><span className="muted">{filteredDirectoryEntries.length} fiche(s) affichée(s)</span></div>
          </div>
          <FormError>{directoryError}</FormError>
          {directoryLoading ? <p className="muted">Chargement de l’annuaire…</p> : activeDirectoryEntries.length ? (
            <>
              <div aria-label="Filtrer les fiches par catégorie" className="directory-filters" role="group">
                <button
                  aria-pressed={directoryTypeFilter === "all"}
                  className={directoryTypeFilter === "all" ? "directory-filter active" : "directory-filter"}
                  onClick={() => setDirectoryTypeFilter("all")}
                  type="button"
                >
                  Toutes ({activeDirectoryEntries.length})
                </button>
                {allDirectoryCategories.map((category) => {
                  const count = activeDirectoryEntries.filter((entry) => entry.type === category.id).length;
                  return (
                    <button
                      aria-pressed={directoryTypeFilter === category.id}
                      className={directoryTypeFilter === category.id ? "directory-filter active" : "directory-filter"}
                      key={category.id}
                      onClick={() => setDirectoryTypeFilter(category.id)}
                      type="button"
                    >
                      {category.label} ({count})
                    </button>
                  );
                })}
              </div>
              {filteredDirectoryEntries.length ? <div className="directory-grid">
              {filteredDirectoryEntries.map((entry) => (
                <article className="directory-entry" key={entry.id}>
                  <div className="announcement-topline">
                    <span className="category-pill">{directoryCategoryLabel(entry.type, allDirectoryCategories)}</span>
                    {entry.quartier && <span className="muted">{entry.quartier}</span>}
                  </div>
                  <h3>{entry.nom}</h3>
                  <p>{entry.details}</p>
                  <a className="contact-link" href={`tel:${entry.telephone}`}>{entry.telephone}</a>
                  {entry.userId === user.uid && (
                    <div className="card-actions">
                      <button className="button button-small button-secondary" onClick={() => toggleDirectoryEntry(entry)} type="button">Suspendre ma fiche</button>
                      <button className="text-button danger-button" onClick={() => deleteDirectoryEntry(entry)} type="button">Supprimer</button>
                    </div>
                  )}
                </article>
              ))}
              </div> : (
                <EmptyState
                  title="Aucune fiche dans cette catégorie"
                  text="Choisissez une autre catégorie ou affichez toutes les fiches."
                />
              )}
            </>
          ) : (
            <EmptyState title="Aucune fiche disponible" text="Les propositions apparaîtront ici pour les membres de la commission." />
          )}
        </section>}
      </div>
    );
  }

  async function deleteMemberAccount(member) {
    if (member.id === user.uid) {
      setMemberDeleteError("Vous ne pouvez pas supprimer votre propre compte ici.");
      return;
    }
    const displayName = memberFullName(member) || member.telephone || "ce membre";
    if (!window.confirm(
      `Supprimer définitivement le compte de ${displayName} ?\n\nSes annonces, fiches, conversations et photos associées seront également supprimées.`,
    )) return;

    setMemberDeleteError("");
    setDeletingMemberId(member.id);
    try {
      const response = await fetch("/api/admin-delete-user", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${await user.getIdToken()}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ userId: member.id }),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok || result?.deleted !== true) {
        throw new Error(result?.error || "Le compte n’a pas pu être supprimé.");
      }
    } catch (error) {
      setMemberDeleteError(errorText(error));
    } finally {
      setDeletingMemberId("");
    }
  }

  function renderMembers() {
    return (
      <div className="page-content">
        <PanelHeading
          eyebrow="Annuaire interne"
          title="Membres du portail"
          description="Liste réservée à la commission et à l’administration. Les membres gardent leurs propres annonces et conversations anonymes."
          action={<span className="count-pill">{members.length} membre(s)</span>}
        />
        {(membersError || memberDeleteError) && (
          <FormError>{memberDeleteError || membersError}</FormError>
        )}
        {membersLoading ? (
          <p className="muted">Chargement des membres…</p>
        ) : members.length ? (
          <section className="card admin-card">
            <div className="member-list">
              {members.map((member) => (
                <div className="member-row" key={member.id}>
                  <div className="member-identity">
                    <span aria-hidden="true" className="member-avatar">{memberInitials(member)}</span>
                    <div className="member-identity-copy">
                      <strong className="member-name">{memberFullName(member) || "Nom à compléter"}</strong>
                      <span className="member-contact">{member.telephone || "Compte sans numéro"}</span>
                      <small className="member-pseudo">{member.pseudoAnonyme || "Identifiant anonyme non renseigné"}</small>
                    </div>
                  </div>
                  <span className="role-pill">{roleLabels[member.role] || member.role}</span>
                </div>
              ))}
            </div>
          </section>
        ) : (
          <EmptyState title="Aucun membre trouvé" text="Les comptes apparaîtront ici après inscription." />
        )}
      </div>
    );
  }

  function renderAdmin() {
    return (
      <div className="page-content">
        <PanelHeading
          eyebrow="Administration"
          title="Gestion des accès"
          description="Réservez les rôles habilités aux membres qui en ont réellement besoin."
          action={<span className="role-pill">Administrateur</span>}
        />
        <section className="card space-section">
          <div className="space-section-heading">
            <div>
              <h3>À traiter</h3>
              <p className="muted">Accès direct aux annonces et services à valider, et à la boîte de réception anonyme.</p>
            </div>
          </div>
          <div className="card-actions">
            <button className="button button-small button-primary" onClick={() => setActiveTab("entraide")} type="button">
              Annonces à valider ({pendingAnnouncements.length})
            </button>
            <button className="button button-small button-secondary" onClick={() => setActiveTab("services")} type="button">
              Services à valider ({pendingServices.length})
            </button>
            <button className="button button-small button-secondary" onClick={() => setActiveTab("messagerie")} type="button">
              Ouvrir la messagerie ({chats.length})
            </button>
          </div>
        </section>
        <section className="card admin-card">
          <div className="space-section-heading">
            <div>
              <h3>Catégories des propositions d’aide</h3>
              <p className="muted">Ajoutez des choix au formulaire « Proposer une aide ». Les catégories des dons et demandes restent inchangées.</p>
            </div>
            <span className="count-pill">{allDirectoryCategories.length} catégorie(s)</span>
          </div>
          {directoryCategoriesError && <FormError>{directoryCategoriesError}</FormError>}
          <form className="portal-form category-admin-form" onSubmit={createDirectoryCategory}>
            <label>
              Nouvelle catégorie
              <input
                maxLength={80}
                onChange={(event) => setDirectoryCategoryName(event.target.value)}
                placeholder="Ex. Aide aux courses"
                required
                value={directoryCategoryName}
              />
            </label>
            {directoryCategoryActionError && <FormError>{directoryCategoryActionError}</FormError>}
            {directoryCategoryActionNotice && (
              <p className="success-message" role="status">{directoryCategoryActionNotice}</p>
            )}
            <button className="button button-small button-primary" disabled={busy} type="submit">
              {busy ? "Création…" : "Créer la catégorie"}
            </button>
          </form>
          <div className="directory-filters category-admin-list" aria-label="Catégories disponibles">
            {allDirectoryCategories.map((category) => (
              <span className="directory-filter active" key={category.id}>
                {category.label}{category.custom ? " · personnalisée" : " · par défaut"}
              </span>
            ))}
          </div>
        </section>
        <section className="card admin-card">
          <div className="space-section-heading">
            <div>
              <h3>Comptes utilisateurs</h3>
              <span className="muted">{members.length} compte(s), actualisés en direct</span>
            </div>
          </div>
          {membersError && <FormError>{membersError}</FormError>}
          {memberDeleteError && <FormError>{memberDeleteError}</FormError>}
          {membersLoading ? <p className="muted">Chargement des comptes…</p> : (
            <div className="member-list">
              {members.map((member) => (
                <div className="member-row" key={member.id}>
                  <div className="member-identity">
                    <span aria-hidden="true" className="member-avatar">{memberInitials(member)}</span>
                    <div className="member-identity-copy">
                      <strong className="member-name">{memberFullName(member) || "Nom à compléter"}</strong>
                      <span className="member-contact">{member.telephone || "Compte sans numéro"}</span>
                      <small className="member-pseudo">{member.pseudoAnonyme || "Identifiant anonyme non renseigné"}</small>
                    </div>
                  </div>
                  <div className="member-role-control">
                    <span className="member-role-label">Rôle</span>
                    {member.id === user.uid ? (
                      <span className="role-pill">{roleLabels[member.role] || member.role}</span>
                    ) : (
                      <label className="role-select-label">
                        <span className="sr-only">Rôle de {memberFullName(member) || member.telephone || "ce compte"}</span>
                        <select value={member.role || "etudiant"} onChange={(event) => onRoleChange(member.id, event.target.value)}>
                          {Object.entries(roleLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                        </select>
                      </label>
                    )}
                    {member.id !== user.uid && (
                      <button
                        className="text-button danger-button"
                        disabled={Boolean(deletingMemberId)}
                        onClick={() => deleteMemberAccount(member)}
                        type="button"
                      >
                        {deletingMemberId === member.id ? "Suppression…" : "Supprimer le compte"}
                      </button>
                    )}
                  </div>
                </div>
              ))}
              {!members.length && <p className="muted">Aucun compte utilisateur trouvé.</p>}
            </div>
          )}
        </section>
        <section className="card admin-guidance">
          <h3>Fiches publiques de la commission</h3>
          <p className="muted">Les membres avec le rôle Commission peuvent publier leur fiche et la retirer depuis le Coin écoute. Les coordonnées de ces fiches sont visibles publiquement.</p>
        </section>
        <section className="card demo-seeder-card">
          <div className="space-section-heading">
            <div>
              <p className="eyebrow">Aperçu du site</p>
              <h3>Exemples de démonstration</h3>
              <p className="muted">
                Ajoute des annonces et fiches fictives clairement marquées « Exemple ».
                Elles n’ont ni vrai numéro ni compte Firebase associé. Les exemples locaux
                s’affichent dès l’ouverture du site; cette action les enregistre dans Firestore.
              </p>
            </div>
            <span className="count-pill">
              {demoAnnouncements.length + demoCommissionProfiles.length} élément(s)
            </span>
          </div>
          {actionNotice && <p className="success-message" role="status">{actionNotice}</p>}
          {actionError && <FormError>{actionError}</FormError>}
          <div className="card-actions">
            <button className="button button-small button-primary" disabled={busy} onClick={seedDemoData} type="button">
              {busy ? "Traitement…" : "Ajouter / réinitialiser les exemples"}
            </button>
            <button className="button button-small button-secondary" disabled={busy} onClick={clearDemoData} type="button">
              Supprimer et masquer les exemples
            </button>
          </div>
        </section>
      </div>
    );
  }

  function renderResources() {
    return (
      <div className="page-content">
        <PanelHeading
          eyebrow="Besançon · accès libre"
          title="Infos utiles & urgences"
          description="Les numéros et ressources restent accessibles sans compte."
        />
        <PublicResourceContent />
      </div>
    );
  }

  function renderAnimation() {
    const drawnCount = animationParticipants.filter((participant) => Number.isInteger(participant.number)).length;
    const registeredCount = animationParticipants.length;
    const ribbons = [
      { id: 1, name: "Ruban doré", color: "gold" },
      { id: 2, name: "Ruban émeraude", color: "green" },
      { id: 3, name: "Ruban grenat", color: "red" },
    ];

    return (
      <div className="page-content atcho-page">
        <section className="atcho-hero">
          <img
            alt="Affiche officielle de la soirée Atchô Night"
            className="atcho-poster"
            src="/atcho-night-affiche.jpg"
          />
          <div className="atcho-hero-copy">
            <p className="eyebrow">Une soirée · une surprise</p>
            <h1>Atchô Night</h1>
            <p>Inscris-toi à l’animation, choisis un ruban… et découvre le numéro qui te portera chance.</p>
          </div>
        </section>

        {animationError && <FormError>{animationError}</FormError>}
        {animationNotice && <p className="success-message atcho-notice" role="status">{animationNotice}</p>}
        {animationLoading ? (
          <section className="card atcho-card"><p className="muted">Préparation de l’animation…</p></section>
        ) : (
          <section className="card atcho-card">
            {!animationParticipant ? (
              <div className="atcho-register">
                <h2>Tu veux participer ?</h2>
                <p>Confirme ton inscription. Ensuite, tu pourras choisir un ruban et tirer un numéro unique entre 1 et 100.</p>
                <button className="button button-primary" disabled={animationBusy} onClick={registerForAnimation} type="button">
                  {animationBusy ? "Inscription…" : "Je m’inscris à l’animation"}
                </button>
                <small>Une seule participation par compte. Le numéro tiré ne pourra pas être repris.</small>
              </div>
            ) : Number.isInteger(animationParticipant.number) ? (
              <div className="atcho-result">
                <p className="eyebrow">Ton ruban a révélé</p>
                <div className={`atcho-number ${animationParticipant.ribbon ? `ribbon-${animationParticipant.ribbon}` : ""}`}>
                  {animationParticipant.number}
                </div>
                <h2>Bonne chance pour Atchô Night !</h2>
                <p>Ton numéro est bien réservé. Tu ne peux pas en tirer un second.</p>
              </div>
            ) : (
              <div className="atcho-draw">
                <p className="eyebrow">Choisis ton ruban</p>
                <h2>Lequel va révéler ton numéro ?</h2>
                <p>Chaque ruban cache un numéro encore disponible. À toi de jouer !</p>
                <div className="atcho-ribbons">
                  {ribbons.map((ribbon) => (
                    <button
                      aria-label={`Choisir le ${ribbon.name}`}
                      className={`atcho-ribbon ${ribbon.color} ${selectedRibbon === ribbon.id ? "is-picked" : ""}`}
                      disabled={animationBusy}
                      key={ribbon.id}
                      onClick={() => drawAnimationNumber(ribbon.id)}
                      type="button"
                    >
                      <span className="ribbon-loop" aria-hidden="true" />
                      <span className="ribbon-knot" aria-hidden="true" />
                      <span className="ribbon-tail" aria-hidden="true" />
                      <span className="ribbon-label">{animationBusy && selectedRibbon === ribbon.id ? "Ouverture…" : ribbon.name}</span>
                    </button>
                  ))}
                </div>
                <small>Le tirage est définitif. Un numéro ne peut être attribué qu’une seule fois.</small>
              </div>
            )}
          </section>
        )}

        {isPrivileged && (
          <section className="card atcho-admin">
            <div className="space-section-heading">
              <div>
                <p className="eyebrow">Suivi réservé</p>
                <h2>Participants à l’animation</h2>
                <p className="muted">
                  {registeredCount} inscrit(s) · {drawnCount} numéro(s) tiré(s)
                  {isAdmin ? ` · ${animationAvailableNumbers.length} numéro(s) encore disponibles` : ""}
                </p>
              </div>
              <div className="card-actions">
                <button className="button button-small button-secondary" disabled={animationLoading} onClick={refreshAnimationOverview} type="button">
                  {animationLoading ? "Actualisation…" : "Actualiser"}
                </button>
                {isAdmin && (
                  <button className="button button-small button-primary" disabled={!animationParticipants.length} onClick={downloadAnimationParticipants} type="button">
                    Télécharger la liste CSV
                  </button>
                )}
              </div>
            </div>
            {animationParticipants.length ? (
              <div className="atcho-participant-list">
                {animationParticipants.map((participant) => (
                  <div className="atcho-participant" key={participant.id}>
                    <strong>{participant.displayName}</strong>
                    {isAdmin && participant.telephone && <a href={`tel:${participant.telephone}`}>{participant.telephone}</a>}
                    <span>{Number.isInteger(participant.number) ? "Numéro attribué" : "Inscrit·e · tirage à faire"}</span>
                    {isAdmin && Number.isInteger(participant.number) && (
                      <span className="atcho-admin-number">N° {participant.number} · Ruban {participant.ribbon}</span>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <EmptyState title="Pas encore de participant" text="Les étudiants inscrits à l’animation apparaîtront ici." />
            )}
            {isAdmin && (
              <div className="atcho-remaining">
                <h3>Numéros qui n’ont pas encore été tirés</h3>
                <div className="atcho-number-list">
                  {animationAvailableNumbers.map((number) => <span key={number}>{number}</span>)}
                </div>
              </div>
            )}
          </section>
        )}
      </div>
    );
  }

  function renderHome() {
    const dashboardStats = isAdmin
      ? [
          { icon: "♙", count: members.length, label: "comptes", tab: "admin" },
          { icon: "♡", count: activeAnnouncements.length, label: "annonces actives", tab: "entraide" },
          { icon: "◷", count: pendingAnnouncements.length + pendingServices.length, label: "annonces/services à valider", tab: "services" },
          { icon: "▣", count: chats.length, label: "conversations", tab: "messagerie" },
        ]
      : isPrivileged
        ? [
            { icon: "▣", count: chats.length, label: "conversations à suivre", tab: "messagerie" },
            { icon: "◷", count: pendingAnnouncements.length + pendingServices.length, label: "annonces/services à valider", tab: "services" },
            { icon: "♙", count: members.length, label: "membres", tab: "membres" },
          ]
        : [
            { icon: "♡", count: myAnnouncements.length, label: "mes annonces", tab: "espace" },
            { icon: "▣", count: chats.length, label: "mes conversations", tab: "messagerie" },
            { icon: "⌕", count: myDirectoryEntries.length, label: "mes propositions", tab: "espace" },
          ];
    const dashboardDescription = isAdmin
      ? "Gérez les accès, suivez l’activité et gardez le portail à jour."
      : isPrivileged
        ? "Retrouvez les demandes à suivre, les conversations et les propositions confidentielles."
        : "Suivez vos échanges et retrouvez ici les outils pour participer à votre rythme.";
    const dashboardActions = isAdmin
      ? [
          { label: "Gérer les rôles et catégories", tab: "admin" },
          { label: "Atchô Night · participants et tirage", tab: "animation" },
          { label: "Publier ou valider une annonce", tab: "entraide" },
          { label: "Proposer ou valider un service", tab: "services" },
          { label: "Proposer mon aide", tab: "annuaire" },
          { label: "Mon espace étudiant", tab: "espace" },
          { label: "Créer ou modifier ma fiche commission", tab: "ecoute" },
          { label: "Messagerie anonyme", tab: "messagerie" },
        ]
      : isPrivileged
        ? [
            { label: "Suivre l’animation Atchô Night", tab: "animation" },
            { label: "Ouvrir les conversations", tab: "messagerie" },
            { label: "Consulter l’annuaire privé", tab: "annuaire" },
            { label: "Consulter les membres", tab: "membres" },
            { label: "Modérer les annonces", tab: "entraide" },
            { label: "Proposer ou valider un service", tab: "services" },
          ]
        : [
            { label: "Participer à Atchô Night", tab: "animation" },
            { label: "Publier une annonce", tab: "entraide" },
            { label: "Proposer un service", tab: "services" },
            { label: "Proposer mon aide", tab: "annuaire" },
            { label: "Écrire anonymement à la commission", tab: "messagerie" },
          ];

    return (
      <div className="page-content">
        <section className="welcome welcome-dashboard">
          <p className="eyebrow">Tableau de bord · {roleLabels[profile.role] || profile.role}</p>
          <h1>Bonjour, {memberFullName(profile) || profile.pseudoAnonyme || "membre"}.</h1>
          <p>{dashboardDescription}</p>
        </section>
        <section className="card atcho-entry-card">
          <div>
            <p className="eyebrow">Animation spéciale</p>
            <h2>Atchô Night</h2>
            <p>Inscris-toi, puis choisis un ruban pour découvrir ton numéro.</p>
          </div>
          <button className="button button-primary" onClick={() => setActiveTab("animation")} type="button">
            Je veux participer
          </button>
        </section>
        <div className="quick-stats">
          {dashboardStats.map((stat) => (
            <button className="quick-stat" key={stat.label} onClick={() => setActiveTab(stat.tab)} type="button">
              <span className="stat-icon">{stat.icon}</span><strong>{stat.count}</strong><span>{stat.label}</span>
            </button>
          ))}
        </div>
        <section className="home-actions" aria-label="Actions rapides">
          {dashboardActions.map((action) => (
            <button className="home-action" key={action.label} onClick={() => setActiveTab(action.tab)} type="button">
              <span>{action.label}</span><span aria-hidden="true">→</span>
            </button>
          ))}
        </section>
        <section className="home-section">
          <div className="space-section-heading">
            <div><p className="eyebrow">À découvrir</p><h2>Les dernières annonces</h2></div>
            <button className="text-button" onClick={() => setActiveTab("entraide")} type="button">Tout voir →</button>
          </div>
          {announcementsError && <FormError>{announcementsError}</FormError>}
          {activeAnnouncements.length ? (
            <div className="announcement-grid">
              {activeAnnouncements.slice(0, 3).map((item) => renderAnnouncementCard(item))}
            </div>
          ) : (
            <EmptyState title="Le mur est calme pour le moment" text="Vous pouvez lancer la dynamique en publiant une annonce." />
          )}
        </section>
        <section className="home-section">
          <div className="space-section-heading">
            <div><p className="eyebrow">Talents étudiants</p><h2>Services de la communauté</h2></div>
            <button className="text-button" onClick={() => setActiveTab("services")} type="button">Découvrir →</button>
          </div>
          {activeServices.length ? (
            <div className="service-grid">{activeServices.slice(0, 3).map(renderServiceCard)}</div>
          ) : (
            <EmptyState title="Les services arrivent bientôt" text="Découvrez ou proposez un savoir-faire dans l’espace Services." />
          )}
        </section>
        <section className="home-callout">
          <div>
            <p className="eyebrow">{isAdmin ? "Pilotage" : isPrivileged ? "Accompagnement" : "Besoin d’échanger ?"}</p>
            <h2>{isAdmin ? "Un portail clair, des accès maîtrisés." : isPrivileged ? "Les demandes confidentielles sont dans vos espaces réservés." : "Un espace d’écoute, en toute confidentialité."}</h2>
            <p>{isAdmin ? "Vérifiez les rôles et les données de démonstration depuis l’administration." : "La commission sociale est là pour vous accompagner sans jugement."}</p>
          </div>
          <button className="button button-light" onClick={() => setActiveTab(isAdmin ? "admin" : isPrivileged ? "annuaire" : "ecoute")} type="button">
            {isAdmin ? "Ouvrir l’administration" : isPrivileged ? "Ouvrir l’annuaire" : "Contacter la commission"}
          </button>
        </section>
      </div>
    );
  }

  function renderContent() {
    if (activeTab === "entraide") return renderAnnouncements();
    if (activeTab === "services") return renderServices();
    if (activeTab === "animation") return renderAnimation();
    if (activeTab === "ecoute") return renderEcoute();
    if (activeTab === "messagerie") return renderMessages();
    if (activeTab === "espace") return renderMySpace();
    if (activeTab === "annuaire") return renderDirectory();
    if (activeTab === "membres" && isPrivileged) return renderMembers();
    if (activeTab === "admin" && isAdmin) return renderAdmin();
    if (activeTab === "ressources") return renderResources();
    return renderHome();
  }

  return (
    <main className="page-shell dashboard-shell portal-shell">
      <header className="topbar">
        <a className="wordmark" href="/" aria-label="Accueil AEBB" onClick={(event) => {
          event.preventDefault();
          onNavigate("/");
        }}>
          <span className="brand-mark small" aria-hidden="true">A</span>
          Portail solidaire
        </a>
        <div className="topbar-right">
          {canInstallApp && (
            <button
              aria-label="Installer l’application AEBB"
              className="button button-small button-secondary pwa-install-button"
              onClick={onInstallApp}
              type="button"
            >
              <span aria-hidden="true">↓</span>
              <span className="pwa-install-label">Installer</span>
            </button>
          )}
          <span className="role-pill">{roleLabels[profile.role] || profile.role}</span>
          <button className="text-button" onClick={onSignOut} type="button">Déconnexion</button>
        </div>
      </header>
      <div className="portal-layout">
        <aside className="portal-sidebar">
          <div className="sidebar-profile">
            <span className="sidebar-avatar" aria-hidden="true">
              {(memberFullName(profile) || profile.pseudoAnonyme || "A").trim().charAt(0).toUpperCase()}
            </span>
            <div>
              <strong>{memberFullName(profile) || profile.pseudoAnonyme || "Membre AEBB"}</strong>
              <span>{roleLabels[profile.role] || profile.role}</span>
            </div>
          </div>
          <p className="sidebar-caption">ESPACE MEMBRE</p>
          <nav className="portal-nav" aria-label="Navigation du tableau de bord">
            {visibleTabs.map((tab) => (
              <a
                aria-current={activeTab === tab.id ? "page" : undefined}
                className={`nav-item ${activeTab === tab.id ? "active" : ""}`}
                href={tab.id === "accueil" ? "/dashboard" : `/dashboard/${tab.id}`}
                key={tab.id}
                onClick={(event) => {
                  event.preventDefault();
                  setActiveTab(tab.id);
                }}
              >
                <span aria-hidden="true">{tab.icon}</span>
                <span>{tab.id === "annuaire" && (!isPrivileged || isAdmin) ? "Proposer mon aide" : tab.label}</span>
                {tab.id === "messagerie" && unreadChatCount > 0 && (
                  <span
                    aria-label={`${unreadChatCount} conversation(s) non lue(s)`}
                    className="nav-count"
                    title={`${unreadChatCount} conversation(s) avec un nouveau message`}
                  >
                    {unreadChatCount}
                  </span>
                )}
              </a>
            ))}
          </nav>
          <a className="sidebar-public-link" href="/" onClick={(event) => {
            event.preventDefault();
            onNavigate("/");
          }}>
            ← Retour au portail public
          </a>
        </aside>
        <div className="portal-main">
          {signupNotice && <FormError>{signupNotice}</FormError>}
          {actionError && <div className="global-action-error"><FormError>{actionError}</FormError></div>}
          {renderContent()}
        </div>
      </div>
      <AnnouncementDetailsDialog
        isPrivileged={isPrivileged}
        isOwn={Boolean(selectedAnnouncement && !selectedAnnouncement.demo && myAnnouncementIdSet.has(selectedAnnouncement.id))}
        item={selectedAnnouncement}
        onClose={() => setSelectedAnnouncement(null)}
        onNavigate={onNavigate}
        reservedContact={selectedAnnouncement ? privateContacts[selectedAnnouncement.id]?.telephoneReel : ""}
        reservedName={selectedAnnouncement
          ? [
              privateContacts[selectedAnnouncement.id]?.auteurPrenom,
              privateContacts[selectedAnnouncement.id]?.auteurNom,
            ].filter(Boolean).join(" ")
          : ""}
      />
      <ServiceDetailsDialog service={selectedService} onClose={() => setSelectedService(null)} />
      <AnnouncementResolutionDialog
        busy={busy}
        error={actionError}
        isBackfill={resolutionItem?.statut === "resolu" && !privateContacts[resolutionItem.id]?.suiviPersonne}
        item={resolutionItem}
        onClose={() => {
          setResolutionItem(null);
          setResolutionPerson("");
          showActionMessage("");
        }}
        onPersonChange={setResolutionPerson}
        onSubmit={saveAnnouncementResolution}
        person={resolutionPerson}
      />
      <footer className="portal-footer">
        <span>AEBB · Besançon</span><span>Solidarité, écoute et confidentialité.</span>
      </footer>
    </main>
  );
}
