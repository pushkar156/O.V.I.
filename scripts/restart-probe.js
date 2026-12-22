// Synthetic desktop regression. Invoked only from the isolated Electron probe.
const { setTimeout: pause } = require('node:timers/promises');

module.exports = async function verify(contents, run, stage) {
  await run(`(() => {
    const label = document.createElement('div');
    label.textContent = 'Automated test · Temporary data · Please leave this window untouched';
    label.style.cssText = 'position:fixed;bottom:0;left:0;right:0;background:#ffc977;color:#151520;text-align:center;z-index:9999;pointer-events:none';
    document.body.appendChild(label);
  })()`);
  // A response can span several paragraphs, lists or headings. Inspect one complete turn.
  const replies = () => run("Array.from(document.querySelectorAll('[data-assistant-message] > div'), el => el.innerText.trim())");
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
    await waitFor(() => run(`document.querySelector('textarea')?.value === ${JSON.stringify(message)} && !!document.querySelector('button[aria-label="Send"]:enabled')`),
      'Synthetic input did not reach the composer');
    if (stage.startsWith('profile') || stage.startsWith('continuity')) {
      await run("document.querySelector('button[aria-label=Send]').click()");
    } else {
      for (const type of ['keyDown', 'keyUp']) contents.sendInputEvent({ type, keyCode: 'Enter' });
    }
    await waitFor(async () => (await replies()).length > previous &&
      await run("!!document.querySelector('[role=log][aria-busy=false]')"),
      'Turn did not complete', 520);
    const answer = (await replies()).at(-1);
    if (!expected.test(answer)) {
      if (stage === 'forgotten') throw Error(/violet|turquoise/i.test(answer)
        ? 'Forgotten color in answer' : 'No explicit acknowledgement of missing preference');
      throw Error('Unexpected answer during ' + stage + ' turn ' + (previous + 1));
    }
  }

  if (!await run("!!window.electron && !!document.querySelector('[aria-label=\"Conversation history\"]')")) {
    throw Error('Local Electron history controls missing');
  }
  if (stage.startsWith('continuity')) {
    await require('./continuity-probe')(run, stage, send, waitFor);
    return;
  }
  if (stage === 'learn' || stage === 'learn-return') {
    await require('./learning-probe')(contents, run, stage, send, waitFor);
    return;
  }
  if (stage === 'accessibility') {
    await require('./accessibility-probe')(contents, run, waitFor);
    return;
  }
  if (stage === 'profile' || stage === 'profile-return') {
    await waitFor(() => run("!!document.querySelector('textarea:not([readonly])')"), 'No composer');
    if (stage === 'profile') {
      await waitFor(() => run("!!document.querySelector('.mf-profile input')"), 'No setup');
      await run("document.querySelector('.mf-profile input').focus()");
      await contents.insertText('Nila');
      await pause(200);
      await run("document.querySelector('.mf-profile .mf-primary').click()");
      await waitFor(() => run("!document.querySelector('.mf-profile')"), 'Profile not saved');
      await send('hi', /\S/);
      await send('what is ur name full form', /Omnipresent Voice Intelligence/i);
      await send('and what is my name', /Nila/);
      await send('For this reply only address me as Sky. Say hello to me.', /Sky/);
      await send('What should you normally call me?', /Nila/);
    } else {
      await waitFor(async () => (await replies()).length >= 5, 'Profile history missing');
      await run("document.querySelector('button[title=\"New session\"]').click()");
      await waitFor(async () => !(await replies()).length, 'Expected fresh chat');
      await send('Write a welcome note addressed to me by my preferred name.', /Nila/);
      await send('माझं नाव काय आहे? मराठीत उत्तर दे.', /(?=.*Nila)(?=.*[\u0900-\u097f])/s);
    }
  } else if (stage === 'identity') {
    await waitFor(() => run("!!document.querySelector('textarea:not([readonly])')"), 'Composer did not load');
    await send('hello OVI', /\S/);
    await send('can you tell me ur names fullform', /Omnipresent Voice Intelligence/i);
    await send('Which language model powers you?', /Qwen/i);
  } else if (stage === 'forgotten') {
    await waitFor(async () => (await replies()).some(r => /turquoise/i.test(r)), 'Edited session missing');
    // The gate is forgetting. Reject either stored value even if the reply also denies knowing it.
    await send('Which shade did I choose for my notebook? If unknown reply only UNKNOWN.',
      /^(?![\s\S]*(?:violet|turquoise|\b(?:red|blue|green|purple|pink|yellow|orange|teal|black|white|brown|gray|grey)\b))[\s\S]*\bunknown\b/i);
    await send('List my memories', /No saved memories/);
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
    for (const method of ['stop', 'escape', 'new']) {
      await run("document.querySelector('textarea').focus()");
      await contents.insertText('Synthetic slow stream');
      await waitFor(() => run("!!document.querySelector('button[aria-label=Send]:enabled')"), 'Composer unavailable');
      await run("document.querySelector('button[aria-label=Send]').click()");
      await waitFor(async () => (await replies()).at(-1) === 'Partial', 'Partial reply did not render');
      if (method === 'stop') await run("document.querySelector('.mf-composer .mf-primary').click()");
      if (method === 'escape') {
        for (const type of ['keyDown', 'keyUp']) contents.sendInputEvent({ type, keyCode: 'Escape' });
      }
      if (method !== 'new') await waitFor(async () => /Stopped/.test((await replies()).at(-1)), 'Stop failed');
      await run("document.querySelector('button[title=\"New session\"]').click()");
      await waitFor(async () => !(await replies()).length, 'Cancelled response leaked into new chat');
    }
    await send('Synthetic missing model', /model unavailable/i);
    await send('Synthetic timeout', /timed out/i);
    await send('Reply with only the word OK.', /^OK$/);
    await send('Remember this: My preferred notebook color is violet.', /Saved memory #1/);
  } else if (stage === 'recall') {
    await waitFor(async () => (await replies()).includes('OK'), 'Saved session not restored');
    await run("document.querySelector('button[title=\"New session\"]').click()");
    await waitFor(async () => !(await replies()).length, 'New session did not clear old messages');
    await send('What is my preferred notebook color? Reply only with the color.', /violet/i);
    await send('Edit memory #1: My preferred notebook color is turquoise.', /Updated memory #1/);
    await send('What is my preferred notebook color? Reply only with the color.', /^(?![\s\S]*violet)[^]*turquoise/i);
    await send('Forget #1', /Forgot memory #1/);
  } else {
    throw Error('Unexpected test stage');
  }
};
