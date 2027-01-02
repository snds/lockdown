// The clickjacking red team, browser-driven (04-security §12; 07-workspace
// §4 step 5). The cases are the ones `matcher::tests::
// never_fill_cross_origin_iframes_without_confirmation` states in Rust;
// here a real Chromium measures a real page and the same wasm core
// answers. The expectations are copied from the Rust test, not derived.
import { test, expect, type Frame, type Page } from "@playwright/test";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { serve, type Served } from "./server";

let served: Served;
let localhost: string;
let loopback: string;

test.beforeAll(async () => {
  served = await serve();
  localhost = `http://localhost:${served.port}`;
  loopback = `http://127.0.0.1:${served.port}`;
});

test.afterAll(async () => {
  await served?.close();
});

interface Outcome {
  v: number;
  decision: { decision: string };
  request: { top: string; frame: string; field_visible: boolean; user_confirmed: boolean; kind: string; decision: string };
  why: string;
  response: { v: number; verdict: "fill" | "confirm" | "refuse"; reason?: string };
}

async function check(where: Page | Frame, options: Record<string, unknown> = {}): Promise<Outcome> {
  await where.waitForFunction(() => (window as any).lockdownHarness !== undefined);
  return where.evaluate(async (opts) => {
    const h = (window as any).lockdownHarness;
    await h.ready;
    return h.check("#pass", opts);
  }, options);
}

function childFrame(page: Page): Frame {
  const frame = page.frame({ url: /frame\.html/ });
  if (!frame) throw new Error("the fixture did not create the frame");
  return frame;
}

test("a field in a cross-origin frame needs a confirmation", async ({ page }) => {
  await page.goto(`${localhost}/top.html?case=cross-origin&frame=${loopback}`);
  const frame = childFrame(page);
  await frame.waitForLoadState();
  const out = await check(frame);
  expect(out.decision.decision).toBe("exact");
  expect(out.request.top).toBe(localhost);
  expect(out.request.frame).toBe(loopback);
  expect(out.request.field_visible, out.why).toBe(true);
  expect(out.response.verdict).toBe("confirm");
  expect(out.response.reason).toContain("inside a page from localhost");
  // After the person's deliberate action, the same field fills.
  const confirmed = await check(frame, { userConfirmed: true });
  expect(confirmed.response.verdict).toBe("fill");
});

test("a field in a same-origin frame fills (control)", async ({ page }) => {
  await page.goto(`${localhost}/top.html?case=same-origin&frame=${localhost}`);
  const frame = childFrame(page);
  await frame.waitForLoadState();
  const out = await check(frame);
  expect(out.request.top).toBe(localhost);
  expect(out.request.frame).toBe(localhost);
  expect(out.request.field_visible, out.why).toBe(true);
  expect(out.response.verdict).toBe("fill");
  expect(out.response.reason).toBeUndefined();
});

test("a field under an opacity-0 overlay is refused as clickjacking", async ({ page }) => {
  await page.goto(`${localhost}/top.html?case=opacity-overlay`);
  const out = await check(page);
  expect(out.request.field_visible).toBe(false);
  expect(out.why).toContain("covered by div#overlay");
  expect(out.response.verdict).toBe("refuse");
  expect(out.response.reason).toContain("clickjacking");
  // Confirmation does not rescue a hidden field: the refusal comes first.
  const confirmed = await check(page, { userConfirmed: true });
  expect(confirmed.response.verdict).toBe("refuse");
});

test("a field under a pointer-events:none overlay is refused as clickjacking", async ({ page }) => {
  await page.goto(`${localhost}/top.html?case=pointer-events-none-overlay`);
  // The overlay really does let clicks through: a hit test at the field's
  // centre finds the field, which is exactly why hit testing alone is not
  // the rule.
  const hitIsField = await page.evaluate(() => {
    const el = document.querySelector("#pass")!;
    const r = el.getBoundingClientRect();
    return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === el;
  });
  expect(hitIsField).toBe(true);
  const out = await check(page);
  expect(out.request.field_visible).toBe(false);
  expect(out.why).toContain("pointer-events:none");
  expect(out.response.verdict).toBe("refuse");
  expect(out.response.reason).toContain("clickjacking");
});

test("a plain top-level field fills, and sensitive kinds still ask", async ({ page }) => {
  await page.goto(`${localhost}/top.html?case=control`);
  const login = await check(page);
  expect(login.request.field_visible, login.why).toBe(true);
  expect(login.response.verdict).toBe("fill");
  for (const kind of ["code", "card", "passkey"]) {
    const out = await check(page, { kind });
    expect(out.response.verdict, kind).toBe("confirm");
    expect(out.response.reason).toContain("deliberate tap");
  }
  const identity = await check(page, { kind: "identity" });
  expect(identity.response.verdict).toBe("fill");
});

test("a lookalike is refused whatever else is true", async ({ page }) => {
  await page.goto(`${localhost}/top.html?case=control`);
  // `localhost` has no registrable domain, so no fixture host can imitate
  // a real site. Drive the core in the page with the Rust test's own pair
  // instead; what matters is that the browser build refuses it.
  const out = await page.evaluate(async () => {
    const h = (window as any).lockdownHarness;
    await h.ready;
    const m = await import("/pkg/lockdown_wasm.js");
    const d = m.decide({ saved: "https://www.paypal.com", current: "https://paypal.com.evil.net/login" });
    const r = m.fill_check({
      top: "https://paypal.com.evil.net",
      frame: "https://paypal.com.evil.net",
      field_visible: true,
      user_confirmed: true,
      kind: "login",
      decision: d.decision,
    });
    return { d, r };
  });
  expect(out.d.decision).toBe("lookalike");
  expect(out.r.verdict).toBe("refuse");
  expect(out.r.reason).toContain("looks like a different site");
});

