import type { AlertInfo } from "@/api/assistant";

// Testing aid: shows every `alert` returned by n8n (plus chat-site errors).
// In the ERP, alerts will go to POST /api/alerts instead.
export default function AlertPanel({ alerts, onClear }: { alerts: AlertInfo[]; onClear: () => void }) {
  return (
    <aside className="w-80 shrink-0 border-l border-gray-200 bg-white hidden md:flex flex-col">
      <div className="flex items-center px-4 py-3 border-b border-gray-200">
        <h2 className="font-semibold text-sm">Alerts (testing)</h2>
        {alerts.length > 0 && (
          <button onClick={onClear} className="ml-auto text-xs text-gray-500 hover:text-gray-800">
            Clear
          </button>
        )}
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-3">
        {alerts.length === 0 && <p className="text-xs text-gray-400">Newest first; empty when all is well.</p>}
        {alerts.map((a, i) => {
          const critical = a.severity === "CRITICAL";
          return (
            <div
              key={`${a.occurredAt ?? ""}-${i}`}
              className={`rounded-xl border-2 p-3 text-xs space-y-1 ${
                critical ? "border-red-500 bg-red-50" : "border-amber-400 bg-amber-50"
              }`}
            >
              <div className="font-semibold">
                {a.severity}
                {a.team ? ` · ${a.team}` : ""}
              </div>
              <div className="font-mono break-all">{a.errorClass}</div>
              {a.message && <div className="text-gray-700 break-words">{a.message}</div>}
              <div className="text-gray-500">
                {a.httpStatus != null && <>HTTP {a.httpStatus} · </>}
                {a.attempts != null && <>{a.attempts} attempt{a.attempts === 1 ? "" : "s"} · </>}
                {a.apiPath && <span className="font-mono">{a.apiPath}</span>}
              </div>
              {a.correlationId && <div className="text-gray-500 break-all">ref {a.correlationId}</div>}
              {a.occurredAt && <div className="text-gray-400">{new Date(a.occurredAt).toLocaleTimeString()}</div>}
            </div>
          );
        })}
      </div>
    </aside>
  );
}
