import { cleanup, fireEvent, render, screen } from '@testing-library/preact';
import { useState } from 'preact/hooks';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MappingBuilder } from '../../src/ui/screens/MappingBuilder';
import { Import } from '../../src/ui/screens/Import';
import { detectDefinition } from '../../src/import/detect';
import { parseCsv } from '../../src/import/csv';
import { MemoryTableStore } from '../../src/store/memoryStore';
import { ensureSchema } from '../../src/store/ensureSchema';
import { HOUSEHOLD_SHEETS, PERSONAL_SHEETS } from '../../src/store/schema';
import { HouseholdRepo, PersonalRepo, type HouseholdData, type PersonalData } from '../../src/store/repo';
import type { ImportDefinition, Member } from '../../src/domain/types';

afterEach(cleanup);

const CSV = 'ご利用明細\n日付,店名,支払額,備考\n2026/12/01,ローソン,1280,x\n2026/12/02,スーパー,3000,y\n2026/12/03,駅,-500,z\n';
const BAD = '日付,店名,支払額\nあした,ローソン,1280\nきのう,スーパー,3000\n2026/12/03,駅,500\n';

const setRole = (col: number, role: string) =>
  fireEvent.change(screen.getByLabelText(`列${col}の役割`), { target: { value: role } });

describe('MappingBuilder', () => {
  it('builds definition from header selection and saves', () => {
    const onSaved = vi.fn();
    const rows = parseCsv(CSV);
    render(<MappingBuilder rows={rows} existing={[]} onSaved={onSaved} onCancel={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: '2行目を見出しにする' }));
    setRole(1, '利用日');
    setRole(2, '利用先');
    setRole(3, '金額');
    fireEvent.click(screen.getByLabelText('支出がプラスで書かれている'));
    fireEvent.input(screen.getByLabelText('名前'), { target: { value: '自作カード' } });
    expect(screen.getAllByText('ローソン')).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    const def = onSaved.mock.calls[0][0] as ImportDefinition;
    expect(def.id).toMatch(/^custom_[0-9a-z]{8}$/);
    expect(def.builtin).toBe(false);
    expect(def.name).toBe('自作カード');
    expect(def.accountType).toBe('card');
    expect(def.columns).toEqual({ date: '日付', merchant: '店名', amount: '支払額' });
    expect(def.detect.headerIncludes).toEqual(['日付', '店名', '支払額']);
    expect(def.amountSign).toBe('expense-positive');
    expect(def.kindRules).toEqual([]);
    expect(detectDefinition(rows, [def])?.id).toBe(def.id);
  });

  it('rejects mapping when dates unreadable', () => {
    const onSaved = vi.fn();
    render(<MappingBuilder rows={parseCsv(BAD)} existing={[]} onSaved={onSaved} onCancel={() => {}} />);
    setRole(1, '利用日');
    setRole(2, '利用先');
    setRole(3, '金額');
    fireEvent.input(screen.getByLabelText('名前'), { target: { value: 'x' } });
    const save = screen.getByRole('button', { name: '保存' }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    fireEvent.click(save);
    expect(onSaved).not.toHaveBeenCalled();
  });

  it('blocks save when a mapped column shares its header text with another column', () => {
    const csv = '日付,店名,金額,金額\n2026/12/01,ローソン,1280,0\n2026/12/02,スーパー,3000,0\n';
    render(<MappingBuilder rows={parseCsv(csv)} existing={[]} onSaved={() => {}} onCancel={() => {}} />);
    setRole(1, '利用日');
    setRole(2, '利用先');
    setRole(3, '出金');
    setRole(4, '入金');
    fireEvent.input(screen.getByLabelText('名前'), { target: { value: 'x' } });
    expect(screen.getByRole('alert').textContent).toContain('同じ見出しの列が複数あります');
    expect((screen.getByRole('button', { name: '保存' }) as HTMLButtonElement).disabled).toBe(true);
    setRole(4, '使わない');
    setRole(3, '使わない');
    setRole(3, '金額');
    expect(screen.getByRole('alert').textContent).toContain('同じ見出しの列が複数あります');
    setRole(3, '使わない');
    setRole(4, '金額');
    expect(screen.getByRole('alert').textContent).toContain('同じ見出しの列が複数あります');
  });

  it('refuses a role used twice', () => {
    render(<MappingBuilder rows={parseCsv(BAD)} existing={[]} onSaved={() => {}} onCancel={() => {}} />);
    setRole(1, '利用日');
    setRole(2, '利用日');
    expect(screen.getByRole('alert').textContent).toContain('利用日');
  });
});

