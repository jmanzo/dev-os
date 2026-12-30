import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import { checkManifest, checkManifestText } from '../../../src/cli/check.ts';
import type { CheckResult } from '../../../src/cli/check.ts';
import { parseManifest } from '../../../src/cli/manifest.ts';
import type { Manifest } from '../../../src/cli/manifest.ts';

const root = fileURLToPath(new URL('../../..', import.meta.url));
const tree = join(root, 'fixtures', 'import_manifest');
const projectsDir = join(tree, 'projects');

function fixture(name: string): Manifest {
  const parsed = parseManifest(readFileSync(join(tree, 'manifests', `${name}.json`), 'utf8'));
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.problems));
  return parsed.manifest;
}

function edited(name: string, change: (manifest: Manifest) => void): Manifest {
  const manifest = structuredClone(fixture(name));
  change(manifest);
  return manifest;
}

function check(manifest: Manifest, others: Manifest[] = []): CheckResult {
  return checkManifest(manifest, { projectsDir, receipts: [], hash: 'h', others });
}

function problems(manifest: Manifest): string[] {
  const result = check(manifest);
  if (result.ok) throw new Error('expected problems');
  return result.problems.map((problem) => `${problem.path}: ${problem.rule}`);
}

function reportOf(manifest: Manifest, others: Manifest[] = []): string {
  const result = check(manifest, others);
  if (!result.ok) throw new Error(JSON.stringify(result.problems));
  return result.report;
}

