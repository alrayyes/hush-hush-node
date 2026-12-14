import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { APIError, Client } from "../../src/index.js";
import { createFakeFetch } from "./fake-fetch.js";

const ENV_VAR = "HUSH_HUSH_API_KEY";
const READ_ENV_VAR = "HUSH_HUSH_READ_TOKEN";

describe("Client construction", () => {
  const original = process.env[ENV_VAR];
  const originalRead = process.env[READ_ENV_VAR];

  afterEach(() => {
    if (original === undefined) delete process.env[ENV_VAR];
    else process.env[ENV_VAR] = original;
    if (originalRead === undefined) delete process.env[READ_ENV_VAR];
    else process.env[READ_ENV_VAR] = originalRead;
  });

  it("uses HUSH_HUSH_API_KEY from the environment when no credential is given", async () => {
    process.env[ENV_VAR] = "env-token";
    const { fetch, requests } = createFakeFetch([
      { status: 201, body: JSON.stringify({ slug: "x" }) },
    ]);
    const client = new Client("https://hush-hush.test", { fetch });

    await client.createObject("x", new Uint8Array([1]));

    expect(requests[0]?.headers.get("authorization")).toBe("Bearer env-token");
  });

  it("uses an explicit credential over the environment variable", async () => {
    process.env[ENV_VAR] = "env-token";
    const { fetch, requests } = createFakeFetch([
      { status: 201, body: JSON.stringify({ slug: "x" }) },
    ]);
    const client = new Client("https://hush-hush.test", { apiKey: "explicit-token", fetch });

    await client.createObject("x", new Uint8Array([1]));

    expect(requests[0]?.headers.get("authorization")).toBe("Bearer explicit-token");
  });

  it("uses HUSH_HUSH_READ_TOKEN from the environment when no read credential is given", async () => {
    delete process.env[ENV_VAR];
    process.env[READ_ENV_VAR] = "env-read-token";
    const { fetch, requests } = createFakeFetch([{ status: 200, body: new Uint8Array([1]) }]);
    const client = new Client("https://hush-hush.test", { fetch });

    await client.getObject("my-object");

    expect(requests[0]?.headers.get("authorization")).toBe("Bearer env-read-token");
  });

  it("uses an explicit read credential over the environment variable", async () => {
    delete process.env[ENV_VAR];
    process.env[READ_ENV_VAR] = "env-read-token";
    const { fetch, requests } = createFakeFetch([{ status: 200, body: new Uint8Array([1]) }]);
    const client = new Client("https://hush-hush.test", {
      readToken: "explicit-read-token",
      fetch,
    });

    await client.getObject("my-object");

    expect(requests[0]?.headers.get("authorization")).toBe("Bearer explicit-read-token");
  });
});

