import { cleanup, render, screen } from '@testing-library/preact';
import { afterEach, expect, it } from 'vitest';
import { buildDemo } from '../src/demoData';
import { Household } from '../src/ui/screens/Household';

afterEach(cleanup);

it('demo seed renders the household screen with a budget section', async () => {
  const nowIso = new Date().toISOString();
  const { me, repos } = await buildDemo(nowIso);
  const [personal, household] = [await repos.personal.load(), await repos.household.load()];
  render(<Household me={me} personal={personal} household={household} repos={repos} now={() => nowIso} onDone={async () => undefined} />);
  expect(screen.getByLabelText('担当グループ別')).toBeTruthy();
  expect(household.transactions.length).toBeGreaterThan(40);
  // Privacy: balances and total assets never show up on the household screen.
  expect(document.body.textContent).not.toContain('総資産');
  expect(document.body.textContent).not.toContain('842,350');
  expect(document.body.textContent).not.toContain('残高');
});
