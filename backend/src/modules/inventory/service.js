import { AppError } from '../../shared/errors/app-error.js';
import { escapeRegex } from '../../shared/utils/regex.js';

import { Part } from './model.js';
import { billingPriceFor } from './pricing.js';

function withDerivedPricing(input, { creating = false } = {}) {
  const { defaultBillingPriceMinor: _ignoredBillingPrice, ...rest } = input;
  if (creating || rest.purchaseCostMinor !== undefined) {
    const purchaseCostMinor = rest.purchaseCostMinor ?? 0;
    return {
      ...rest,
      purchaseCostMinor,
      defaultBillingPriceMinor: billingPriceFor(purchaseCostMinor),
    };
  }
  return rest;
}

function partsFilter({ search, condition, includeArchived } = {}) {
  const filter = {};
  if (!includeArchived) {
    filter.isArchived = false;
  }
  if (search) {
    const pattern = { $regex: escapeRegex(search), $options: 'i' };
    filter.$or = [{ sku: pattern }, { name: pattern }, { storageLocation: pattern }];
  }
  if (condition === 'out') {
    filter.onHandQty = { $lte: 0 };
  } else if (condition === 'low') {
    filter.$expr = {
      $and: [{ $gt: ['$onHandQty', 0] }, { $lte: ['$onHandQty', '$reorderThreshold'] }],
    };
  } else if (condition === 'in') {
    filter.$expr = { $gt: ['$onHandQty', '$reorderThreshold'] };
  }
  return filter;
}

export async function listParts({ limit = 200, offset = 0, ...query } = {}) {
  return Part.find(partsFilter(query))
    .sort({ name: 1 })
    .skip(offset)
    .limit(limit);
}

export async function countParts(query = {}) {
  return Part.countDocuments(partsFilter(query));
}

export async function createPart(input) {
  try {
    return await Part.create(withDerivedPricing(input, { creating: true }));
  } catch (error) {
    if (error?.code === 11000) {
      throw new AppError('SKU_TAKEN', 'That part SKU is already recorded', 409);
    }
    throw error;
  }
}

export async function getPart(id) {
  const part = await Part.findById(id);
  if (!part) {
    throw new AppError('PART_NOT_FOUND', 'The requested part does not exist', 404);
  }
  return part;
}

export async function updatePart(id, input) {
  const part = await getPart(id);
  Object.assign(part, withDerivedPricing(input));
  await part.save();
  return part;
}

export async function archivePart(id) {
  const part = await getPart(id);
  if (part.reservedQty > 0) {
    throw new AppError(
      'PART_RESERVED',
      'This part still has reserved stock; release it before archiving',
      409,
    );
  }
  part.isArchived = true;
  await part.save();
  return part;
}
