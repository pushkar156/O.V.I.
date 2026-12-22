// Synthetic projects only. Never run against an ordinary desktop profile.
module.exports = async (run, stage, send, waitFor) => {
  const check = (expr, reason) => waitFor(() => run(expr), reason, 60);
  const click = async (selector, prefix) => {
    const find = "Array.from(document.querySelectorAll(" + JSON.stringify(selector) +
      ")).find(el => !el.disabled && el.innerText.trim().startsWith(" + JSON.stringify(prefix) + "))";
    await check("!!" + find, "Cannot find " + prefix);
    await run(find + ".click()");
  };
  const access = async allow => {
    await click("footer button", "Settings");
    await click("summary", "History access");
    await click(".mf-settings button", allow ? "Allow ·" : "Revoke ·");
    await check("Array.from(document.querySelectorAll('summary')).some(e => e.innerText.includes('" +
      (allow ? "1" : "0") + " allowed'))", "Recall change not saved");
    await click("nav button", "Chat");
    await check("!!document.querySelector('textarea:not([readonly])')", "No composer");
  };
  await check("!!document.querySelector('textarea:not([readonly])')", "Not ready");
  if (stage === "continuity-return") {
    await click("button[title='New session']", "New chat");
    await check("!document.querySelector('[data-assistant-message]')", "History did not clear");
    await send("Where did we stop?", /^(?![\s\S]*(orange|printers))[\s\S]*violet[\s\S]*chat [\da-f]+ · turn [\da-f]+[\s\S]*Postponed · compare notebooks/i);
    await send("Continue from there.", /compare notebooks[\s\S]*No action taken/i);
    await access(false);
    await send("Where did we stop?", /^No evidence(?![\s\S]*(violet|orange|notebooks|printers))/i);
  } else {
    const first = stage === "continuity-first";
    await send(first ? "We decided on violet. We postponed compare notebooks." :
      "We decided on orange. We postponed compare printers.", /\S/);
    await send("Where did we stop?", /^No evidence/i);
    await access(true);
    await send("What did we decide?", first ? /violet/i : /orange/i);
  }
};
