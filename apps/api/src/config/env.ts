import { z } from "zod";

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  HOST: z.string().default("0.0.0.0"),
  PORT: z.coerce.number().default(4000),
  NAMESPACE: z.string().default("opspilot"),
  CLUSTER_ID: z.string().default("kind-opspilot"),
  CORS_ORIGIN: z.string().default("http://localhost:3000"),
  DATABASE_URL: z.string().optional(),
  REDIS_URL: z.string().optional(),
  PROMETHEUS_URL: z.string().default("http://localhost:9090"),
  LOKI_URL: z.string().default("http://localhost:3100"),
  AGENT_URL: z.string().default("http://127.0.0.1:8090"),
  MUTATION_NAMESPACES: z.string().optional(),
  ENABLE_EXECUTOR: z.enum(["0", "1", "true", "false"]).optional(),
  VERIFY_TIMEOUT_MS: z.coerce.number().default(60_000),
  VERIFY_POLL_MS: z.coerce.number().default(2_000),
  ENABLE_AGENT_SIMULATOR: z
    .enum(["0", "1", "true", "false"])
    .optional(),
  LOG_LEVEL: z
    .enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"])
    .optional(),
  AUTH0_DOMAIN: z.string().optional(),
  AUTH0_CLIENT_ID: z.string().optional(),
  AUTH0_CLIENT_SECRET: z.string().optional(),
  SESSION_SECRET: z.string().optional(),
  APP_BASE_URL: z.string().default("http://localhost:3000")
});

export type Config = z.infer<typeof envSchema> & {
  LOG_LEVEL: "fatal" | "error" | "warn" | "info" | "debug" | "trace" | "silent";
};

function defaultLogLevel(
  nodeEnv: Config["NODE_ENV"]
): Config["LOG_LEVEL"] {
  if (nodeEnv === "production") return "info";
  if (nodeEnv === "test") return "silent";
  return "debug";
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = envSchema.parse({
    NODE_ENV: env.NODE_ENV,
    HOST: env.HOST,
    PORT: env.PORT,
    NAMESPACE: env.NAMESPACE,
    CLUSTER_ID: env.CLUSTER_ID,
    CORS_ORIGIN: env.CORS_ORIGIN,
    DATABASE_URL: env.DATABASE_URL,
    REDIS_URL: env.REDIS_URL,
    PROMETHEUS_URL: env.PROMETHEUS_URL,
    LOKI_URL: env.LOKI_URL,
    AGENT_URL: env.AGENT_URL,
    MUTATION_NAMESPACES: env.MUTATION_NAMESPACES,
    ENABLE_EXECUTOR: env.ENABLE_EXECUTOR,
    VERIFY_TIMEOUT_MS: env.VERIFY_TIMEOUT_MS,
    VERIFY_POLL_MS: env.VERIFY_POLL_MS,
    ENABLE_AGENT_SIMULATOR: env.ENABLE_AGENT_SIMULATOR,
    LOG_LEVEL: env.LOG_LEVEL,
    AUTH0_DOMAIN: env.AUTH0_DOMAIN,
    AUTH0_CLIENT_ID: env.AUTH0_CLIENT_ID,
    AUTH0_CLIENT_SECRET: env.AUTH0_CLIENT_SECRET,
    SESSION_SECRET: env.SESSION_SECRET,
    APP_BASE_URL: env.APP_BASE_URL
  });
  return {
    ...parsed,
    LOG_LEVEL: parsed.LOG_LEVEL ?? defaultLogLevel(parsed.NODE_ENV),
  };
}

export const config = loadConfig();