describe("Typed resource operations", () => {
  beforeEach(() => {
    delete process.env[ENV_VAR];
    delete process.env[READ_ENV_VAR];
  });

  it("sends a typed create request and returns a typed response", async () => {
    const { fetch, requests } = createFakeFetch([
      { status: 201, body: JSON.stringify({ slug: "my-object", used_by: ["repo/a"] }) },
    ]);
    const client = new Client("https://hush-hush.test", { apiKey: "token", fetch });

    const result = await client.createObject("my-object", new Uint8Array([1, 2, 3]), {
      usedBy: ["repo/a"],
    });

    expect(result).toEqual({ slug: "my-object", used_by: ["repo/a"] });
    expect(requests[0]?.method).toBe("POST");
    expect(JSON.parse(requests[0]?.body ?? "{}")).toEqual({
      slug: "my-object",
      value: Buffer.from([1, 2, 3]).toString("base64"),
      used_by: ["repo/a"],
    });
  });

  it("returns the raw sealed bytes from get, not a JSON-decoded value", async () => {
    const sealed = new Uint8Array([0xde, 0xad, 0xbe, 0xef]);
    const { fetch } = createFakeFetch([{ status: 200, body: sealed }]);
    const client = new Client("https://hush-hush.test", { fetch });

    const result = await client.getObject("my-object");

    expect(result).toEqual(sealed);
  });

  it("sends no Authorization header when no credential is configured", async () => {
    delete process.env[ENV_VAR];
    delete process.env[READ_ENV_VAR];
    const { fetch, requests } = createFakeFetch([{ status: 200, body: new Uint8Array([1]) }]);
    const client = new Client("https://hush-hush.test", { fetch });

    await client.getObject("my-object");

    expect(requests[0]?.headers.has("authorization")).toBe(false);
  });

  it("uses the write apiKey as the read credential when both are configured", async () => {
    delete process.env[READ_ENV_VAR];
    const { fetch, requests } = createFakeFetch([{ status: 200, body: new Uint8Array([1]) }]);
    const client = new Client("https://hush-hush.test", {
      apiKey: "write-token",
      readToken: "read-token",
      fetch,
    });

    await client.getObject("my-object");

    expect(requests[0]?.headers.get("authorization")).toBe("Bearer write-token");
  });

  it("falls back to the read token when no write apiKey is configured", async () => {
    delete process.env[ENV_VAR];
    delete process.env[READ_ENV_VAR];
    const { fetch, requests } = createFakeFetch([{ status: 200, body: new Uint8Array([1]) }]);
    const client = new Client("https://hush-hush.test", { readToken: "read-token", fetch });

    await client.getObject("my-object");

    expect(requests[0]?.headers.get("authorization")).toBe("Bearer read-token");
  });

  it("attaches X-Caller per call, not client-wide", async () => {
    const { fetch, requests } = createFakeFetch([
      { status: 200, body: new Uint8Array([1]) },
      { status: 200, body: new Uint8Array([1]) },
    ]);
    const client = new Client("https://hush-hush.test", { fetch });

    await client.getObject("my-object", { caller: "repo/a" });
    await client.getObject("my-object");

    expect(requests[0]?.headers.get("x-caller")).toBe("repo/a");
    expect(requests[1]?.headers.has("x-caller")).toBe(false);
  });

  it("queries the used-by endpoint", async () => {
    const { fetch, requests } = createFakeFetch([
      { status: 200, body: JSON.stringify({ used_by: ["repo/a"] }) },
    ]);
    const client = new Client("https://hush-hush.test", { fetch });

    const result = await client.getObjectUsedBy("my-object");

    expect(result).toEqual({ used_by: ["repo/a"] });
    expect(requests[0]?.url).toBe("https://hush-hush.test/objects/my-object/used-by");
  });

  it("sends the API key on the used-by call", async () => {
    const { fetch, requests } = createFakeFetch([
      { status: 200, body: JSON.stringify({ used_by: [] }) },
    ]);
    const client = new Client("https://hush-hush.test", { apiKey: "api-key", fetch });

    await client.getObjectUsedBy("my-object");

    expect(requests[0]?.headers.get("authorization")).toBe("Bearer api-key");
  });

  it("sends the read token on the used-by call when there is no API key", async () => {
    const { fetch, requests } = createFakeFetch([
      { status: 200, body: JSON.stringify({ used_by: [] }) },
    ]);
    const client = new Client("https://hush-hush.test", { readToken: "read-token", fetch });

    await client.getObjectUsedBy("my-object");

    expect(requests[0]?.headers.get("authorization")).toBe("Bearer read-token");
  });

  it("surfaces the server's 401 on used-by when no credential is set", async () => {
    const { fetch, requests } = createFakeFetch([
      { status: 401, body: JSON.stringify({ error: "missing or invalid bearer token" }) },
    ]);
    const client = new Client("https://hush-hush.test", { fetch });

    await expect(client.getObjectUsedBy("my-object")).rejects.toMatchObject({ status: 401 });
    expect(requests[0]?.headers.has("authorization")).toBe(false);
  });
});

