import { expect, test } from "@playwright/test";

test("loads the static prototype", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Changes" })).toBeVisible();
  await expect(page.getByTestId("grid-root")).toBeVisible();
});

test("spacebar generates a new unlocked sequence", async ({ page }) => {
  await page.goto("/");
  const before = await exportedSequence(page);
  await page.keyboard.press("Space");
  const after = await exportedSequence(page);
  expect(after.seed).not.toBe(before.seed);
  expect(after.chords.map((chord: { id: string }) => chord.id)).toEqual(before.chords.map((chord: { id: string }) => chord.id));
});

test("locking a chord preserves it during generation", async ({ page }) => {
  await page.goto("/");
  const before = await exportedSequence(page);
  const first = before.chords[0];
  await page.getByTestId(`lock-${first.id}`).click();
  const locked = await exportedSequence(page);
  const lockedFirst = locked.chords.find((chord: { id: string }) => chord.id === first.id);
  await page.keyboard.press("Space");
  const after = await exportedSequence(page);
  const afterFirst = after.chords.find((chord: { id: string }) => chord.id === first.id);
  expect(afterFirst).toEqual(lockedFirst);
});

test("dragging chord handles updates timing and pitch", async ({ page }) => {
  await page.goto("/");
  const before = await exportedSequence(page);
  const first = before.chords[0];
  await dragChordBodyBy(page, page.getByTestId(`chord-body-${first.id}`), 40, 0);
  const afterBody = await exportedSequence(page);
  const bodyMoved = afterBody.chords.find((chord: { id: string }) => chord.id === first.id);
  await dragBy(page, page.getByTestId(`top-handle-${first.id}`), 0, -45);
  const afterTop = await exportedSequence(page);
  const topMoved = afterTop.chords.find((chord: { id: string }) => chord.id === first.id);
  await dragBy(page, page.getByTestId(`bass-handle-${first.id}`), 0, 36);
  const afterBass = await exportedSequence(page);
  const bassMoved = afterBass.chords.find((chord: { id: string }) => chord.id === first.id);
  expect(bodyMoved.x).toBeGreaterThan(first.x);
  expect(topMoved.topMidi).toBeGreaterThanOrEqual(bodyMoved.topMidi);
  expect(bassMoved.bassMidi).toBeLessThanOrEqual(topMoved.bassMidi);
});

test("glissando slider moves diamonds live without regeneration", async ({ page }) => {
  await page.goto("/");
  const before = await exportedSequence(page);
  const first = before.chords[0];
  const beforeBox = await page.getByTestId(`glissando-diamond-${first.id}`).boundingBox();
  expect(beforeBox).not.toBeNull();
  await page.getByLabel("Glissando").fill("0.9");
  const afterBox = await page.getByTestId(`glissando-diamond-${first.id}`).boundingBox();
  expect(afterBox).not.toBeNull();
  const after = await exportedSequence(page);
  expect(after.seed).toBe(before.seed);
  expect(after.globalControls.glissando).toBe(0.9);
  expect(afterBox!.x).toBeGreaterThan(beforeBox!.x + 20);
  await expect(page.getByText("Generation settings or chord shapes changed. Press Generate or Regenerate to resample chords.")).toBeHidden();
});

test("bass endpoint can move into the upper grid without revoicing immediately", async ({ page }) => {
  await page.goto("/");
  const before = await exportedSequence(page);
  const target = before.chords.reduce((lowest: { id: string; bassMidi: number }, chord: { id: string; bassMidi: number }) =>
    chord.bassMidi < lowest.bassMidi ? chord : lowest
  );
  await dragBy(page, page.getByTestId(`bass-handle-${target.id}`), 0, -260);
  const after = await exportedSequence(page);
  const updated = after.chords.find((chord: { id: string }) => chord.id === target.id);
  expect(updated.bassMidi).toBeGreaterThan(60);
  expect(updated.voicing.bassMidi).toBe(target.bassMidi);
});

test("generation sliders mark the current sample as pending until regenerate", async ({ page }) => {
  await page.goto("/");
  const before = await exportedSequence(page);
  await page.getByLabel("Tonality").fill("0.12");
  await expect(page.getByText("Generation settings or chord shapes changed. Press Generate or Regenerate to resample chords.")).toBeVisible();
  const pending = await exportedSequence(page);
  expect(pending.globalControls.tonality).toBe(0.12);
  expect(pending.chords).toEqual(before.chords);
  await page.getByTestId("generate-button").click();
  const regenerated = await exportedSequence(page);
  expect(regenerated.seed).not.toBe(before.seed);
  expect(regenerated.globalControls.tonality).toBe(0.12);
});

test("copy and paste JSON recreates a sequence", async ({ browser }) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto("/");
  await page.getByTestId("copy-json-button").click();
  const json = await page.getByTestId("export-json").inputValue();
  const source = JSON.parse(json);

  const fresh = await context.newPage();
  await fresh.goto("/");
  await fresh.getByTestId("paste-json-button").click();
  await fresh.getByTestId("import-json").fill(json);
  await fresh.getByTestId("import-json-button").click();
  const imported = await exportedSequence(fresh);
  expect(imported).toEqual(source);
  await context.close();
});

test("chord step buttons unlock audio and move the current chord", async ({ page }) => {
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") {
      errors.push(message.text());
    }
  });
  await page.goto("/");
  const firstHeading = await page.locator(".detail-panel h2").textContent();
  await page.getByTestId("next-chord-button").click();
  await expect.poll(async () => page.locator(".detail-panel h2").textContent()).not.toBe(firstHeading);
  await page.getByTestId("replay-chord-button").click();
  await page.getByTestId("previous-chord-button").click();
  await expect(page.getByTestId("grid-root")).toBeVisible();
  expect(errors.filter((message) => !message.includes("salamander"))).toEqual([]);
});

async function exportedSequence(page: import("@playwright/test").Page) {
  await page.getByTestId("copy-json-button").click();
  const value = await page.getByTestId("export-json").inputValue();
  await page.getByTestId("paste-json-button").click();
  return JSON.parse(value);
}

async function dragBy(
  page: import("@playwright/test").Page,
  locator: import("@playwright/test").Locator,
  dx: number,
  dy: number
) {
  const box = await locator.boundingBox();
  expect(box).not.toBeNull();
  const startX = box!.x + box!.width / 2;
  const startY = box!.y + box!.height / 2;
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(startX + dx, startY + dy, { steps: 8 });
  await page.mouse.up();
}

async function dragChordBodyBy(
  page: import("@playwright/test").Page,
  locator: import("@playwright/test").Locator,
  dx: number,
  dy: number
) {
  const box = await locator.boundingBox();
  expect(box).not.toBeNull();
  const startX = box!.x + 4;
  const startY = box!.y + box!.height / 2;
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(startX + dx, startY + dy, { steps: 8 });
  await page.mouse.up();
}
