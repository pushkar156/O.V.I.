// Only called on the isolated Electron test window. No OS display settings change.
const { BrowserWindow } = require('electron');
const { setTimeout: pause } = require('node:timers/promises');
const assert = require('node:assert/strict');

function layout() {
  const fails = [];
  const one = s => document.querySelector(s);
  const visible = el => {
    const rect = el.getBoundingClientRect();
    return rect.width && rect.height && rect.left >= -1 && rect.right <= innerWidth + 1 &&
      rect.top >= -1 && rect.bottom <= innerHeight + 1;
  };
  for (const selector of ['header', 'nav', '.mf-body', '.mf-side', '.mf-settings',
    '.mf-review', '.mf-memory', '.mf-thread', '.mf-center', '.mf-tools', '.mf-heading']) {
    const el = one(selector);
    if (el && el.scrollWidth > el.clientWidth + 2) fails.push(selector + ' horizontal overflow');
  }
  for (const el of document.querySelectorAll('header button, .mf-tools button, textarea, footer button')) {
    if (!visible(el)) fails.push(el.title || el.innerText || el.tagName);
  }
  for (const el of document.querySelectorAll('main button, main input, main select, .mf-center code, .mf-heading h1')) {
    const rect = el.getBoundingClientRect();
    if (rect.width && (rect.left < one('main').getBoundingClientRect().left - 1 || rect.right > innerWidth + 1))
      fails.push('clipped ' + (el.title || el.tagName));
  }
  if (matchMedia('(prefers-reduced-motion: reduce)').matches &&
      document.getAnimations().some(a => a.playState === 'running' && a.effect.target.closest('.fusion')))
    fails.push('active animation');
  return { fails, size: [innerWidth, innerHeight] };
}

function contrast() {
  const colors = getComputedStyle(document.querySelector('.fusion'));
  function luminance(name) {
    let hex = name.startsWith('--') ? colors.getPropertyValue(name).trim() : name;
    if (hex.length === 4) hex = '#' + [...hex.slice(1)].map(c => c+c).join('');
    return hex.slice(1).match(/../g).map(v => parseInt(v,16)/255)
      .map(v => v <= .04045 ? v/12.92 : ((v+.055)/1.055)**2.4)
      .reduce((s,v,i) => s + v*[.2126,.7152,.0722][i], 0);
  }
  const ratios = [];
  function compare(a,b) {
    const [lo,hi] = [luminance(a),luminance(b)].sort((x,y) => x-y);
    const ratio = (hi+.05)/(lo+.05);
    if (ratio < 4.5) throw Error(a+' on '+b+' ratio '+ratio);
    ratios.push(ratio);
  }
  for (const ink of ['--text','--muted','--faint','--accent'])
    for (const bg of ['--base','--panel']) compare(ink,bg);
  for (const bg of ['--added','--removed']) compare('--text', bg);
  for (const bg of ['#879eff','#d4e1ff']) compare('#0a1430', bg);
  return Math.min(...ratios);
}

