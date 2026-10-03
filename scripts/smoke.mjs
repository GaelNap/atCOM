#!/usr/bin/env node
/**
 * End-to-end smoke test of atCOM with the fake modem, in a real browser:
 * starts the bridge (--fake) and `vite preview`, opens the app, opens FAKE0,
 * runs SGP32_Local_Polling.ini from the repository list and checks the
 * Sequence, Terminal and APDU tabs, then runs quectel_EG915U.ini (unknown
 * commands must fail without stopping the run). Finally the first sequence
 * runs again through the virtual bridge (?bridge=virtual, the bolt.new mode).
 *
 * Usage:  npm run build && node scripts/smoke.mjs [--headed]
 *
 * Needs Playwright with Chromium: a local `npm i -D playwright` or a global
 * install is used, whichever is found.
 */
import { spawn, execSync } from 'child_process';
import { existsSync } from 'fs';
import { createRequire } from 'module';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const BRIDGE = 'http://127.0.0.1:8733';
const PREVIEW_PORT = 4179;
const APP = `http://localhost:${PREVIEW_PORT}`;
const HEADED = process.argv.includes('--headed');

const children = [];
let failures = 0;

function log(msg) {
  console.log(`[smoke] ${msg}`);
}

function check(condition, message) {
  if (condition) {
    console.log(`  ✓ ${message}`);
  } else {
    failures++;
    console.log(`  ✗ ${message}`);
  }
}

async function loadPlaywright() {
  try {
    return await import('playwright');
  } catch {
    // Fall back to a global install (npm root -g).
    const globalRoot = execSync('npm root -g', { encoding: 'utf8' }).trim();
    const require = createRequire(join(globalRoot, 'noop.js'));
    return require('playwright');
  }
}

function start(name, command, args) {
  const child = spawn(command, args, { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
  let output = '';
  child.stdout.on('data', d => (output += d));
  child.stderr.on('data', d => (output += d));
  child.on('exit', code => {
    if (code && code !== 0 && !child.killed) log(`${name} exited with code ${code}:\n${output}`);
  });
  children.push(child);
  return child;
}

async function waitFor(url, what, timeoutMs = 15000) {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // not up yet
    }
    await new Promise(r => setTimeout(r, 200));
  }
  throw new Error(`${what} did not start (${url})`);
}

function cleanup() {
  for (const child of children) child.kill();
}

