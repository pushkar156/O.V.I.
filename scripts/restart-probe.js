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
      await run("!!document.querySelector('[role=log][aria-busy=false]')"),
      'Turn did not complete', 520);
    const answer = (await replies()).at(-1);
    if (!expected.test(answer)) throw Error('Unexpected synthetic answer: ' + answer.slice(0, 180));
  }

  if (!await run("!!window.electron && !!document.querySelector('[aria-label=\"Conversation history\"]')")) {
    throw Error('Local Electron history controls missing');
  }
  if (stage === 'identity') {
    await waitFor(() => run("!!document.querySelector('textarea:not([readonly])')"), 'Composer did not load');
    await send('hello OVI', /\S/);
    await send('can you tell me ur names fullform', /Omnipresent Voice Intelligence/i);
    await send('Which language model powers you?', /Qwen/i);
  } else if (stage === 'save') {
    await waitFor(() => run("!!document.querySelector('textarea:not([readonly])')"), 'Composer did not load');
    const click = async (label, check) => {
      await run(`Array.from(document.querySelectorAll('button')).find(b => b.innerText.trim() === ${JSON.stringify(label)}).click()`);
      await waitFor(() => run(check), label + ' preview did not update');
    };
    await click('Coding', "!!document.querySelector('.mf-diff') && !!document.querySelector('main button:disabled')");
    await click('Issues', "document.querySelector('main').innerText.includes('No diagnostics')");
    await click('Voice', "!!document.querySelector('.mf-wave')");
    await click('Listening', "document.querySelector('main').innerText.includes('Microphone off') && !!document.querySelector('[data-state=Listening]')");
    await click('Screen', "!!document.querySelector('.mf-folder') && !!document.querySelector('main button:disabled')");
    await click('Cancel', "document.querySelector('main').innerText.includes('No action was taken')");
    await click('Settings', "!!document.querySelector('.mf-settings')");
    await click('Switch to light mode for this session', "!!document.querySelector('[data-theme=light]')");
    await click('Switch to dark mode for this session', "!!document.querySelector('[data-theme=dark]')");
    await click('Memory', "!!document.querySelector('[aria-label=\"Search memories\"]')");
    await click('Chat', "!!document.querySelector('textarea')");
    console.log('PASS: workspace navigation, preview boundaries, theme switch and memory');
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
