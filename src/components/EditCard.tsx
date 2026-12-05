import { useMemo, useState } from "react";
import type { EditSection, FormField } from "@/api/assistant";
import type { FormSubmission } from "./AnswerCard";
import { ChoiceButtons, inputClass, isFractionOf, numberProblem } from "./answerUi";

const norm = (s: unknown) => String(s ?? "").trim().toLowerCase();

interface Props {
  title: string;
  sections: EditSection[];
  disabled: boolean;
  onCancel: () => void;
  onSubmit: (s: FormSubmission) => void;
}

/**
 * "Change something": every detail of the quote, pre-filled and grouped into
 * sections. Only the changed values are sent back to n8n.
 */
export default function EditCard({ title, sections, disabled, onCancel, onSubmit }: Props) {
  const all = useMemo(() => sections.flatMap((s) => s.fields), [sections]);
  const byKey = useMemo(() => Object.fromEntries(all.map((f) => [f.key, f])), [all]);
  const original = useMemo(() => Object.fromEntries(all.map((f) => [f.key, f.value ?? ""])), [all]);
  const [vals, setVals] = useState<Record<string, string>>(original);
  const [open, setOpen] = useState<Record<string, boolean>>(() => ({ [sections[0]?.title ?? ""]: true }));

  /** The options a field can have right now (a colour only for its fabric, …) */
  const optionsFor = (f: FormField, vs: Record<string, string>) => {
    const opts = f.options ?? [];
    if (!f.dependsOn) return opts;
    const parent = f.parentPair ? `${vs[f.grandKey ?? ""] ?? ""}:${vs[f.dependsOn] ?? ""}` : vs[f.dependsOn];
    return opts.filter((o) => norm(o.parent) === norm(parent));
  };

  /** After a change: fields that depend on it pick their only option, or are cleared if no longer valid */
  const cascade = (vs: Record<string, string>) => {
    for (let pass = 0; pass < 10; pass++) {
      let moved = false;
      for (const f of all) {
        if (!f.dependsOn || f.type !== "choice" || f.allowOther) continue;
        const opts = optionsFor(f, vs);
        const cur = vs[f.key] ?? "";
        const next = opts.length === 1 ? opts[0].value : opts.some((o) => o.value === cur) ? cur : "";
        if (next !== cur) {
          vs[f.key] = next;
          moved = true;
        }
      }
      if (!moved) break;
    }
    return vs;
  };
  const set = (key: string, value: string | undefined) => setVals((prev) => cascade({ ...prev, [key]: value ?? "" }));

  const labelOf = (f: FormField, v: string) => f.options?.find((o) => o.value === v)?.label ?? v;
  const isLocked = (f: FormField) => f.type === "readonly" || (f.type === "choice" && !!f.dependsOn && optionsFor(f, vals).length === 1);
  const isChanged = (f: FormField) => f.type !== "readonly" && (vals[f.key] ?? "") !== (original[f.key] ?? "");
  const pairOf = (f: FormField) => {
    const next = all[all.indexOf(f) + 1];
    return next && isFractionOf(next, f) ? next : undefined;
  };
  /** What a field shows in summaries, e.g. "48 3/8 in", "Rounded Cassette" */
  const shown = (f: FormField, vs: Record<string, string>) => {
    if (f.type === "readonly") return f.display || "";
    const v = vs[f.key] ?? "";
    if (v === "") return "—";
    const frac = pairOf(f);
    if (f.type === "number") return `${v}${frac && vs[frac.key] && vs[frac.key] !== "0" ? ` ${vs[frac.key]}` : ""}${f.unit ? " in" : ""}`;
    return labelOf(f, v);
  };

  // A question = a field (a fraction is shown with its number)
  const questionsOf = (s: EditSection) => s.fields.filter((f, i) => !isFractionOf(f, s.fields[i - 1]));
  const changedQ = (f: FormField) => isChanged(f) || (!!pairOf(f) && isChanged(pairOf(f)!));
  const missing = all.filter((f) => f.required && f.type !== "readonly" && f.type !== "fraction" && (vals[f.key] ?? "") === "");
  const badNumber = all.some((f) => numberProblem(f, vals[f.key]));
  const changedQuestions = sections.flatMap(questionsOf).filter(changedQ);
  const canSave = changedQuestions.length > 0 && !missing.length && !badNumber && !disabled;

  const save = () => {
    if (!canSave) return;
    const values = all.filter(isChanged).map((f) => ({ fieldKey: f.key, value: vals[f.key] ?? "" }));
    const chips = changedQuestions.map((f) => `${f.label} → ${shown(f, vals)}`);
    onSubmit({ answers: { values }, text: `Changed: ${chips.join(" · ")}`, chips });
  };

  return (
    <div className="mt-3 flex flex-col gap-3">
      <div className="flex items-center gap-2">
        <p className="m-0 text-sm">
          Edit your <strong>{title}</strong> quote: open a section and change what you need.
        </p>
        <span className="ml-auto shrink-0 text-xs font-medium text-blue-800 bg-blue-50 border border-blue-200 px-2.5 py-0.5 rounded-full">
          Editing
        </span>
      </div>

      {sections.map((s) => {
        const isOpen = !!open[s.title];
        const n = questionsOf(s).filter(changedQ).length;
        const summary = questionsOf(s)
          .map((f) => shown(f, vals))
          .filter((x) => x && x !== "—")
          .join(" · ");
        return (
          <section key={s.title} className="border border-gray-200 rounded-xl overflow-hidden">
            <button
              type="button"
              aria-expanded={isOpen}
              onClick={() => setOpen((p) => ({ ...p, [s.title]: !isOpen }))}
              className={`w-full flex items-center gap-2.5 px-3.5 py-3 min-h-12 text-left ${isOpen ? "bg-gray-50" : "bg-white hover:bg-gray-50"}`}
            >
              <span className="flex flex-col gap-0.5 min-w-0">
                <span className="text-sm font-semibold text-gray-900">{s.title}</span>
                <span className="text-xs text-gray-600 truncate">{summary || "Nothing set"}</span>
              </span>
              {n > 0 && (
                <span className="ml-auto shrink-0 text-xs font-medium text-amber-800 bg-amber-50 border border-amber-200 px-2.5 py-0.5 rounded-full">
                  {n} changed
                </span>
              )}
              <svg
                aria-hidden="true"
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="#4b5563"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                className={`shrink-0 transition-transform ${n > 0 ? "" : "ml-auto"} ${isOpen ? "rotate-180" : ""}`}
              >
                <path d="M6 9l6 6 6-6" />
              </svg>
            </button>

            {isOpen && (
              <fieldset disabled={disabled} className="m-0 px-3.5 py-3.5 border-0 border-t border-gray-100 flex flex-col gap-4">
                {questionsOf(s).map((f) => {
                  const frac = pairOf(f);
                  const locked = isLocked(f);
                  const changed = changedQ(f);
                  const problem = numberProblem(f, vals[f.key]);
                  const empty = f.required && !locked && (vals[f.key] ?? "") === "";
                  return (
                    <div key={f.key} className="flex flex-col gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[13px] font-semibold text-gray-700">{f.label}</span>
                        {changed && (
                          <span className="text-xs text-amber-800">● changed · was {shown(f, original) || "—"}</span>
                        )}
                        {locked && (
                          <span className="text-xs text-gray-500">
                            · {f.type === "readonly" ? f.note || "set automatically" : `set by ${byKey[f.dependsOn ?? ""]?.label ?? "another choice"}`}
                          </span>
                        )}
                        {empty && <span className="text-xs text-amber-700">· required</span>}
                      </div>

                      {locked ? (
                        <span className="self-start text-sm px-3 py-1.5 rounded-xl bg-gray-100 text-gray-700 border border-gray-200">
                          {shown(f, vals) || "—"}
                          {f.key === "chainLength" && (vals.height !== original.height || vals.heightFraction !== original.heightFraction)
                            ? " (updates when saved)"
                            : ""}
                        </span>
                      ) : f.type === "choice" || f.type === "yesno" ? (
                        <>
                          <ChoiceButtons field={f} options={optionsFor(f, vals)} value={vals[f.key] || undefined} onPick={(v) => set(f.key, v)} />
                          {f.allowOther && (
                            <input
                              aria-label={`${f.label} (type your own)`}
                              placeholder="Or type your own"
                              maxLength={100}
                              value={f.options?.some((o) => o.value === vals[f.key]) ? "" : vals[f.key] ?? ""}
                              onChange={(e) => set(f.key, e.target.value)}
                              className={`max-w-xs ${inputClass}`}
                            />
                          )}
                        </>
                      ) : f.type === "number" ? (
                        <div className="flex items-center gap-2">
                          <input
                            aria-label={f.label}
                            inputMode="numeric"
                            maxLength={6}
                            value={vals[f.key] ?? ""}
                            onChange={(e) => set(f.key, e.target.value.replace(/[^\d.]/g, ""))}
                            className={`w-20 ${inputClass}`}
                          />
                          {frac && (
                            <select
                              aria-label={frac.label}
                              value={vals[frac.key] || "0"}
                              onChange={(e) => set(frac.key, e.target.value)}
                              className={`px-2 ${inputClass}`}
                            >
                              {(frac.options ?? []).map((o) => (
                                <option key={o.value} value={o.value}>
                                  {o.label}
                                </option>
                              ))}
                            </select>
                          )}
                          {f.unit && <span className="text-sm text-gray-600">in</span>}
                          {problem && <span className="text-xs text-amber-700">{problem}</span>}
                        </div>
                      ) : f.type === "fraction" ? (
                        <select
                          aria-label={f.label}
                          value={vals[f.key] || "0"}
                          onChange={(e) => set(f.key, e.target.value)}
                          className={`self-start px-2 ${inputClass}`}
                        >
                          {(f.options ?? []).map((o) => (
                            <option key={o.value} value={o.value}>
                              {o.label}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <input
                          aria-label={f.label}
                          maxLength={200}
                          value={vals[f.key] ?? ""}
                          onChange={(e) => set(f.key, e.target.value)}
                          className={`max-w-xs ${inputClass}`}
                        />
                      )}
                    </div>
                  );
                })}
              </fieldset>
            )}
          </section>
        );
      })}

      <div className="flex flex-wrap items-center gap-3 pt-1">
        <span className="text-[13px] text-gray-600">
          {missing.length
            ? `${missing.length} required ${missing.length > 1 ? "details" : "detail"} to fill in`
            : changedQuestions.length
              ? `${changedQuestions.length} change${changedQuestions.length > 1 ? "s" : ""}`
              : "No changes yet"}
        </span>
        <button
          type="button"
          onClick={onCancel}
          className="ml-auto min-h-10 text-sm px-3.5 py-2 rounded-xl border border-gray-300 bg-white text-gray-700 hover:bg-gray-50"
        >
          Discard changes
        </button>
        <button
          type="button"
          disabled={!canSave}
          onClick={save}
          className="min-h-10 text-sm font-medium px-4 py-2 rounded-xl bg-blue-600 text-white hover:bg-blue-700 disabled:bg-blue-300 disabled:cursor-not-allowed"
        >
          Save changes
        </button>
      </div>
      <span className="text-xs text-gray-500">Saving checks the details again and shows the updated summary before pricing.</span>
    </div>
  );
}
