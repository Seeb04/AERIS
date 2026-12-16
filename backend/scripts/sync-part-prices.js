import 'dotenv/config';

import { connectDatabase, disconnectDatabase } from '../src/config/db.js';
import { InventoryMovement } from '../src/modules/inventory/movement-model.js';
import { Part } from '../src/modules/inventory/model.js';
import { billingPriceFor } from '../src/modules/inventory/pricing.js';

await connectDatabase();

let partsUpdated = 0;
for (const part of await Part.find({})) {
  const purchaseCostMinor = part.purchaseCostMinor ?? 0;
  const billingPriceMinor = billingPriceFor(purchaseCostMinor);
  if (part.defaultBillingPriceMinor !== billingPriceMinor) {
    part.defaultBillingPriceMinor = billingPriceMinor;
    await part.save();
    partsUpdated += 1;
  }
}

const partsById = new Map((await Part.find({})).map((part) => [String(part._id), part]));
let movementsUpdated = 0;
for (const movement of await InventoryMovement.find({})) {
  if (!['receipt', 'issue'].includes(movement.type)) {
    continue;
  }
  const part = partsById.get(String(movement.partId));
  if (!part) {
    continue;
  }
  const unitCostMinor = part.purchaseCostMinor ?? 0;
  const totalCostMinor = Math.round(unitCostMinor * movement.quantity);
  const update = { unitCostMinor, totalCostMinor };
  if (movement.type === 'issue') {
    update.unitPriceMinor = billingPriceFor(unitCostMinor);
    update.totalPriceMinor = Math.round(update.unitPriceMinor * movement.quantity);
  }
  const changed =
    movement.unitCostMinor !== update.unitCostMinor ||
    movement.totalCostMinor !== update.totalCostMinor ||
    (movement.type === 'issue' &&
      (movement.unitPriceMinor !== update.unitPriceMinor ||
        movement.totalPriceMinor !== update.totalPriceMinor));
  if (changed) {
    await InventoryMovement.updateOne({ _id: movement._id }, { $set: update });
    movementsUpdated += 1;
  }
}

console.log(`Synced ${partsUpdated} part price(s) and ${movementsUpdated} movement(s).`);
await disconnectDatabase();
