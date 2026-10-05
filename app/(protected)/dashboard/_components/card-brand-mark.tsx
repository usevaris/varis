import Image from "next/image";
import type { CardBrand } from "@/lib/payments/adapter";

// A card network's logo, from public/card-brands/<brand>.svg. A brand is
// listed here only once its file exists; until then, and for any brand
// Stripe adds later, its name stands in.
const BRANDS_WITH_LOGOS: ReadonlySet<CardBrand> = new Set<CardBrand>([
  "visa",
  "mastercard",
  "amex",
  "discover",
  "diners",
  "jcb",
  "unionpay",
  "cartes_bancaires",
  "eftpos",
  "interac",
]);

export function CardBrandMark({
  brand,
  brandName,
}: {
  brand: CardBrand;
  brandName: string;
}) {
  if (!BRANDS_WITH_LOGOS.has(brand)) {
    return <span className="font-medium">{brandName}</span>;
  }
  return (
    <Image
      src={`/card-brands/${brand}.svg`}
      alt={brandName}
      width={32}
      height={20}
      unoptimized
      className="h-5 w-8 object-contain"
    />
  );
}
