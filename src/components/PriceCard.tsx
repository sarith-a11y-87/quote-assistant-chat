import type { PriceInfo } from "@/api/assistant";

const money = (n: number, currency: string) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: currency || "USD" }).format(n);

export default function PriceCard({ price }: { price: PriceInfo }) {
  return (
    <div className="mt-2 rounded-xl border-2 border-blue-500 bg-blue-50 px-4 py-3 min-w-[260px]">
      <div className="flex gap-6">
        <div>
          <div className="text-[11px] uppercase tracking-wide text-gray-500">Unit price</div>
          <div className="text-lg font-semibold">{money(price.unitPrice, price.currency)}</div>
        </div>
        <div>
          <div className="text-[11px] uppercase tracking-wide text-gray-500">Line total</div>
          <div className="text-lg font-semibold">{money(price.lineTotal, price.currency)}</div>
        </div>
      </div>
      <div className="text-xs text-gray-500 mt-1">{price.currency || "USD"} · from the pricing simulate API</div>
    </div>
  );
}
