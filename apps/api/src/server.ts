import Fastify, { type FastifyInstance } from "fastify";
import cors from "@fastify/cors";
import fastifyAuth0 from "@auth0/auth0-fastify";
import { type Config, loadConfig } from "./config/env.js";
import jwtPlugin from "./services/plugins/jwt.js";
import { KubernetesClient } from "./clients/kubernetes/client.js";
import { PrometheusClient } from "./clients/prometheus/client.js";
import { LokiClient } from "./clients/loki/client.js";
import { PostgresClient, RedisClient } from "./clients/data-stores.js";
import { EventBus } from "./events/bus.js";
import { KubernetesMonitorService } from "./services/kubernetes-monitor.js";
import { registerRoutes } from "./routes/index.js";
import type { AppContext } from "./controllers/index.js";
import { startAgentSimulator } from "./services/agent-simulator.js";
import { AgentClient } from "./services/agent-client.js";
import { startIncidentDetector } from "./services/incident-detector.js";
import { startInvestigationRunner } from "./services/investigation-runner.js";
import { ObservabilityService } from "./services/observability-service.js";
import { RemediationPipeline } from "./services/remediation-pipeline.js";
import { MemoryService } from "./services/memory-service.js";
import { createFnLog, createReqId, loggerOptions } from "./logging.js";

export type BuildOptions = {
  config?: Config;
  k8sClient?: KubernetesClient;
  startWatchers?: boolean;
  startSimulator?: boolean;
};

export async function buildServer(
  options: BuildOptions = {}
): Promise<{ app: FastifyInstance; ctx: AppContext }> {
  const config = options.config ?? loadConfig();
  const app = Fastify({
    disableRequestLogging: true,
    genReqId: () => createReqId(),
    logger: loggerOptions(config),
  });

  await app.register(cors, {
    origin: (origin, cb) => {
      const allowed = new Set(
        config.CORS_ORIGIN.split(",").map((s) => s.trim()).filter(Boolean)
      );
      allowed.add("http://localhost:3000");
      allowed.add("http://127.0.0.1:3000");
      if (!origin || allowed.has(origin)) {
        cb(null, true);
        return;
      }
      cb(null, false);
    },
    credentials: true,
    methods: ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Accept", "Authorization"],
  });

  const auth0Configured = Boolean(
    config.AUTH0_DOMAIN &&
      config.AUTH0_CLIENT_ID &&
      config.AUTH0_CLIENT_SECRET &&
      config.SESSION_SECRET
  );

  if (auth0Configured) {
    await app.register(fastifyAuth0, {
      domain: config.AUTH0_DOMAIN!,
      clientId: config.AUTH0_CLIENT_ID!,
      clientSecret: config.AUTH0_CLIENT_SECRET!,
      appBaseUrl: config.APP_BASE_URL,
      sessionSecret: config.SESSION_SECRET!,
      mountRoutes: false,
    });
  } else if (config.NODE_ENV === "production") {
    throw new Error("Missing required Auth0 configuration in production");
  }

  await app.register(jwtPlugin, { config });

  const flog = createFnLog(app.log);
  const k8sClient =
    options.k8sClient ?? new KubernetesClient(config.CLUSTER_ID, app.log);
  if (!options.k8sClient) {
    k8sClient.loadFromKubeConfig();
    flog.info(
      "buildServer",
      k8sClient.connected ? "Loaded kubeconfig" : "Kubeconfig not loaded",
      {
        connected: k8sClient.connected,
        error: k8sClient.lastError,
        cluster: k8sClient.describeCluster(config.NAMESPACE),
      }
    );
    await k8sClient.probe();
    flog.info(
      "buildServer",
      k8sClient.connected ? "Kubernetes reachable" : "Kubernetes unreachable",
      { connected: k8sClient.connected, error: k8sClient.lastError }
    );
  }

  const bus = new EventBus(app.log);
  const k8s = new KubernetesMonitorService(k8sClient, bus, config, app.log);
  const prometheus = PrometheusClient.fromConfig(config, app.log);
  const loki = LokiClient.fromConfig(config, app.log);
  const observability = new ObservabilityService(prometheus, loki, config);
  const postgres = PostgresClient.fromConfig(config, app.log);
  const redis = RedisClient.fromConfig(config, app.log);
  await postgres.connect();
  await redis.connect();
  const memory = new MemoryService(postgres, redis, app.log);
  await memory.start();

  const ctx: AppContext = {
    config,
    k8sClient,
    k8s,
    bus,
    prometheus,
    loki,
    observability,
    postgres,
    redis,
    remediation: new RemediationPipeline(config, k8s, bus, app.log),
    memory,
  };

  await app.register(registerRoutes, { ctx });

  app.addHook("onClose", async () => {
    k8s.stop();
    await postgres.close();
    await redis.close();
  });

  const agent = AgentClient.fromConfig(config, app.log);
  if (options.startWatchers !== false) {
    await k8s.start();
    startIncidentDetector(bus, config, app.log);
    startInvestigationRunner(bus, config, app.log, k8s, agent);
  }
  const simFlag = String(config.ENABLE_AGENT_SIMULATOR ?? "1");
  const simEnabled = !["0", "false"].includes(simFlag);
  if (options.startSimulator !== false && simEnabled) {
    startAgentSimulator(bus, config, app.log);
  }

  flog.info("buildServer", "OpsPilot API ready", {
    cluster: config.CLUSTER_ID,
    namespace: config.NAMESPACE,
    k8sConnected: k8s.connected,
  });

  return { app, ctx };
}

export async function startServer(): Promise<FastifyInstance> {
  const { app, ctx } = await buildServer();
  const flog = createFnLog(app.log);

  const shutdown = async (signal: string) => {
    flog.info("startServer", "Graceful shutdown", { signal });
    try {
      await app.close();
      process.exit(0);
    } catch (err) {
      flog.error("startServer", "Error during shutdown", { err });
      process.exit(1);
    }
  };

  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));

  await app.listen({ port: ctx.config.PORT, host: ctx.config.HOST });
  return app;
}
