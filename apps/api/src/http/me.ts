import { Hono } from "hono";
import { toMe } from "./dto.js";
import { requireUser } from "./session.js";
import type { AppEnv } from "./types.js";

export const meRoutes = new Hono<AppEnv>();
meRoutes.use(requireUser);
meRoutes.get("/me", (c) => c.json(toMe(c.get("user"), c.get("deps"))));