describe('checkManifest: each rule', () => {
  test('every valid fixture passes', () => {
    for (const name of ['harbor-goods', 'harbor-goods-ads', 'maple-prospect', 'quiet-studio']) expect(check(fixture(name)).ok, name).toBe(true);
  });

  test('a note over 280 characters is too_long, with the rule stated', () => {
    const result = check(fixture('invalid-middle'));
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.problems).toEqual([{ path: 'notes[note-2].text', rule: 'too_long', message: 'A note MUST NOT exceed 280 characters' }]);
  });

  test('a folder whose bitacora.md is not registered is bitacora_not_registered', () => {
    expect(problems(edited('harbor-goods-ads', (m) => { m.documents = m.documents.filter((document) => document.path !== 'bitacora.md'); }))).toEqual(['documents: bitacora_not_registered']);
  });

  test('a folder whose older bitácora is not registered is bitacora_not_registered, naming the file', () => {
    const manifest = edited('harbor-goods-ads', (m) => { m.documents = m.documents.filter((document) => document.path !== 'bitacora-2025.md'); });
    const result = check(manifest);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.problems).toEqual([{ path: 'documents', rule: 'bitacora_not_registered', message: 'bitacora-2025.md' }]);
  });

  test('a task title over 120 characters is too_long', () => {
    expect(problems(edited('harbor-goods', (m) => { (m.tasks[1] as { title: string }).title = 'x'.repeat(121); }))).toEqual(['tasks[task-2].title: too_long']);
  });

  test.each([4, 481, 7.5])('an estimate of %s is out of range', (estimate) => {
    expect(problems(edited('harbor-goods', (m) => { (m.tasks[0] as { estimate: number }).estimate = estimate; }))).toEqual(['tasks[task-1].estimate: out_of_range: 5-480']);
  });

  test('an unknown stage and the stage closed are refused', () => {
    expect(problems(edited('harbor-goods', (m) => { m.engagement.stage = 'busy'; }))).toEqual(['engagement.stage: one_of: identified, contacted, conversation, proposal, active, waiting, paused']);
    expect(problems(edited('harbor-goods', (m) => { m.engagement.stage = 'closed'; }))).toEqual(['engagement.stage: one_of: identified, contacted, conversation, proposal, active, waiting, paused']);
  });

  test('an unknown engagement role and an unknown note kind are refused', () => {
    const manifest = edited('harbor-goods-ads', (m) => {
      (m.contacts[1] as { role: string }).role = 'partner';
      (m.notes[1] as { kind: string }).kind = 'idea';
    });
    expect(problems(manifest)).toEqual(['contacts[bea-sample].role: one_of: client, collaborator, third_party', 'notes[rule-1].kind: one_of: rule, decision, contract, recurring, access']);
  });

  test('a dueDate that is not YYYY-MM-DD is refused', () => {
    expect(problems(edited('harbor-goods', (m) => { (m.tasks[0] as { dueDate: string }).dueDate = '07/12/2026'; }))).toEqual(['tasks[task-1].dueDate: not_a_date']);
  });

  test('a fichaUpdated that is not YYYY-MM-DD, or not a real day, is refused', () => {
    expect(problems(edited('harbor-goods', (m) => { m.fichaUpdated = '04/12/2026'; }))).toEqual(['fichaUpdated: not_a_date']);
    expect(problems(edited('harbor-goods', (m) => { m.fichaUpdated = '2026-02-30'; }))).toEqual(['fichaUpdated: not_a_date']);
  });

  test('a missing engagement folder is refused', () => {
    expect(problems(edited('harbor-goods', (m) => { m.folder = 'no-such-folder'; }))).toEqual(['folder: not_found']);
  });

  test('a document outside the folder, and one that does not exist, are refused', () => {
    const manifest = edited('harbor-goods', (m) => {
      m.documents.push({ id: 'doc-2', path: '../bitacora.md', title: 'Fuera' }, { id: 'doc-3', path: 'bitacora-missing.md', title: 'No existe' });
    });
    expect(problems(manifest)).toEqual(['documents[doc-2].path: parent_segment', 'documents[doc-3].path: not_found']);
  });

  test('a document that is not a bitácora is refused, whatever folder it is in (FR-017)', () => {
    const manifest = edited('harbor-goods', (m) => {
      m.documents.push({ id: 'doc-2', path: 'contrato.pdf', title: 'Contrato' }, { id: 'doc-3', path: 'old/bitacora.md', title: 'Vieja' }, { id: 'doc-4', path: 'mi-bitacora.md', title: 'Otra' });
    });
    expect(problems(manifest)).toEqual(['documents[doc-2].path: not_a_bitacora', 'documents[doc-3].path: not_found', 'documents[doc-4].path: not_a_bitacora']);
  });

  test('more than 100 events in the engagement write are refused', () => {
    const manifest = edited('harbor-goods', (m) => {
      for (let index = 0; index < 90; index += 1) m.notes.push({ id: `extra-${String(index)}`, kind: 'rule', text: `Regla ${String(index)}` });
    });
    expect(problems(manifest)).toEqual(['engagement: too_many_events: 100']);
  });

  test('no contact with role client is refused unless the stage is identified', () => {
    const noClient = (stage: string) => edited('maple-prospect', (m) => {
      m.engagement.stage = stage;
      (m.contacts[0] as { role: string }).role = 'collaborator';
    });
    expect(problems(noClient('proposal'))).toEqual(['contacts: no_client']);
    expect(check(noClient('identified')).ok).toBe(true);
  });

  test('a write rejected by validateWrite is reported on its row', () => {
    const manifest = edited('harbor-goods', (m) => { (m.channels[0] as { value: unknown }).value = 42; });
    expect(problems(manifest)).toEqual(['channels[ch-slack].value: wrong_kind']);
  });

  test('a shape problem does not hide a rule problem in another row (FR-006)', () => {
    const raw = JSON.parse(readFileSync(join(tree, 'manifests', 'invalid-middle.json'), 'utf8')) as { notes: Record<string, unknown>[] };
    const first = raw.notes[0];
    if (first) first.color = 'azul';
    const result = checkManifestText(JSON.stringify(raw), { projectsDir, receipts: [], hash: 'h' });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.problems.map((problem) => `${problem.path}: ${problem.rule}`)).toEqual(['notes[note-1].color: not_defined', 'notes[note-2].text: too_long']);
  });

  test('a row dropped for its shape does not raise rules about the whole manifest', () => {
    const raw = JSON.parse(readFileSync(join(tree, 'manifests', 'invalid-middle.json'), 'utf8')) as { contacts: Record<string, unknown>[] };
    const contact = raw.contacts[0];
    if (contact) delete contact.role;
    const result = checkManifestText(JSON.stringify(raw), { projectsDir, receipts: [], hash: 'h' });
    if (result.ok) throw new Error('expected problems');
    expect(result.problems.map((problem) => `${problem.path}: ${problem.rule}`)).toEqual(['contacts[ivy-sample].role: missing', 'notes[note-2].text: too_long']);
  });

  test('a broken top-level field stops at the shape problems', () => {
    const raw = JSON.parse(readFileSync(join(tree, 'manifests', 'invalid-middle.json'), 'utf8')) as Record<string, unknown>;
    delete raw.client;
    const result = checkManifestText(JSON.stringify(raw), { projectsDir, receipts: [], hash: 'h' });
    if (result.ok) throw new Error('expected problems');
    expect(result.problems.map((problem) => `${problem.path}: ${problem.rule}`)).toEqual(['client: missing']);
  });

  test('a near match of a value in the folder is refused unless listed in newValues (FR-005)', () => {
    const other = edited('maple-prospect', (m) => {
      const channel = m.contacts[0]?.channels[0];
      if (channel) channel.name = 'G-mail';
      m.engagement.source = 'referal';
    });
    const result = check(fixture('harbor-goods'), [other]);
    if (result.ok) throw new Error('expected problems');
    expect(result.problems).toEqual([
      { path: 'contacts[rita-sample].channels[ch-rita-email].name', rule: 'near_match', message: 'near g-mail' },
      { path: 'engagement.source', rule: 'near_match', message: 'near referal' },
    ]);
    const confirmed = edited('harbor-goods', (m) => { m.newValues = { channelNames: ['Gmail'], sources: ['referral'] }; });
    expect(check(confirmed, [other]).ok).toBe(true);
  });

  test('the same value written two ways is not a near match', () => {
    const other = edited('maple-prospect', (m) => {
      const channel = m.contacts[0]?.channels[0];
      if (channel) channel.name = ' GMAIL ';
    });
    expect(check(fixture('harbor-goods'), [other]).ok).toBe(true);
  });

  test('every problem is listed, not only the first', () => {
    const manifest = edited('harbor-goods', (m) => {
      (m.notes[0] as { text: string }).text = 'y'.repeat(281);
      (m.tasks[0] as { estimate: number }).estimate = 4;
      m.documents.push({ id: 'doc-2', path: 'bitacora-missing.md', title: 'No existe' });
    });
    expect(problems(manifest)).toEqual(['notes[contract-1].text: too_long', 'tasks[task-1].estimate: out_of_range: 5-480', 'documents[doc-2].path: not_found']);
  });

  test('a second engagement channel is main_channel_exists (GitHub #9)', () => {
    const manifest = edited('harbor-goods', (m) => { m.channels.push({ id: 'ch-gmail', name: 'Gmail', value: 'orders inbox' }); });
    expect(problems(manifest)).toEqual(['channels[ch-gmail].name: main_channel_exists']);
  });

  test('every engagement channel after the first is main_channel_exists', () => {
    const manifest = edited('harbor-goods', (m) => {
      m.channels.push({ id: 'ch-gmail', name: 'Gmail', value: 'orders inbox' });
      m.channels.push({ id: 'ch-phone', name: 'WhatsApp', value: '+1 555 0100' });
    });
    expect(problems(manifest)).toEqual(['channels[ch-gmail].name: main_channel_exists', 'channels[ch-phone].name: main_channel_exists']);
  });

  test('a second engagement channel and a long note are both reported (FR-004)', () => {
    const manifest = edited('harbor-goods', (m) => {
      (m.notes[0] as { text: string }).text = 'y'.repeat(281);
      m.channels.push({ id: 'ch-gmail', name: 'Gmail', value: 'orders inbox' });
    });
    expect(problems(manifest).sort()).toEqual(['channels[ch-gmail].name: main_channel_exists', 'notes[contract-1].text: too_long']);
  });

  test('a repeated contact channel is duplicate_channel', () => {
    const manifest = edited('harbor-goods', (m) => { m.contacts[0]?.channels.push({ id: 'ch-rita-email-2', name: 'Gmail', value: 'rita@example.com' }); });
    expect(problems(manifest)).toEqual(['contacts[rita-sample].channels[ch-rita-email-2].value: duplicate_channel']);
  });

  test('a repeated engagement channel is duplicate_channel, checked before main_channel_exists', () => {
    const manifest = edited('harbor-goods', (m) => { m.channels.push({ id: 'ch-slack-2', name: 'Slack', value: 'harbor workspace' }); });
    expect(problems(manifest)).toEqual(['channels[ch-slack-2].value: duplicate_channel']);
  });

  test('a blank engagement channel is empty and does not count as the main channel', () => {
    const manifest = edited('harbor-goods', (m) => {
      (m.channels[0] as { value: string }).value = '  ';
      m.channels.push({ id: 'ch-gmail', name: 'Gmail', value: 'orders inbox' });
    });
    expect(problems(manifest)).toEqual(['channels[ch-slack].value: empty']);
  });

  test('a contact may have several different channels', () => {
    expect(check(edited('harbor-goods', (m) => { m.contacts[0]?.channels.push({ id: 'ch-rita-phone', name: 'WhatsApp', value: '+1 555 0101' }); })).ok).toBe(true);
    expect(check(edited('harbor-goods', (m) => { m.channels = []; })).ok).toBe(true);
  });
});

