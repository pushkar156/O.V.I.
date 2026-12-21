// Synthetic desktop regression. Invoked only from the isolated Electron probe.
const { setTimeout: pause } = require('node:timers/promises');

module.exports = async function verify(contents, run, stage) {
  const replies = () => run("Array.from(document.querySelectorAll('[data-assistant-message] p'), p => p.innerText.trim())");
  async function waitFor(check, reason, attempts = 80) {
    for (let i = 0; i < attempts; i++) {
      if (await check()) return;
      await pause(250);
    }
    throw Error(reason);
  }

  async function send(message, expected) {
    const previous = (await replies()).length;
    await run("document.querySelector('textarea').focus()");
    await contents.insertText(message);
    await pause(200);
    for (const type of ['keyDown', 'keyUp']) contents.sendInputEvent({ type, keyCode: 'Enter' });
    await waitFor(async () => (await replies()).length > previous &&
      await run("!document.querySelector('.caret') && !document.querySelector('select:disabled')"),
      'Turn did not complete', 520);
    const answer = (await replies()).at(-1);
    if (!expected.test(answer)) throw Error('Unexpected synthetic answer: ' + answer.slice(0, 180));
  }

  if (!await run("!!window.electron && !!document.querySelector('select[aria-label=\"Conversation history\"]')")) {
    throw Error('Local Electron history controls missing');
  }
  if (stage === 'save') {
    await send('Reply with only the word OK.', /^OK$/);
    await send('Remember this: My preferred notebook color is violet.', /Saved memory #1/);
  } else if (stage === 'recall') {
    await waitFor(async () => (await replies()).includes('OK'), 'Saved session not restored');
    await run("document.querySelector('button[title=\"New session\"]').click()");
    await waitFor(async () => !(await replies()).length, 'New session did not clear old messages');
    await send('What is my preferred notebook color? Reply only with the color.', /violet/i);
    await send('Forget #1', /Forgot memory #1/);
  } else {
    throw Error('Unexpected test stage');
  }
};