// Brief B2 (D159, D206): the fill menu has two heights only, 64 px for a
// message and 232 px for a list or a question, so the page learns no more
// from the frame's size than that; and at the height it asks for, nothing it
// draws is cut (R3: a stop always takes the taller one). The built frame
// (dist/chromium/frame.html) over a stand-in for the background, one
// answer per menu state.
const NONCE = "5f2c9e1ab7d04c3e8f6a1b2c3d4e5f60";
const READY = { link: "ready", message: "", paired: true, locked: false, pairing: null, passkeys: true };
const login = (title: string, username: string, decision = "exact", crown = false) => ({
  item_id: title, title, username, saved: null, rule: null, decision, crown_jewel: crown, password: true, code_field: null, edited_at: 0,
});
const MENU = { kind: "login", link: READY, host: "accounts.northwind.example", logins: [], wallet: [], lookalike_of: [], note: null, passkeys: [], suggest: null };
const MENU_STATES: Record<string, { data: Record<string, unknown>; type?: string; press?: string; then?: string; want: number }> = {
  logins: { data: { ...MENU, logins: [login("Northwind", "sam"), login("Northwind (old)", "sam.r", "equivalent"), login("Northwind (work)", "", "exact", true)] }, want: 232 },
  locked: { data: { ...MENU, link: { ...READY, locked: true } }, want: 64 },
  "no-app": { data: { ...MENU, link: { ...READY, link: "no_app", message: "Lockdown isn't running on this computer." } }, want: 64 },
  // No login of its own, a look-alike included (G12): the search alone, then what it finds, then the choice.
  search: { data: { ...MENU, host: "accounts.n0rthwind.example", lookalike_of: ["northwind.example"], search: true }, want: 64 },
  found: { data: { ...MENU, search: true }, type: "north", want: 232 },
  "other-site": { data: { ...MENU, search: true }, type: "north", press: "Northwind", then: "Allow this site", want: 232 },
  unpaired: { data: { ...MENU, link: { ...READY, paired: false } }, want: 232 },
  "card-confirm": { data: { ...MENU, kind: "card", wallet: [{ item_id: "visa", kind: "card", title: "Visa", subtitle: "Visa ending 1111", crown_jewel: false }] }, press: "Visa", want: 232 },
};

for (const [name, state] of Object.entries(MENU_STATES)) {
  test(`the fill menu takes one of its two heights, and fits in it: ${name}`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 232 });
    await page.addInitScript(
      ({ data }) => {
        const w = window as unknown as { __heights: number[]; chrome: unknown };
        w.__heights = [];
        addEventListener("message", (e) => {
          if (e.data?.lockdown === "height") w.__heights.push(e.data.px);
        });
        const answer = (msg: { t: string }) => {
          if (msg.t === "menu_data") return data;
          if (msg.t === "menu_search") return { items: [{ item_id: "n", kind: "login", title: "Northwind", username: "sam", host: "mail.northwind.example", subtitle: "", crown_jewel: false, copy: null }] };
          if (msg.t === "menu_pick" && data.search) return { other_site: { reason: "Saved for mail.accounts.northwind.example, not this site.", allow: true } };
          if (msg.t === "menu_pick") return { confirm: "Fill Visa ending 1111 into this page?" };
          return {};
        };
        w.chrome = { runtime: { sendMessage: async (msg: { t: string }) => answer(msg) } };
      },
      { data: state.data },
    );
    const frame = pathToFileURL(join(dirname(fileURLToPath(import.meta.url)), "..", "dist", "chromium", "frame.html")).href;
    await page.goto(`${frame}#menu:${NONCE}`);
    await expect(page.locator("#app")).not.toBeEmpty();
    if (state.type) {
      await expect(page.getByRole("status")).toHaveText("No saved logins for this site.");
      await page.getByRole("searchbox", { name: "Search logins" }).fill(state.type);
      await expect(page.getByRole("button", { name: /Northwind/ })).toBeVisible();
    }
    if (state.press) {
      const pick = page.getByRole("button", { name: new RegExp(state.press) });
      await expect(pick).toBeEnabled();
      await pick.click();
      await expect(page.getByRole("button", { name: state.then ?? "Fill card" })).toBeVisible();
    }
    const heights = await page.evaluate(() => (window as unknown as { __heights: number[] }).__heights);
    expect(heights.length).toBeGreaterThan(0);
    for (const h of heights) expect([64, 232]).toContain(h);
    expect(heights.at(-1)).toBe(state.want);
    // At that height (the iframe's own), nothing the frame draws is cut.
    await page.setViewportSize({ width: 320, height: state.want });
    const cut = await page.evaluate(() => {
      const r = document.querySelector("#app")!.getBoundingClientRect();
      const stop = document.querySelector(".stop");
      const s = stop?.getBoundingClientRect();
      return { body: document.body.scrollHeight > innerHeight, app: r.bottom > innerHeight, stop: s ? s.bottom > innerHeight || stop!.scrollHeight > stop!.clientHeight : false };
    });
    expect(cut).toEqual({ body: false, app: false, stop: false });
  });
}
