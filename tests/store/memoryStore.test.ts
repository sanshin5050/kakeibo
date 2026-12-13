import { MemoryTableStore } from '../../src/store/memoryStore';
import { runTableStoreContract } from './tableStoreContract';

runTableStoreContract('MemoryTableStore', () => new MemoryTableStore());