describe('Import with mapping', () => {
  it('maps an undetected file, saves, then previews it', async () => {
    const me: Member = { id: 'm_1', name: '太郎', email: 'a@example.com', groupId: 'g_1', joinedAt: '' };
    const pStore = new MemoryTableStore();
    const hStore = new MemoryTableStore();
    await ensureSchema(pStore, PERSONAL_SHEETS);
    await ensureSchema(hStore, HOUSEHOLD_SHEETS);
    const personal = new PersonalRepo(pStore);
    const household = new HouseholdRepo(hStore);
    const init = { p: await personal.load(), h: await household.load() };
    function Harness() {
      const [d, setD] = useState<{ p: PersonalData; h: HouseholdData }>(init);
      return (
        <Import me={me} personal={d.p} household={d.h} repos={{ personal, household }}
          now={() => '2026-12-13T00:00:00.000Z'}
          onDone={async () => setD({ p: await personal.load(), h: await household.load() })} />
      );
    }
    const view = render(<Harness />);
    const input = view.container.querySelector('input[type=file]') as HTMLInputElement;
    Object.defineProperty(input, 'files', { value: [new File([CSV], 'u.csv')], configurable: true });
    fireEvent.change(input);
    fireEvent.click(await screen.findByRole('button', { name: '列を自分で対応付ける' }));
    fireEvent.click(screen.getByRole('button', { name: '2行目を見出しにする' }));
    setRole(1, '利用日');
    setRole(2, '利用先');
    setRole(3, '金額');
    fireEvent.input(screen.getByLabelText('名前'), { target: { value: '自作カード' } });
    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    await screen.findByText('形式: 自作カード');
    expect((await personal.load()).definitions).toHaveLength(1);
    await screen.findByText('口座を追加');
  });

  it('after saving a definition whose reload fails, import is marked stale', async () => {
    const me: Member = { id: 'm_1', name: '太郎', email: 'a@example.com', groupId: 'g_1', joinedAt: '' };
    const pStore = new MemoryTableStore();
    const hStore = new MemoryTableStore();
    await ensureSchema(pStore, PERSONAL_SHEETS);
    await ensureSchema(hStore, HOUSEHOLD_SHEETS);
    const personal = new PersonalRepo(pStore);
    const household = new HouseholdRepo(hStore);
    const save = vi.spyOn(personal, 'saveDefinitions');
    const init = { p: await personal.load(), h: await household.load() };
    function Harness() {
      const [d] = useState<{ p: PersonalData; h: HouseholdData }>(init);
      return (
        <Import me={me} personal={d.p} household={d.h} repos={{ personal, household }}
          now={() => '2026-12-13T00:00:00.000Z'}
          onDone={async () => false} />
      );
    }
    const view = render(<Harness />);
    const input = view.container.querySelector('input[type=file]') as HTMLInputElement;
    Object.defineProperty(input, 'files', { value: [new File([CSV], 'u.csv')], configurable: true });
    fireEvent.change(input);
    fireEvent.click(await screen.findByRole('button', { name: '列を自分で対応付ける' }));
    fireEvent.click(screen.getByRole('button', { name: '2行目を見出しにする' }));
    setRole(1, '利用日');
    setRole(2, '利用先');
    setRole(3, '金額');
    fireEvent.input(screen.getByLabelText('名前'), { target: { value: '自作カード' } });
    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    await screen.findByText('再読み込みしてからやり直してください');
    // The definitions list is stale now: a second save must not be possible (it would drop the first one).
    expect((screen.getByRole('button', { name: '列を自分で対応付ける' }) as HTMLButtonElement).disabled).toBe(true);
    expect(save).toHaveBeenCalledTimes(1);
  });
});