describe("Health, update, and delete", () => {
  it("reports the server as up", async () => {
    const { fetch } = createFakeFetch([{ status: 200, body: JSON.stringify({ status: "ok" }) }]);
    const client = new Client("https://hush-hush.test", { fetch });

    expect(await client.health()).toEqual({ status: "ok" });
  });

  it("replaces an object's value", async () => {
    const { fetch, requests } = createFakeFetch([
      { status: 200, body: JSON.stringify({ slug: "my-object" }) },
    ]);
    const client = new Client("https://hush-hush.test", { apiKey: "token", fetch });

    const result = await client.updateObject("my-object", new Uint8Array([9]));

    expect(result).toEqual({ slug: "my-object" });
    expect(requests[0]?.method).toBe("PUT");
  });

  it("deletes an object", async () => {
    const { fetch, requests } = createFakeFetch([{ status: 204 }]);
    const client = new Client("https://hush-hush.test", { apiKey: "token", fetch });

    await client.deleteObject("my-object");

    expect(requests[0]?.method).toBe("DELETE");
  });
});

describe("Audit log query", () => {
  it("sends filters as query parameters and returns the matching entries", async () => {
    const entries = [{ object_id: "my-object", action: "read", timestamp: "2026-01-01T00:00:00Z" }];
    const { fetch, requests } = createFakeFetch([{ status: 200, body: JSON.stringify(entries) }]);
    const client = new Client("https://hush-hush.test", { fetch });

    const result = await client.queryAuditLog({ objectId: "my-object", caller: "repo/a" });

    expect(result).toEqual(entries);
    const url = new URL(requests[0]?.url ?? "");
    expect(url.searchParams.get("object_id")).toBe("my-object");
    expect(url.searchParams.get("caller")).toBe("repo/a");
  });

  it("sends the API key", async () => {
    const { fetch, requests } = createFakeFetch([{ status: 200, body: "[]" }]);
    const client = new Client("https://hush-hush.test", { apiKey: "token", fetch });

    await client.queryAuditLog();

    expect(requests[0]?.headers.get("authorization")).toBe("Bearer token");
  });

  it("never sends a read token, and rejects with the server's 401", async () => {
    vi.stubEnv("HUSH_HUSH_API_KEY", undefined);
    onTestFinished(() => {
      vi.unstubAllEnvs();
    });
    const { fetch, requests } = createFakeFetch([
      { status: 401, body: JSON.stringify({ error: "unauthorized" }) },
    ]);
    const client = new Client("https://hush-hush.test", { readToken: "read-token", fetch });

    await expect(client.queryAuditLog()).rejects.toMatchObject({ status: 401 });
    expect(requests[0]?.headers.has("authorization")).toBe(false);
  });
});

