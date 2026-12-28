import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8');

const workflows = [
  '.github/workflows/import-community.yml',
  '.github/workflows/import-slackmojis.yml',
  '.github/workflows/import-discords.yml',
  '.github/workflows/import-emojigg.yml',
  '.github/workflows/import-eplus.yml',
  '.github/workflows/sync-emojis.yml',
];

for (const path of workflows) {
  test(`${path} publishes only after verification and checkpoint push`, async () => {
    const workflow = await read(path);
    const publish = workflow.indexOf('bash ../app/scripts/publish-import.sh');
    for (const marker of ['VERIFY_DATA_ASSET_PREFIXES:', 'git push', 'verify-data.mjs']) {
      assert.ok(workflow.indexOf(marker) >= 0 && workflow.lastIndexOf(marker) < publish, marker);
    }
    assert.match(workflow, /group: emoji-data-write\s+queue: max/);
    assert.doesNotMatch(workflow, /gh pr |pull-requests: write|continue-on-error: true/);
    assert.match(workflow, /published: .*steps.publish.outcome == .success./);
    assert.match(workflow, /if: needs\.(import|sync)\.outputs.published == .true./);
    assert.match(workflow, /gh workflow run deploy-pages\.yml/);
    assert.match(workflow, /gh workflow run sync-turso\.yml/);
    assert.match(workflow, /Recovery summary/);
  });
}

test('Emoji.gg checks out legacy images and fails closed on unreadable assets', async () => {
  assert.match(await read(workflows[3]), /\/public\/emojis\/community\/emojigg-pepe\//);
  assert.match(await read('scripts/import-emojigg.mjs'), /throw new Error\(`Cannot read existing Emoji.gg asset/);
});
