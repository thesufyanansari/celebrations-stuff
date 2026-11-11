/**
 * Canonical category taxonomy, slug helpers, and legacy category mapping
 * shared across server SSR, redirects, and sitemap generation.
 */

export interface CategoryDef {
  name: string;
  slug: string;
  blurb: string;
  parentSlug?: string;
  /** Additional legacy/DB category names folded into this primary category archive. */
  aliases?: string[];
}

export interface PrimaryCategoryGroup {
  name: string;
  slug: string;
  blurb: string;
  subcategories: CategoryDef[];
}

export function slugifyCategory(name: string): string {
  return name
    .toLowerCase()
    .trim()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9\s-]/g, "")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
}

export const PRIMARY_TAXONOMY: PrimaryCategoryGroup[] = [
  {
    name: "Fashion",
    slug: "fashion",
    blurb: "Everyday wardrobe staples, seasonal outfits, shoes, bags, and jewelry curated for comfort, quality, and value on Amazon.",
    subcategories: [
      { name: "Women's Fashion", slug: "womens-fashion", blurb: "Versatile everyday pieces, dresses, knitwear, and seasonal wardrobe staples for women.", parentSlug: "fashion" },
      { name: "Men's Fashion", slug: "mens-fashion", blurb: "Reliable menswear essentials, casual shirts, outerwear, and everyday wardrobe upgrades.", parentSlug: "fashion" },
      { name: "Shoes", slug: "shoes", blurb: "Comfortable walking sneakers, boots, loafers, and occasion footwear.", parentSlug: "fashion" },
      { name: "Handbags & Accessories", slug: "handbags-and-accessories", blurb: "Everyday totes, crossbody bags, wallets, and finishing accessories.", parentSlug: "fashion" },
      { name: "Jewelry & Watches", slug: "jewelry-and-watches", blurb: "Minimalist jewelry, giftable necklaces, earrings, and classic everyday watches.", parentSlug: "fashion" },
    ],
  },
  {
    name: "Beauty",
    slug: "beauty",
    blurb: "Thoughtful skincare, makeup, haircare, fragrance, and beauty tool guides focused on products readers actually finish and rebuy.",
    subcategories: [
      { name: "Skincare", slug: "skincare", blurb: "Daily cleansers, moisturizers, serums, and sunscreens worth adding to your routine.", parentSlug: "beauty" },
      { name: "Makeup", slug: "makeup", blurb: "Everyday makeup staples, tinted formulas, lip products, and dependable brushes.", parentSlug: "beauty" },
      { name: "Haircare", slug: "haircare", blurb: "Nourishing shampoos, leave-in treatments, and smoothing products for healthier hair.", parentSlug: "beauty" },
      { name: "Beauty Tools", slug: "beauty-tools", blurb: "Hair dryers, styling brushes, skincare tools, and vanity organizers.", parentSlug: "beauty" },
      { name: "Fragrance", slug: "fragrance", blurb: "Everyday signature scents, discovery sets, and giftable perfumes.", parentSlug: "beauty" },
    ],
  },
  {
    name: "Home & Living",
    slug: "home-and-living",
    blurb: "Practical cookware, kitchen appliances, dining sets, home decor, and organization picks that elevate everyday living.",
    subcategories: [
      { name: "Kitchen & Dining", slug: "kitchen-and-dining", blurb: "Dining tables, tableware, and practical kitchen essentials built for daily meals and hosting.", parentSlug: "home-and-living" },
      { name: "Cookware & Bakeware", slug: "cookware-and-bakeware", blurb: "Stainless steel sets, cast iron skillets, bakeware, and everyday pans that last.", parentSlug: "home-and-living" },
      { name: "Kitchen Appliances", slug: "kitchen-appliances", blurb: "Espresso makers, high-speed blenders, and countertop appliances worth the counter space.", parentSlug: "home-and-living" },
      { name: "Kitchen Tools & Knives", slug: "kitchen-tools-and-knives", blurb: "Cutting boards, prep knives, utensils, and tools that make daily cooking easier.", parentSlug: "home-and-living" },
      { name: "Home Decor", slug: "home-decor", blurb: "Warm lighting, textiles, frames, and timeless home accents.", parentSlug: "home-and-living" },
      { name: "Organization", slug: "organization", blurb: "Pantry bins, closet organizers, and clutter-clearing storage solutions.", parentSlug: "home-and-living" },
      { name: "Bedding & Comfort", slug: "bedding-and-comfort", blurb: "Breathable sheets, supportive pillows, and cozy throws for restful sleep.", parentSlug: "home-and-living" },
      { name: "Home Gadgets", slug: "home-gadgets", blurb: "Helpful home gadgets, smart plugs, and practical everyday upgrades.", parentSlug: "home-and-living" },
    ],
  },
  {
    name: "Gift Guides",
    slug: "gift-guides",
    blurb: "Curated gift ideas organized by recipient, occasion, and budget so you can pick something thoughtful with confidence.",
    subcategories: [
      { name: "Gifts for Her", slug: "gifts-for-her", blurb: "Thoughtful, practical, and memorable gift ideas for women.", parentSlug: "gift-guides" },
      { name: "Gifts for Him", slug: "gifts-for-him", blurb: "Dependable gear, everyday upgrades, and practical gifts for men.", parentSlug: "gift-guides" },
      { name: "Gifts for Mom", slug: "gifts-for-mom", blurb: "Comforting, useful, and meaningful gifts Mom will genuinely enjoy.", parentSlug: "gift-guides" },
      { name: "Gifts for Dad", slug: "gifts-for-dad", blurb: "Kitchen, coffee, tech, and hobby gifts Dad will put right to work.", parentSlug: "gift-guides" },
      { name: "Gifts for Kids", slug: "gifts-for-kids", blurb: "Creative, screen-light, and age-friendly gifts kids stay excited about.", parentSlug: "gift-guides" },
      { name: "Gifts Under $25", slug: "gifts-under-25", blurb: "Small, thoughtful gifts and stocking stuffers under $25.", parentSlug: "gift-guides" },
      { name: "Gifts Under $50", slug: "gifts-under-50", blurb: "High-value gifts under $50 that feel generous without overspending.", parentSlug: "gift-guides" },
      { name: "Gifts Under $100", slug: "gifts-under-100", blurb: "Standout milestone and holiday gifts under $100.", parentSlug: "gift-guides" },
    ],
  },
  {
    name: "Lifestyle",
    slug: "lifestyle",
    blurb: "Travel essentials, wellness gear, tech accessories, and everyday carry items that simplify busy routines.",
    subcategories: [
      { name: "Travel Essentials", slug: "travel-essentials", blurb: "Packing cubes, carry-on gear, and comfort accessories for smoother trips.", parentSlug: "lifestyle" },
      { name: "Fitness & Wellness", slug: "fitness-and-wellness", blurb: "Home workout accessories, hydration bottles, and daily recovery essentials.", parentSlug: "lifestyle" },
      { name: "Tech Accessories", slug: "tech-accessories", blurb: "Chargers, desk accessories, organizers, and practical everyday tech.", parentSlug: "lifestyle" },
      { name: "Everyday Essentials", slug: "everyday-essentials", blurb: "Reliable daily staples that quietly make routines smoother.", parentSlug: "lifestyle" },
    ],
  },
  {
    name: "Seasonal Finds",
    slug: "seasonal-finds",
    blurb: "Timely holiday shopping guides, celebration prep checklists, and seasonal favorites throughout the year.",
    subcategories: [
      { name: "Christmas", slug: "christmas", blurb: "Holiday gift guides, tree and table decor, and festive hosting picks.", parentSlug: "seasonal-finds" },
      { name: "Valentine's Day", slug: "valentines-day", blurb: "Romantic and thoughtful Valentine's Day gift ideas.", parentSlug: "seasonal-finds" },
      { name: "Mother's Day", slug: "mothers-day", blurb: "Meaningful Mother's Day gifts and brunch hosting ideas.", parentSlug: "seasonal-finds" },
      { name: "Father's Day", slug: "fathers-day", blurb: "Practical and memorable Father's Day gift picks.", parentSlug: "seasonal-finds" },
      { name: "Halloween", slug: "halloween", blurb: "Decor, entertaining picks, and autumn celebration finds.", parentSlug: "seasonal-finds" },
      { name: "Thanksgiving", slug: "thanksgiving", blurb: "Serving pieces, kitchen prep tools, and warm table decor for hosting.", parentSlug: "seasonal-finds" },
      { name: "Summer Essentials", slug: "summer-essentials", blurb: "Outdoor dining, travel, and warm-weather favorites.", parentSlug: "seasonal-finds" },
      { name: "Back to School", slug: "back-to-school", blurb: "Dorm, desk, lunchbox, and study essentials for a fresh start.", parentSlug: "seasonal-finds" },
    ],
  },
];

