import { useMemo, useState, type CSSProperties } from "react";
import {
  AlertTriangle, ArrowLeftRight, Bookmark, ClipboardCopy, Import, Layers, Loader2,
  MoreHorizontal, Pencil, Plus, Tag, Trash2,
} from "lucide-react";
import { Group } from "@/components/app/Group";
import { PokemonArtwork } from "@/components/app/PokemonArtwork";
import { ResponsiveSheet } from "@/components/app/ResponsiveSheet";
import { EmptyState, ErrorState } from "@/components/app/States";
import { TypeBadges } from "@/components/app/TypeBadge";
import { PasteIO } from "@/components/builder/PasteIO";
import { SetEditor } from "@/components/builder/SetEditor";
import { SpeciesPicker } from "@/components/builder/SpeciesPicker";
import MagicBento, { type MagicBentoItem } from "@/components/effects/MagicBento";
import { PresetPickerList } from "@/components/team/PresetPickerList";
import { checkDraft, draftErrorMessage, MAX_DRAFT_SIZE } from "@/components/team/draftValidation";
import { computeDraftDistance } from "@/components/team/draftDistance";
import { cloneLabSet } from "@/components/team/presetValidation";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { useMediaQuery } from "@/hooks/use-media-query";
import type { Draft, LabSet, Preset, RosterInfo } from "@/lib/api";
import { speciesById, toId, type DexEssentials } from "@/lib/dex/snapshot";
import { useLearnsets } from "@/lib/dex/useLearnset";
import type { BuilderMon, RuleSeason } from "@/lib/dex/validate";
import { fmtDateShort } from "@/lib/format";
import { parseTypes } from "@/lib/pokemon-types";
import { useCreateDraft, useDeleteDraft, useDrafts, usePresets, useUpdateDraft } from "@/lib/queries";
import { toPaste } from "@/lib/showdown";
import { useToast } from "@/lib/toast";
import { cn } from "@/lib/utils";
import "./TeamBento.css";

type EditorState =
  | { mode: "create"; name: string; team: LabSet[] }
  | { mode: "edit"; draftId: number; name: string; team: LabSet[] };

interface DraftsSectionProps {
  dex: DexEssentials;
  banned: Set<string>;
  season: RuleSeason;
  roster?: RosterInfo;
  closed: boolean;
  onSwapFromDraft?: (mon: LabSet) => void;
}

/**
 * Sección "Bocetos" de la pestaña Laboratorio: lineups libres de hasta 6 pokémon
 * con validación de reglas de temporada (`lineup: true`), distancia al equipo oficial
 * y atajo a "Cambiar por otro" para especies fuera del pool.
 */
