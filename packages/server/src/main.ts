import { serve } from "@hono/node-server";
import { z } from "zod";
import app from "./app";

const { PORT, HOST } = z
  .object({
    PORT: z.coerce.number().int().default(4400),
    /** Address to listen on. Every interface by default, as hosts expect. */
    HOST: z.string().optional(),
  })
  .parse(process.env);

serve({ fetch: app.fetch, port: PORT, ...(HOST ? { hostname: HOST } : {}) }, ({ port }) => {
  console.log(`clickvox listening on ${port}`);
});