module.exports = async function verifyUI(contents, run, waitFor) {
  const window = BrowserWindow.fromWebContents(contents);
  const debuggerAPI = contents.debugger;
  debuggerAPI.attach();
  const command = (name, params) => debuggerAPI.sendCommand(name, params);
  const press = async (keyCode, modifiers = []) => {
    if (!window.isFocused()) window.focus();
    await waitFor(() => run("document.hasFocus()"), 'Test window lost keyboard focus', 16);
    for (const type of ['keyDown','keyUp']) contents.sendInputEvent({ type, keyCode, modifiers });
    await pause(90);
  };
  const click = async selector => {
    await run(`document.querySelector(${JSON.stringify(selector)}).click()`);
    await pause(80);
  };
  const check = async (expression, message) => waitFor(() => run(expression), message, 16);
  const workspace = async index => {
    await click('nav button:nth-child('+index+')');
    await check("!!document.querySelector('nav button:nth-child("+index+")[aria-current]')", 'Workspace selection');
  };
  const failures = [];
  const results = { contrast: {}, sizes: [] };
  async function accessibleNames() {
    const {nodes} = await command('Accessibility.getFullAXTree');
    for (const node of nodes) {
      if (!node.ignored && ['button','textbox','combobox','searchbox'].includes(node.role.value)) {
        assert(node.name?.value?.trim(), 'Unlabelled '+node.role.value);
      }
    }
  }
  let count = 0;
  async function measure(label) {
    const {size, fails} = await run('('+layout.toString()+')()');
    if (fails.length) failures.push(label+' '+size.join('x')+' '+fails.join(', '));
    await accessibleNames();
    count++;
  }
  try {
    await check("!!document.querySelector('textarea:not([readonly])')", 'No chat');
    await command('Emulation.setEmulatedMedia', {features:[{name:'prefers-reduced-motion',value:'reduce'}]});
    await check("matchMedia('(prefers-reduced-motion: reduce)').matches", 'Motion preference');
    await run("document.querySelector('textarea').focus()");
    await press('K',['control']);
    await check("document.activeElement.matches('dialog input')", 'Palette did not focus search');
    await press('Escape');
    await check("document.activeElement.matches('textarea')", 'Palette lost focus');
    await press('Tab');
    await check("document.activeElement.matches('.mf-tools button:focus-visible')", 'Tab focus');
    await press('Tab',['shift']);
    await check("document.activeElement.matches('textarea')", 'Reverse focus');
    await contents.insertText('मराठी नमस्कार');
    await run("document.querySelector('textarea').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',isComposing:true,bubbles:true}))");
    await check("document.querySelector('textarea').value === 'मराठी नमस्कार'", 'IME submitted early');
    for (const key of ['2','3','4','1']) {
      await press(key,['control']);
      await check("!!document.querySelector('nav button:nth-child("+key+")[aria-current]')", 'Ctrl+'+key);
    }
    await check("document.querySelector('textarea').value === 'मराठी नमस्कार'", 'Draft missing');
    await click('button[title="New session"]');
    await run("document.querySelector('textarea').focus()");
    await contents.insertText('Synthetic layout fixture');
    await check("!!document.querySelector('button[aria-label=Send]:enabled')", 'Send disabled');
    await click('button[aria-label=Send]');
    await check("!!document.querySelector('.mf-thread pre') && !!document.querySelector('.mf-thread[aria-busy=true]')", 'Missing long code or Stop');
    for (const scale of [1,1.25,1.5]) {
      window.setContentSize(800,600);
      contents.setZoomFactor(scale);
      await pause(160);
      await measure('streaming');
      await check("document.querySelector('.mf-composer .mf-primary').innerText === 'Stop'", 'Stop not visible');
    }
    await press('Escape');
    await check("document.querySelector('.mf-thread').innerText.includes('Stopped.')", 'Stop error state');
    for (const theme of ['dark','light']) {
      if (theme === 'light') {
        await click('footer button:last-child');
        await click('.mf-settings > button');
        await check("!!document.querySelector('[data-theme=light]')", 'Theme');
      }
      const minimum = await run('('+contrast.toString()+')()');
      assert(minimum >= 4.5);
      results.contrast[theme] = minimum.toFixed(2);
      for (const size of [[800,600],[1024,768],[1200,800],null]) {
        if (size) {
          if (window.isMaximized()) window.unmaximize();
          await pause(150);
          window.setContentSize(...size);
        } else {
          window.maximize();
          await pause(450);
          assert(window.isMaximized(), 'Maximize failed');
        }
        for (const scale of [1,1.25,1.5]) {
          contents.setZoomFactor(scale);
          const expected = size || window.getContentSize();
          let actual;
          await waitFor(async () => {
            actual = await run('[innerWidth, innerHeight]');
            return actual.every((v, i) => Math.abs(v * scale - expected[i]) <= 2);
          }, 'Viewport did not settle at ' + scale + ' for ' + expected, 20);
          results.sizes.push([theme, expected, scale, actual]);
          for (const index of [1,2,3,4]) {
            await workspace(index);
            if (index > 1) await check("document.querySelector('main').innerText.toLowerCase().includes('preview only')", 'Missing preview disclosure');
            if (index === 2 || index === 4) {
              await check("!!document.querySelector('main button.mf-primary:disabled')", 'Preview action enabled');
            }
            if (index === 3) await click('.mf-actions button:nth-child(2)');
            if (index === 3) await check("document.querySelector('.mf-center').innerText.toLowerCase().includes('microphone off')", 'Voice disclosure missing');
            if (index === 4) await run("document.querySelector('.mf-center code').textContent = 'Project/'.repeat(24)");
            await measure(theme+' tab '+index);
          }
          await click('footer button:first-child');
          await click('.mf-memory button');
          await measure(theme+' memory');
          await click('footer button:last-child');
          await check("!!document.querySelector('.mf-profile select')", 'Style controls unavailable');
          await measure(theme+' settings');
          await click('header .mf-brand');
          await check("!document.querySelector('aside')", 'Sidebar collapse');
          await measure(theme+' collapsed');
          await click('header .mf-brand');
        }
      }
    }
    assert.equal(count,171);
    assert.equal(failures.length,0,JSON.stringify(failures.slice(0,12)));
    require('node:fs').writeFileSync(require('node:path').join(process.env.OVI_TEST_PROFILE, 'layout.json'),
      JSON.stringify({count, ...results}));
  } finally {
    debuggerAPI.detach();
  }
};