export function DraftsSection({
  dex,
  banned,
  season,
  roster,
  closed,
  onSwapFromDraft,
}: DraftsSectionProps) {
  const wide = useMediaQuery("(min-width: 1024px)");
  const drafts = useDrafts();
  const presets = usePresets();
  const createDraft = useCreateDraft();
  const updateDraft = useUpdateDraft();
  const deleteDraft = useDeleteDraft();
  const { toast } = useToast();

  const [editor, setEditor] = useState<EditorState | null>(null);
  const [nameError, setNameError] = useState<string | null>(null);
  const [editingSlot, setEditingSlot] = useState<number | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [presetPickerOpen, setPresetPickerOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [renaming, setRenaming] = useState<{ draft: Draft; name: string } | null>(null);
  const [renameError, setRenameError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<Draft | null>(null);

  const items = useMemo(() => drafts.data ?? [], [drafts.data]);

  const speciesIds = useMemo(() => {
    const ids = new Set<string>();
    for (const d of items) {
      for (const m of d.team) {
        const id = speciesById(dex, m.species)?.id;
        if (id) ids.add(id);
      }
    }
    if (editor) {
      for (const m of editor.team) {
        const id = speciesById(dex, m.species)?.id;
        if (id) ids.add(id);
      }
    }
    return [...ids];
  }, [dex, items, editor]);
  const learnsets = useLearnsets(speciesIds);

  const evaluated = useMemo(
    () =>
      items.map((draft) => ({
        draft,
        check: checkDraft(dex, draft.team, season, banned, learnsets.map),
        distance: roster ? computeDraftDistance(draft.team, roster, dex) : null,
      })),
    [items, dex, season, banned, learnsets.map, roster],
  );

  const poolSpeciesIds = useMemo(
    () => new Set((roster?.pool ?? []).map((p) => toId(p.name)).filter(Boolean)),
    [roster],
  );

  const editorCheck = useMemo(
    () => (editor ? checkDraft(dex, editor.team, season, banned, learnsets.map) : null),
    [editor, dex, season, banned, learnsets.map],
  );

  const editorDistance = useMemo(
    () => (editor && roster ? computeDraftDistance(editor.team, roster, dex) : null),
    [editor, roster, dex],
  );

  const editorSpeciesIds = useMemo(
    () => new Set((editor?.team ?? []).map((m) => speciesById(dex, m.species)?.id ?? toId(m.species)).filter(Boolean)),
    [editor, dex],
  );

  const editorBuilderTeam: BuilderMon[] = useMemo(
    () => (editor ? editor.team.map((s) => cloneLabSet(s)) : []),
    [editor],
  );

  function openCreate() {
    setNameError(null);
    setEditingSlot(null);
    setEditor({ mode: "create", name: "", team: [] });
  }

  function openEdit(draft: Draft) {
    setNameError(null);
    setEditingSlot(null);
    setEditor({
      mode: "edit",
      draftId: draft.draft_id,
      name: draft.name,
      team: draft.team.map((s) => cloneLabSet(s)),
    });
  }

  function addSpecies(speciesName: string) {
    setEditor((cur) => {
      if (!cur || cur.team.length >= MAX_DRAFT_SIZE) return cur;
      const sp = speciesById(dex, speciesName);
      const next: LabSet = {
        species: sp?.name ?? speciesName,
        held_item: null,
        ability: null,
        nature: null,
        tera_type: null,
        moves: [],
        evs: {},
        ivs: {},
      };
      const updated = [...cur.team, next];
      if (updated.length >= MAX_DRAFT_SIZE) setPickerOpen(false);
      return { ...cur, team: updated };
    });
  }

  function addFromPreset(preset: Preset) {
    setEditor((cur) => {
      if (!cur || cur.team.length >= MAX_DRAFT_SIZE) return cur;
      const sp = speciesById(dex, preset.set.species);
      const copied = cloneLabSet(preset.set, sp?.name ?? preset.set.species);
      return { ...cur, team: [...cur.team, copied] };
    });
    setPresetPickerOpen(false);
  }

  function importMons(mons: BuilderMon[], mode: "replace" | "append") {
    setImportOpen(false);
    setEditor((cur) => {
      if (!cur) return cur;
      const base = mode === "append" ? cur.team : [];
      const merged = [...base, ...mons.map((m) => cloneLabSet(m))].slice(0, MAX_DRAFT_SIZE);
      return { ...cur, team: merged };
    });
    setEditingSlot(null);
  }

  function updateSlot(index: number, mon: BuilderMon) {
    setEditor((cur) =>
      cur ? { ...cur, team: cur.team.map((s, i) => (i === index ? cloneLabSet(mon) : s)) } : cur,
    );
  }

  function removeSlot(index: number) {
    setEditor((cur) =>
      cur ? { ...cur, team: cur.team.filter((_, i) => i !== index) } : cur,
    );
    setEditingSlot((cur) => (cur === index ? null : cur !== null && cur > index ? cur - 1 : cur));
  }

  async function saveEditor() {
    if (!editor) return;
    const trimmed = editor.name.trim();
    if (!trimmed) {
      setNameError("El nombre del boceto es obligatorio.");
      return;
    }
    const payload = {
      name: trimmed,
      team: editor.team.slice(0, MAX_DRAFT_SIZE).map((s) => cloneLabSet(s)),
    };
    try {
      if (editor.mode === "create") {
        await createDraft.mutateAsync(payload);
        toast({ title: "Boceto creado", tone: "success" });
      } else {
        await updateDraft.mutateAsync({ draftId: editor.draftId, payload });
        toast({ title: "Boceto actualizado", tone: "success" });
      }
      setEditor(null);
      setEditingSlot(null);
    } catch (err) {
      toast({ title: "No se pudo guardar el boceto", description: draftErrorMessage(err), tone: "error" });
    }
  }

  async function saveRename() {
    if (!renaming) return;
    const trimmed = renaming.name.trim();
    if (!trimmed) {
      setRenameError("El nombre del boceto es obligatorio.");
      return;
    }
    try {
      await updateDraft.mutateAsync({
        draftId: renaming.draft.draft_id,
        payload: { name: trimmed, team: renaming.draft.team.map((s) => cloneLabSet(s)) },
      });
      toast({ title: "Boceto renombrado", tone: "success" });
      setRenaming(null);
      setRenameError(null);
    } catch (err) {
      toast({ title: "No se pudo renombrar", description: draftErrorMessage(err), tone: "error" });
    }
  }

  async function confirmDelete() {
    if (!deleting) return;
    try {
      await deleteDraft.mutateAsync(deleting.draft_id);
      toast({ title: "Boceto borrado", tone: "success" });
      setDeleting(null);
    } catch (err) {
      toast({ title: "No se pudo borrar", description: draftErrorMessage(err), tone: "error" });
    }
  }

  async function copyDraft(draft: Draft) {
    const paste = draft.team
      .map((s) => {
        const sp = speciesById(dex, s.species);
        return toPaste({
          name: sp?.name ?? s.species,
          held_item: s.held_item,
          ability: s.ability,
          nature: s.nature,
          tera_type: s.tera_type,
          evs: s.evs,
          ivs: s.ivs,
          moves: s.moves,
        });
      })
      .join("\n\n");
    try {
      await navigator.clipboard.writeText(paste);
      toast({ title: "Copiado", description: `${draft.name} está en el portapapeles.`, tone: "success" });
    } catch {
      toast({ title: "No se pudo copiar", tone: "error" });
    }
  }

  const bentoItems: MagicBentoItem[] = evaluated.map(({ draft, check, distance }) => {
    const lead = draft.team[0] ? speciesById(dex, draft.team[0].species) : null;
    const primary = lead ? parseTypes(lead.types.join(" / "))[0] : undefined;
    const typeVar = primary ? `var(--type-${primary})` : "var(--primary)";
    const valid = check.warnings.length === 0;

    return {
      id: draft.draft_id,
      label: draft.name,
      className: "team-bento-cell",
      style: { "--mb-glow": typeVar } as CSSProperties,
      content: (
        <div
          style={{ "--cell-type": typeVar } as CSSProperties}
          className="team-bento-mon flex size-full min-w-0 flex-col justify-between gap-2.5 p-3.5"
        >
          <div className="flex flex-col gap-2">
            <div className="flex items-start gap-2">
              <button
                type="button"
                onClick={() => openEdit(draft)}
                aria-label={`Editar ${draft.name}`}
                className="flex min-w-0 flex-1 flex-col gap-2 rounded-xl text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <div className="flex items-baseline justify-between gap-2">
                  <p className="truncate text-subhead font-semibold text-foreground">{draft.name}</p>
                  <span className="shrink-0 font-card-mono text-caption text-muted-foreground tabular">
                    {draft.team.length}/{MAX_DRAFT_SIZE}
                  </span>
                </div>

                {draft.team.length === 0 ? (
                  <p className="py-2 text-caption text-muted-foreground">Sin pokémon todavía</p>
                ) : (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {draft.team.map((mon, i) => {
                      const sp = speciesById(dex, mon.species);
                      const outside = !!distance?.outsidePoolIds.has(toId(mon.species));
                      return (
                        <div
                          key={`${mon.species}-${i}`}
                          title={outside ? `${sp?.name ?? mon.species} (fuera del pool)` : (sp?.name ?? mon.species)}
                          className={cn(
                            "grid size-10 shrink-0 place-items-center rounded-lg",
                            outside && "bg-warning-soft/50 ring-1 ring-warning/60",
                          )}
                        >
                          <PokemonArtwork
                            name={sp?.name ?? mon.species}
                            dexNum={sp?.num}
                            className="drop-shadow-[0_4px_6px_oklch(0_0_0/0.3)]"
                          />
                        </div>
                      );
                    })}
                  </div>
                )}
              </button>

              <DropdownMenu>
                <DropdownMenuTrigger
                  render={<Button variant="ghost" size="icon-sm" aria-label={`Acciones de ${draft.name}`} />}
                >
                  <MoreHorizontal />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-auto min-w-40">
                  <DropdownMenuItem className="min-h-10 text-subhead" onClick={() => openEdit(draft)}>
                    <Pencil /> Editar
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    className="min-h-10 text-subhead"
                    onClick={() => {
                      setRenameError(null);
                      setRenaming({ draft, name: draft.name });
                    }}
                  >
                    <Tag /> Renombrar
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    className="min-h-10 text-subhead"
                    disabled={draft.team.length === 0}
                    onClick={() => void copyDraft(draft)}
                  >
                    <ClipboardCopy /> Copiar equipo
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    className="min-h-10 text-subhead"
                    variant="destructive"
                    onClick={() => setDeleting(draft)}
                  >
                    <Trash2 /> Borrar
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </div>

          <div className="flex flex-col gap-1 border-t border-separator pt-2">
            {draft.team.length === 0 ? (
              <p className="text-caption text-muted-foreground">Agrega hasta 6 pokémon</p>
            ) : valid ? (
              <p className="text-caption font-medium text-success">✓ Válido</p>
            ) : (
              <p className="flex min-w-0 items-start gap-1 text-caption font-medium text-warning">
                <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                <span className="truncate" title={check.warnings.join(" · ")}>
                  {check.warnings[0]}
                  {check.warnings.length > 1 ? ` (+${check.warnings.length - 1})` : ""}
                </span>
              </p>
            )}

            {distance && distance.kind !== "empty" && (
              <div className="flex flex-col gap-0.5">
                {distance.outsidePoolText && (
                  <p className="text-caption font-medium text-warning">{distance.outsidePoolText}</p>
                )}
                {distance.costText && (
                  <p
                    className={cn(
                      "text-caption",
                      distance.kind === "rotation_exceeded"
                        ? "font-medium text-destructive"
                        : distance.kind === "outside_pool"
                          ? "text-muted-foreground"
                          : distance.kind === "costs_rotation"
                            ? "font-medium text-foreground"
                            : "text-success",
                    )}
                  >
                    {distance.costText}
                  </p>
                )}
              </div>
            )}

            {draft.updated_at && (
              <p className="font-card-mono text-[11px] text-muted-foreground tabular">
                {fmtDateShort(draft.updated_at)}
              </p>
            )}
          </div>
        </div>
      ),
    };
  });

  const busySave = createDraft.isPending || updateDraft.isPending;
  const activeMon = editor && editingSlot !== null ? editor.team[editingSlot] ?? null : null;
  const activeSpecies = activeMon ? speciesById(dex, activeMon.species) : null;

  return (
    <section aria-label="Bocetos" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-2">
        <div className="flex items-baseline gap-2.5">
          <h2 className="text-title3">Bocetos</h2>
          <span className="font-card-mono text-subhead text-muted-foreground tabular">
            · {items.length}
          </span>
        </div>
        <Button size="sm" onClick={openCreate}>
          <Plus /> Nuevo boceto
        </Button>
      </div>

      {drafts.isPending ? (
        <Group loading loadingRows={3} />
      ) : drafts.isError ? (
        <ErrorState error={drafts.error} onRetry={() => drafts.refetch()} />
      ) : items.length === 0 ? (
        <EmptyState
          icon={<Layers strokeWidth={1.25} />}
          title="Aún no tienes bocetos"
          description="Arma lineups de hasta 6 pokémon para probar ideas y ver cuántas rotaciones cuestan sin tocar tu equipo oficial."
          action={
            <Button size="sm" onClick={openCreate}>
              <Plus /> Nuevo boceto
            </Button>
          }
        />
      ) : (
        <MagicBento
          items={bentoItems}
          columns={wide ? 3 : 1}
          minColumns={1}
          rowHeight={0}
          gap={12}
          radius={20}
          spotlightRadius={240}
          intro={false}
          role="group"
          aria-label="Tus bocetos guardados"
        />
      )}

      {/* Crear o editar boceto */}
      <ResponsiveSheet
        open={!!editor}
        onOpenChange={(open) => {
          if (!open) {
            setEditor(null);
            setEditingSlot(null);
          }
        }}
        title={editor?.mode === "edit" ? `Editar boceto · ${editor.name || "Sin nombre"}` : "Nuevo boceto"}
        description="Lineup libre de hasta 6 pokémon. No modifica tu equipo oficial."
        className="sm:max-w-2xl"
      >
        {editor && (
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <label className="flex flex-col gap-1.5 text-footnote">
                <span className="font-medium text-foreground">Nombre del boceto</span>
                <Input
                  value={editor.name}
                  maxLength={60}
                  aria-invalid={!!nameError || undefined}
                  placeholder="Ej. Plan T4: lluvia"
                  onChange={(e) => {
                    const val = e.target.value;
                    if (val.trim()) setNameError(null);
                    setEditor((cur) => (cur ? { ...cur, name: val } : cur));
                  }}
                />
              </label>
              {nameError && (
                <span role="alert" className="text-caption font-medium text-destructive">
                  {nameError}
                </span>
              )}
            </div>

            {editorCheck && editorCheck.warnings.length > 0 && (
              <p role="status" className="rounded-xl bg-warning-soft px-3 py-2 text-caption text-warning">
                ⚠ {editorCheck.warnings.join(" · ")} (Puedes guardarlo igual.)
              </p>
            )}

            {editorDistance && editorDistance.kind !== "empty" && (
              <div className="flex flex-col gap-0.5 rounded-xl bg-secondary/40 px-3 py-2 text-caption">
                {editorDistance.outsidePoolText && (
                  <p className="font-medium text-warning">{editorDistance.outsidePoolText}</p>
                )}
                {editorDistance.costText && (
                  <p className={editorDistance.kind === "rotation_exceeded" ? "font-medium text-destructive" : "text-muted-foreground"}>
                    {editorDistance.costText}
                  </p>
                )}
              </div>
            )}

            <div className="flex flex-col gap-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-footnote font-medium text-foreground">
                  Pokémon{" "}
                  <span className="font-card-mono text-muted-foreground tabular">
                    {editor.team.length}/{MAX_DRAFT_SIZE}
                  </span>
                </span>
                <div className="flex flex-wrap gap-1.5">
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={editor.team.length >= MAX_DRAFT_SIZE}
                    onClick={() => setPickerOpen(true)}
                  >
                    <Plus /> Buscar Pokémon
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={editor.team.length >= MAX_DRAFT_SIZE}
                    onClick={() => setPresetPickerOpen(true)}
                  >
                    <Bookmark /> Desde preset
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setImportOpen(true)}
                  >
                    <Import /> Importar
                  </Button>
                </div>
              </div>

              {editor.team.length === 0 ? (
                <p className="rounded-xl border border-dashed border-border px-3 py-4 text-center text-footnote text-muted-foreground">
                  Agrega hasta 6 pokémon buscando o copiando desde tus presets.
                </p>
              ) : (
                <ul className="flex flex-col gap-2" aria-label="Pokémon del boceto">
                  {editor.team.map((mon, idx) => {
                    const sp = speciesById(dex, mon.species);
                    const typesStr = sp ? sp.types.join(" / ") : null;
                    const outside = !!roster && !poolSpeciesIds.has(toId(mon.species));
                    const details = [mon.held_item, mon.ability, mon.nature].filter(Boolean).join(" · ");
                    const slotProblems = editorCheck?.setProblemsByIndex[idx] ?? [];
                    const closedReasonId = `draft-closed-reason-${idx}`;

                    return (
                      <li
                        key={`${mon.species}-${idx}`}
                        className="flex flex-col gap-2 rounded-2xl bg-secondary/40 p-3 ring-1 ring-border"
                      >
                        <div className="flex items-start gap-3">
                          <div className="grid size-12 shrink-0 place-items-center">
                            <PokemonArtwork name={sp?.name ?? mon.species} dexNum={sp?.num} />
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="truncate text-subhead font-semibold text-foreground">
                                {sp?.name ?? mon.species}
                              </span>
                              {outside && <Badge variant="warning">Fuera del pool</Badge>}
                              <TypeBadges types={typesStr} />
                            </div>
                            <p className="truncate text-caption text-muted-foreground">
                              {details || "Sin detalles"}
                            </p>
                            <p className="truncate text-caption text-muted-foreground">
                              {mon.moves.length ? mon.moves.join(" · ") : "Sin movimientos"}
                            </p>
                            {slotProblems.length > 0 && (
                              <p className="mt-1 text-caption font-medium text-warning">
                                ⚠ {slotProblems[0].message}
                              </p>
                            )}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-separator pt-2">
                          <div className="flex flex-wrap gap-1.5">
                            <Button
                              type="button"
                              variant="secondary"
                              size="xs"
                              onClick={() => setEditingSlot(idx)}
                            >
                              <Pencil /> Editar set
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="xs"
                              aria-label={`Quitar a ${sp?.name ?? mon.species}`}
                              onClick={() => removeSlot(idx)}
                            >
                              <Trash2 /> Quitar
                            </Button>
                          </div>

                          {outside && onSwapFromDraft && (
                            <div className="flex flex-col items-end gap-0.5">
                              <Button
                                type="button"
                                variant="secondary"
                                size="xs"
                                disabled={closed}
                                aria-describedby={closed ? closedReasonId : undefined}
                                onClick={() => onSwapFromDraft(cloneLabSet(mon))}
                              >
                                <ArrowLeftRight /> Cambiar por otro
                              </Button>
                              {closed && (
                                <span id={closedReasonId} className="text-[11px] text-muted-foreground">
                                  El registro está cerrado
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            <Button size="lg" disabled={busySave} onClick={() => void saveEditor()}>
              {busySave ? (
                <><Loader2 className="animate-spin" /> Guardando…</>
              ) : editor.mode === "create" ? (
                "Crear boceto"
              ) : (
                "Guardar boceto"
              )}
            </Button>
          </div>
        )}
      </ResponsiveSheet>

      {/* Buscador de especies para agregar al boceto (libre: no bloquea especies baneadas) */}
      <SpeciesPicker
        dex={dex}
        open={pickerOpen}
        onOpenChange={setPickerOpen}
        team={editorBuilderTeam}
        keepOpen
        progress={{ count: editor?.team.length ?? 0, max: MAX_DRAFT_SIZE }}
        onPick={(sp) => addSpecies(sp.name)}
      />

      {/* Copiar un pokémon desde preset al boceto */}
      <ResponsiveSheet
        open={presetPickerOpen}
        onOpenChange={setPresetPickerOpen}
        title="Agregar desde preset"
        description="Se copiará el set al boceto. Editar o borrar el preset después no lo cambia."
      >
        <PresetPickerList
          presets={presets.data ?? []}
          dex={dex}
          banned={banned}
          disabledSpeciesIds={editorSpeciesIds}
          allowProhibited
          onSelect={addFromPreset}
        />
      </ResponsiveSheet>

      {/* Editar set de un pokémon del boceto */}
      <ResponsiveSheet
        open={editingSlot !== null && !!activeMon}
        onOpenChange={(open) => {
          if (!open) setEditingSlot(null);
        }}
        title={activeMon ? `Set · ${activeSpecies?.name ?? activeMon.species}` : "Editar set"}
        description="Los cambios quedan en el boceto al guardar."
      >
        {activeMon && editingSlot !== null && (
          <div className="flex flex-col gap-4">
            <SetEditor
              mon={cloneLabSet(activeMon)}
              dex={dex}
              onChange={(mon) => updateSlot(editingSlot, mon)}
              problems={editorCheck?.setProblemsByIndex[editingSlot] ?? []}
            />
            <Button size="lg" onClick={() => setEditingSlot(null)}>
              Listo
            </Button>
          </div>
        )}
      </ResponsiveSheet>

      {/* Importar de Showdown al boceto */}
      <ResponsiveSheet
        open={importOpen}
        onOpenChange={setImportOpen}
        title="Importar al boceto"
        description="Pega hasta 6 pokémon en formato Showdown."
      >
        <PasteIO
          dex={dex}
          team={editorBuilderTeam}
          maxSize={MAX_DRAFT_SIZE}
          hideCopy
          onImport={importMons}
        />
      </ResponsiveSheet>

      {/* Renombrar */}
      <ResponsiveSheet
        open={!!renaming}
        onOpenChange={(open) => {
          if (!open) {
            setRenaming(null);
            setRenameError(null);
          }
        }}
        title="Renombrar boceto"
        description="El nombre es obligatorio."
      >
        {renaming && (
          <form
            className="flex flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              void saveRename();
            }}
          >
            <div className="flex flex-col gap-1.5">
              <label className="flex flex-col gap-1.5 text-footnote">
                <span className="font-medium text-foreground">Nombre del boceto</span>
                <Input
                  autoFocus
                  value={renaming.name}
                  maxLength={60}
                  aria-invalid={!!renameError || undefined}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (val.trim()) setRenameError(null);
                    setRenaming((cur) => (cur ? { ...cur, name: val } : cur));
                  }}
                />
              </label>
              {renameError && (
                <span role="alert" className="text-caption font-medium text-destructive">
                  {renameError}
                </span>
              )}
            </div>
            <Button type="submit" size="lg" disabled={updateDraft.isPending}>
              {updateDraft.isPending ? <><Loader2 className="animate-spin" /> Guardando…</> : "Guardar nombre"}
            </Button>
          </form>
        )}
      </ResponsiveSheet>

      {/* Confirmación de borrado */}
      <AlertDialog open={!!deleting} onOpenChange={(open) => !open && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>¿Borrar este boceto?</AlertDialogTitle>
            <AlertDialogDescription>
              Se eliminará “{deleting?.name}” de tus bocetos guardados. No afecta a tu equipo oficial.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={deleteDraft.isPending}
              onClick={(e) => {
                e.preventDefault();
                void confirmDelete();
              }}
            >
              Borrar
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
