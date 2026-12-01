import { Injectable, BadRequestException } from '@nestjs/common';
import { ItemType, Prisma, VehicleType } from '@prisma/client';

interface PricingInput {
  distanceKm: number;
  totalWeightKg: number;
  items: Array<{
    type: ItemType;
    quantity: number;
    isFragile?: boolean;
    isRefrigerated?: boolean;
  }>;
  vehicleType?: VehicleType;
  regionMultiplier?: number;
}

export interface PricingBreakdown extends Prisma.InputJsonObject {
  baseFee: number;
  distanceCharge: number;
  weightCharge: number;
  quantityCharge: number;
  itemSurcharges: number;
  subtotal: number;
  vehicleType: VehicleType | null;
  vehicleMultiplier: number;
  regionMultiplier: number;
  total: number;
  currency: string;
}

const BASE_FEE = 230;
const FIRST_DISTANCE_TIER_KM = 10;
const FIRST_TIER_PER_KM = 10;
const ADDITIONAL_DISTANCE_PER_KM = 3.6;
const INTERCITY_THRESHOLD_KM = 50;
const INCLUDED_WEIGHT_KG = 1;
const PER_EXTRA_KG = 20;
const LOCAL_PER_EXTRA_ITEM = 10;
const INTERCITY_PER_EXTRA_ITEM = 25;
const MIN_PRICE = 100;
const FRAGILE_SURCHARGE = 30;
const REFRIGERATED_SURCHARGE = 50;

const VEHICLE_MULTIPLIERS: Record<VehicleType, number> = {
  BICYCLE: 0.8,
  MOTORCYCLE: 1,
  CAR: 1.3,
  VAN: 1.3,
  TRUCK: 1.3,
};

@Injectable()
export class PricingService {
  calculate(input: PricingInput): PricingBreakdown {
    if (input.distanceKm < 0 || input.totalWeightKg < 0) {
      throw new BadRequestException('Invalid pricing input');
    }

    const baseFee = BASE_FEE;
    const firstTierDistanceKm = Math.min(
      input.distanceKm,
      FIRST_DISTANCE_TIER_KM,
    );
    const additionalDistanceKm = Math.max(
      input.distanceKm - FIRST_DISTANCE_TIER_KM,
      0,
    );
    const distanceCharge =
      firstTierDistanceKm * FIRST_TIER_PER_KM +
      additionalDistanceKm * ADDITIONAL_DISTANCE_PER_KM;
    const weightCharge =
      Math.max(input.totalWeightKg - INCLUDED_WEIGHT_KG, 0) * PER_EXTRA_KG;
    const totalQuantity = input.items.reduce(
      (sum, item) => sum + (item.quantity || 1),
      0,
    );
    const perExtraItem = input.distanceKm > INTERCITY_THRESHOLD_KM
      ? INTERCITY_PER_EXTRA_ITEM
      : LOCAL_PER_EXTRA_ITEM;
    const quantityCharge = Math.max(totalQuantity - 1, 0) * perExtraItem;
    let itemSurcharges = 0;
    for (const item of input.items) {
      const qty = item.quantity || 1;
      if (item.isFragile) itemSurcharges += FRAGILE_SURCHARGE * qty;
      if (item.isRefrigerated) itemSurcharges += REFRIGERATED_SURCHARGE * qty;
    }

    const subtotal =
      baseFee + distanceCharge + weightCharge + quantityCharge + itemSurcharges;
    const regionMultiplier = input.regionMultiplier ?? 1.0;
    const vehicleMultiplier = input.vehicleType
      ? VEHICLE_MULTIPLIERS[input.vehicleType]
      : 1;
    let total = subtotal * regionMultiplier * vehicleMultiplier;

    if (total < MIN_PRICE) total = MIN_PRICE;

    total = Math.round(total * 100) / 100;

    return {
      baseFee,
      distanceCharge: round2(distanceCharge),
      weightCharge: round2(weightCharge),
      quantityCharge: round2(quantityCharge),
      itemSurcharges: round2(itemSurcharges),
      subtotal: round2(subtotal),
      vehicleType: input.vehicleType ?? null,
      vehicleMultiplier,
      regionMultiplier,
      total,
      currency: 'ETB',
    };
  }

  distanceKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
    const R = 6371;
    const dLat = toRad(lat2 - lat1);
    const dLng = toRad(lng2 - lng1);
    const a =
      Math.sin(dLat / 2) ** 2 +
      Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return Math.round(R * c * 100) / 100;
  }

  courierEarning(deliveryFee: number): number {
    return Math.round(deliveryFee * 0.6 * 100) / 100;
  }

  platformFee(deliveryFee: number): number {
    return Math.round(deliveryFee * 0.4 * 100) / 100;
  }
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function toRad(deg: number): number {
  return (deg * Math.PI) / 180;
}
