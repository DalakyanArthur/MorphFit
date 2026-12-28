import { request as httpsRequest } from "node:https";

// The OAuth endpoint stalled during TLS 1.3 handshakes from Cloud Functions.
// Keep certificate verification enabled and constrain only this endpoint.
export const yandexFetch: typeof fetch = async (input, init: RequestInit = {}) => {
  const url = new URL(input instanceof Request ? input.url : String(input));
  if (url.href !== "https://ngw.devices.sberbank.ru:9443/api/v2/oauth") {
    return fetch(input, init);
  }
  const headers = Object.fromEntries(new Headers(init.headers).entries());
  const body = init.body == null ? undefined : String(init.body);
  return new Promise<Response>((resolve, reject) => {
    const req = httpsRequest(url, {
      method: init.method || "POST", headers, signal: init.signal ?? undefined,
      minVersion: "TLSv1.2", maxVersion: "TLSv1.2", rejectUnauthorized: true,
    }, res => {
      const chunks: Buffer[] = [];
      let size = 0;
      res.on("data", (chunk: Buffer) => {
        size += chunk.length;
        if (size > 1048576) { res.destroy(new Error("OAuth response too large")); return; }
        chunks.push(chunk);
      });
      res.on("error", reject);
      res.on("end", () => {
        try {
          const responseHeaders = new Headers();
          for (const [key, value] of Object.entries(res.headers)) {
            if (value != null) responseHeaders.set(key, Array.isArray(value) ? value.join(", ") : value);
          }
          resolve(new Response(Buffer.concat(chunks), { status: res.statusCode, headers: responseHeaders }));
        } catch (error) { reject(error); }
      });
    });
    req.on("error", reject);
    if (body !== undefined) req.write(body);
    req.end();
  });
};
