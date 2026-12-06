import { useEffect, useMemo, useRef, useState } from "react";
import { Bookmark, Layers, X } from "lucide-react";
import { PokemonArtwork } from "@/components/app/PokemonArtwork";
import { EmptyState } from "@/components/app/States";
import { SlotBoard, type Slot } from "@/components/team/SlotBoard";
import { PresetPickerList } from "@/components/team/PresetPickerList";
import { cloneLabSet } from "@/components/team/presetValidation";
import { RulesBar } from "@/components/team/RulesBar";
import { ActionBar } from "@/components/builder/ActionBar";
import { TypeCoveragePanel } from "@/components/team/TypeCoveragePanel";
import { PasteIO, type ImportMode } from "@/components/builder/PasteIO";
import { ResponsiveSheet } from "@/components/app/ResponsiveSheet";
import { SetEditor } from "@/components/builder/SetEditor";
import { SpeciesPicker } from "@/components/builder/SpeciesPicker";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import type { Draft, Preset } from "@/lib/api";
import { saveBlockerItems, type BlockerTarget } from "@/lib/dex/blockers";
import { ruleStatus } from "@/lib/dex/ruleStatus";
import { slotStatus } from "@/lib/dex/slotStatus";
import { buildHints } from "@/lib/dex/hints";
import { Button } from "@/components/ui/button";
import type { DexEssentials, SpeciesFilters } from "@/lib/dex/snapshot";
import { speciesById, toId } from "@/lib/dex/snapshot";
import { useLearnset, useLearnsets } from "@/lib/dex/useLearnset";
import { checkSetProblems, checkTeam, type BuilderMon, type RuleSeason } from "@/lib/dex/validate";
import { computeTypeCoverage, coverageSummary } from "@/lib/dex/coverage";
import { teamErrorMessage } from "@/lib/dex/ruleMessages";
import { useMediaQuery } from "@/hooks/use-media-query";
import { cn } from "@/lib/utils";
import { toPaste } from "@/lib/showdown";
import { useToast } from "@/lib/toast";
import { clearDraft, loadDraft, saveDraft } from "@/lib/draft";
import { fmtDateShort } from "@/lib/format";

interface Props {
  dex: DexEssentials;
  initial: BuilderMon[];
  /**
   * Pokémon ya registrados que no se editan aquí pero SÍ cuentan para las reglas de
   * conjunto (item clause, color/generación/egg group requeridos...). Se usa al agregar
   * o reemplazar: `maxSize` es el espacio libre, no el tamaño total del equipo.
   */
  context?: BuilderMon[];
  season: RuleSeason;
  banned: Set<string>;
  maxSize: number;
  onSave: (team: BuilderMon[]) => Promise<void>;
  saveLabel?: string;
  /** Si se pasa, el equipo se autoguarda como borrador en localStorage bajo esta clave. */
  draftKey?: string;
  /** Avisa cuando el equipo difiere de `initial` (hay cambios sin guardar). */
  onDirtyChange?: (dirty: boolean) => void;
  /** Dentro de una hoja (agregar/reemplazar): la barra de reglas va en línea, no fija. */
  inline?: boolean;
  /** Presets del jugador para poder agregar un pokémon copiando su set. */
  presets?: Preset[];
  /** Bocetos del jugador para cargar como punto de partida en el registro. */
  drafts?: Draft[];
}

const DRAFT_DEBOUNCE_MS = 500;
/** Referencia estable: un `[]` por defecto nuevo en cada render invalidaría los useMemo. */
const NO_CONTEXT: BuilderMon[] = [];

interface TeamItem { uid: string; mon: BuilderMon }

function withUid(mon: BuilderMon): TeamItem {
  return { uid: crypto.randomUUID(), mon };
}

/**
 * Teambuilder completo: hasta `maxSize` pokémon (izquierda), el set del seleccionado
 * (derecha, SetEditor), reglas de la temporada en vivo (RulesBar), cobertura y la barra
 * de acción (guardar, importar/copiar). `onSave` decide qué hace el llamador con el pool final
 * (registrar, agregar, reemplazar): TeamBuilder no conoce la API.
 */
