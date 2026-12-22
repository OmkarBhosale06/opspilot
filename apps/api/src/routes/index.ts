import { type FastifyPluginAsync } from "fastify";
import { registerControllers, type AppContext } from "../controllers/index.js";
import { registerHttpLogging } from "../middleware/http-log.js";
import fastifyAuth0 from '@auth0/auth0-fastify';

export const registerRoutes: FastifyPluginAsync<{ ctx: AppContext }> = async (
  app,
  opts
) => {
  // app.register(fastifyAuth0,{
  //   domain: opts.ctx.config.AUTH0_DOMAIN,
  //   clientSecret:opts.ctx.config.auth0ClientSecret,
  //   audience: opts.ctx.config.auth0Audience,
  // });
  
  registerHttpLogging(app);
  app.get("/auth0/me", async (request, reply) => {
    const auth0Client = (app as typeof app & { auth0Client?: any }).auth0Client;
    if (!auth0Client) {
      return reply.code(501).send({ error: "Auth0 not configured" });
    }
    const session = await auth0Client.getSession({ request, reply });
    if (!session) {
      return { authenticated: false, loginUrl: "/auth/login" };
    }
    return { authenticated: true, user: session.user };
  });
  
  registerControllers(app, opts.ctx);
};