export const ALL_TAXONOMY_CATEGORIES: CategoryDef[] = PRIMARY_TAXONOMY.flatMap((group) => [
  { name: group.name, slug: group.slug, blurb: group.blurb },
  ...group.subcategories,
]);

/** Legacy category names/slugs mapped to canonical target paths (without domain). */
const LEGACY_CATEGORY_REDIRECTS: Record<string, string> = {
  "fashion-and-style": "/category/fashion/",
  "beauty-and-personal-care": "/category/beauty/",
  "lifestyle-and-wellness": "/category/lifestyle/",
  "gifts-and-occasions": "/category/gift-guides/",
  "tech-and-gadgets": "/category/tech-accessories/",
  "trending-finds": "/blog/",
  "womens-clothing": "/category/womens-fashion/",
  "dresses-and-outfits": "/category/womens-fashion/",
  "shoes-and-sneakers": "/category/shoes/",
  "handbags-and-purses": "/category/handbags-and-accessories/",
  "jewelry-and-accessories": "/category/jewelry-and-watches/",
  "seasonal-fashion": "/category/fashion/",
  "affordable-fashion-finds": "/category/fashion/",
  "makeup-and-cosmetics": "/category/makeup/",
  "skincare-products": "/category/skincare/",
  "haircare-and-styling-tools": "/category/haircare/",
  "perfumes-and-fragrances": "/category/fragrance/",
  "beauty-tools-and-accessories": "/category/beauty-tools/",
  "self-care-essentials": "/category/beauty/",
  "bedroom-essentials": "/category/bedding-and-comfort/",
  "home-organization": "/category/organization/",
  "christmas-and-holiday-gifts": "/category/christmas/",
  "smart-home-gadgets": "/category/home-gadgets/",
  "desk-and-office-gadgets": "/category/tech-accessories/",
  "phone-accessories": "/category/tech-accessories/",
  "daily-essentials": "/category/everyday-essentials/",
  "fitness-and-workout-accessories": "/category/fitness-and-wellness/",
};

