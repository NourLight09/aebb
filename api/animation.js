import { randomInt } from "node:crypto";
import { FieldValue } from "firebase-admin/firestore";
import { getFirebaseAdmin } from "../server/firebase-admin.js";

const EVENT_ID = "atcho-night";
const NUMBER_MIN = 1;
const NUMBER_MAX = 100;

function apiError(status, message) {
  const error = new Error(message);
  error.status = status;
  return error;
}

function validParticipant(data) {
  return {
    displayName: data.displayName,
    number: Number.isInteger(data.number) ? data.number : null,
    ribbon: Number.isInteger(data.ribbon) ? data.ribbon : null,
    registeredAt: data.registeredAt?.toMillis?.() || null,
    drawnAt: data.drawnAt?.toMillis?.() || null,
  };
}

export default async function handler(request, response) {
  if (request.method !== "POST") {
    response.setHeader("Allow", "POST");
    return response.status(405).json({ error: "Méthode non autorisée." });
  }

  const idToken = request.headers.authorization?.match(/^Bearer\s+(.+)$/i)?.[1];
  const { action, ribbon } = request.body || {};
  if (!idToken || !["overview", "register", "draw"].includes(action)) {
    return response.status(idToken ? 400 : 401).json({
      error: idToken ? "Action inconnue." : "Connexion requise.",
    });
  }
  if (action === "draw" && (!Number.isInteger(ribbon) || ribbon < 1 || ribbon > 3)) {
    return response.status(400).json({ error: "Choisissez l’un des trois rubans." });
  }

  try {
    const { auth, firestore } = getFirebaseAdmin();
    const decodedToken = await auth.verifyIdToken(idToken, true);
    const userRef = firestore.doc(`users/${decodedToken.uid}`);
    const userSnapshot = await userRef.get();
    if (!userSnapshot.exists) throw apiError(403, "Profil utilisateur introuvable.");

    const profile = userSnapshot.data();
    const role = profile.role;
    if (!["etudiant", "commission", "admin"].includes(role)) {
      throw apiError(403, "Ce compte ne peut pas participer à l’animation.");
    }

    const participantsRef = firestore.collection("animations").doc(EVENT_ID)
      .collection("participants");
    const participantRef = participantsRef.doc(decodedToken.uid);

    if (action === "overview" && ["commission", "admin"].includes(role)) {
      const [participantsSnapshot, poolSnapshot, ownParticipantSnapshot] = await Promise.all([
        participantsRef.orderBy("registeredAt", "asc").get(),
        firestore.doc(`animations/${EVENT_ID}`).get(),
        participantRef.get(),
      ]);
      const participants = participantsSnapshot.docs.map((participant) => ({
        ...validParticipant(participant.data()),
        id: participant.id,
        ...(role === "admin" ? { telephone: participant.data().telephone } : {}),
      }));
      const availableNumbers = poolSnapshot.exists
        ? poolSnapshot.data().availableNumbers
        : Array.from({ length: NUMBER_MAX }, (_, index) => index + NUMBER_MIN);
      return response.status(200).json({
        participants,
        participant: ownParticipantSnapshot.exists
          ? validParticipant(ownParticipantSnapshot.data())
          : null,
        ...(role === "admin" ? { availableNumbers } : {}),
      });
    }

    if (action === "overview") {
      const participantSnapshot = await participantRef.get();
      return response.status(200).json({
        participant: participantSnapshot.exists
          ? validParticipant(participantSnapshot.data())
          : null,
      });
    }

    if (action === "register") {
      const displayName = [profile.prenom, profile.nom]
        .filter((part) => typeof part === "string" && part.trim())
        .map((part) => part.trim())
        .join(" ");
      if (!displayName || typeof profile.telephone !== "string") {
        throw apiError(400, "Complétez votre nom et votre numéro dans Mon espace avant de vous inscrire.");
      }

      const registration = await firestore.runTransaction(async (transaction) => {
        const existing = await transaction.get(participantRef);
        if (existing.exists) return validParticipant(existing.data());
        const participant = {
          displayName,
          telephone: profile.telephone,
          number: null,
          ribbon: null,
          registeredAt: FieldValue.serverTimestamp(),
          drawnAt: null,
        };
        transaction.create(participantRef, participant);
        return validParticipant({ ...participant, registeredAt: null });
      });
      return response.status(200).json({ participant: registration });
    }

    const poolRef = firestore.doc(`animations/${EVENT_ID}`);
    const participant = await firestore.runTransaction(async (transaction) => {
      const participantSnapshot = await transaction.get(participantRef);
      const poolSnapshot = await transaction.get(poolRef);
      if (!participantSnapshot.exists) {
        throw apiError(409, "Inscrivez-vous d’abord à l’animation avant de choisir un ruban.");
      }

      const savedParticipant = participantSnapshot.data();
      if (Number.isInteger(savedParticipant.number)) {
        return validParticipant(savedParticipant);
      }

      const availableNumbers = poolSnapshot.exists
        ? poolSnapshot.data().availableNumbers
        : Array.from({ length: NUMBER_MAX }, (_, index) => index + NUMBER_MIN);
      if (!Array.isArray(availableNumbers) || availableNumbers.length === 0) {
        throw apiError(409, "Tous les numéros ont déjà été tirés.");
      }

      const selectedIndex = randomInt(availableNumbers.length);
      const [number] = availableNumbers.splice(selectedIndex, 1);
      if (!Number.isInteger(number)
        || number < NUMBER_MIN
        || number > NUMBER_MAX) {
        throw apiError(500, "La réserve des numéros est invalide. Contactez l’administration.");
      }

      transaction.set(poolRef, {
        availableNumbers,
        updatedAt: FieldValue.serverTimestamp(),
      });
      transaction.update(participantRef, {
        number,
        ribbon,
        drawnAt: FieldValue.serverTimestamp(),
      });
      return {
        displayName: savedParticipant.displayName,
        number,
        ribbon,
      };
    });
    return response.status(200).json({ participant });
  } catch (error) {
    if (error.status) {
      return response.status(error.status).json({ error: error.message });
    }
    console.error("Atcho Night animation request failed.", {
      action,
      error: error.message,
    });
    return response.status(500).json({
      error: "Impossible de traiter cette demande pour le moment. Réessayez.",
    });
  }
}
