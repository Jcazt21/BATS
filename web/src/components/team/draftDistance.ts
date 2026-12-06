import type { LabSet, RosterInfo } from "@/lib/api";
import { speciesById, toId, type DexEssentials } from "@/lib/dex/snapshot";

export type DraftDistanceKind =
  | "empty"
  | "outside_pool"
  | "current_lineup"
  | "first_battle"
  | "costs_rotation"
  | "rotation_exceeded";

export interface DraftDistance {
  /** Especies del boceto que no están en el pool oficial (en orden, sin repetir). */
  outsidePool: string[];
  /** Ids (`toId`) de las especies del boceto fuera del pool oficial. */
  outsidePoolIds: Set<string>;
  /** Ej. "Dragapult y Kingambit no están en tu pool" o null si todas están. */
  outsidePoolText: string | null;
  /** Mensaje de costo o requisito respecto al equipo oficial. */
  costText: string | null;
  kind: DraftDistanceKind;
}

/** Formatea una lista natural en español: "X", "X y Y", "X, Y y Z". */
export function formatSpanishList(names: string[]): string {
  if (names.length === 0) return "";
  if (names.length === 1) return names[0];
  if (names.length === 2) return `${names[0]} y ${names[1]}`;
  return `${names.slice(0, -1).join(", ")} y ${names[names.length - 1]}`;
}

/**
 * Calcula qué especies de un boceto están fuera del pool oficial y cuál es el costo
 * en rotaciones de usar ese lineup, comparando por especie (`toId`).
 */
export function computeDraftDistance(
  team: LabSet[],
  roster: RosterInfo,
  dex?: DexEssentials,
): DraftDistance {
  if (team.length === 0) {
    return {
      outsidePool: [],
      outsidePoolIds: new Set(),
      outsidePoolText: null,
      costText: null,
      kind: "empty",
    };
  }

  const poolIds = new Set(roster.pool.map((p) => toId(p.name)).filter(Boolean));
  const lineupIds = new Set(
    roster.pool
      .filter((p) => p.in_lineup)
      .map((p) => toId(p.name))
      .filter(Boolean),
  );

  const outsidePool: string[] = [];
  const outsidePoolIds = new Set<string>();
  const draftIds = new Set<string>();

  for (const mon of team) {
    const id = toId(mon.species);
    if (!id) continue;
    draftIds.add(id);
    if (!poolIds.has(id) && !outsidePoolIds.has(id)) {
      outsidePoolIds.add(id);
      const displayName = dex ? (speciesById(dex, mon.species)?.name ?? mon.species) : mon.species;
      outsidePool.push(displayName);
    }
  }

  if (outsidePool.length > 0) {
    const list = formatSpanishList(outsidePool);
    return {
      outsidePool,
      outsidePoolIds,
      outsidePoolText: outsidePool.length === 1 ? `${list} no está en tu pool` : `${list} no están en tu pool`,
      costText: `Primero tenés que meter ${list} en tu pool con 'Cambiar por otro'`,
      kind: "outside_pool",
    };
  }

  const sameAsLineup =
    lineupIds.size > 0 &&
    draftIds.size === lineupIds.size &&
    [...draftIds].every((id) => lineupIds.has(id));

  if (sameAsLineup) {
    return {
      outsidePool: [],
      outsidePoolIds,
      outsidePoolText: null,
      costText: "Es tu lineup actual: no gasta rotación",
      kind: "current_lineup",
    };
  }

  if (lineupIds.size === 0) {
    return {
      outsidePool: [],
      outsidePoolIds,
      outsidePoolText: null,
      costText: "Tu primera batalla fija el lineup: no gasta rotación",
      kind: "first_battle",
    };
  }

  const remaining = roster.rotations_remaining ?? Math.max(0, roster.max_rotations - roster.rotations_used);
  if (remaining > 0) {
    return {
      outsidePool: [],
      outsidePoolIds,
      outsidePoolText: null,
      costText: `Usar este lineup te cuesta 1 rotación (te quedan ${remaining} de ${roster.max_rotations})`,
      kind: "costs_rotation",
    };
  }

  return {
    outsidePool: [],
    outsidePoolIds,
    outsidePoolText: null,
    costText: "No te quedan rotaciones: si lo usás, la batalla queda registrada como infracción (rotation_exceeded)",
    kind: "rotation_exceeded",
  };
}
