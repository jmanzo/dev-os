import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import { crmDomain } from '../../../src/core/crm/index.ts';
import { shippedEventTypes } from '../../../src/core/events/index.ts';
import { withOwner } from '../../support/doors.ts';

const root = fileURLToPath(new URL('../../..', import.meta.url));
const skill = (name: string): string => readFileSync(join(root, 'skills', name), 'utf8').trim();
const options = { domain: crmDomain, registry: shippedEventTypes };

async function setUp(call: (name: string, input: unknown) => Promise<unknown>): Promise<{ engagementId: string; taskId: string; version: number }> {
  await call('append_events', { subject: { kind: 'organization' }, version: 0, idempotencyKey: 'k-sp-org', events: [{ type: 'organization_created', data: { name: 'Northwind Example Co' } }] });
  await call('append_events', { subject: { kind: 'engagement' }, version: 0, idempotencyKey: 'k-sp-eng', events: [{ type: 'engagement_created', data: { organizationId: 'org_1', name: 'Tienda Ejemplo', engagementType: 'scoped' } }] });
  const added = (await call('add_task', { engagementId: 'eng_2', version: 2, idempotencyKey: 'k-sp-task', title: 'Enviar cotización' })) as { taskId: string; version: number };
  return { engagementId: 'eng_2', taskId: added.taskId, version: added.version };
}

