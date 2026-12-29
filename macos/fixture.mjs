// Pass a tiny, synthetic encrypted backup to the isolated native --check.
import {randomUUID} from 'node:crypto';
import {addManual,emptyLedger} from '../ui/ledger.js';
import {encryptCopy} from '../ui/storage.js';

export async function backupFixture(encode=encryptCopy){
  const password=randomUUID();
  const ledger=addManual(emptyLedger(),{day:'2030-01-03',time:'12:00:00',cents:1100,
    peer:'合账本自检书店',kind:'expense',category:'其他支出',note:'迁移演练'});
  return JSON.stringify({contents:await encode(ledger,password),password});
}