describe("Consumer registry", () => {
  it("lists consumer names with no filter", async () => {
    const { fetch, requests } = createFakeFetch([
      { status: 200, body: JSON.stringify(["homelab/vps-docker", "repo/a"]) },
    ]);
    const client = new Client("https://hush-hush.test", { apiKey: "token", fetch });

    const result = await client.listConsumers();

    expect(result).toEqual(["homelab/vps-docker", "repo/a"]);
    expect(requests[0]?.headers.get("authorization")).toBe("Bearer token");
    expect(new URL(requests[0]?.url ?? "").search).toBe("");
  });

  it("lists a page of consumers, some with a registered key and some without", async () => {
    const page = {
      consumers: [
        { name: "homelab/vps-docker", secret_count: 3, public_key: "age1examplekey" },
        { name: "repo/a", secret_count: 1 },
      ],
      total: 2,
    };
    const { fetch, requests } = createFakeFetch([{ status: 200, body: JSON.stringify(page) }]);
    const client = new Client("https://hush-hush.test", { apiKey: "token", fetch });

    const result = await client.listConsumers({ q: "a", page: 1, pageSize: 10 });

    expect(result).toEqual(page);
    const url = new URL(requests[0]?.url ?? "");
    expect(url.searchParams.get("q")).toBe("a");
    expect(url.searchParams.get("page")).toBe("1");
    expect(url.searchParams.get("page_size")).toBe("10");
  });

  it("adds a consumer", async () => {
    const { fetch, requests } = createFakeFetch([
      { status: 201, body: JSON.stringify({ name: "homelab/new-device", secret_count: 0 }) },
    ]);
    const client = new Client("https://hush-hush.test", { apiKey: "token", fetch });

    const result = await client.addConsumer("homelab/new-device");

    expect(result).toEqual({ name: "homelab/new-device", secret_count: 0 });
    expect(requests[0]?.method).toBe("POST");
    expect(JSON.parse(requests[0]?.body ?? "{}")).toEqual({ name: "homelab/new-device" });
  });

  it("registers a consumer's public key without renaming it", async () => {
    const { fetch, requests } = createFakeFetch([
      {
        status: 200,
        body: JSON.stringify({
          name: "homelab/vps-docker",
          secret_count: 3,
          public_key: "age1examplekey",
        }),
      },
    ]);
    const client = new Client("https://hush-hush.test", { apiKey: "token", fetch });

    const result = await client.updateConsumer("homelab/vps-docker", {
      publicKey: "age1examplekey",
    });

    expect(result.public_key).toBe("age1examplekey");
    expect(requests[0]?.method).toBe("PATCH");
    expect(JSON.parse(requests[0]?.body ?? "{}")).toEqual({ public_key: "age1examplekey" });
    // Sent unencoded, not URL-escaped, even though the name contains "/".
    expect(requests[0]?.url).toBe("https://hush-hush.test/consumers/homelab/vps-docker");
  });

  it("deletes a consumer", async () => {
    const { fetch, requests } = createFakeFetch([{ status: 204 }]);
    const client = new Client("https://hush-hush.test", { apiKey: "token", fetch });

    await client.deleteConsumer("homelab/vps-docker");

    expect(requests[0]?.method).toBe("DELETE");
    expect(requests[0]?.url).toBe("https://hush-hush.test/consumers/homelab/vps-docker");
  });
});

describe("Typed error mapping", () => {
  it("raises a typed error with status and parsed body for a non-retryable 4xx", async () => {
    const { fetch } = createFakeFetch([
      { status: 404, body: JSON.stringify({ error: "unknown object" }) },
    ]);
    const client = new Client("https://hush-hush.test", { fetch });

    const error: unknown = await client.getObject("missing").catch((err: unknown) => err);

    expect(error).toBeInstanceOf(APIError);
    expect(error).toMatchObject({ status: 404, apiMessage: "unknown object" });
  });

  it("raises a typed 401 when a get has no valid credential", async () => {
    const { fetch } = createFakeFetch([
      {
        status: 401,
        body: JSON.stringify({ error: "missing or invalid bearer token or session" }),
      },
    ]);
    const client = new Client("https://hush-hush.test", { fetch });

    const error: unknown = await client.getObject("my-object").catch((err: unknown) => err);

    expect(error).toBeInstanceOf(APIError);
    expect(error).toMatchObject({ status: 401 });
  });
});

describe("Audit log paging", () => {
  it("sends every paging, sorting and actor parameter", async () => {
    const { fetch, requests } = createFakeFetch([{ status: 200, body: "[]" }]);
    const client = new Client("https://hush-hush.test", { apiKey: "token", fetch });

    await client.queryAuditLog({
      actor: "admin",
      limit: 500,
      after: 10,
      before: 90,
      sort: "action",
      order: "desc",
      cursor: 42,
    });

    expect(new URL(requests[0]?.url ?? "").searchParams.toString()).toBe(
      "actor=admin&after=10&before=90&sort=action&order=desc&cursor=42&limit=500",
    );
  });

  it("sends a zero after rather than dropping it", async () => {
    const { fetch, requests } = createFakeFetch([{ status: 200, body: "[]" }]);
    const client = new Client("https://hush-hush.test", { apiKey: "token", fetch });

    await client.queryAuditLog({ after: 0 });

    expect(requests[0]?.url).toBe("https://hush-hush.test/audit-log?after=0");
  });
});
