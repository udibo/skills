import { createHash, randomBytes, randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { once } from "node:events";
import { exportJWK, generateKeyPair, SignJWT } from "jose";

const random = () => randomBytes(32).toString("base64url");
const algorithm = "ES256";
const client = "store";
const audience = "https://orders.example.test";

export async function listen(server) {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return "http://127.0.0.1:" + server.address().port;
}

export async function startProvider(origin) {
  const { publicKey, privateKey } = await generateKeyPair(algorithm);
  const secondary = await generateKeyPair(algorithm);
  const key = { ...await exportJWK(publicKey), kid: randomUUID(), use: "sig", alg: algorithm };
  const secret = random();
  const sub = "reader-" + randomUUID();
  const callback = origin + "/auth/callback";
  const codes = new Map();
  const issued = new Set();
  const activeAccessTokens = new Set();
  let exchanges = 0;

  function token(claims, type, signingKey = privateKey) {
    return new SignJWT(claims)
      .setProtectedHeader({ alg: algorithm, kid: key.kid, typ: type })
      .setIssuedAt().setJti(randomUUID()).setExpirationTime(claims.exp ?? "5m")
      .sign(signingKey);
  }

  function access(extra = {}, trusted = true) {
    return token({
      iss: issuer, sub, aud: audience, client_id: client, scope: "orders:read", ...extra,
    }, "at+jwt", trusted ? privateKey : secondary.privateKey);
  }

  async function handle(req, res) {
    const { pathname, searchParams: params } = new URL(req.url, issuer);
    const send = (body, status = 200) => {
      res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
      res.end(JSON.stringify(body));
    };
    if (pathname === "/.well-known/openid-configuration" ||
        pathname === "/.well-known/oauth-authorization-server") {
      return send({
        issuer, authorization_endpoint: issuer + "/authorize", token_endpoint: issuer + "/token",
        userinfo_endpoint: issuer + "/userinfo", jwks_uri: issuer + "/jwks",
        revocation_endpoint: issuer + "/revoke",
        scopes_supported: ["openid", "profile", "orders:read"],
        grant_types_supported: ["authorization_code"], response_types_supported: ["code"],
        code_challenge_methods_supported: ["S256"], subject_types_supported: ["public"],
        token_endpoint_auth_methods_supported: ["client_secret_basic", "client_secret_post"],
        id_token_signing_alg_values_supported: [algorithm],
        authorization_response_iss_parameter_supported: true,
      });
    }
    if (pathname === "/jwks") return send({ keys: [key] });
    if (pathname === "/authorize" && req.method === "GET") {
      const scope = params.get("scope") ?? "";
      if (params.get("redirect_uri") !== callback || params.get("client_id") !== client ||
          params.get("response_type") !== "code" || !params.get("state") ||
          params.get("code_challenge_method") !== "S256" ||
          !/^[A-Za-z0-9_-]{43}$/.test(params.get("code_challenge") ?? "")) {
        return send({ error: "invalid_request" }, 400);
      }
      const scopes = new Set(scope.split(" "));
      if (!scopes.has("openid") || [...scopes].some(s => !["openid", "profile"].includes(s))) {
        return send({ error: "invalid_scope" }, 400);
      }
      const code = random();
      codes.set(code, params);
      const query = new URLSearchParams({ code, state: params.get("state"), iss: issuer });
      res.writeHead(302, { Location: callback + "?" + query, "Cache-Control": "no-store" });
      return res.end();
    }
    if ((pathname === "/token" || pathname === "/revoke") && req.method === "POST") {
      let body = "";
      for await (const bytes of req) {
        if (body.length + bytes.length > 8192) return send({ error: "invalid_request" }, 400);
        body += bytes;
      }
      const form = new URLSearchParams(body);
      const basic = "Basic " + Buffer.from(client + ":" + secret).toString("base64");
      const valid = req.headers.authorization
        ? req.headers.authorization === basic && !form.has("client_secret")
        : form.get("client_id") === client && form.get("client_secret") === secret;
      if (!valid) return send({ error: "invalid_client" }, 401);
      if (pathname === "/revoke") {
        activeAccessTokens.delete(form.get("token"));
        return send({});
      }
      const request = codes.get(form.get("code"));
      codes.delete(form.get("code"));
      const verifier = form.get("code_verifier") ?? "";
      if (!request || form.get("grant_type") !== "authorization_code" ||
          form.get("redirect_uri") !== callback || !/^[A-Za-z0-9._~-]{43,128}$/.test(verifier) ||
          createHash("sha256").update(verifier).digest("base64url") !== request.get("code_challenge")) {
        return send({ error: "invalid_grant" }, 400);
      }
      const nonce = request.get("nonce");
      const scope = request.get("scope");
      const accessToken = await access({ scope });
      const idToken = await token({
        iss: issuer, sub, aud: client, name: "Morgan Sample", ...(nonce ? { nonce } : {}),
      }, "JWT");
      issued.add(idToken);
      issued.add(accessToken);
      activeAccessTokens.add(accessToken);
      exchanges++;
      return send({ access_token: accessToken, id_token: idToken, scope, expires_in: 300, token_type: "Bearer" });
    }
    if (pathname === "/userinfo" && activeAccessTokens.has(req.headers.authorization?.slice(7))) {
      return send({ sub, name: "Morgan Sample" });
    }
    return send({}, 404);
  }

  const server = createServer((req, res) => {
    handle(req, res).catch(() => { res.writeHead(500); res.end(); });
  });
  const issuer = await listen(server);
  return {
    issuer, sub, access, issued,
    exchanges: () => exchanges,
    env: {
      ISSUER: issuer, AUDIENCE: audience, ORIGIN: origin,
      PORT: new URL(origin).port, AUTH_CLIENT_SECRET: secret, SESSION_SECRET: random(),
    },
    close() {
      server.close();
      server.closeAllConnections();
    },
  };
}
