import type { ScannedElement, FormInfo } from "./schema.js";

export type InteractionKind = "search" | "filter" | "sort" | "variant" | "navigation";

export interface InteractionSafety {
  safe: boolean;
  kind: InteractionKind;
  reason: string;
  requiresReview: boolean;
}

const UNSAFE_WORDS = [
  "add to cart",
  "add to bag",
  "buy now",
  "buy",
  "checkout",
  "check out",
  "place order",
  "purchase",
  "pay",
  "payment",
  "login",
  "log in",
  "sign in",
  "sign up",
  "register",
  "create account",
  "delete",
  "remove",
  "unsubscribe",
  "wishlist",
  "favorite",
  "favourite",
  "save",
  "submit order",
  "confirm order",
];

const SEARCH_WORDS = ["search", "query", "find", "look for"];
const SORT_WORDS = ["sort", "order by", "order", "arrange"];
const FILTER_WORDS = [
  "filter",
  "size",
  "color",
  "colour",
  "price",
  "brand",
  "category",
  "material",
  "availability",
  "gender",
];
const VARIANT_WORDS = ["size", "color", "colour", "variant", "style", "fit"];

function textOf(element: ScannedElement): string {
  return [
    element.name,
    element.label,
    element.placeholder,
    element.text,
    element.attributes["aria-label"],
    element.attributes["name"],
    element.attributes["id"],
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
}

export function isUnsafeInteractionText(text: string): boolean {
  const value = text.toLowerCase();
  return UNSAFE_WORDS.some((word) => value.includes(word));
}

export function classifyElementSafety(
  element: ScannedElement,
  pageType: string
): InteractionSafety {
  const haystack = textOf(element);
  if (!element.visible || !element.enabled) {
    return {
      safe: false,
      kind: "navigation",
      reason: "Element is hidden or disabled.",
      requiresReview: false,
    };
  }
  if (element.form?.method?.toLowerCase() === "post") {
    return {
      safe: false,
      kind: "navigation",
      reason: "This form may change server-side data.",
      requiresReview: true,
    };
  }
  if (isUnsafeInteractionText(haystack)) {
    return {
      safe: false,
      kind: "navigation",
      reason: "This control could change data or an account.",
      requiresReview: true,
    };
  }
  if (
    element.role === "searchbox" ||
    element.inputType === "search" ||
    (element.role === "textbox" && SEARCH_WORDS.some((word) => haystack.includes(word)))
  ) {
    return {
      safe: true,
      kind: "search",
      reason: "Search fields can be tested with a read-only query.",
      requiresReview: false,
    };
  }
  if (element.role === "combobox" || element.type === "select") {
    if (pageType === "product_detail" && VARIANT_WORDS.some((word) => haystack.includes(word))) {
      return {
        safe: true,
        kind: "variant",
        reason: "Product variant selection is reversible and does not add to cart.",
        requiresReview: false,
      };
    }
    if (SORT_WORDS.some((word) => haystack.includes(word))) {
      return {
        safe: true,
        kind: "sort",
        reason: "Changing the sort order is read-only.",
        requiresReview: false,
      };
    }
    if (FILTER_WORDS.some((word) => haystack.includes(word))) {
      return {
        safe: true,
        kind: "filter",
        reason: "Changing a filter is read-only.",
        requiresReview: false,
      };
    }
    return {
      safe: false,
      kind: "filter",
      reason: "The effect of this select control is not clear.",
      requiresReview: true,
    };
  }
  if (element.role === "button" && SEARCH_WORDS.some((word) => haystack.includes(word))) {
    return {
      safe: true,
      kind: "search",
      reason: "A search button can be used only as part of a safe search.",
      requiresReview: false,
    };
  }
  return {
    safe: false,
    kind: "navigation",
    reason: "This interaction is not in the safe exploration allowlist.",
    requiresReview: true,
  };
}

export function classifyFormSafety(form: FormInfo): InteractionSafety {
  const method = (form.method || "get").toLowerCase();
  if (method === "post") {
    return {
      safe: false,
      kind: "navigation",
      reason: "POST forms may create or modify server-side data.",
      requiresReview: true,
    };
  }
  return {
    safe: true,
    kind: "search",
    reason: "GET forms are read-only and can be inspected.",
    requiresReview: false,
  };
}
