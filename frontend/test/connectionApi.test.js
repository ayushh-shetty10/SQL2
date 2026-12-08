import test from "node:test";
import assert from "node:assert/strict";
import { recommendDatabaseIndexes } from "../src/api/connectionApi.js";

test("index advisor request posts the current SQL to the selected connection endpoint", async () => {
  const previousFetch = globalThis.fetch;
  let requestUrl;
  let requestOptions;
  globalThis.fetch = async (url, options) => {
    requestUrl = url;
    requestOptions = options;
    return {
      ok: true,
      async json() {
        return { status: "success", recommendations: [] };
      },
    };
  };

  try {
    const response = await recommendDatabaseIndexes("connection/with space", "SELECT * FROM users");
    assert.equal(requestUrl, "/api/connections/connection%2Fwith%20space/query/index-advisor");
    assert.equal(requestOptions.method, "POST");
    assert.equal(requestOptions.credentials, "include");
    assert.deepEqual(JSON.parse(requestOptions.body), { query: "SELECT * FROM users" });
    assert.equal(response.status, "success");
  } finally {
    globalThis.fetch = previousFetch;
  }
});
