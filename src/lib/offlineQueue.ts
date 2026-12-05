/**
 * File d'attente locale pour les événements de match enregistrés hors-ligne.
 * Les données sont stockées dans localStorage et synchronisées vers Supabase
 * dès que la connexion est rétablie.
 */

const QUEUE_KEY = "rugby_offline_events_v1";

export type QueuedEvent = {
  clientId: string;         // UUID généré côté client (sert d'id Supabase)
  match_id: string;
  period: string | null;
  event_type: string;
  team_side: string | null;
  player_number: number | null;
  payload: Record<string, unknown>;
  created_by: string | null;
  created_at: string;       // ISO string — préserve l'heure réelle de saisie
};

function isBrowser() {
  return typeof window !== "undefined" && typeof localStorage !== "undefined";
}

export function getQueue(): QueuedEvent[] {
  if (!isBrowser()) return [];
  try {
    return JSON.parse(localStorage.getItem(QUEUE_KEY) ?? "[]") as QueuedEvent[];
  } catch {
    return [];
  }
}

export function enqueue(event: QueuedEvent): void {
  if (!isBrowser()) return;
  const q = getQueue();
  q.push(event);
  localStorage.setItem(QUEUE_KEY, JSON.stringify(q));
}

export function removeFromQueue(clientId: string): void {
  if (!isBrowser()) return;
  const q = getQueue().filter((e) => e.clientId !== clientId);
  localStorage.setItem(QUEUE_KEY, JSON.stringify(q));
}
