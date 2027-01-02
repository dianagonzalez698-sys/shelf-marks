import 'fake-indexeddb/auto';
import assert from 'node:assert/strict';
import * as store from '../js/store.js';

const inserted = await store.putManyAcross([
  { storeName: 'books', values: [{ id: 'atomic-book', title: 'Atomicity' }] },
  { storeName: 'words', values: [{ id: 'atomic-word', word: 'integrity' }] },
]);
assert.equal(inserted, 2);
assert.equal((await store.get('books', 'atomic-book')).title, 'Atomicity');
assert.equal((await store.get('words', 'atomic-word')).word, 'integrity');

await assert.rejects(
  store.putManyAcross([
    { storeName: 'books', values: [{ id: 'must-rollback', title: 'Should not persist' }] },
    // The object store uses keyPath=id. This invalid row causes the whole
    // IndexedDB transaction to abort, including the valid first write.
    { storeName: 'words', values: [{ word: 'missing id' }] },
  ]),
);

assert.equal(await store.get('books', 'must-rollback'), undefined);
assert.equal(await store.get('words', 'missing id'), undefined);
console.log('IndexedDB multi-store atomicity checks passed.');
