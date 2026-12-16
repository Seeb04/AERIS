export const PART_MARKUP_PERCENT = 15;

export function billingPriceFor(purchaseCostMinor = 0) {
  return Math.round((purchaseCostMinor ?? 0) * (1 + PART_MARKUP_PERCENT / 100));
}

// Parts created through the API store a derived billing price. The fallback keeps
// legacy records (or fixtures that only set a billing price) usable.
export function resolveBillingPrice(part) {
  if (!part) {
    return 0;
  }
  if ((part.purchaseCostMinor ?? 0) > 0) {
    return billingPriceFor(part.purchaseCostMinor);
  }
  return part.defaultBillingPriceMinor ?? 0;
}
