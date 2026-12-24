// The four article pages rebuilt with the editor words (D65; internal spec, lede-lang/meta, Req 9.1): the static page and the live one
// agree, both fit a phone, and one round trip per page gives the agent the lines it needs. The words have their own checks in
// editors.test.ts and editors-browser.test.ts; these hold the pages people copy from.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { parse } from '@lede-lang/core';
import { compile, RUNTIME_SHA256, wantsShell } from '../src/index.ts';
import { audit, fieldKinds } from './audit.ts';
import { AXE, browserTest, serve, tamper } from './chrome.ts';
import { SNAPSHOT, type Entry } from './held.ts';

const DIR = new URL('../../../examples/shell/', import.meta.url);
const PAGES = readdirSync(DIR).filter((f) => /^\d\d-.*\.lede$/.test(f));
const page = (nn: string) =>
  readFileSync(
    new URL(
      PAGES.find((f) => f.startsWith(nn))!,
      DIR,
    ),
    'utf8',
  );

type Tab = Awaited<ReturnType<typeof serve>>['page'];
const prompt = (tab: Tab) => tab.locator('figure[data-x="prompt"] code').textContent();

/** What a reader sees and holds: every control, every export, every filled template and every count. */
const STATE = `({
  held: ${SNAPSHOT},
  text: [...document.querySelectorAll('figure[data-x] code, .q-tpl code, .q-bk .q-n')].map((e) => e.textContent),
  overflow: document.scrollingElement.scrollWidth - innerWidth,
})`;
interface State {
  held: Entry[];
  text: string[];
  overflow: number;
}

test('the four pages are here, check clean and pass the security audit with and without the shell', async () => {
  assert.deepEqual(
    PAGES.map((f) => f.slice(0, 2)),
    ['04', '07', '08', '09'],
  );
  for (const f of PAGES) {
    const src = readFileSync(new URL(f, DIR), 'utf8');
    const doc = parse(src);
    assert.deepEqual(doc.diagnostics, [], f);
    assert.ok(wantsShell(doc), f);
    for (const shell of [false, true])
      assert.deepEqual(audit((await compile(src, { shell })).html, { shell, fields: fieldKinds(doc) }), [], `${f}, shell ${shell}`);
  }
});

for (const f of PAGES)
  browserTest(`${f}: with its script blocked the page holds what the live page starts with, at 1280 and 360 px`, async (browser) => {
    const { html } = await compile(readFileSync(new URL(f, DIR), 'utf8'), { shell: true });
    assert.ok(html.includes(`'${RUNTIME_SHA256}'`), 'the policy names the runtime');
    for (const width of [1280, 360]) {
      const live = await serve(browser, html, { width });
      const still = await serve(browser, tamper(html), { width });
      const [a, b] = [await live.page.evaluate<State>(STATE), await still.page.evaluate<State>(STATE)];
      assert.ok(a.held.length > 0);
      assert.deepEqual(b.held, a.held, 'controls');
      assert.deepEqual(b.text, a.text, 'exports, templates and counts');
      assert.ok(a.overflow <= 0 && b.overflow <= 0, `${width} px: no sideways scroll`);
      await live.ctx.close();
      await still.ctx.close();
    }
    for (const colorScheme of ['light', 'dark'] as const) {
      const ctx = await browser.newContext({ viewport: { width: 360, height: 900 }, colorScheme, bypassCSP: true });
      const tab = await ctx.newPage();
      await tab.setContent(html);
      await tab.addScriptTag({ path: AXE });
      const found = await tab.evaluate<string[]>(
        `axe.run(document, { runOnly: ['label', 'color-contrast'] }).then(r => r.violations.map(v => v.id + ': ' + v.nodes.map(n => n.target.join(' ')).join(', ')))`,
      );
      assert.deepEqual(found, [], colorScheme);
      await ctx.close();
    }
  });

/** Opens the live page of an article number. */
async function open(browser: Parameters<Parameters<typeof browserTest>[1]>[0], nn: string) {
  return serve(browser, (await compile(page(nn), { shell: true })).html);
}

