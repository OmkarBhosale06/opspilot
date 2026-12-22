import fastifyAuth0 from '@auth0/auth0-fastify';
import { FastifyRequest } from 'fastify';
import { AppContext } from '../controllers/index.js';

export const requireAuth = (req: Request, app: FastifyRequest, opts: AppContext) => {
    if (app.auth0Client) {
        return app.auth0Client;
    }
}