export function findCategoryBySlugOrName(input: string): CategoryDef | null {
  const normalized = slugifyCategory(input);
  if (!normalized) return null;
  return ALL_TAXONOMY_CATEGORIES.find((c) => c.slug === normalized || slugifyCategory(c.name) === normalized) ?? null;
}

export function resolveLegacyCategoryRedirect(input: string): string | null {
  const normalized = slugifyCategory(input);
  if (!normalized) return null;
  if (LEGACY_CATEGORY_REDIRECTS[normalized]) return LEGACY_CATEGORY_REDIRECTS[normalized];
  const direct = findCategoryBySlugOrName(normalized);
  if (direct) return `/category/${direct.slug}/`;
  return null;
}

export function parentGroupForCategory(cat: CategoryDef): PrimaryCategoryGroup | null {
  if (!cat.parentSlug) {
    return PRIMARY_TAXONOMY.find((g) => g.slug === cat.slug) ?? null;
  }
  return PRIMARY_TAXONOMY.find((g) => g.slug === cat.parentSlug) ?? null;
}

export function matchingCategoryNames(cat: CategoryDef): Set<string> {
  const group = PRIMARY_TAXONOMY.find((g) => g.slug === cat.slug);
  if (group) {
    return new Set([group.name.toLowerCase(), ...group.subcategories.map((s) => s.name.toLowerCase())]);
  }
  return new Set([cat.name.toLowerCase()]);
}

