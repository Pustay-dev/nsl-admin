import assert from 'node:assert/strict';
import { filterGroups } from '../src/order-search.js';

const groups = [
  { id: '6001', name: '#1023', customer: 'Jana Nováková', email: 'jana@seznam.cz', items: [{ session_ref: 'USER-0042', edit_note: 'Přidej brýle na psa' }] },
  { id: '6002', name: '#1024', customer: 'Petr Dvořák', email: 'petr@example.com', items: [{ session_ref: 'USER-0043', edit_note: null }] },
];
const ids = q => filterGroups(groups, q).map(g => g.id).join();
assert.equal(ids('#1023'), '6001'); assert.equal(ids('1023'), '6001'); assert.equal(ids('6002'), '6002');
assert.equal(ids('JANA@'), '6001'); assert.equal(ids('example.com'), '6002'); assert.equal(ids('novakova'), '6001');
assert.equal(ids('bryle'), '6001', 'edit note, diacritics-insensitive'); assert.equal(ids(''), '6001,6002'); assert.equal(ids('zzz'), '');
console.log('order-search ok');
