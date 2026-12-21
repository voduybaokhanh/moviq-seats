import { AppError } from "./errors";

// Every API response has one of two shapes: { data } or { error: { code, message } }.
export type ApiResponse<T> = { data: T } | { error: { code: string; message: string } };

export function ok<T>(data: T, status = 200): Response {
  return Response.json({ data } satisfies ApiResponse<T>, { status });
}

// Runs a handler body and maps failures to the shared error shape.
// Unknown errors are logged in full but reported to the client as a generic 500.
export async function handle(run: () => Promise<Response> | Response): Promise<Response> {
  try {
    return await run();
  } catch (e) {
    if (e instanceof AppError) {
      return Response.json(
        { error: { code: e.code, message: e.message } } satisfies ApiResponse<never>,
        { status: e.httpStatus },
      );
    }
    console.error("Unhandled API error", e);
    return Response.json(
      { error: { code: "INTERNAL", message: "Something went wrong" } } satisfies ApiResponse<never>,
      { status: 500 },
    );
  }
}

export async function readJson(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    throw new AppError("VALIDATION", "Request body must be valid JSON");
  }
}
