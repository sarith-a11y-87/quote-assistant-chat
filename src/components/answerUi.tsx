// Small pieces shared by the answer card and the edit card
import type { FormField } from "@/api/assistant";

// Colour dots for colour fields (only when the option name is a plain colour)
const SWATCH: Record<string, string> = {
  white: "#ffffff", black: "#111827", grey: "#9ca3af", gray: "#9ca3af", ivory: "#f5efdc",
  silver: "#cbd5e1", beige: "#e8dcc4", cream: "#f3ead3", brown: "#7c4a2d", bronze: "#9a6b3f",
  gold: "#d4af37", charcoal: "#374151", blue: "#2563eb", green: "#16a34a", red: "#dc2626",
};
export const swatchFor = (field: FormField, label: string) =>
  /colou?r/i.test(field.label) ? SWATCH[label.trim().toLowerCase()] : undefined;

/** A fraction shown next to its number ("widthFraction" after "width") */
export const isFractionOf = (f: FormField, prev?: FormField) =>
  !!prev && f.type === "fraction" && f.key === `${prev.key}Fraction`;

export const chipClass = (on: boolean) =>
  `inline-flex items-center gap-1.5 min-h-10 px-3.5 py-2 rounded-full text-sm border transition-colors disabled:opacity-60 ${
    on ? "bg-blue-600 text-white border-blue-600 font-medium" : "bg-white text-gray-800 border-gray-300 hover:bg-gray-50"
  }`;

export const inputClass = "text-sm px-3 py-2 rounded-xl border border-gray-300 bg-white";

/** Problem with a typed number, or null */
export const numberProblem = (f: FormField, raw: string | undefined): string | null => {
  if (f.type !== "number" || raw === undefined || raw === "") return null;
  const n = Number(raw);
  if (!Number.isFinite(n) || (f.integer && !Number.isInteger(n))) return "Whole numbers only";
  if (f.min != null && n < f.min) return `At least ${f.min}`;
  if (f.max != null && n > f.max) return `At most ${f.max}`;
  return null;
};

export function Check() {
  return (
    <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
      <path d="M5 12l5 5L20 7" />
    </svg>
  );
}

/** Tap-to-choose buttons for one field (a dropdown when there are many options) */
export function ChoiceButtons({
  field,
  options,
  value,
  onPick,
}: {
  field: FormField;
  options: { value: string; label: string }[];
  value: string | undefined;
  onPick: (v: string | undefined) => void;
}) {
  if (options.length > 12) {
    return (
      <select
        aria-label={field.label}
        value={value ?? ""}
        onChange={(e) => onPick(e.target.value || undefined)}
        className={`self-start max-w-full ${inputClass}`}
      >
        <option value="">Choose…</option>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    );
  }
  return (
    <div className="flex flex-wrap gap-2">
      {options.map((o) => {
        const on = value === o.value;
        const dot = swatchFor(field, o.label);
        return (
          <button key={o.value} type="button" aria-pressed={on} onClick={() => onPick(on ? undefined : o.value)} className={chipClass(on)}>
            {dot && (
              <span
                aria-hidden="true"
                className="inline-block h-3.5 w-3.5 rounded-full border"
                style={{ background: dot, borderColor: on ? "#ffffff" : "#9ca3af" }}
              />
            )}
            {on && <Check />}
            {o.label}
          </button>
        );
      })}
    </div>
  );
}
