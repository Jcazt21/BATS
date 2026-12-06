import type { LabSet, RosterPokemon } from "@/lib/api";
import { describeRuleCode, teamErrorMessage } from "@/lib/dex/ruleMessages";
import { speciesById, type DexEssentials } from "@/lib/dex/snapshot";
import { checkSetProblems, type BuilderMon, type SetProblem } from "@/lib/dex/validate";
import { ApiError } from "@/lib/http";

export interface PresetCheck {
  /** Problemas de reglas de temporada / especie (ban, no legal, Ultra Beast). */
  seasonWarnings: string[];
  /** Problemas propios del set (movimientos, habilidad, objeto, EVs/IVs, etc.). */
  setProblems: SetProblem[];
  /** Lista unificada de avisos legibles para mostrar en tarjetas y selectores. */
  warnings: string[];
  /** Si la especie está prohibida esta temporada para este jugador. */
  prohibited: boolean;
}

/** Convierte un LabSet o BuilderMon en copia limpia de BuilderMon. */
export function cloneLabSet(set: LabSet, speciesOverride?: string): BuilderMon {
  return {
    species: speciesOverride ?? set.species,
    held_item: set.held_item ?? null,
    ability: set.ability ?? null,
    nature: set.nature ?? null,
    tera_type: set.tera_type ?? null,
    moves: [...(set.moves ?? [])],
    evs: { ...(set.evs ?? {}) },
    ivs: { ...(set.ivs ?? {}) },
  };
}

/** Convierte un pokémon del equipo oficial en LabSet para guardarlo como preset. */
export function rosterToLabSet(pokemon: RosterPokemon): LabSet {
  return {
    species: pokemon.name,
    held_item: pokemon.held_item,
    ability: pokemon.ability,
    nature: pokemon.nature,
    tera_type: pokemon.tera_type,
    moves: [...pokemon.moves],
    evs: { ...pokemon.evs },
    ivs: { ...pokemon.ivs },
  };
}

/**
 * Valida un preset contra la temporada activa: combina `checkSetProblems` (set individual)
 * con las restricciones por especie (ban del jugador, legalidad de liga, Ultra Beasts)
 * usando los mismos mensajes de `ruleMessages.ts`.
 */
export function checkPreset(
  dex: DexEssentials,
  learnset: string[] | null,
  set: LabSet,
  banned: Set<string>,
): PresetCheck {
  const sp = speciesById(dex, set.species);
  const seasonWarnings: string[] = [];

  if (sp) {
    if (banned.has(sp.name.toLowerCase())) {
      seasonWarnings.push(describeRuleCode(`banned:${sp.name}`) ?? `${sp.name} está baneado.`);
    }
    if (!sp.leagueLegal) {
      seasonWarnings.push(describeRuleCode(`not_legal:${sp.name}`) ?? `${sp.name} no es legal en la liga.`);
    }
    if (sp.ultraBeast) {
      seasonWarnings.push(describeRuleCode(`ultra_beast:${sp.name}`) ?? `${sp.name} es Ultra Beast.`);
    }
  } else if (banned.has(set.species.toLowerCase())) {
    seasonWarnings.push(describeRuleCode(`banned:${set.species}`) ?? `${set.species} está baneado.`);
  }

  const setProblems = checkSetProblems(dex, learnset, cloneLabSet(set));
  const warnings = [...seasonWarnings, ...setProblems.map((p) => p.message)];
  return {
    seasonWarnings,
    setProblems,
    warnings,
    prohibited: seasonWarnings.length > 0,
  };
}

/** Traduce errores específicos del endpoint de presets (como `preset_limit:200`). */
export function presetErrorMessage(err: unknown): string {
  if (err instanceof ApiError && err.detail.startsWith("preset_limit:")) {
    const max = err.detail.split(":")[1] || "200";
    return `Llegaste al límite de ${max} presets guardados.`;
  }
  return teamErrorMessage(err);
}
