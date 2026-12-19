export type QuantityPricing = { minQuantity: number; unitPrice: number; coupangPrice: number };
export function readQuantityPricing(value: unknown, basePrice: number): QuantityPricing | undefined {
  if (!value || typeof value !== "object") return undefined;
  const v = value as QuantityPricing;
  if (!Number.isSafeInteger(v.minQuantity) || v.minQuantity < 2 || !Number.isSafeInteger(v.unitPrice) || v.unitPrice <= 0 || v.unitPrice > basePrice || !Number.isSafeInteger(v.coupangPrice) || v.coupangPrice <= v.unitPrice) return undefined;
  return { minQuantity: v.minQuantity, unitPrice: v.unitPrice, coupangPrice: v.coupangPrice };
}
export function quantityPrices(unitPrice: number, coupangPrice: number | undefined, quantity: number, rule?: QuantityPricing) {
  const valid = readQuantityPricing(rule, unitPrice);
  return valid && quantity >= valid.minQuantity
    ? { unitPrice: valid.unitPrice, coupangPrice: valid.coupangPrice, bundleApplied: true }
    : { unitPrice, coupangPrice, bundleApplied: false };
}
