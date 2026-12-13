import type { ImportDefinition } from '../../domain/types';
import { AMEX_DEFINITION } from './amex';
import { MF_DEFINITION } from './mf';
import { RAKUTEN_BANK_DEFINITION } from './rakutenBank';
import { RAKUTEN_CARD_DEFINITION } from './rakutenCard';
import { TAKASHIMAYA_DEFINITION } from './takashimaya';

export const BUILTIN_DEFINITIONS: ImportDefinition[] = [
  MF_DEFINITION, AMEX_DEFINITION, RAKUTEN_CARD_DEFINITION, RAKUTEN_BANK_DEFINITION, TAKASHIMAYA_DEFINITION,
];
export { MF_DEFINITION, AMEX_DEFINITION, RAKUTEN_CARD_DEFINITION, RAKUTEN_BANK_DEFINITION, TAKASHIMAYA_DEFINITION };
