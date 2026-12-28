#!/usr/bin/env node
// Run "Same stolen money. Two shops." once on testnet and save it. The home
// page shows this run, labelled with its date, only when a live one fails.
import { writeFileSync } from 'node:fs';
import { RECORDED_PATH, newSet, prepareSet, runSet, viewOf } from '../app/server/shops.mjs';
import { keeperConfirm } from '../app/server/accounts.mjs';

await keeperConfirm();
const set = newSet();
await prepareSet(set);
await runSet(set);
writeFileSync(RECORDED_PATH, JSON.stringify(viewOf(set), null, 2) + '\n');
console.log(`Recorded ${set.finishedAt}: ordinary ${set.result.ordinary.canSpend}, KNOCK ${set.result.knock.canSpend} of ${set.result.total}`);
process.exit(0);