browserTest('04: a preset and one slider come back as code and as a list of changes', async (browser) => {
  const { ctx, page: tab } = await open(browser, '04');
  await tab.getByRole('button', { name: 'Playful' }).click();
  await tab.locator('input[type=range][name=press_ms]').fill('120');
  const css = (await tab.locator('.q-tpl code').first().textContent())!;
  assert.match(css, /--press-ms: 120ms;/);
  assert.match(css, /--easing: cubic-bezier\(0\.34, 1\.56, 0\.64, 1\);/);
  assert.equal((JSON.parse((await tab.locator('.q-tpl code').nth(1).textContent())!) as { pressMs: number }).pressMs, 120);
  assert.match((await prompt(tab))!, /^- press_ms: 120 \(was 90\)$/m);
  await ctx.close();
});

browserTest('07: a moved ticket changes the counts and is the one line the agent gets', async (browser) => {
  const { ctx, page: tab } = await open(browser, '07');
  const counts = () => tab.locator('.q-bk .q-n').allTextContents();
  assert.deepEqual(await counts(), ['7', '9', '8', '6']);
  // The eighth ticket, ENG-2090, is the first of Next.
  await tab.locator('input[name="triage:7"]').first().check({ force: true });
  assert.deepEqual(await counts(), ['8', '8', '8', '6']);
  const moves = (await prompt(tab))!.split('\n').filter((l) => l.startsWith('- '));
  assert.deepEqual(moves, ['- triage: "ENG-2090 SAML SSO for the Team plan (13 pts, Tomas)" moved to Now (was Next)']);
  await ctx.close();
});

browserTest('08: a flag whose prerequisite is off warns, and is listed as blocked until the prerequisite is on', async (browser) => {
  const { ctx, page: tab } = await open(browser, '08');
  assert.doesNotMatch((await prompt(tab))!, /Blocked/, 'the proposal has no blocked flag');
  await tab.locator('input[name=ai_assistant]').check({ force: true });
  const warning = tab.locator('.q-toggle:has(input[name=ai_assistant]) .q-st');
  assert.equal(await warning.textContent(), 'needs platform_audit_log, which is off');
  assert.match((await prompt(tab))!, /^Blocked: ai_assistant$/m);
  await tab.locator('input[name=platform_audit_log]').check({ force: true });
  assert.equal(await warning.textContent(), '');
  assert.doesNotMatch((await prompt(tab))!, /Blocked/);
  assert.match((await tab.locator('.q-tpl code').textContent())!, /^platform_audit_log:\n {2}enabled: on$/m);
  await ctx.close();
});

browserTest('09: a sample fills every slot of the prompt', async (browser) => {
  const { ctx, page: tab } = await open(browser, '09');
  const filled = () => tab.locator('.q-tpl code').textContent();
  assert.match((await filled())!, /You are \{agent_name\}/);
  await tab.getByRole('button', { name: 'Blocked export' }).click();
  assert.match((await filled())!, /You are Mira, a support specialist at Tallyhouse\.\n\nCustomer tier: Priority\./);
  assert.doesNotMatch((await filled())!, /\{\w+\}/);
  assert.match((await prompt(tab))!, /^- customer_tier: Priority \(was not chosen\)$/m);
  await ctx.close();
});

for (const f of PAGES)
  browserTest(`${f}: markup typed into every text box stays text`, async (browser) => {
    const payload = '</code><img src=x onerror=alert(1)><script>alert(1)</script>{press}';
    const { ctx, page: tab } = await serve(browser, (await compile(readFileSync(new URL(f, DIR), 'utf8'), { shell: true })).html);
    const seen: string[] = [];
    tab.on('dialog', (d) => (seen.push(d.message()), void d.dismiss()));
    tab.on('request', (q) => seen.push(q.url()));
    const count = `document.querySelectorAll('main *').length`;
    const before = await tab.evaluate<number>(count);
    const boxes = await tab.locator('main input[type=text], main textarea').all();
    for (const box of boxes) await box.fill(payload);
    if (boxes.length) assert.ok((await prompt(tab))!.includes(payload), 'the export carries it as typed');
    assert.equal(await tab.evaluate<number>(count), before, 'no element was added');
    assert.deepEqual(seen, [], 'no dialog and no request');
    await ctx.close();
  });
