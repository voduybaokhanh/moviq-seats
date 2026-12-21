import type { ApiResponse } from "./http";

// Browser-side wrapper: unwraps { data } or throws the server's safe error message.
export class ApiClientError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export async function api<T>(
  path: string,
  init?: { method: string; body?: unknown },
): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      method: init?.method,
      headers:
        init?.body === undefined
          ? undefined
          : { "content-type": "application/json" },
      body: init?.body === undefined ? undefined : JSON.stringify(init.body),
    });
  } catch {
    throw new ApiClientError(
      "NETWORK",
      "Could not reach the server. Check your connection.",
    );
  }
  const json = (await res.json().catch(() => null)) as ApiResponse<T> | null;
  if (!json)
    throw new ApiClientError("INTERNAL", "Unexpected response from the server");
  if ("error" in json)
    throw new ApiClientError(json.error.code, json.error.message);
  return json.data;
}
