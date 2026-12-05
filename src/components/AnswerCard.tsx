import { useMemo, useState } from "react";
import type { AssistantForm, FormAnswers, FormField } from "@/api/assistant";
import EditCard from "./EditCard";
import { ChoiceButtons, chipClass, isFractionOf, numberProblem as problemOf } from "./answerUi";

/** What the user tapped, ready to send */
export interface FormSubmission {
  answers: FormAnswers;
  /** Readable version for the chat bubble, e.g. "Cassette Type: Rounded Cassette · Control: Chain" */
  text: string;
  /** One chip per answer, shown on the card once answered */
  chips: string[];
}

interface Props {
  form: AssistantForm;
  status: "open" | "answered" | "closed";
  chips?: string[];
  disabled: boolean;
  onSubmit: (s: FormSubmission) => void;
  onButton: (label: string, send: string | null) => void;
  /** "Change something" opened the edit card */
  editing?: boolean;
  onEditing?: (on: boolean) => void;
}

/** Buttons / boxes under an assistant question, so the user can tap instead of typing */
export default function AnswerCard({ form, status, chips, disabled, onSubmit, onButton, editing, onEditing }: Props) {
  if (status === "closed") return null;

  if (status === "answered" && chips?.length) {
    return (
      <div className="mt-3 flex flex-wrap items-center gap-1.5">
        {chips.map((c) => (
          <span key={c} className="text-xs px-2.5 py-1 rounded-full bg-blue-50 text-blue-800 border border-blue-200">
            {c}
          </span>
        ))}
        <span className="ml-auto text-xs font-medium text-green-700 bg-green-50 border border-green-200 px-2.5 py-0.5 rounded-full">
          {form.type === "fields" ? "Answered" : "Updated"}
        </span>
      </div>
    );
  }

  if (form.type === "buttons") {
    if (status !== "open") return null;
    if (editing && form.edit) {
      return (
        <EditCard
          title={form.edit.title}
          sections={form.edit.sections}
          disabled={disabled}
          onCancel={() => onEditing?.(false)}
          onSubmit={onSubmit}
        />
      );
    }
    return (
      <div className="mt-3 flex flex-wrap gap-2">
        {form.buttons.map((b) => (
          <button
            key={`${b.label}-${b.send}`}
            type="button"
            disabled={disabled}
            onClick={() => (b.edit && form.edit ? onEditing?.(true) : onButton(b.label, b.send))}
            className={
              b.primary
                ? "min-h-10 px-4 py-2 rounded-xl text-sm font-medium bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-60"
                : "min-h-10 px-4 py-2 rounded-xl text-sm bg-white text-gray-800 border border-gray-300 hover:bg-gray-50 disabled:opacity-60"
            }
          >
            {b.label}
          </button>
        ))}
      </div>
    );
  }

  if (status === "answered") return null;

  return <FieldsForm fields={form.fields} disabled={disabled} onSubmit={onSubmit} />;
}

