import { expect, test } from "@playwright/test";
import { admin, auth, PASSWORD } from "./bantu";

test("masuk sebagai semua peran", async ({ browser }) => {
  await admin().from("rate_limits").delete().neq("key", "");
  for (const who of ["b1", "b2", "lihat"] as const) {
    const page = await (await browser.newContext()).newPage();
    await page.goto("/masuk");
    await page.getByLabel("Username").fill(`${who}.demo`);
    await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
    await page.getByRole("button", { name: "Masuk", exact: true }).click();
    await expect(page).toHaveURL(/\/bendahara$/);
    await page.context().storageState({ path: auth(who) });
  }
});
