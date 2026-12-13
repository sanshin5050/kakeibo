import type { Rule, Transaction } from './types';
import { normalizeMerchant } from './normalize';
import { MF_DEFINITION } from '../import/builtin/mf';

function matches(t: Transaction, r: Rule): boolean {
  if (r.accountId !== '' && r.accountId !== t.accountId) return false;
  const keyword = normalizeMerchant(r.keyword);
  if (keyword === '') return false;
  return r.match === 'equals' ? t.merchant === keyword : t.merchant.includes(keyword);
}

/** Household never includes transfers or income. */
function enforceHousehold(t: Transaction): Transaction {
  return (t.kind === 'transfer' || t.kind === 'income') && t.household ? { ...t, household: false } : t;
}

export function classify(t: Transaction, rules: Rule[]): Transaction {
  if (t.classifiedBy === 'manual') return enforceHousehold(t);
  // Categories carried over from Money Forward were assigned by a person: treat as manual.
  if (t.source === MF_DEFINITION.id && t.major !== '') return enforceHousehold({ ...t, classifiedBy: 'manual' });

  const rule = [...rules].sort((a, b) => a.priority - b.priority).find((r) => matches(t, r));
  if (rule) {
    const next: Transaction = { ...t, major: rule.major, minor: rule.minor, classifiedBy: 'rule' };
    if (rule.kind !== '') next.kind = rule.kind;
    if (rule.excludeFromHousehold) next.household = false;
    return enforceHousehold(next);
  }
  if (t.major === '') return enforceHousehold({ ...t, major: '未分類', classifiedBy: 'unclassified' });
  return enforceHousehold(t);
}