export function TeamBuilder({ dex, initial, context = NO_CONTEXT, season, banned, maxSize, onSave, saveLabel = "Guardar", draftKey, onDirtyChange, inline, presets, drafts }: Props) {
  // Cada pokémon lleva un uid estable para que React no mezcle tarjetas al quitar o reordenar.
  // El borrador solo se restaura en un registro nuevo (`initial` vacío).
  const [restored] = useState(() => (draftKey && initial.length === 0 ? loadDraft(draftKey) : null));
  const [restoredAt, setRestoredAt] = useState<string | null>(restored?.savedAt ?? null);
  const [bandHidden, setBandHidden] = useState(false);
  const [items, setItems] = useState<TeamItem[]>(() => (restored ? restored.team : initial).map(withUid));
  const team = useMemo(() => items.map((it) => it.mon), [items]);
  // Último equipo (JSON) que ya está reflejado en el borrador: evita reescribirlo sin cambios.
  const draftedRef = useRef(JSON.stringify(restored ? restored.team : initial));
  const dirty = useMemo(() => JSON.stringify(team) !== JSON.stringify(initial), [team, initial]);

  useEffect(() => { onDirtyChange?.(dirty); }, [dirty, onDirtyChange]);

  useEffect(() => {
    if (!draftKey) return;
    const json = JSON.stringify(team);
    if (json === draftedRef.current) return;
    const timer = window.setTimeout(() => {
      saveDraft(draftKey, team);
      draftedRef.current = json;
    }, DRAFT_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [team, draftKey]);
  const [selected, setSelected] = useState(0);
  const [pickerOpen, setPickerOpen] = useState(false);
  // Destino del buscador: agregar al final o cambiar la especie de un slot.
  const [swapIndex, setSwapIndex] = useState<number | null>(null);
  const [pickerFilters, setPickerFilters] = useState<SpeciesFilters | undefined>(undefined);
  const { toast } = useToast();
  const wide = useMediaQuery("(min-width: 768px)");
  // En móvil el editor vive en una hoja que se abre al tocar un slot.
  const [editorOpen, setEditorOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [presetOpen, setPresetOpen] = useState(false);
  const [draftOpen, setDraftOpen] = useState(false);
  const [pendingDraft, setPendingDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const combined = useMemo(() => [...context, ...team], [context, team]);
  const rows = useMemo(() => checkTeam(dex, combined, season, banned, false).rows, [dex, combined, season, banned]);
  const coverage = useMemo(() => computeTypeCoverage(dex, team), [dex, team]);
  const hints = useMemo(() => buildHints(rows, season), [rows, season]);

  const speciesIds = useMemo(
    () => team.map((m) => speciesById(dex, m.species)?.id).filter((id): id is string => !!id),
    [dex, team],
  );
  const learnsets = useLearnsets(speciesIds);
  // Problemas de cada set; una especie desconocida cuenta como 1 (no se puede validar).
  const setProblems = useMemo(() => team.map((m) => {
    const id = speciesById(dex, m.species)?.id;
    const problems = checkSetProblems(dex, id ? learnsets.map[id] ?? null : null, m);
    return { name: m.species, count: id ? problems.length : 1, problems };
  }), [dex, team, learnsets.map]);
  const slots: Slot[] = useMemo(() => items.map(({ uid, mon: m }, i) => {
    const sp = speciesById(dex, m.species);
    return {
      uid,
      name: sp?.name ?? m.species,
      types: sp?.types.join(" / "),
      banned: !!sp && banned.has(sp.name.toLowerCase()),
      status: slotStatus(m, setProblems[i].problems, learnsets.pending),
      hasContent: !!(m.held_item || m.ability || m.moves.length),
    };
  }), [items, dex, banned, setProblems, learnsets.pending]);
  // Con learnsets pendientes o fallidos no se puede dar el equipo por válido.
  // Con contexto (agregar/reemplazar) el servidor no corre check_team: solo rechaza baneados
  // entre los pokémon NUEVOS y el desborde de tamaño. Las demás reglas son solo informativas.
  const blockers = useMemo(() => {
    const blockingRows = context.length === 0
      ? rows
      : [
        ...rows.filter((r) => r.rule === "team_size"),
        ...checkTeam(dex, team, season, banned, false).rows.filter((r) => r.rule === "banned"),
      ];
    return saveBlockerItems({
      team, rows: blockingRows, setErrors: setProblems, learnsetsPending: learnsets.pending, learnsetsError: !!learnsets.error,
    });
  }, [context, rows, dex, team, season, banned, setProblems, learnsets.pending, learnsets.error]);

  const selectedMon = team[selected] ?? null;
  const selectedSpecies = selectedMon ? speciesById(dex, selectedMon.species) : null;
  const { learnset: selectedLearnset } = useLearnset(selectedSpecies?.id ?? null);
  const selectedProblems = useMemo(
    () => (selectedMon ? checkSetProblems(dex, selectedLearnset, selectedMon) : []),
    [dex, selectedMon, selectedLearnset],
  );

  function updateSelected(mon: BuilderMon) {
    setItems((cur) => cur.map((it, i) => (i === selected ? { ...it, mon } : it)));
  }

  function removeAt(index: number) {
    setItems((cur) => cur.filter((_, i) => i !== index));
    setSelected((cur) => (cur >= index ? Math.max(0, cur - 1) : cur));
  }

  function importMons(mons: BuilderMon[], mode: ImportMode) {
    setImportOpen(false);
    if (mode === "append") {
      setItems((cur) => [...cur, ...mons.map(withUid)]);
      return;
    }
    setItems(mons.map(withUid));
    setSelected(0);
  }

  function discardDraft() {
    if (draftKey) clearDraft(draftKey);
    draftedRef.current = "[]";
    setRestoredAt(null);
    setItems([]);
    setSelected(0);
  }

  async function save() {
    setBusy(true);
    setError(null);
    try {
      await onSave(team);
      if (draftKey) {
        clearDraft(draftKey);
        draftedRef.current = JSON.stringify(team);
      }
    } catch (e) {
      setError(teamErrorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  function openPicker(filters?: SpeciesFilters, swap: number | null = null) {
    setPickerFilters(filters);
    setSwapIndex(swap);
    setPickerOpen(true);
  }

  function moveSlot(index: number, delta: -1 | 1) {
    const target = index + delta;
    setItems((cur) => {
      if (target < 0 || target >= cur.length) return cur;
      const next = [...cur];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
    setSelected((cur) => (cur === index ? target : cur === target ? index : cur));
  }

  async function copySet(index: number) {
    const m = team[index];
    const text = toPaste({
      name: speciesById(dex, m.species)?.name ?? m.species,
      held_item: m.held_item, ability: m.ability, nature: m.nature, tera_type: m.tera_type,
      evs: m.evs, ivs: m.ivs, moves: m.moves,
    });
    try {
      await navigator.clipboard.writeText(text);
      toast({ title: "Copiado", description: `${m.species} está en el portapapeles en formato Showdown.`, tone: "success" });
    } catch {
      toast({ title: "No se pudo copiar", tone: "error" });
    }
  }

  async function copyTeam() {
    const text = team
      .map((m) => toPaste({
        name: speciesById(dex, m.species)?.name ?? m.species,
        held_item: m.held_item, ability: m.ability, nature: m.nature, tera_type: m.tera_type,
        evs: m.evs, ivs: m.ivs, moves: m.moves,
      }))
      .join("\n\n");
    try {
      await navigator.clipboard.writeText(text);
      toast({ title: "Copiado", description: "Tu equipo está en el portapapeles en formato Showdown.", tone: "success" });
    } catch {
      toast({ title: "No se pudo copiar", tone: "error" });
    }
  }

  const usedSpeciesIds = useMemo(
    () => new Set(combined.map((m) => speciesById(dex, m.species)?.id ?? toId(m.species))),
    [combined, dex],
  );

  function addFromPreset(preset: Preset) {
    if (team.length >= maxSize) return;
    const sp = speciesById(dex, preset.set.species);
    const copied = cloneLabSet(preset.set, sp?.name ?? preset.set.species);
    setItems((cur) => [...cur, withUid(copied)]);
    setSelected(team.length);
    setPresetOpen(false);
  }

  function applyDraft(draft: Draft) {
    const copied = draft.team.slice(0, maxSize).map((s) => {
      const sp = speciesById(dex, s.species);
      return cloneLabSet(s, sp?.name ?? s.species);
    });
    setItems(copied.map(withUid));
    setSelected(0);
    setPendingDraft(null);
    setDraftOpen(false);
  }

  function requestLoadDraft(draft: Draft) {
    if (draft.team.length === 0 || draft.team.length > maxSize) return;
    if (team.length > 0) {
      setPendingDraft(draft);
      return;
    }
    applyDraft(draft);
  }

  /** Lleva a la causa de un bloqueo: el slot (y su editor) o el buscador filtrado por la regla. */
  function jumpTo(target: BlockerTarget) {
    if (target.slot !== undefined) {
      setSelected(target.slot);
      if (!wide) setEditorOpen(true);
    } else if (target.rule) {
      const row = rows.find((r) => r.rule === target.rule);
      const action = row && ruleStatus(row, season).action;
      if (action) openPicker(action.filters);
    }
  }

  const editor = selectedMon ? (
    <SetEditor mon={selectedMon} dex={dex} onChange={updateSelected} problems={selectedProblems} />
  ) : (
    <p className="text-footnote text-muted-foreground">Agrega un pokémon para editar su set.</p>
  );

  return (
    <div className="flex flex-col gap-6 pb-32 md:pb-0">
      {/* Sin sticky/blur en móvil: un backdrop-filter en un ancestro atrapa al chip `fixed` de RulesBar (queda a media página). */}
      <div className={cn(!inline && "md:sticky md:top-14 md:z-30 md:-mx-6 md:bg-background/90 md:px-6 md:py-2 md:backdrop-blur")}>
        <RulesBar
          rows={rows}
          season={season}
          empty={team.length === 0}
          onAction={openPicker}
          summary={coverageSummary(coverage)}
          inline={inline}
          sheetExtra={<div className="mt-4 md:hidden"><TypeCoveragePanel rows={coverage} empty={team.length === 0} /></div>}
        />
      </div>
      {/* minmax(0,1fr) también en móvil: con una columna `auto`, la tira de slots ensancha toda la página. */}
      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
        <div className="flex min-w-0 flex-col gap-3">
          {restoredAt && !bandHidden && (
            <div role="status" className="flex items-center justify-between gap-2 rounded-xl bg-muted px-3 py-2 text-footnote">
              <span>Recuperamos tu borrador del {fmtDateShort(restoredAt)}</span>
              <span className="flex items-center gap-1">
                <Button type="button" variant="secondary" size="xs" onClick={discardDraft}>Descartar</Button>
                <Button type="button" variant="ghost" size="icon-xs" aria-label="Ocultar aviso" onClick={() => setBandHidden(true)}><X /></Button>
              </span>
            </div>
          )}
          <SlotBoard
            slots={slots}
            maxSize={maxSize}
            selected={selected}
            onSelect={setSelected}
            onOpen={() => { if (!wide) setEditorOpen(true); }}
            onAdd={() => openPicker()}
            onRemove={removeAt}
            onSwap={(i) => openPicker(undefined, i)}
            onCopy={(i) => void copySet(i)}
            onMove={moveSlot}
          />

          {(presets !== undefined || drafts !== undefined) && (
            <div className="flex flex-wrap gap-2">
              {presets !== undefined && (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={team.length >= maxSize}
                  onClick={() => setPresetOpen(true)}
                >
                  <Bookmark /> Agregar desde preset
                </Button>
              )}
              {drafts !== undefined && (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => setDraftOpen(true)}
                >
                  <Layers /> Cargar boceto
                </Button>
              )}
            </div>
          )}

          {/* Escritorio: la cobertura queda bajo los slots; en móvil va dentro de la hoja de reglas. */}
          <div className="hidden md:block">
            <TypeCoveragePanel rows={coverage} empty={team.length === 0} />
          </div>

        </div>

        {wide && <div className="rounded-2xl bg-card p-5 shadow-sm ring-1 ring-border">{editor}</div>}
      </div>

      {learnsets.error && (
        <div role="alert" className="flex items-center justify-between gap-2 rounded-xl bg-destructive/10 px-3 py-2 text-footnote text-destructive">
          <span>No se pudieron cargar los movimientos para validar el equipo</span>
          <Button type="button" variant="secondary" size="xs" onClick={learnsets.retry}>
            Reintentar
          </Button>
        </div>
      )}
      <ActionBar
        blockers={blockers}
        busy={busy}
        saveLabel={saveLabel}
        onSave={() => void save()}
        onJump={jumpTo}
        onImport={() => setImportOpen(true)}
        onCopy={() => void copyTeam()}
        copyDisabled={team.length === 0}
        error={error}
        inline={inline}
      />

      <ResponsiveSheet open={importOpen} onOpenChange={setImportOpen} title="Importar equipo" description="Pega un equipo en formato Showdown.">
        <PasteIO dex={dex} team={team} maxSize={maxSize} onImport={importMons} />
      </ResponsiveSheet>

      {presets !== undefined && (
        <ResponsiveSheet
          open={presetOpen}
          onOpenChange={setPresetOpen}
          title="Agregar desde preset"
          description="Elige un preset guardado; se copiará su set completo."
        >
          <PresetPickerList
            presets={presets}
            dex={dex}
            banned={banned}
            disabledSpeciesIds={usedSpeciesIds}
            onSelect={addFromPreset}
          />
        </ResponsiveSheet>
      )}

      {drafts !== undefined && (
        <ResponsiveSheet
          open={draftOpen}
          onOpenChange={setDraftOpen}
          title="Cargar boceto"
          description="Copia sus pokémon y sets como punto de partida; podrás editarlos y completar tu pool."
        >
          {drafts.length === 0 ? (
            <EmptyState
              title="No tienes bocetos guardados"
              description="Crea uno en la pestaña Laboratorio para usarlo como punto de partida."
            />
          ) : (
            <ul className="flex flex-col gap-1.5" aria-label="Lista de bocetos">
              {drafts.map((draft) => {
                const isEmpty = draft.team.length === 0;
                const overLimit = draft.team.length > maxSize;
                const reason = isEmpty
                  ? "Este boceto está vacío"
                  : overLimit
                    ? `Tiene ${draft.team.length} pokémon y el máximo es ${maxSize}`
                    : null;
                return (
                  <li key={draft.draft_id}>
                    <button
                      type="button"
                      disabled={!!reason}
                      onClick={() => requestLoadDraft(draft)}
                      className={cn(
                        "flex w-full flex-col gap-1.5 rounded-xl px-3 py-2.5 text-left transition-colors duration-150 outline-none focus-visible:ring-2 focus-visible:ring-ring",
                        reason ? "cursor-not-allowed bg-secondary/30 opacity-50" : "bg-secondary/40 hover:bg-secondary",
                      )}
                    >
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="truncate text-subhead font-semibold text-foreground">{draft.name}</span>
                        <span className="font-card-mono text-caption text-muted-foreground tabular">
                          {draft.team.length} pokémon
                        </span>
                      </div>
                      {reason ? (
                        <p className="text-caption font-medium text-warning">{reason}</p>
                      ) : (
                        <div className="flex flex-wrap items-center gap-1">
                          {draft.team.map((m, i) => {
                            const sp = speciesById(dex, m.species);
                            return (
                              <div key={`${m.species}-${i}`} className="grid size-8 place-items-center">
                                <PokemonArtwork name={sp?.name ?? m.species} dexNum={sp?.num} />
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </ResponsiveSheet>
      )}

      <AlertDialog open={!!pendingDraft} onOpenChange={(open) => !open && setPendingDraft(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>¿Reemplazar tu equipo actual?</AlertDialogTitle>
            <AlertDialogDescription>
              Ya tienes {team.length} pokémon en el armador. Cargar “{pendingDraft?.name}” los reemplazará por sus {pendingDraft?.team.length} pokémon.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={() => pendingDraft && applyDraft(pendingDraft)}>
              Reemplazar
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {!wide && (
        <ResponsiveSheet
          open={editorOpen && !!selectedMon}
          onOpenChange={setEditorOpen}
          title={selectedMon ? speciesById(dex, selectedMon.species)?.name ?? selectedMon.species : "Set"}
          description="Edita el set de este pokémon."
        >
          {editor}
        </ResponsiveSheet>
      )}

      <SpeciesPicker
        dex={dex}
        open={pickerOpen}
        onOpenChange={setPickerOpen}
        team={combined}
        banned={banned}
        hints={hints}
        initialFilters={pickerFilters}
        keepOpen={swapIndex === null}
        progress={{ count: team.length, max: maxSize }}
        onPick={(sp) => {
          const fresh: BuilderMon = { species: sp.name, held_item: null, ability: null, nature: null, tera_type: null, moves: [], evs: {}, ivs: {} };
          if (swapIndex !== null) {
            setItems((cur) => cur.map((it, i) => (i === swapIndex ? { ...it, mon: fresh } : it)));
            setSelected(swapIndex);
          } else {
            setItems((cur) => [...cur, withUid(fresh)]);
            setSelected(team.length);
            return; // "agregar y seguir": el buscador se cierra solo al llenar el equipo
          }
          setPickerOpen(false);
        }}
      />
    </div>
  );
}
