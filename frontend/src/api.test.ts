import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  api,
  getAccessToken,
  setAccessToken,
  uploadPresigned,
} from "./api";

describe("API client", () => {
  let fetchMock: ReturnType<typeof vi.fn<typeof fetch>>;

  beforeEach(() => {
    window.sessionStorage.clear();
    fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("adds the stored bearer token to API requests", async () => {
    setAccessToken("session-token");
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify([]), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );

    await api.get("/projects");

    const call = fetchMock.mock.calls.at(0);
    expect(call).toBeDefined();
    if (!call) throw new Error("Expected an API request");
    expect(call[0]).toBe("/api/projects");
    expect(new Headers(call[1]?.headers).get("Authorization")).toBe(
      "Bearer session-token",
    );
  });

  it("turns FastAPI validation errors into readable API errors", async () => {
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({
          detail: [{ loc: ["body", "project_name"], msg: "Field required" }],
        }),
        {
          status: 422,
          headers: { "Content-Type": "application/json" },
        },
      ),
    );

    await expect(api.post("/projects", {})).rejects.toMatchObject({
      status: 422,
      message: "project_name: Field required",
    });
  });

  it("clears the session token after an unauthorized response", async () => {
    setAccessToken("expired-token");
    fetchMock.mockResolvedValue(new Response(null, { status: 401 }));

    await expect(api.get("/projects")).rejects.toMatchObject({ status: 401 });

    expect(getAccessToken()).toBeNull();
  });

  it("does not send the API bearer token to presigned storage URLs", async () => {
    setAccessToken("session-token");
    fetchMock.mockResolvedValue(new Response(null, { status: 200 }));
    const file = new File(["document"], "notes.txt", { type: "text/plain" });

    await uploadPresigned("https://storage.example/upload", file, {
      "Content-Type": "text/plain",
    });

    const call = fetchMock.mock.calls.at(0);
    expect(call).toBeDefined();
    if (!call) throw new Error("Expected an object-storage request");
    expect(call[0]).toBe("https://storage.example/upload");
    expect(new Headers(call[1]?.headers).get("Authorization")).toBeNull();
  });
});
