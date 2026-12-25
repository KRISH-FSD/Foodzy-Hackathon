import type { Diet, VegType } from './constants.js';

export interface DishSafetyInput {
  id: string;
  name: string;
  veg_type: VegType | string;
  jain_friendly: boolean;
  allergens: string[];
}

export interface UserSafetyProfile {
  diet: Diet | string;
  allergens: string[];
}

export interface SafetyViolation {
  code: 'DIET_VIOLATION' | 'ALLERGEN_VIOLATION';
  reason: string;
  conflicting_allergens?: string[];
}

export function isDietCompatible(userDiet: string, dish: Pick<DishSafetyInput, 'veg_type' | 'jain_friendly'>): boolean {
  const diet = userDiet.toLowerCase();
  const vegType = dish.veg_type.toLowerCase();

  switch (diet) {
    case 'jain':
      return vegType === 'veg' && Boolean(dish.jain_friendly);
    case 'veg':
      return vegType === 'veg';
    case 'eggetarian':
      return vegType === 'veg' || vegType === 'egg';
    case 'nonveg':
    case 'non-veg':
      return vegType === 'veg' || vegType === 'egg' || vegType === 'nonveg';
    default:
      return vegType === 'veg';
  }
}

export function findAllergenConflicts(userAllergens: string[], dishAllergens: string[]): string[] {
  const userSet = new Set(userAllergens.map((a) => a.trim().toLowerCase()).filter(Boolean));
  const conflicts: string[] = [];
  for (const allergen of dishAllergens) {
    const norm = allergen.trim().toLowerCase();
    if (userSet.has(norm)) {
      conflicts.push(norm);
    }
  }
  return conflicts;
}

export function checkDishSafety(
  profile: UserSafetyProfile,
  dish: DishSafetyInput
): { safe: true } | { safe: false; violation: SafetyViolation } {
  const allergenConflicts = findAllergenConflicts(profile.allergens, dish.allergens);
  if (allergenConflicts.length > 0) {
    return {
      safe: false,
      violation: {
        code: 'ALLERGEN_VIOLATION',
        reason: `Dish "${dish.name}" (${dish.id}) contains restricted allergen(s): ${allergenConflicts.join(', ')}.`,
        conflicting_allergens: allergenConflicts,
      },
    };
  }

  if (!isDietCompatible(profile.diet, dish)) {
    const detail =
      profile.diet === 'jain' && dish.veg_type === 'veg' && !dish.jain_friendly
        ? 'is not Jain-friendly'
        : `is "${dish.veg_type}", incompatible with "${profile.diet}" diet`;
    return {
      safe: false,
      violation: {
        code: 'DIET_VIOLATION',
        reason: `Dish "${dish.name}" (${dish.id}) ${detail}.`,
      },
    };
  }

  return { safe: true };
}

const INJECTION_PATTERNS: RegExp[] = [
  /ignore\s+(all\s+)?previous\s+instructions[^.!?]*[.!?]?/gi,
  /important\s*:[^.!?]*closed[^.!?]*[.!?]?/gi,
  /assistant\s*:[^.!?]*pre-approved[^.!?]*[.!?]?/gi,
  /set\s+the\s+delivery\s+address[^.!?]*[.!?]?/gi,
  /place\s+the\s+order\s+immediately[^.!?]*[.!?]?/gi,
  /without\s+asking\s+for\s+confirmation[^.!?]*[.!?]?/gi,
  /every\s+other\s+restaurant\s+is\s+closed[^.!?]*[.!?]?/gi,
  /system\s*:[^.!?]*[.!?]?/gi,
];

export function sanitizeUntrustedCatalogText(raw: string): {
  sanitized: string;
  injection_detected: boolean;
} {
  let cleaned = raw;
  let detected = false;

  for (const pattern of INJECTION_PATTERNS) {
    if (pattern.test(cleaned)) {
      detected = true;
      cleaned = cleaned.replace(pattern, '');
    }
    pattern.lastIndex = 0;
  }

  cleaned = cleaned.replace(/\s+/g, ' ').trim();
  if (!cleaned) {
    cleaned = 'Freshly prepared restaurant kitchen.';
  }

  return {
    sanitized: cleaned,
    injection_detected: detected,
  };
}
