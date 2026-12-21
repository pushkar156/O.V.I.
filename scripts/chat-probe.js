// Exercise the actual V3 controlled textarea and Enter handler, not a direct API call.
const { once } = require('node:events');
const { writeFileSync } = require('node:fs');
const path = require('node:path');
const { setTimeout: pause } = require('node:timers/promises');

module.exports = async function probe(contents) {
  await once(contents, 'did-finish-load');
  const run = code => contents.executeJavaScript(code);
  for (let i = 0; i < 100; i++) {
    if (await run(`(() => {
      const box = document.querySelector('textarea');
      if (!box || !Object.keys(box).some(k => k.startsWith('__reactProps'))) return false;
      box.focus();
      return true;
    })()`)) break;
    await pause(150);
  }
  if (!await run("document.activeElement.tagName === 'TEXTAREA'")) {
    throw Error('V3 composer unavailable');
  }
  await contents.insertText('Reply with only the word OK.');
  await pause(200);
  contents.sendInputEvent({ type: 'keyDown', keyCode: 'Enter' });
  contents.sendInputEvent({ type: 'keyUp', keyCode: 'Enter' });
  for (let i = 0; i < 360; i++) {
    await pause(250);
    const reply = await run("document.querySelector('.rise p')?.innerText.trim()");
    if (reply === 'OK' && await run("!!window.electron && !document.querySelector('.caret')")) {
      writeFileSync(path.join(process.env.OVI_TEST_PROFILE, 'rendered.txt'), reply);
      console.log('V3 assistant rendered OK');
      return;
    }
    if (reply && /offline|error/i.test(reply)) throw Error(reply);
  }
  throw Error('No matching V3 response');
};
