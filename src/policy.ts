// Intentionally small. This tool is for disposable local builds and test data.
const sensitive =
  /(?:^|[-_])(?:key|api[_-]?key|token|password|pass|auth|secret|jwt|authorization|access[_-]?token|code|session|signature|sig)(?:$|[-_])/i;

export function parseURL(raw: string, base?: string): URL | undefined {
  try {
    return new URL(raw, base);
  } catch {
    return undefined;
  }
}

export function localURL(raw: string): URL {
  if (raw.length > 2048) throw new Error("URL is too long.");
  const value = raw.trim();
  const url = parseURL(/^https?:\/\//i.test(value) ? value : "http://" + value);
  if (
    !url ||
    !["http:", "https:"].includes(url.protocol) ||
    !["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) ||
    url.username ||
    url.password
  ) {
    throw new Error("Use a local HTTP(S) URL such as http://localhost:3000 without credentials.");
  }
  if (
    [...url.searchParams.keys()].some((key) => sensitive.test(key)) ||
    /(?:token|secret|password)=/i.test(url.hash)
  ) {
    throw new Error("Use a test URL without credentials or secret query parameters.");
  }
  return url;
}

export function routeName(raw: string, start: URL): string {
  const url = parseURL(raw);
  if (!url || url.origin !== start.origin) return "[outside the app]";
  const prefix = start.pathname.replace(/\/$/, "");
  const path =
    url.pathname === start.pathname || url.pathname === prefix
      ? "/"
      : url.pathname.startsWith(prefix + "/")
        ? url.pathname.slice(prefix.length)
        : url.pathname;
  for (const key of [...url.searchParams.keys()]) {
    if (sensitive.test(key)) url.searchParams.set(key, "…");
  }
  url.searchParams.sort();
  const hash = /(?:token|secret|password)=/i.test(url.hash) ? "#…" : url.hash;
  return sanitize(path + url.search + hash, 480);
}

export const textLimit = 220;

export function sanitize(raw: string, size = textLimit): string {
  return raw
    .replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, " ")
    .replace(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, "[email]")
    .replace(/\b(?:sk[-_]|gh[pousr]_|github_pat_|eyJ)[\w.-]{12,}/gi, "[redacted]")
    .replace(
      /((?:token|password|secret|api[-_]?key|authorization)\s*[:=]\s*)(?:bearer\s+)?[^\s&]+/gi,
      "$1[redacted]"
    )
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, size);
}

export function requestPolicy(method: string, url: string, origin: string): string | undefined {
  const to = parseURL(url);
  if (!to || to.origin !== origin || !["http:", "https:"].includes(to.protocol) || to.username || to.password)
    return "Off-origin request";
  if (!["GET", "HEAD"].includes(method)) return `Blocked ${method.slice(0, 20)} request`;
  return undefined;
}

// A denylist reduces accidents. It cannot infer the side effects of arbitrary JavaScript or GETs.
const risky =
  /\b(?:delete|remove|destroy|trash|wipe|erase|clear all|reset|purge|drop|cancel subscription|sign[ -]?out|log[ -]?out|unsubscribe|revoke|archive|disconnect|terminate|uninstall|pay(?:ment)?|buy|purchase|place order|confirm|order now|subscribe|transfer|send|submit|post|publish|merge|deploy|invite|upload|download|export|email|call|book now|save changes)\b/i;
const localized =
  /(?<![\p{L}\d])(?:eliminar|borrar|supprimer|löschen|entfernen|usuń|usun|wyloguj|pagar|comprar)(?![\p{L}\d])|删除|移除|支付|购买|退出登录|削除|購入|결제|삭제|удалить/iu;

export function riskyAction(...values: (string | undefined)[]): boolean {
  const text = values
    .filter(Boolean)
    .join(" ")
    .replace(/[_/.-]+/g, " ");
  return risky.test(text) || localized.test(text);
}
