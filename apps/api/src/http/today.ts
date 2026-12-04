import { setDayEnergy } from "@nutstash/db";
import { energySchema, todaySchema } from "@nutstash/shared";
import { Hono, type Context } from "hono";
import { z } from "zod";
import { today } from "../services/now.js";
import { loadToday, planDay, swapPick } from "../services/plan.js";
import { toTask } from "./dto.js";
import { requireUser } from "./session.js";
import type { AppEnv } from "./types.js";

export const todayRoutes = new Hono<AppEnv>();
todayRoutes.use(requireUser);

const clock = (c: Context<AppEnv>) => c.get("deps").now?.() ?? new Date();

async function respond(
  c: Context<AppEnv>,
  picks: Awaited<ReturnType<typeof planDay>>,
  energy: string | null,
) {
  const { db } = c.get("deps");
  const user = c.get("user");
  return c.json(
    todaySchema.parse({
      picks: await Promise.all(picks.map((p) => toTask(db, user.id, p))),
      energy,
    }),
  );
}

/** Today's picks; plans the day on first look, like /today in the bot. */
todayRoutes.get("/today", async (c) => {
  const { db } = c.get("deps");
  const user = c.get("user");
  const { plan, picks } = await loadToday(db, user, clock(c));
  const list = picks.length > 0 ? picks : await planDay(db, user, clock(c));
  return respond(c, list, plan?.energy ?? null);
});

todayRoutes.post("/today/plan", async (c) => {
  const { db } = c.get("deps");
  const user = c.get("user");
  const picks = await planDay(db, user, clock(c));
  return respond(c, picks, (await loadToday(db, user, clock(c))).plan?.energy ?? null);
});

todayRoutes.post("/today/swap/:id", async (c) => {
  const id = z.coerce.number().int().positive().safeParse(c.req.param("id"));
  if (!id.success) return c.json({ error: "Invalid item" }, 400);
  const { db } = c.get("deps");
  const user = c.get("user");
  const picks = await swapPick(db, user, clock(c), id.data);
  return respond(c, picks, (await loadToday(db, user, clock(c))).plan?.energy ?? null);
});

todayRoutes.put("/today/energy", async (c) => {
  const body = z.object({ energy: energySchema }).safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json({ error: "Pick low, med or high" }, 400);
  const { db } = c.get("deps");
  const user = c.get("user");
  await setDayEnergy(db, user.id, today(user, clock(c)), body.data.energy);
  return respond(c, await planDay(db, user, clock(c)), body.data.energy);
});
