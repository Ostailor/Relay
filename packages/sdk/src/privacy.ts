const hidden = "[REDACTED]";

// Best effort only. Applications know their own sensitive fields and route
// conventions, so they can apply stricter rules with beforeSend.
export function redact(value: string) {
  return (
    value
      // Keep source paths useful for grouping while dropping inline credentials
      // and signed URLs in stack frames, messages and span labels.
      .replace(
        /\b([a-z][a-z0-9+.-]{0,24}:\/\/)[^\s/"'<>?#]*@/gi,
        "$1" + hidden + "@",
      )
      .replace(/(\/[^\s?#"'<>)]*)(?:[?#][^\s"'<>)]*)?/g, "$1")
      .replace(
        /(\/(?:reset[-_]?password|password[-_]?reset|magic[-_]?link|token|invite)\/)[^/\s"'<>)]*/gi,
        "$1" + hidden,
      )
      .replace(/\bBearer[ \t]+[^\s"',;]+/gi, hidden)
      .replace(
        /\b((?:(?:set-)?cookie|authorization)["']?[ \t]*:[ \t]*)[^\r\n]*/gi,
        "$1" + hidden,
      )
      .replace(
        /\b((?:authorization|password|passwd|pwd|api[-_]?key|secret|client[-_]?secret|(?:access[-_]?|refresh[-_]?|id[-_]?)?token|session[-_]?id|cookie)["']?[ \t]*[:=][ \t]*)(?:"(?:\\.|[^"\\\r\n])*"?|'(?:\\.|[^'\\\r\n])*'?|[^\s,;&}]+)/gi,
        "$1" + hidden,
      )
      .replace(/\beyJ[\w-]+\.[\w-]+\.[\w-]+/g, hidden)
      .replace(
        /\b(?:sk_(?:live|test)_|gh[pousr]_|github_pat_|npm_)[\w-]{10,}/g,
        hidden,
      )
  );
}

export function pathname(path: string) {
  try {
    const url = new URL(path, globalThis.location?.href || "http://localhost");
    if (url.protocol !== "http:" && url.protocol !== "https:") return "/";
    return text(url.pathname, 2048, "/");
  } catch {
    return "/";
  }
}

export function text(value: string, max: number, fallback = "") {
  // Bound work on oversized inputs, then cap the cleaned output and repair
  // unpaired surrogates and NULs before PostgreSQL receives the JSON.
  return (
    redact(value.slice(0, max * 2))
      .slice(0, max)
      .replace(/[\u0000\ud800-\udfff]/gu, "�")
      .trim() || fallback
  );
}
