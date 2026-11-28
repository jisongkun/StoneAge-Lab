type RuntimeLocation = Pick<Location, "href" | "origin" | "protocol" | "host" | "search">;

// Reject ambiguous forms before URL parsing normalizes them.
function usable(value: string | null): value is string {
  return value !== null && value.length > 0 && !/[\s\\\x00-\x1f\x7f]/.test(value) &&
    !value.startsWith("//") && !/^[a-z][a-z\d+.-]*:\/\/[^/?#]*@/i.test(value);
}

export function resolveRuntimeURLs(location: RuntimeLocation): { assets: string; socket: string } {
  const params = new URLSearchParams(location.search);
  const socketProtocol = location.protocol === "https:" ? "wss:" : "ws:";
  let assets = "/assets/";
  let socket = `${socketProtocol}//${location.host}/ws`;

  const assetValue = params.get("assets");
  if (usable(assetValue)) {
    try {
      const url = new URL(assetValue, location.href);
      if (url.origin === location.origin && !url.username && !url.password && !url.search && !url.hash &&
          (url.protocol === "http:" || url.protocol === "https:")) {
        if (!url.pathname.endsWith("/")) url.pathname += "/";
        assets = url.href;
      }
    } catch { /* Keep the default. */ }
  }

  const socketValue = params.has("debug") ? params.get("ws") : null;
  if (usable(socketValue)) {
    try {
      const url = new URL(socketValue, location.href);
      if (!/^[a-z][a-z\d+.-]*:/i.test(socketValue)) url.protocol = socketProtocol;
      if (url.protocol === socketProtocol && url.host === location.host && !url.username && !url.password && !url.hash) {
        socket = url.href;
      }
    } catch { /* Keep the default. */ }
  }

  return { assets, socket };
}
