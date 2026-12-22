import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import fp from "fastify-plugin";
import { createRemoteJWKSet, jwtVerify, type JWTPayload } from "jose";
import type { Config } from "../../config/env.js";

export interface JwtPluginOptions {
  config: Config;
}

export type AuthUserContext =
  | { mode: "jwt"; payload: JWTPayload }
  | { mode: "session"; user: Record<string, unknown> };

async function jwtPlugin(fastify: FastifyInstance, opts: JwtPluginOptions) {
  const { config } = opts;

  const verifyJwt = config.AUTH0_DOMAIN
    ? (() => {
        const issuer = `https://${config.AUTH0_DOMAIN}/`;
        const jwks = createRemoteJWKSet(
          new URL(`https://${config.AUTH0_DOMAIN}/.well-known/jwks.json`)
        );

        return async (token: string): Promise<JWTPayload> => {
          const { payload } = await jwtVerify(token, jwks, {
            issuer
          });
          return payload;
        };
      })()
    : null;

  fastify.decorate("verifyJwt", async (request: FastifyRequest) => {
    const authHeader = request.headers.authorization;
    if (!authHeader?.startsWith("Bearer ")) {
      throw new Error("Missing Bearer token");
    }
    if (!verifyJwt) {
      throw new Error("JWT verification is not configured");
    }
    const token = authHeader.slice("Bearer ".length).trim();
    return verifyJwt(token);
  });

  fastify.decorate(
    "authenticate",
    async (request: FastifyRequest, reply: FastifyReply) => {
      const authHeader = request.headers.authorization;

      if (authHeader?.startsWith("Bearer ")) {
        try {
          const payload = await fastify.verifyJwt(request);
          request.auth = { mode: "jwt", payload };
          return;
        } catch {
          return reply.code(401).send({ error: "Invalid or expired JWT" });
        }
      }

      const auth0Client = (
        fastify as typeof fastify & { auth0Client?: any }
      ).auth0Client;
      if (!auth0Client) {
        return reply.code(401).send({ error: "Unauthorized" });
      }

      const session = await auth0Client.getSession({ request, reply });
      if (!session) {
        return reply.code(401).send({ error: "Unauthorized" });
      }

      request.auth = { mode: "session", user: session.user };
    }
  );
}

export default fp(jwtPlugin, {
  name: "auth0-jwt-plugin"
});

declare module "fastify" {
  interface FastifyRequest {
    auth?: AuthUserContext;
  }

  interface FastifyInstance {
    verifyJwt: (request: FastifyRequest) => Promise<JWTPayload>;
    authenticate: (
      request: FastifyRequest,
      reply: FastifyReply
    ) => Promise<void>;
  }
}