describe('the process is served (US8)', () => {
  test('US8-1: the MCP instructions equal skills/server-instructions.md', async () => {
    await withOwner((doors) => {
      expect(doors.mcp.getInstructions()).toBe(skill('server-instructions.md'));
    }, options);
  });

  test('US8-2 and US8-6: standup carries skills/standup.md on both doors', async () => {
    await withOwner(async (doors) => {
      for (const door of [doors.http, doors.mcp]) {
        const result = (await door.call('standup', {})) as { procedure?: string };
        expect(result.procedure).toBe(skill('standup.md'));
      }
    }, options);
  });

  test('spec 021: standup carries skills/work-blocks.md on both doors', async () => {
    await withOwner(async (doors) => {
      for (const door of [doors.http, doors.mcp]) expect(await door.call('standup', {})).toMatchObject({ workBlocks: skill('work-blocks.md') });
    }, options);
  });

  test('spec 021: each tool that changes a task serves its rule for work blocks, also on a retry', async () => {
    await withOwner(async (doors) => {
      const plan = skill('work-blocks.md');
      const end = skill('end-blocks.md');
      const { engagementId, taskId, version } = await setUp((name, input) => doors.http.call(name, input));
      const cases = [
        { name: 'add_task', input: { title: 'Send the report' }, workBlocks: plan },
        { name: 'change_task', input: { taskId, estimate: 30 }, workBlocks: plan },
        { name: 'close_task', input: { taskId, summary: 'Sent.', nextTask: { title: 'Follow up' } }, workBlocks: `${end}\n\n${plan}`, procedure: skill('close-task.md') },
        { name: 'close_task', input: { summary: 'Done.' }, workBlocks: end, procedure: skill('close-task.md') },
        { name: 'drop_task', input: { reason: 'Not needed.' }, workBlocks: end },
      ];
      const added: string[] = [];
      let current = version;
      for (const [index, item] of cases.entries()) {
        const target = index < 3 ? {} : { taskId: added.shift() };
        const input = { engagementId, version: current, idempotencyKey: `k-wb-${String(index)}`, ...target, ...item.input };
        const first = (await doors.mcp.call(item.name, input)) as { status: string; version: number; taskId?: string; workBlocks?: string; procedure?: string };
        expect(first.status).toBe('accepted');
        expect(first.workBlocks).toBe(item.workBlocks);
        expect(first.procedure).toBe(item.procedure);
        expect(await doors.http.call(item.name, input)).toMatchObject({ status: 'accepted', workBlocks: item.workBlocks });
        if (index === 0 || index === 2) added.push(first.taskId ?? '');
        current = first.version;
      }
    }, options);
  });

  test('spec 021: a rejected write and the other tools serve no rule for work blocks', async () => {
    await withOwner(async (doors) => {
      const { engagementId, taskId, version } = await setUp((name, input) => doors.http.call(name, input));
      const at = (key: string, input: object): object => ({ engagementId, version, idempotencyKey: key, ...input });
      const rejected = [
        await doors.mcp.call('add_task', at('k-wr-1', {})),
        await doors.mcp.call('change_task', { ...at('k-wr-2', { taskId, estimate: 30 }), version: version - 1 }),
        await doors.mcp.call('close_task', at('k-wr-3', { taskId })),
        await doors.mcp.call('drop_task', at('k-wr-4', { taskId })),
      ];
      for (const result of rejected) {
        expect(result).toMatchObject({ status: 'rejected' });
        expect(result).not.toHaveProperty('workBlocks');
      }
      const note = (await doors.mcp.call('add_note', at('k-wr-5', { noteKind: 'rule', text: 'Short updates.' }))) as { version: number };
      const appended = (await doors.mcp.call('append_events', { subject: { kind: 'engagement', id: engagementId }, version: note.version, idempotencyKey: 'k-wr-6', events: [{ type: 'channel_added', data: { name: 'slack', value: '#x' } }, { type: 'task_changed', data: { taskId, estimate: 30 } }] })) as { version: number };
      const channelId = `chn_${String(note.version + 1)}`;
      const checked = await doors.mcp.call('mark_channel_checked', { idempotencyKey: 'k-wr-7', checks: [{ subject: { kind: 'engagement', id: engagementId }, version: appended.version, channelIds: [channelId] }] });
      for (const result of [note, appended, checked]) {
        expect(result).toMatchObject({ status: 'accepted' });
        expect(result).not.toHaveProperty('workBlocks');
      }
    }, options);
  });

  test('US8-3 and FR-019: an accepted close_task carries its procedure on both doors, and a rejected one does not', async () => {
    await withOwner(async (doors) => {
      const { engagementId, taskId, version } = await setUp((name, input) => doors.http.call(name, input));
      const rejected = await doors.mcp.call('close_task', { engagementId, version, idempotencyKey: 'k-sp-bad', taskId });
      expect(rejected).toMatchObject({ status: 'rejected' });
      expect(rejected).not.toHaveProperty('procedure');
      const closed = await doors.mcp.call('close_task', { engagementId, version, idempotencyKey: 'k-sp-close', taskId, summary: 'Envié la cotización.' });
      expect(closed).toMatchObject({ status: 'accepted', procedure: skill('close-task.md'), openTasks: [] });
      expect(closed).toHaveProperty('version');
      expect(closed).toHaveProperty('events');
      const again = await doors.http.call('close_task', { engagementId, version, idempotencyKey: 'k-sp-close', taskId, summary: 'Envié la cotización.' });
      expect(again).toMatchObject({ status: 'accepted', procedure: skill('close-task.md') });
    }, options);
  });

  test('US8-5: the prompts standup and brief are listed, and brief takes engagement', async () => {
    await withOwner(async (doors) => {
      const prompts = await doors.mcp.listPrompts();
      expect(prompts.map((prompt) => prompt.name).sort()).toEqual(['brief', 'cutover', 'standup']);
      expect(prompts.find((prompt) => prompt.name === 'cutover')?.arguments ?? []).toEqual([]);
      for (const prompt of prompts) expect(prompt.description).toBeTruthy();
      expect(prompts.find((prompt) => prompt.name === 'standup')?.arguments ?? []).toEqual([]);
      expect(prompts.find((prompt) => prompt.name === 'brief')?.arguments).toEqual([expect.objectContaining({ name: 'engagement', required: true })]);
    }, options);
  });

  test('getPrompt returns one user message with the engagement named', async () => {
    await withOwner(async (doors) => {
      const standup = await doors.mcp.getPrompt({ name: 'standup' });
      expect(standup.messages).toEqual([{ role: 'user', content: { type: 'text', text: skill('prompt-standup.md') } }]);
      const brief = await doors.mcp.getPrompt({ name: 'brief', arguments: { engagement: 'tienda' } });
      expect(brief.messages).toHaveLength(1);
      const text = brief.messages[0]?.content.text ?? '';
      expect(brief.messages[0]?.role).toBe('user');
      expect(text).toContain('tienda');
      expect(text).not.toContain('{engagement}');
      expect(text).toContain('engagement_brief');
      expect(text).toContain('latest standup');
      expect(text).toContain('ask the owner');
    }, options);
  });

  test('an unknown prompt or a missing argument is the SDK error, and no rejection is logged', async () => {
    await withOwner(async (doors) => {
      await expect(doors.mcp.getPrompt({ name: 'nothing' })).rejects.toThrow();
      await expect(doors.mcp.getPrompt({ name: 'brief' })).rejects.toThrow();
      expect(doors.logLines()).toEqual([]);
    }, options);
  });

  test('the cutover prompt returns skills/cutover.md verbatim as one user message', async () => {
    await withOwner(async (doors) => {
      const cutover = await doors.mcp.getPrompt({ name: 'cutover' });
      expect(cutover.messages).toEqual([{ role: 'user', content: { type: 'text', text: skill('cutover.md') } }]);
    }, options);
  });

  test('US5-4: the standup procedure carries the rules left in the old process', async () => {
    await withOwner(async (doors) => {
      const result = (await doors.http.call('standup', {})) as { procedure?: string };
      expect(result.procedure).toContain('since the last standup');
      expect(result.procedure).toContain('waiting engagement');
    }, options);
  });

  test('spec 019: the standup serves the Answer format on both doors', async () => {
    await withOwner(async (doors) => {
      for (const door of [doors.http, doors.mcp]) {
        const { procedure } = (await door.call('standup', {})) as { procedure?: string };
        for (const phrase of ['status, go straight to Answer', '## Answer', '`doneToday`', '`dayList`', '`nextDue`', '`waitingTasks`', '`waitingOn`', '`checkedToday`']) expect(procedure).toContain(phrase);
      }
    }, options);
  });

  test('spec 019: the instructions have the "status" trigger, and the standup tool names it', async () => {
    await withOwner(async (doors) => {
      expect(doors.mcp.getInstructions()).toContain('When the owner says "status"');
      const tools = await doors.mcp.list();
      expect(tools.find((tool) => tool.name === 'standup')?.description).toContain('status');
    }, options);
  });

  test('the HTTP door has no instructions or prompts route', async () => {
    await withOwner(async (doors) => {
      expect((await doors.http.get('/prompts')).status).toBe(404);
      expect((await doors.http.get('/instructions')).status).toBe(404);
    }, options);
  });

  test('the prompts capability is declared', async () => {
    await withOwner((doors) => {
      expect(doors.mcp.capabilities()).toHaveProperty('prompts');
    }, options);
    expect(true).toBe(true);
  });
});