async function main() {
  if (!existsSync(join(ROOT, 'dist', 'index.html'))) {
    throw new Error('dist/ is missing — run `npm run build` first');
  }
  try {
    await fetch(`${BRIDGE}/status`);
    throw new Error(`something already listens on ${BRIDGE} — stop the running atCOM bridge first`);
  } catch (err) {
    if (err instanceof Error && err.message.startsWith('something')) throw err;
  }

  log('starting the bridge (--fake) and vite preview');
  start('bridge', process.execPath, ['local-bridge/atcom-bridge.mjs', '--fake', '--sequences', './sequences']);
  start('preview', process.execPath, [join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js'), 'preview', '--port', String(PREVIEW_PORT), '--strictPort']);
  await waitFor(`${BRIDGE}/status`, 'bridge');
  await waitFor(APP, 'vite preview');

  const { chromium } = await loadPlaywright();
  const browser = await chromium.launch({ headless: !HEADED });
  const context = await browser.newContext({ viewport: { width: 1500, height: 900 }, acceptDownloads: true });
  // No native save dialog in automation: exports fall back to downloads.
  await context.addInitScript(() => {
    delete window.showSaveFilePicker;
    delete Window.prototype.showSaveFilePicker;
    delete window.showOpenFilePicker;
    delete Window.prototype.showOpenFilePicker;
  });
  const page = await context.newPage();
  const pageErrors = [];
  page.on('pageerror', e => pageErrors.push(e.message));

  try {
    await page.goto(APP);
    await page.getByText('Bridge connected').waitFor({ timeout: 10000 });
    check(true, 'bridge connected');

    await page.getByRole('button', { name: 'COM port', exact: true }).click();
    await page.getByLabel('Port', { exact: true }).selectOption('FAKE0');
    await page.getByRole('button', { name: 'Open port' }).click();
    await page.getByRole('button', { name: 'Close port' }).waitFor({ timeout: 5000 });
    check(true, 'FAKE0 opened');

    // --- SGP32_Local_Polling.ini ------------------------------------------
    log('running SGP32_Local_Polling.ini');
    await page.getByLabel('Sequences in the repository').selectOption('SGP32_Local_Polling.ini');
    await page.locator('#sequence-view').waitFor();
    await page.getByRole('button', { name: 'Run sequence' }).click();
    const progress = page.getByTestId('run-progress');
    await progress.getByText(/Done in/).waitFor({ timeout: 20000 });
    check(true, `progress card: ${(await progress.innerText()).replace(/\s+/g, ' ')}`);

    const statuses = await page.locator('[data-testid=sequence-rows] [data-row-status]').evaluateAll(els =>
      els.map(e => e.getAttribute('data-row-status'))
    );
    check(statuses.length === 5 && statuses.every(s => s === 'ok'), `5 rows OK (${statuses.join(', ')})`);

    await page.getByRole('button', { name: 'Terminal', exact: true }).click();
    const terminal = await page.locator('[data-testid=terminal-rows] > div.grid').allInnerTexts();
    const csimLines = terminal.filter(t => /\bRX\b[\s\S]*\+CSIM:/.test(t));
    check(csimLines.length === 5, `terminal shows 5 +CSIM: lines (${csimLines.length})`);

    const apduTab = page.getByRole('button', { name: 'APDU exchanges', exact: true });
    await apduTab.click();
    const apduRows = page.locator('[data-testid=apdu-rows] > div.grid');
    if ((await apduRows.count()) > 0) {
      const rows = await apduRows.allInnerTexts();
      check(rows.length === 5, `APDU tab lists 5 exchanges (${rows.length})`);
      const names = rows.map(r => r.split('\n').map(s => s.trim()).filter(Boolean)[1] ?? '');
      check(
        /MANAGE CHANNEL/.test(rows[0]) && /SELECT/.test(rows[1]) && /INS 0x00/.test(rows[2]) && /STATUS/.test(rows[4]),
        `instruction names: ${names.join(' | ')}`
      );
      const sws = await page.locator('[data-testid=apdu-rows] [data-sw]').evaluateAll(els => els.map(e => e.getAttribute('data-sw')));
      check(
        sws.join(',') === '9000,9000,6D00,9000,9000',
        `status words ${sws.join(', ')} (9000 except the unknown INS 0x00 → 6D00)`
      );
    } else {
      check(false, 'APDU tab lists the AT+CSIM exchanges');
    }

    // --- exports ------------------------------------------------------------
    const exported = {};
    for (const [label, key] of [
      ['Export log', 'log'],
      ['Export APDU table', 'table'],
      ['Export ME/CARD trace', 'mecard'],
    ]) {
      const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: label }).click()]);
      const path = await download.path();
      const { readFileSync } = await import('fs');
      exported[key] = { name: download.suggestedFilename(), content: readFileSync(path, 'utf8') };
    }
    check(exported.log.name === 'SGP32_Local_Polling_log.txt', `log file name ${exported.log.name}`);
    check(
      exported.log.content.includes('  >>  AT+CSIM=10,"0070000001"') && exported.log.content.includes('  <<  +CSIM: 6,"019000"'),
      'log contains the TX and RX lines'
    );
    const tableLines = exported.table.content.split('\n');
    check(
      exported.table.name === 'SGP32_Local_Polling_Table.txt' &&
        tableLines[0] === 'ETSI Instruction\tTimestamp\tAPDU Command\tAPDU Response' &&
        tableLines.length === 6 &&
        /^MANAGE CHANNEL \(open\)\t[\d:.]+\t0070000001\t019000$/.test(tableLines[1]),
      `APDU table: header + 5 rows (${tableLines.length} lines)`
    );
    const blocks = exported.mecard.content.match(/^>>> ME -> CARD >+ [\d:.]+$/gm) ?? [];
    check(
      exported.mecard.name === 'SGP32_Local_Polling_MECARD.txt' && blocks.length === 5 && exported.mecard.content.includes('\r\n01 90 00 \r\nOK\r\n'),
      `ME/CARD trace: 5 ME -> CARD blocks (${blocks.length})`
    );
    const cards = await page.getByTestId('export-results').innerText();
    check(/5 APDU exchanges exported/.test(cards), 'export result cards shown');

    // --- quectel_EG915U.ini -----------------------------------------------
    log('running quectel_EG915U.ini');
    await page.getByLabel('Sequences in the repository').selectOption('quectel_EG915U.ini');
    await page.locator('#sequence-view').waitFor();
    await page.getByRole('button', { name: 'Run sequence' }).click();
    await progress.getByText(/Done in/).waitFor({ timeout: 30000 });
    const eg = await page.locator('[data-testid=sequence-rows] [data-row-status]').evaluateAll(els =>
      els.map(e => e.getAttribute('data-row-status'))
    );
    const ran = eg.filter(s => s !== 'skip');
    check(ran.length === 7, `only the 7 enabled rows ran (${ran.length})`);
    check(eg[0] === 'ok' && ran.slice(1).every(s => s === 'error'), `AT → OK, unknown commands → ERR (${ran.join(', ')})`);
    check(eg.filter(s => s === 'skip').length === 15, 'disabled rows show SKIP');
    check(/✗ 6/.test(await progress.innerText()), 'the run went on after the errors (✗ 6)');

    await page.getByRole('button', { name: 'COM port', exact: true }).click();
    await page.getByRole('button', { name: 'Close port' }).click();
    await page.getByRole('button', { name: 'Open port' }).waitFor({ timeout: 5000 });
    check(true, 'port closed');

    // --- persistence --------------------------------------------------------
    log('checking persistence and Save .ini');
    await page.getByLabel('Baudrate').selectOption('9600');
    await page.getByRole('button', { name: 'Terminal', exact: true }).click();
    await page.getByLabel('Show time').uncheck();
    await page.reload();
    await page.getByText('Bridge connected').waitFor({ timeout: 10000 });
    await page.getByRole('button', { name: 'COM port', exact: true }).click();
    check((await page.getByLabel('Baudrate').inputValue()) === '9600', 'reload keeps the baudrate (9600)');
    check((await page.getByLabel('Show time').isChecked()) === false, 'reload keeps the "Show time" toggle');
    await page.getByRole('button', { name: 'Sequence', exact: true }).click();
    await page.locator('#sequence-view').getByText('quectel_EG915U.ini').waitFor({ timeout: 5000 });
    check(true, 'reload restores the last repository sequence');

    // --- Save .ini, then load the saved file -------------------------------
    const rowState = () =>
      page.locator('[data-testid=sequence-rows] > div.grid').evaluateAll(rows =>
        rows.map(r => {
          const inputs = r.querySelectorAll('input');
          return [inputs[0].checked, inputs[1].value, inputs[2].checked, inputs[3].checked, inputs[4].value].join('|');
        })
      );
    await page.getByLabel('Enable command 1', { exact: true }).uncheck();
    await page.locator('[data-testid=sequence-rows] > div.grid').nth(1).locator('input[type=text]').first().fill('AT+CSQ');
    const before = await rowState();
    const [saved] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Save .ini' }).click()]);
    const savedPath = await saved.path();
    check(saved.suggestedFilename() === 'quectel_EG915U.ini', `Save .ini offers ${saved.suggestedFilename()}`);
    await page.getByRole('button', { name: 'Clear' }).click();
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: 'Load sequence (.ini)' }).click()]);
    await chooser.setFiles({ name: 'saved.ini', mimeType: 'text/plain', buffer: (await import('fs')).readFileSync(savedPath) });
    await page.locator('#sequence-view').getByText('saved.ini').waitFor({ timeout: 5000 });
    const after = await rowState();
    check(JSON.stringify(after) === JSON.stringify(before), `saved and reloaded list is identical (${after.length} rows)`);

    // --- virtual bridge (bolt.new mode) -------------------------------------
    log('running SGP32_Local_Polling.ini through the virtual bridge (?bridge=virtual)');
    await page.goto(`${APP}/?bridge=virtual`);
    await page.getByText('Virtual bridge').waitFor({ timeout: 10000 });
    check(true, 'status line shows the virtual bridge');
    await page.getByRole('button', { name: 'COM port', exact: true }).click();
    await page.getByLabel('Port', { exact: true }).selectOption('FAKE0');
    await page.getByRole('button', { name: 'Open port' }).click();
    await page.getByRole('button', { name: 'Close port' }).waitFor({ timeout: 5000 });
    await page.getByLabel('Sequences in the repository').selectOption('SGP32_Local_Polling.ini');
    await page.locator('#sequence-view').waitFor();
    await page.getByRole('button', { name: 'Run sequence' }).click();
    await progress.getByText(/Done in/).waitFor({ timeout: 20000 });
    const virtualStatuses = await page.locator('[data-testid=sequence-rows] [data-row-status]').evaluateAll(els =>
      els.map(e => e.getAttribute('data-row-status'))
    );
    check(
      virtualStatuses.length === 5 && virtualStatuses.every(s => s === 'ok'),
      `virtual bridge: 5 rows OK (${virtualStatuses.join(', ')})`
    );
    await page.getByRole('button', { name: 'APDU exchanges', exact: true }).click();
    const virtualSws = await page.locator('[data-testid=apdu-rows] [data-sw]').evaluateAll(els => els.map(e => e.getAttribute('data-sw')));
    check(virtualSws.join(',') === '9000,9000,6D00,9000,9000', `virtual bridge: status words ${virtualSws.join(', ')}`);
    await page.getByRole('link', { name: 'use the local bridge' }).click();
    await page.getByText('Bridge connected').waitFor({ timeout: 10000 });
    check(/[?&]bridge=local/.test(page.url()), 'the status line switches back to the local bridge');

    check(pageErrors.length === 0, `no page errors${pageErrors.length ? `: ${pageErrors.join('; ')}` : ''}`);
  } finally {
    await browser.close();
  }
}

main()
  .then(() => {
    cleanup();
    if (failures > 0) {
      log(`${failures} check(s) failed`);
      process.exit(1);
    }
    log('all checks passed');
    process.exit(0);
  })
  .catch(err => {
    cleanup();
    console.error(`[smoke] ${err instanceof Error ? err.message : err}`);
    process.exit(1);
  });