function FieldsForm({
  fields,
  disabled,
  onSubmit,
}: {
  fields: FormField[];
  disabled: boolean;
  onSubmit: (s: FormSubmission) => void;
}) {
  // Fractions start at "0" so a whole-inch answer needs no extra tap
  const initial = useMemo(
    () => Object.fromEntries(fields.filter((f) => f.type === "fraction").map((f) => [f.key, "0"])),
    [fields],
  );
  const [values, setValues] = useState<Record<string, string>>(initial);
  const [other, setOther] = useState<Record<string, boolean>>({});
  const set = (key: string, value: string | undefined) =>
    setValues((prev) => {
      const next = { ...prev };
      if (value === undefined || value === "") delete next[key];
      else next[key] = value;
      return next;
    });

  const numberProblem = (f: FormField) => problemOf(f, values[f.key]);

  // Questions shown (a fraction is shown next to its number, not as its own question)
  const questions = fields.filter((f, i) => !isFractionOf(f, fields[i - 1]));
  const answered = (f: FormField) => values[f.key] !== undefined && !numberProblem(f);
  const required = questions.filter((f) => f.required);
  const done = required.filter(answered).length;
  // Every required question answered, no bad numbers, and at least one answer given
  const ready = done === required.length && fields.every((f) => !numberProblem(f)) && questions.some(answered);

  const labelOf = (f: FormField, v: string) => f.options?.find((o) => o.value === v)?.label ?? v;

  const submit = () => {
    if (!ready || disabled) return;
    const chips: string[] = [];
    const out: FormAnswers["values"] = [];
    fields.forEach((f, i) => {
      const v = values[f.key];
      if (v === undefined) return;
      out.push({ fieldKey: f.key, value: v });
      if (isFractionOf(f, fields[i - 1])) return; // shown with its number
      const frac = fields[i + 1] && isFractionOf(fields[i + 1], f) ? values[fields[i + 1].key] : undefined;
      const shown = f.type === "number" ? `${v}${frac && frac !== "0" ? ` ${frac}` : ""}${f.unit ? " in" : ""}` : labelOf(f, v);
      chips.push(`${f.label}: ${shown}`);
    });
    onSubmit({ answers: { values: out }, text: chips.join(" · "), chips });
  };

  return (
    <div className="mt-3 flex flex-col gap-4">
      {questions.map((f) => {
        const idx = fields.indexOf(f);
        const frac = fields[idx + 1] && isFractionOf(fields[idx + 1], f) ? fields[idx + 1] : undefined;
        const problem = numberProblem(f);
        return (
          <fieldset key={f.key} className="m-0 p-0 border-0 flex flex-col gap-2" disabled={disabled}>
            <legend className="p-0 mb-2 text-[13px] font-semibold text-gray-700">
              {f.label}
              {f.unit && f.type === "number" ? <span className="font-normal text-gray-500"> · inches</span> : null}{" "}
              <span className={`font-normal ${answered(f) ? "text-green-700" : f.required ? "text-amber-700" : "text-gray-500"}`}>
                · {answered(f) ? "chosen" : f.required ? "required" : "optional"}
              </span>
            </legend>

            {(f.type === "choice" || f.type === "yesno") && (
              <div className="flex flex-wrap gap-2">
                <ChoiceButtons
                  field={f}
                  options={f.options ?? []}
                  value={other[f.key] ? undefined : values[f.key]}
                  onPick={(v) => {
                    setOther((p) => ({ ...p, [f.key]: false }));
                    set(f.key, v);
                  }}
                />
                {f.allowOther && (
                  <button
                    type="button"
                    aria-pressed={!!other[f.key]}
                    onClick={() => {
                      setOther((p) => ({ ...p, [f.key]: !p[f.key] }));
                      set(f.key, undefined);
                    }}
                    className={chipClass(!!other[f.key])}
                  >
                    Other…
                  </button>
                )}
              </div>
            )}
            {f.allowOther && other[f.key] && (
              <input
                aria-label={`${f.label} (other)`}
                maxLength={100}
                value={values[f.key] ?? ""}
                onChange={(e) => set(f.key, e.target.value)}
                className="max-w-xs text-sm px-3 py-2 rounded-xl border border-gray-300"
              />
            )}

            {f.type === "number" && (
              <div className="flex items-center gap-2">
                <input
                  aria-label={f.label}
                  inputMode="numeric"
                  maxLength={6}
                  value={values[f.key] ?? ""}
                  onChange={(e) => set(f.key, e.target.value.replace(/[^\d.]/g, ""))}
                  className="w-20 text-sm px-3 py-2 rounded-xl border border-gray-300"
                />
                {frac && (
                  <select
                    aria-label={frac.label}
                    value={values[frac.key] ?? "0"}
                    onChange={(e) => set(frac.key, e.target.value)}
                    className="text-sm px-2 py-2 rounded-xl border border-gray-300 bg-white"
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
            )}

            {f.type === "fraction" && (
              <select
                aria-label={f.label}
                value={values[f.key] ?? "0"}
                onChange={(e) => set(f.key, e.target.value)}
                className="self-start text-sm px-2 py-2 rounded-xl border border-gray-300 bg-white"
              >
                {(f.options ?? []).map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            )}

            {f.type === "text" && (
              <input
                aria-label={f.label}
                maxLength={200}
                value={values[f.key] ?? ""}
                onChange={(e) => set(f.key, e.target.value)}
                className="max-w-xs text-sm px-3 py-2 rounded-xl border border-gray-300"
              />
            )}
          </fieldset>
        );
      })}

      <div className="flex flex-wrap items-center gap-3 pt-3 border-t border-gray-100">
        <span className="text-[13px] text-gray-600">
          {required.length ? `${done} of ${required.length} answered` : "Optional details"}
        </span>
        <button
          type="button"
          disabled={disabled}
          onClick={() => {
            setValues(initial);
            setOther({});
          }}
          className="ml-auto min-h-10 text-sm px-3.5 py-2 rounded-xl border border-gray-300 bg-white text-gray-700 hover:bg-gray-50 disabled:opacity-60"
        >
          Clear
        </button>
        <button
          type="button"
          disabled={!ready || disabled}
          onClick={submit}
          className="min-h-10 text-sm font-medium px-4 py-2 rounded-xl bg-blue-600 text-white hover:bg-blue-700 disabled:bg-blue-300 disabled:cursor-not-allowed"
        >
          Send answers
        </button>
      </div>
    </div>
  );
}
