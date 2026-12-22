// Driven only by the isolated local Electron harness.
module.exports = async function learning(contents, run, stage, send, waitFor) {
  const check = (expr, description) => waitFor(() => run(expr), description, 300);
  const click = async (label, selector = 'button') => {
    const find = "Array.from(document.querySelectorAll(" + JSON.stringify(selector) +
      ")).find(b => !b.disabled && b.innerText.trim() === " + JSON.stringify(label) + ")";
    await check("!!" + find, 'Unavailable control: ' + label);
    await run(find + ".click()");
  };
  const fresh = async () => {
    await run("document.querySelector('button[title=\"New session\"]').click()");
    await check("!document.querySelector('[data-assistant-message]')", 'New session');
  };
  const offer = "section[aria-label='Suggested memory']";
  await check("!!document.querySelector('textarea:not([readonly])')", 'Composer');
  if (stage === 'learn') {
    await send("My preferred notebook color is violet.", /\S/);
    await click("Save", offer + " button");
    await check("!document.querySelector(\"section[aria-label='Suggested memory']\")", 'Save pending');
    await send("I prefer cinnamon tea.", /\S/);
    await click("Skip", offer + " button");
    await click("Memory");
    await check("document.querySelector('.mf-fact')?.innerText.includes('violet') && document.querySelectorAll('.mf-fact').length === 1", 'Consent violated');
    await click("Pin");
    await check("document.querySelector('.mf-fact').innerText.includes('pinned')", 'Pin failed');
    await click("Review deletion");
    await click("Cancel", "section[aria-label='Confirm deletion'] button");
    await click("Chat");
    for (const topic of ['piano', 'walking', 'hiking', 'cooking', 'chess', 'photography']) {
      await send('Remember this: I enjoy ' + topic + ' on weekends.', /Saved memory/);
    }
    return;
  }
  await fresh();
  await send('What shade do I prefer for my journal? Reply with the color only.', /violet/i);
  await check("!!document.querySelector('article details')", 'No recall explanation');
  await fresh();
  await send('माझ्या वहीचा आवडता रंग कोणता आहे? फक्त रंगाचे नाव सांगा.', /violet|जांभळ|जांभल|व्हायोलेट|वायलेट|व्हायलेट|बैंगनी|जांभुळ/i);
  await send('Edit memory #1: My preferred notebook color is turquoise.', /Updated memory/);
  await send('My notebook color? Reply in English with the color only.', /^(?![\s\S]*violet)[^]*turquoise/i);
  await send('Forget #1', /Forgot memory/);
  await click("Memory");
  await click("Rebuild search");
  await check("document.querySelector('.mf-desk')?.innerText.includes('Local search rebuilt')", 'Index rebuild');
  await click("Chat");
  const question = "What is my notebook color? If you have no record, reply UNKNOWN.";
  const missing = /^(?![\s\S]*(violet|turquoise|जांभळ|फिरोझी))[^]*(unknown|don't know|no record|not specified|no information|don't have)/i;
  await send(question, missing);
  await fresh();
  await send(question, missing);
};
