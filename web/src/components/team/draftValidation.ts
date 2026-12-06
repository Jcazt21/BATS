import type { ChecklistRow, LabSet } from "@/lib/api";
import { cloneLabSet } from "@/components/team/presetValidation";
import { describeRuleCode, teamErrorMessage } from "@/lib/dex/ruleMessages";
import { speciesById, type DexEssentials } from "@/lib/dex/snapshot";
import { checkSetProblems, checkTeam, type RuleSeason, type SetProblem } from "@/lib/dex/validate";
import { ApiError } from "@/lib/http";

export const MAX_DRAFT_SIZE = 6;

export interface DraftCheck {
  /** Mensajes de reglas del conjunto (lineup=true) traducidos con ruleMessages.ts. */
  teamWarnings: string[];
  /** Problemas individuales de cada set, alineados por índice con `team`. */
  setProblemsByIndex: SetProblem[][];
  /** Lista unificada de avisos legibles para mostrar en tarjetas y editor. */
  warnings: string[];
  /** Filas del checklist para mostrar reglas detalladas en el editor si hace falta. */
  rows: ChecklistRow[];
}

function rowWarning(row: ChecklistRow, season: RuleSeason): string {
  const { restrictions } = season;
  switch (row.rule) {
    case "banned":
      return describeRuleCode(`banned:${row.names.join(",")}`) ?? row.label;
    case "type_of_month":
      return describeRuleCode(`missing_type:${season.type_of_month ?? ""}`) ?? row.label;
    case "required_generation":
      return describeRuleCode(`missing_generation:${restrictions.required_generation ?? ""}`) ?? row.label;
    case "required_color":
      return describeRuleCode(`missing_color:${restrictions.required_color ?? ""}`) ?? row.label;
    case "required_egg_group":
      return describeRuleCode(`missing_egg_group:${restrictions.required_egg_group ?? ""}`) ?? row.label;
    case "item_clause":
      return describeRuleCode(`item_clause:${row.names.join(",")}`) ?? row.label;
    case "not_legal":
      return describeRuleCode(`not_legal:${row.names.join(",")}`) ?? row.label;
    case "ultra_beast":
      return describeRuleCode(`ultra_beast:${row.names.join(",")}`) ?? row.label;
    case "max_paradox":
      return describeRuleCode(`max_paradox:${row.names.length}/${restrictions.max_paradox ?? 1}`) ?? row.label;
    case "max_pseudo_legendary":
      return describeRuleCode(`max_pseudo_legendary:${row.names.length}/${restrictions.max_pseudo_legendary ?? 1}`) ?? row.label;
    case "max_restricted":
      return describeRuleCode(`max_restricted:${row.names.length}/${restrictions.max_restricted ?? 1}`) ?? row.label;
    default:
      return row.label;
  }
}

/**
 * Valida un boceto contra la temporada activa en modo lineup (`lineup: true`),
 * usando los mismos mensajes de `ruleMessages.ts`, los bans de `usePlayerBans`
 * y las comprobaciones por set (`checkSetProblems`).
 */
export function checkDraft(
  dex: DexEssentials,
  team: LabSet[],
  season: RuleSeason,
  banned: Set<string>,
  learnsetsMap: Record<string, string[] | undefined> = {},
): DraftCheck {
  if (team.length === 0) {
    return { teamWarnings: [], setProblemsByIndex: [], warnings: [], rows: [] };
  }

  const mons = team.map((s) => cloneLabSet(s));
  const draftSeason: RuleSeason = { ...season, max_team_size: MAX_DRAFT_SIZE };
  const { rows, unknownSpecies } = checkTeam(dex, mons, draftSeason, banned, true);

  const teamWarnings = rows
    .filter((r) => !r.ok)
    .map((r) => rowWarning(r, draftSeason));

  if (unknownSpecies.length > 0) {
    teamWarnings.push(
      describeRuleCode(`unknown_species:${unknownSpecies.join(",")}`) ??
      `No reconocemos estas especies: ${unknownSpecies.join(", ")}.`,
    );
  }

  const setWarnings: string[] = [];
  const setProblemsByIndex = mons.map((mon) => {
    const sp = speciesById(dex, mon.species);
    const learnset = sp ? (learnsetsMap[sp.id] ?? null) : null;
    const problems = checkSetProblems(dex, learnset, mon);
    for (const p of problems) {
      // unknown_species ya se reportó a nivel de equipo.
      if (p.code === "unknown_species") continue;
      setWarnings.push(`${sp?.name ?? mon.species}: ${p.message}`);
    }
    return problems;
  });

  return {
    teamWarnings,
    setProblemsByIndex,
    warnings: [...teamWarnings, ...setWarnings],
    rows,
  };
}

/** Traduce errores específicos del endpoint de bocetos (como `draft_limit:50`). */
export function draftErrorMessage(err: unknown): string {
  if (err instanceof ApiError && err.detail.startsWith("draft_limit:")) {
    const max = err.detail.split(":")[1] || "50";
    return `Llegaste al límite de ${max} bocetos guardados.`;
  }
  return teamErrorMessage(err);
}
