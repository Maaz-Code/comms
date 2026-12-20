import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import test from "node:test";
import next from "next";

test("the production attachment API loads and rejects unsigned requests with JSON", async t => {
    // Exercise Firebase Admin startup without credentials or access to live services.
    const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
    Object.assign(process.env, {
        NODE_ENV: "production",
        FIREBASE_PROJECT_ID: "demo-comms",
        FIREBASE_CLIENT_EMAIL: "test@example.com",
        FIREBASE_PRIVATE_KEY: privateKey.export({ type: "pkcs8", format: "pem" }),
        BLOB_STORE_ID: "test-store",
    });
    const app = next({ dev: false, hostname: "127.0.0.1" });
    t.after(() => app.close());
    await app.prepare();
    const server = createServer(app.getRequestHandler());
    server.listen(0, "127.0.0.1");
    t.after(() => server.close());
    await once(server, "listening");

    const url = `http://127.0.0.1:${server.address().port}/api/attachments`;
    for (const [method, status] of [["GET", 405], ["POST", 401]]) {
        const response = await fetch(url, { method, signal: AbortSignal.timeout(10000) });
        assert.equal(response.status, status, method);
        assert.match(response.headers.get("content-type"), /^application\/json/);
        assert.ok((await response.json()).error);
    }
});