describe('checkManifest: the report', () => {
  test('holds every item kind, in English, in order', () => {
    const report = reportOf(fixture('harbor-goods'));
    const order = ['Stage: active', 'Contacts', 'Rita Example (client)', 'Gmail: rita@example.com', 'Engagement channels', 'Slack: harbor workspace (access: app)', 'Notes', 'contract', 'Mensual, USD 900', 'recurring', 'Informe semanal cada viernes', 'Tasks', 'Documents', 'bitacora.md', 'Vocabulary'];
    let at = -1;
    for (const part of order) {
      const next = report.indexOf(part, at + 1);
      expect(next, part).toBeGreaterThan(at);
      at = next;
    }
  });

  test('sorts tasks by due date with their flags and estimates, and marks follow-ups', () => {
    const report = reportOf(fixture('harbor-goods'));
    const first = report.indexOf('2026-12-07 Entregar el tema nuevo [deadline] (30 min)');
    const second = report.indexOf('2026-12-08 Preparar el informe de diciembre (60 min)');
    const third = report.indexOf('no date Revisar la velocidad de la tienda');
    expect(first).toBeGreaterThan(-1);
    expect(second).toBeGreaterThan(first);
    expect(third).toBeGreaterThan(second);
    expect(reportOf(fixture('harbor-goods-ads'))).toContain('2026-12-08 Seguimiento a Rita Example: aprobación del hito [follow-up]');
  });

  test.each(['Follow up with Rita Example: milestone approval', 'Seguimiento a Rita Example: aprobación'])('marks "%s" as a follow-up (spec 020)', (title) => {
    const report = reportOf(edited('harbor-goods', (m) => { if (m.tasks[0]) m.tasks[0].title = title; }));
    expect(report).toMatch(new RegExp(`${title}.* \\[follow-up\\]`));
    expect(report.match(/\[follow-up\]/g)).toHaveLength(1);
  });

  test('lists the rows left out with their reasons', () => {
    expect(reportOf(fixture('maple-prospect'))).toContain('Revisar la validación 404 (tabla de fechas límite): hecho antes del corte');
  });

  test('lists the vocabulary of the folder once per value, and marks the values new on purpose', () => {
    const other = edited('maple-prospect', (m) => {
      const channel = m.contacts[0]?.channels[0];
      if (channel) channel.name = 'gmail';
    });
    const report = reportOf(edited('harbor-goods', (m) => { m.newValues = { channelNames: ['Slack'] }; }), [other]);
    expect(report).toContain('  Channels: gmail, slack\n');
    expect(report).toContain('  New on purpose: slack');
  });
});
