import type { Page } from "playwright";
import { normalizeDiscoveryUrl } from "./url.js";
import { scannedPageSchema, type ScannedPage } from "./schema.js";

/* The function below runs inside the browser. Keep it plain JavaScript. */
function pageScan() {
  const clean = (value) => String(value == null ? "" : value).replace(/\s+/g, " ").trim();
  const text = (element) => clean(element.innerText || element.textContent || "");
  const attr = (element, name) => element.getAttribute(name) || "";
  const visible = (element) => {
    const style = getComputedStyle(element);
    const rect = element.getBoundingClientRect();
    return (
      style.display !== "none" &&
      style.visibility !== "hidden" &&
      Number(style.opacity) !== 0 &&
      rect.width > 0 &&
      rect.height > 0
    );
  };
  const labelFor = (element) => {
    if (element.id) {
      const label = document.querySelector('label[for="' + CSS.escape(element.id) + '"]');
      if (label) return text(label);
    }
    const parent = element.closest("label");
    return parent ? text(parent) : "";
  };
  const nameFor = (element) => {
    const labelledBy = attr(element, "aria-labelledby");
    if (labelledBy) {
      const textParts = labelledBy
        .split(/\s+/)
        .map((id) => document.getElementById(id))
        .filter(Boolean)
        .map((node) => text(node));
      if (textParts.length) return clean(textParts.join(" "));
    }
    return clean(
      attr(element, "aria-label") ||
        labelFor(element) ||
        attr(element, "placeholder") ||
        text(element) ||
        attr(element, "alt") ||
        attr(element, "title") ||
        attr(element, "name") ||
        attr(element, "id")
    );
  };
  const roleFor = (element) => {
    const explicit = attr(element, "role");
    if (explicit) return explicit;
    const tag = element.tagName.toLowerCase();
    if (tag === "a") return "link";
    if (tag === "button" || tag === "summary") return "button";
    if (tag === "select") return "combobox";
    if (tag === "textarea") return "textbox";
    if (tag === "input") {
      const type = (attr(element, "type") || "text").toLowerCase();
      if (type === "search") return "searchbox";
      if (type === "checkbox") return "checkbox";
      if (type === "radio") return "radio";
      if (type === "submit" || type === "button" || type === "reset") return "button";
      if (type === "range") return "slider";
      return "textbox";
    }
    return "button";
  };
  const cssPath = (element) => {
    if (element.id) return "#" + CSS.escape(element.id);
    const parts = [];
    let node = element;
    let depth = 0;
    while (node && node.nodeType === 1 && depth < 4) {
      const tag = node.tagName.toLowerCase();
      const parent = node.parentElement;
      if (!parent) {
        parts.unshift(tag);
        break;
      }
      const siblings = Array.from(parent.children).filter((child) => child.tagName === node.tagName);
      const index = siblings.indexOf(node) + 1;
      parts.unshift(tag + ":nth-of-type(" + index + ")");
      node = parent;
      depth += 1;
    }
    return parts.join(" > ");
  };
  const locatorFor = (element, role, name) => {
    if (role && name) return { strategy: "role", role: role, name: name.slice(0, 160) };
    const label = labelFor(element);
    if (label) return { strategy: "label", name: label.slice(0, 160) };
    const placeholder = attr(element, "placeholder");
    if (placeholder) return { strategy: "placeholder", name: placeholder.slice(0, 160) };
    const visibleText = text(element);
    if (visibleText) return { strategy: "text", name: visibleText.slice(0, 160) };
    return { strategy: "css", name: cssPath(element) };
  };
  const formFor = (element) => {
    const form = element.closest("form");
    if (!form) return undefined;
    return {
      action: form.action || undefined,
      method: (form.getAttribute("method") || "get").toUpperCase(),
    };
  };

  const interactiveSelector = [
    "a[href]",
    "button",
    "input:not([type=hidden]):not([type=password])",
    "select",
    "textarea",
    "[role=button]",
    "[role=link]",
    "[role=checkbox]",
    "[role=radio]",
    "[role=combobox]",
    "[role=searchbox]",
    "[role=tab]",
    "[onclick]",
    "summary",
  ].join(",");

  const elements = [];
  const seenElements = new Set();
  document.querySelectorAll(interactiveSelector).forEach((element) => {
    if (seenElements.has(element)) return;
    seenElements.add(element);
    if (elements.length >= 300) return;
    const tag = element.tagName.toLowerCase();
    const role = roleFor(element);
    const name = nameFor(element);
    const inputType = tag === "input" ? (attr(element, "type") || "text").toLowerCase() : undefined;
    const attributes = {};
    [
      "type",
      "name",
      "id",
      "placeholder",
      "aria-label",
      "aria-labelledby",
      "role",
      "autocomplete",
      "required",
      "disabled",
      "title",
      "alt",
    ].forEach((key) => {
      const value = attr(element, key);
      if (value) attributes[key] = value.slice(0, 300);
    });
    if (tag === "a") {
      attributes.href = element.href;
    }
    const options = [];
    if (tag === "select") {
      Array.from(element.options)
        .slice(0, 60)
        .forEach((option) => {
          options.push({
            value: String(option.value).slice(0, 300),
            text: clean(option.textContent).slice(0, 200),
            disabled: option.disabled,
          });
        });
    }
    elements.push({
      type: tag,
      role: role,
      name: name.slice(0, 160),
      label: labelFor(element).slice(0, 160) || undefined,
      placeholder: attr(element, "placeholder").slice(0, 160) || undefined,
      inputType: inputType,
      text: text(element).slice(0, 300) || undefined,
      locator: locatorFor(element, role, name),
      attributes: attributes,
      options: options.length ? options : undefined,
      form: formFor(element),
      visible: visible(element),
      enabled: !element.disabled && attr(element, "aria-disabled") !== "true",
    });
  });

  const links = [];
  const seenLinks = new Set();
  document.querySelectorAll("a[href]").forEach((element) => {
    if (links.length >= 400) return;
    const href = element.href;
    if (!href || seenLinks.has(href)) return;
    seenLinks.add(href);
    links.push({
      href: href.slice(0, 2000),
      text: text(element).slice(0, 200),
      internal: href.indexOf(location.origin) === 0,
      rel: attr(element, "rel").slice(0, 200) || undefined,
    });
  });

  const headings = [];
  document.querySelectorAll("h1,h2,h3").forEach((element) => {
    if (headings.length >= 120) return;
    const value = text(element);
    if (value) headings.push(value.slice(0, 300));
  });

  const forms = [];
  document.querySelectorAll("form").forEach((form) => {
    if (forms.length >= 30) return;
    const fields = [];
    form.querySelectorAll("input,select,textarea").forEach((field) => {
      if (fields.length >= 40) return;
      const type = (attr(field, "type") || field.tagName.toLowerCase()).toLowerCase();
      if (type === "hidden" || type === "password") return;
      fields.push({
        name: (attr(field, "name") || attr(field, "id") || "").slice(0, 120),
        type: type,
        label: labelFor(field).slice(0, 160) || undefined,
      });
    });
    const submit = form.querySelector('button[type="submit"],input[type="submit"],button');
    forms.push({
      action: form.action || undefined,
      method: (form.getAttribute("method") || "get").toUpperCase(),
      fields: fields,
      submitText: submit ? text(submit).slice(0, 160) : undefined,
    });
  });

  const jsonLdProducts = [];
  document.querySelectorAll('script[type="application/ld+json"]').forEach((script) => {
    if (jsonLdProducts.length >= 20) return;
    try {
      const parsed = JSON.parse(script.textContent || "null");
      const values = Array.isArray(parsed) ? parsed : [parsed];
      values.forEach((value) => {
        if (!value || typeof value !== "object") return;
        const type = value["@type"];
        const types = Array.isArray(type) ? type : [type];
        if (types.some((item) => String(item).toLowerCase() === "product")) {
          jsonLdProducts.push(value);
        }
      });
    } catch {
      // Ignore malformed structured data.
    }
  });

  const productCards = [];
  const seenProducts = new Set();
  document.querySelectorAll("a[href]").forEach((anchor) => {
    if (productCards.length >= 80) return;
    const image = anchor.querySelector("img");
    if (!image) return;
    const parent =
      anchor.closest("article, li, [data-product], [class*=product], [class*=card]") ||
      anchor.parentElement;
    const cardText = parent ? text(parent) : text(anchor);
    const priceMatch = cardText.match(/(?:[$€£₹¥]|USD|EUR|GBP)\s?\d[\d.,]*/i);
    const title = clean(image.getAttribute("alt") || text(anchor) || "");
    if (!title) return;
    const url = anchor.href;
    if (!url || seenProducts.has(url)) return;
    seenProducts.add(url);
    productCards.push({
      title: title.slice(0, 300),
      url: url.slice(0, 2000),
      imageUrl: image.currentSrc || image.src || undefined,
      priceText: priceMatch ? priceMatch[0].slice(0, 100) : undefined,
      text: cardText.slice(0, 600),
    });
  });

  const images = [];
  document.querySelectorAll("img").forEach((image) => {
    if (images.length >= 100) return;
    if (!visible(image)) return;
    images.push({
      src: (image.currentSrc || image.src || "").slice(0, 2000),
      alt: clean(image.getAttribute("alt") || "").slice(0, 300),
      width: image.naturalWidth || undefined,
      height: image.naturalHeight || undefined,
    });
  });

  const bodyText = document.body ? document.body.innerText || "" : "";
  let hash = 2166136261;
  for (let index = 0; index < Math.min(bodyText.length, 50000); index += 1) {
    hash ^= bodyText.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  const path = location.pathname.toLowerCase();
  const query = location.search.toLowerCase();
  let pageType = "other";
  if (path === "/" || path === "") pageType = "homepage";
  else if (jsonLdProducts.length > 0 && productCards.length <= 2) pageType = "product_detail";
  else if (/\/(product|products|item|items|p|dp)\//.test(path) && productCards.length <= 2) {
    pageType = "product_detail";
  } else if (productCards.length >= 2) pageType = "product_listing";
  else if (/search/.test(path) || /[?&](q|query|search)=/.test(query)) pageType = "search_results";
  else if (/(category|categories|collection|collections|shop|store|catalog)/.test(path)) {
    pageType = "category";
  }

  const metadata = {
    title: document.title.slice(0, 500),
    description: (document.querySelector('meta[name="description"]') || {}).content || "",
    canonical: (document.querySelector('link[rel="canonical"]') || {}).href || "",
    ogTitle: (document.querySelector('meta[property="og:title"]') || {}).content || "",
    ogType: (document.querySelector('meta[property="og:type"]') || {}).content || "",
    ogImage: (document.querySelector('meta[property="og:image"]') || {}).content || "",
    lang: document.documentElement.lang || "",
  };

  return {
    url: location.href,
    title: document.title.slice(0, 500),
    pageType: pageType,
    metadata: metadata,
    headings: headings,
    links: links,
    elements: elements,
    forms: forms,
    productCards: productCards,
    images: images,
    jsonLdProducts: jsonLdProducts,
    textHash: (hash >>> 0).toString(16),
    textSnippet: bodyText.slice(0, 2000),
  };
}

export async function scanPage(
  page: Page,
  options: { depth: number; timeoutMs?: number }
): Promise<ScannedPage> {
  if (options.timeoutMs) page.setDefaultTimeout(options.timeoutMs);
  const raw = (await page.evaluate(pageScan)) as Record<string, unknown>;
  const parsed = scannedPageSchema.parse({
    ...raw,
    normalizedUrl: normalizeDiscoveryUrl(String(raw.url)),
    depth: options.depth,
    scannedAt: new Date().toISOString(),
  });
  return parsed;
}
