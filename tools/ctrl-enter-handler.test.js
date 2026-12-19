const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const handlerScriptPath = path.join(__dirname, "..", "content", "ctrl-enter-handler.js");
const handlerScript = fs.readFileSync(handlerScriptPath, "utf8");
const submitSelector = 'button[type="submit"]:not([disabled])';
const notebookSubmitSelector = 'query-box form button[type="submit"]';
const claudeSaveSelector = 'button:not([disabled]):has(> span.bg-fill-primary)';
const claudeSendSelector = 'button[data-testid="chat-input-send"]:not([disabled])';

function loadHandler(url, sendButton, documentButtonSelector = submitSelector) {
  const parsedUrl = new URL(url);
  const context = {
    window: { location: { href: url, hostname: parsedUrl.hostname } },
    URL,
    document: {
      querySelector: (selector) => (selector === documentButtonSelector ? sendButton : null)
    },
    chrome: {
      storage: {
        onChanged: {
          addListener: () => {}
        }
      }
    },
    applySiteSetting: () => {},
    KeyboardEvent: class KeyboardEvent {
      constructor(type, options = {}) {
        this.type = type;
        Object.assign(this, options);
      }
    },
    Event: class Event {
      constructor(type, options = {}) {
        this.type = type;
        Object.assign(this, options);
      }
    }
  };

  vm.createContext(context);
  vm.runInContext(handlerScript, context, { filename: "ctrl-enter-handler.js" });
  return context;
}

function createLexicalTarget({ formSendButton = null, attributes = {} } = {}) {
  const dispatchedEvents = [];
  const mergedAttributes = {
    "data-lexical-editor": "true",
    role: "textbox",
    ...attributes
  };

  const target = {
    tagName: "DIV",
    contentEditable: "true",
    getAttribute: (name) => mergedAttributes[name] ?? null,
    dispatchEvent: (event) => {
      dispatchedEvents.push(event);
      return true;
    },
    closest: (selector) => {
      if (selector !== "form" || !formSendButton) return null;
      return {
        querySelector: (query) => (query === submitSelector ? formSendButton : null)
      };
    }
  };

  return { target, dispatchedEvents };
}

function createTextareaTarget({ value = "text", formSendButton = null } = {}) {
  const dispatchedEvents = [];
  const target = {
    tagName: "TEXTAREA",
    value,
    selectionStart: value.length,
    selectionEnd: value.length,
    dispatchEvent: (event) => {
      dispatchedEvents.push(event);
      return true;
    },
    closest: (selector) => {
      if (selector !== "form" || !formSendButton) return null;
      return {
        querySelector: (query) => (query === submitSelector ? formSendButton : null)
      };
    }
  };

  return { target, dispatchedEvents };
}

function createClaudeEditTarget({ saveButton = null, value = "text" } = {}) {
  const dispatchedEvents = [];
  const message = {
    querySelector: (query) => (query === claudeSaveSelector ? saveButton : null)
  };
  const target = {
    tagName: "TEXTAREA",
    value,
    selectionStart: value.length,
    selectionEnd: value.length,
    dispatchEvent: (event) => {
      dispatchedEvents.push(event);
      return true;
    },
    closest: (selector) => (selector === '[data-cds="UserMessage"]' ? message : null)
  };

  return { target, dispatchedEvents };
}

function createKeydownEvent(target, { ctrlKey = false, metaKey = false, shiftKey = false } = {}) {
  let preventDefaultCount = 0;
  let stopImmediatePropagationCount = 0;
  let stopPropagationCount = 0;

  return {
    target,
    code: "Enter",
    ctrlKey,
    metaKey,
    shiftKey,
    isTrusted: true,
    isComposing: false,
    preventDefault() {
      preventDefaultCount += 1;
    },
    stopImmediatePropagation() {
      stopImmediatePropagationCount += 1;
    },
    stopPropagation() {
      stopPropagationCount += 1;
    },
    get preventDefaultCount() {
      return preventDefaultCount;
    },
    get stopImmediatePropagationCount() {
      return stopImmediatePropagationCount;
    },
    get stopPropagationCount() {
      return stopPropagationCount;
    }
  };
}

function createButton() {
  return {
    clickCount: 0,
    click() {
      this.clickCount += 1;
    }
  };
}

// ── Cursor Agents tests ──────────────────────────────────────────────────────

test("Cursor Agents (/ja/agents) の Lexical 入力欄を対象にする", () => {
  const formSendButton = createButton();
  const context = loadHandler("https://cursor.com/ja/agents", createButton());
  const { target } = createLexicalTarget({ formSendButton });
  const event = createKeydownEvent(target);

  context.handleCtrlEnter(event);

  // shouldHandle returned true → handler ran (preventDefault was called)
  assert.equal(event.preventDefaultCount, 1);
});

test("Cursor Agents 以外のパスは対象外にする", () => {
  const context = loadHandler("https://cursor.com/ja/docs", createButton());
  const { target } = createLexicalTarget();
  const event = createKeydownEvent(target);

  context.handleCtrlEnter(event);

  // shouldHandle returned false → handler did not run
  assert.equal(event.preventDefaultCount, 0);
  assert.equal(event.stopImmediatePropagationCount, 0);
});

test("Cursor Agents の Enter は改行イベントに変換する", () => {
  const formSendButton = createButton();
  const context = loadHandler("https://cursor.com/ja/agents", createButton());
  const { target, dispatchedEvents } = createLexicalTarget({ formSendButton });
  const event = createKeydownEvent(target);

  context.handleCtrlEnter(event);

  assert.equal(event.preventDefaultCount, 1);
  assert.equal(event.stopImmediatePropagationCount, 1);
  assert.equal(dispatchedEvents.length, 1);
  assert.equal(dispatchedEvents[0].type, "keydown");
  assert.equal(dispatchedEvents[0].shiftKey, true);
  assert.equal(formSendButton.clickCount, 0);
});

test("Cursor Agents の Ctrl+Enter は form 内送信ボタンをクリックする", () => {
  const formSendButton = createButton();
  const context = loadHandler("https://cursor.com/ja/agents", createButton());
  const { target, dispatchedEvents } = createLexicalTarget({ formSendButton });
  const event = createKeydownEvent(target, { ctrlKey: true });

  context.handleCtrlEnter(event);

  assert.equal(event.preventDefaultCount, 1);
  assert.equal(event.stopImmediatePropagationCount, 1);
  assert.equal(dispatchedEvents.length, 0);
  assert.equal(formSendButton.clickCount, 1);
});

test("Cursor Agents の Meta+Enter は form 内送信ボタンをクリックする", () => {
  const formSendButton = createButton();
  const context = loadHandler("https://cursor.com/ja/agents", createButton());
  const { target, dispatchedEvents } = createLexicalTarget({ formSendButton });
  const event = createKeydownEvent(target, { metaKey: true });

  context.handleCtrlEnter(event);

  assert.equal(event.preventDefaultCount, 1);
  assert.equal(event.stopImmediatePropagationCount, 1);
  assert.equal(dispatchedEvents.length, 0);
  assert.equal(formSendButton.clickCount, 1);
});

// ── Claude tests ────────────────────────────────────────────────────────────

test("Claude の編集 TEXTAREA で Enter はカーソル位置に改行を挿入する", () => {
  const saveButton = createButton();
  const context = loadHandler("https://claude.ai/chat/abc", createButton());
  const { target, dispatchedEvents } = createClaudeEditTarget({ saveButton, value: "ab" });
  target.selectionStart = target.selectionEnd = 1;
  const event = createKeydownEvent(target);

  context.handleCtrlEnter(event);

  assert.equal(target.value, "a\nb");
  assert.equal(target.selectionStart, 2);
  assert.equal(saveButton.clickCount, 0);
  assert.equal(dispatchedEvents.at(-1).type, "input");
  assert.equal(event.preventDefaultCount, 1);
});

test("Claude の編集 TEXTAREA で Ctrl+Enter は保存ボタンを一度クリックする", () => {
  const saveButton = createButton();
  const context = loadHandler("https://claude.ai/chat/abc", createButton());
  const { target, dispatchedEvents } = createClaudeEditTarget({ saveButton });
  const event = createKeydownEvent(target, { ctrlKey: true });

  context.handleCtrlEnter(event);

  assert.equal(saveButton.clickCount, 1);
  assert.equal(dispatchedEvents.length, 0);
  assert.equal(event.preventDefaultCount, 1);
  assert.equal(event.stopImmediatePropagationCount, 1);
});

test("Claude の保存ボタンが見つからない場合は通常 Enter にフォールバックする", () => {
  const context = loadHandler("https://claude.ai/chat/abc", createButton());
  const { target, dispatchedEvents } = createClaudeEditTarget();
  const event = createKeydownEvent(target, { ctrlKey: true });

  context.handleCtrlEnter(event);

  assert.equal(dispatchedEvents.length, 1);
  assert.equal(dispatchedEvents[0].type, "keydown");
  assert.equal(dispatchedEvents[0].shiftKey, undefined);
});

test("Claude の入力欄（contenteditable）の Ctrl+Enter は送信ボタンを一度クリックする", () => {
  const sendButton = createButton();
  const dispatchedEvents = [];
  const target = {
    tagName: "DIV",
    contentEditable: "true",
    dispatchEvent: (e) => { dispatchedEvents.push(e); return true; }
  };
  const context = loadHandler("https://claude.ai/chat/abc", sendButton, claudeSendSelector);
  const event = createKeydownEvent(target, { ctrlKey: true });

  context.handleCtrlEnter(event);

  assert.equal(sendButton.clickCount, 1);
  assert.equal(dispatchedEvents.length, 0);
  assert.equal(event.preventDefaultCount, 1);
  assert.equal(event.stopImmediatePropagationCount, 1);
});

test("Claude の送信ボタンが見つからない場合は通常 Enter にフォールバックする", () => {
  const dispatchedEvents = [];
  const target = {
    tagName: "DIV",
    contentEditable: "true",
    dispatchEvent: (e) => { dispatchedEvents.push(e); return true; }
  };
  const context = loadHandler("https://claude.ai/chat/abc", createButton());
  const event = createKeydownEvent(target, { ctrlKey: true });

  context.handleCtrlEnter(event);

  assert.equal(dispatchedEvents.length, 1);
  assert.equal(dispatchedEvents[0].shiftKey, undefined);
  assert.equal(event.preventDefaultCount, 1);
});

// ── Other optional-site tests ───────────────────────────────────────────────

test("Genspark の TEXTAREA で Enter はカーソル位置に改行を挿入する", () => {
  const context = loadHandler("https://www.genspark.ai/", createButton());
  const { target, dispatchedEvents } = createTextareaTarget({ value: "ab" });
  target.selectionStart = target.selectionEnd = 1;
  const event = createKeydownEvent(target);

  context.handleCtrlEnter(event);

  assert.equal(target.value, "a\nb");
  assert.equal(target.selectionStart, 2);
  assert.equal(dispatchedEvents.length, 1);
  assert.equal(dispatchedEvents[0].type, "input");
  assert.equal(event.preventDefaultCount, 1);
  assert.equal(event.stopImmediatePropagationCount, 1);
});

test("Genspark の TEXTAREA で Ctrl+Enter は送信ボタンを一度クリックする", () => {
  const sendButton = createButton();
  const context = loadHandler("https://www.genspark.ai/", sendButton, ".enter-icon-wrapper");
  const { target } = createTextareaTarget();
  const event = createKeydownEvent(target, { ctrlKey: true });

  context.handleCtrlEnter(event);

  assert.equal(sendButton.clickCount, 1);
  assert.equal(event.preventDefaultCount, 1);
  assert.equal(event.stopImmediatePropagationCount, 1);
});

test("duck.ai の TEXTAREA で Enter はカーソル位置に改行を挿入する", () => {
  const context = loadHandler("https://duck.ai/", createButton());
  const { target, dispatchedEvents } = createTextareaTarget({ value: "ab" });
  target.selectionStart = target.selectionEnd = 1;
  const event = createKeydownEvent(target);

  context.handleCtrlEnter(event);

  assert.equal(target.value, "a\nb");
  assert.equal(target.selectionStart, 2);
  assert.equal(dispatchedEvents.length, 1);
  assert.equal(dispatchedEvents[0].type, "input");
});

test("duck.ai の TEXTAREA で Ctrl+Enter は form 内送信ボタンを一度クリックする", () => {
  const sendButton = createButton();
  const context = loadHandler("https://duck.ai/", createButton());
  const { target } = createTextareaTarget({ formSendButton: sendButton });
  const event = createKeydownEvent(target, { ctrlKey: true });

  context.handleCtrlEnter(event);

  assert.equal(sendButton.clickCount, 1);
  assert.equal(event.preventDefaultCount, 1);
  assert.equal(event.stopImmediatePropagationCount, 1);
});

test("Manus の Enter は Shift+Enter にマッピングする", () => {
  const dispatchedEvents = [];
  const target = {
    tagName: "DIV",
    contentEditable: "true",
    classList: { contains: (name) => name === "ProseMirror" },
    dispatchEvent: (event) => {
      dispatchedEvents.push(event);
      return true;
    }
  };
  const context = loadHandler("https://manus.im/", createButton());
  const event = createKeydownEvent(target);

  context.handleCtrlEnter(event);

  assert.equal(dispatchedEvents.length, 1);
  assert.equal(dispatchedEvents[0].shiftKey, true);
  assert.equal(event.preventDefaultCount, 1);
});

test("Manus の Ctrl+Enter は通常 Enter にマッピングする", () => {
  const dispatchedEvents = [];
  const target = {
    tagName: "DIV",
    contentEditable: "true",
    classList: { contains: (name) => name === "ProseMirror" },
    dispatchEvent: (event) => {
      dispatchedEvents.push(event);
      return true;
    }
  };
  const context = loadHandler("https://manus.im/", createButton());
  const event = createKeydownEvent(target, { ctrlKey: true });

  context.handleCtrlEnter(event);

  assert.equal(dispatchedEvents.length, 1);
  assert.equal(dispatchedEvents[0].shiftKey, undefined);
  assert.equal(event.preventDefaultCount, 1);
});

// ── NotebookLM tests ────────────────────────────────────────────────────────

test("NotebookLM の Enter は Shift+Enter にマッピングする", () => {
  const context = loadHandler("https://notebook.google.com/", createButton(), notebookSubmitSelector);
  const { target, dispatchedEvents } = createTextareaTarget();
  target.classList = { contains: (name) => name === "query-box-input" };
  const event = createKeydownEvent(target);

  context.handleCtrlEnter(event);

  assert.equal(dispatchedEvents.length, 1);
  assert.equal(dispatchedEvents[0].shiftKey, true);
});

test("NotebookLM の Ctrl+Enter は送信ボタンだけを一度クリックする", () => {
  const sendButton = createButton();
  const context = loadHandler(
    "https://notebook.google.com/",
    sendButton,
    notebookSubmitSelector
  );
  const { target, dispatchedEvents } = createTextareaTarget();
  target.classList = { contains: (name) => name === "query-box-input" };
  const event = createKeydownEvent(target, { ctrlKey: true });

  context.handleCtrlEnter(event);

  assert.equal(sendButton.clickCount, 1);
  assert.equal(dispatchedEvents.length, 0);
  assert.equal(event.preventDefaultCount, 1);
  assert.equal(event.stopImmediatePropagationCount, 1);
});

test("NotebookLM の送信ボタンがない場合は通常 Enter にフォールバックする", () => {
  const context = loadHandler(
    "https://notebook.google.com/",
    null,
    notebookSubmitSelector
  );
  const { target, dispatchedEvents } = createTextareaTarget();
  target.classList = { contains: (name) => name === "query-box-input" };
  const event = createKeydownEvent(target, { ctrlKey: true });

  context.handleCtrlEnter(event);

  assert.equal(dispatchedEvents.length, 1);
  assert.equal(dispatchedEvents[0].shiftKey, undefined);
  assert.equal(event.preventDefaultCount, 1);
  assert.equal(event.stopImmediatePropagationCount, 1);
});

// ── Gemini tests ────────────────────────────────────────────────────────────

function createGeminiLexicalTarget() {
  const { target, dispatchedEvents } = createLexicalTarget({
    attributes: { contenteditable: "true", "data-test-id": "prompt-input" }
  });
  target.classList = { contains: () => false };
  target.hasAttribute = (name) => target.getAttribute(name) !== null;
  return { target, dispatchedEvents };
}

test("Gemini の Lexical エディタで Enter を Shift+Enter にマッピングする", () => {
  const context = loadHandler("https://gemini.google.com/app", createButton());
  const { target, dispatchedEvents } = createGeminiLexicalTarget();
  const event = createKeydownEvent(target);

  context.handleCtrlEnter(event);

  assert.equal(event.preventDefaultCount, 1);
  assert.equal(event.stopImmediatePropagationCount, 1);
  assert.equal(dispatchedEvents.length, 1);
  assert.equal(dispatchedEvents[0].shiftKey, true);
});

test("Gemini の Lexical エディタで Ctrl+Enter を通常 Enter にマッピングする", () => {
  const context = loadHandler("https://gemini.google.com/app/abc", createButton());
  const { target, dispatchedEvents } = createGeminiLexicalTarget();
  const event = createKeydownEvent(target, { ctrlKey: true });

  context.handleCtrlEnter(event);

  assert.equal(event.preventDefaultCount, 1);
  assert.equal(event.stopImmediatePropagationCount, 1);
  assert.equal(dispatchedEvents.length, 1);
  assert.equal(dispatchedEvents[0].shiftKey, undefined);
});

test("Gemini の Lexical エディタで Shift+Enter はサイトに任せる", () => {
  const context = loadHandler("https://gemini.google.com/app", createButton());
  const { target, dispatchedEvents } = createGeminiLexicalTarget();
  const event = createKeydownEvent(target, { shiftKey: true });

  context.handleCtrlEnter(event);

  assert.equal(event.preventDefaultCount, 0);
  assert.equal(event.stopImmediatePropagationCount, 0);
  assert.equal(dispatchedEvents.length, 0);
});

test("Gemini の Quill エディタでは従来どおり preventDefault せずに Shift+Enter を送る", () => {
  const context = loadHandler("https://gemini.google.com/app", createButton());
  const dispatchedEvents = [];
  const target = {
    tagName: "DIV",
    contentEditable: "true",
    classList: { contains: (name) => name === "ql-editor" },
    getAttribute: () => null,
    hasAttribute: () => false,
    dispatchEvent: (event) => {
      dispatchedEvents.push(event);
      return true;
    }
  };
  const event = createKeydownEvent(target);

  context.handleCtrlEnter(event);

  assert.equal(event.preventDefaultCount, 0);
  assert.equal(event.stopImmediatePropagationCount, 1);
  assert.equal(dispatchedEvents.length, 1);
  assert.equal(dispatchedEvents[0].shiftKey, true);
});

// ── Kimi tests ──────────────────────────────────────────────────────────────

test("Kimi の Enter は Shift+Enter にマッピングする", () => {
  const context = loadHandler("https://www.kimi.com/", createButton());
  const { target, dispatchedEvents } = createLexicalTarget();
  const event = createKeydownEvent(target);

  context.handleCtrlEnter(event);

  assert.equal(event.preventDefaultCount, 1);
  assert.equal(event.stopImmediatePropagationCount, 1);
  assert.equal(dispatchedEvents.length, 1);
  assert.equal(dispatchedEvents[0].shiftKey, true);
});

test("Kimi の Ctrl+Enter は通常 Enter にマッピングする", () => {
  const context = loadHandler("https://www.kimi.com/", createButton());
  const { target, dispatchedEvents } = createLexicalTarget();
  const event = createKeydownEvent(target, { ctrlKey: true });

  context.handleCtrlEnter(event);

  assert.equal(event.preventDefaultCount, 1);
  assert.equal(event.stopImmediatePropagationCount, 1);
  assert.equal(dispatchedEvents.length, 1);
  assert.equal(dispatchedEvents[0].shiftKey, undefined);
});

// ── copilot.com tests ───────────────────────────────────────────────────────

function createM365EditorTarget() {
  const dispatchedEvents = [];
  const target = {
    id: "m365-chat-editor-target-element",
    tagName: "SPAN",
    contentEditable: "true",
    dispatchEvent: (event) => {
      dispatchedEvents.push(event);
      return true;
    }
  };
  return { target, dispatchedEvents };
}

test("copilot.com の Enter は Shift+Enter にマッピングする", () => {
  const context = loadHandler("https://copilot.com/chat?redirfrom=cosmicRingCookie", createButton());
  const { target, dispatchedEvents } = createM365EditorTarget();
  const event = createKeydownEvent(target);

  context.handleCtrlEnter(event);

  assert.equal(event.preventDefaultCount, 1);
  assert.equal(event.stopImmediatePropagationCount, 1);
  assert.equal(dispatchedEvents.length, 1);
  assert.equal(dispatchedEvents[0].shiftKey, true);
});

test("copilot.com の Ctrl+Enter は通常 Enter にマッピングする", () => {
  const context = loadHandler("https://copilot.com/chat", createButton());
  const { target, dispatchedEvents } = createM365EditorTarget();
  const event = createKeydownEvent(target, { ctrlKey: true });

  context.handleCtrlEnter(event);

  assert.equal(event.stopImmediatePropagationCount, 1);
  assert.equal(dispatchedEvents.length, 1);
  assert.equal(dispatchedEvents[0].shiftKey, undefined);
  assert.equal(dispatchedEvents[0].keyCode, 13);
});

test("copilot.com の /chat 以外は対象外にする", () => {
  const context = loadHandler("https://copilot.com/", createButton());
  const { target, dispatchedEvents } = createM365EditorTarget();
  const event = createKeydownEvent(target);

  context.handleCtrlEnter(event);

  assert.equal(event.preventDefaultCount, 0);
  assert.equal(dispatchedEvents.length, 0);
});

// ── copilot.cloud.microsoft tests ───────────────────────────────────────────

test("copilot.cloud.microsoft はどのパスでも Enter を Shift+Enter にマッピングする", () => {
  const urls = [
    "https://copilot.cloud.microsoft/home",
    "https://copilot.cloud.microsoft/code",
    "https://copilot.cloud.microsoft/chat?fromcode=cmmu8qodiz1&es=Click&redirfrom=userTypeCookie&redirfrom=cosmicRingCookie",
  ];
  for (const url of urls) {
    const context = loadHandler(url, createButton());
    const { target, dispatchedEvents } = createM365EditorTarget();
    const event = createKeydownEvent(target);

    context.handleCtrlEnter(event);

    assert.equal(dispatchedEvents.length, 1, url);
    assert.equal(dispatchedEvents[0].shiftKey, true, url);
  }
});

function createLexicalEditorTarget() {
  const dispatchedEvents = [];
  const attributes = { role: "textbox", contenteditable: "true", "data-lexical-editor": "true" };
  const target = {
    id: "",
    tagName: "SPAN",
    contentEditable: "true",
    getAttribute: (name) => attributes[name] ?? null,
    hasAttribute: (name) => name in attributes,
    dispatchEvent: (event) => {
      dispatchedEvents.push(event);
      return true;
    }
  };
  return { target, dispatchedEvents };
}

test("copilot.cloud.microsoft の Lexical エディタでも Enter を Shift+Enter にマッピングする", () => {
  const context = loadHandler("https://copilot.cloud.microsoft/home", createButton());
  const { target, dispatchedEvents } = createLexicalEditorTarget();
  const event = createKeydownEvent(target);

  context.handleCtrlEnter(event);

  assert.equal(event.preventDefaultCount, 1);
  assert.equal(dispatchedEvents.length, 1);
  assert.equal(dispatchedEvents[0].shiftKey, true);
});

test("copilot.cloud.microsoft の Lexical エディタでも Ctrl+Enter を通常 Enter にマッピングする", () => {
  const context = loadHandler("https://copilot.cloud.microsoft/chat/conversation/abc", createButton());
  const { target, dispatchedEvents } = createLexicalEditorTarget();
  const event = createKeydownEvent(target, { ctrlKey: true });

  context.handleCtrlEnter(event);

  assert.equal(dispatchedEvents.length, 1);
  assert.equal(dispatchedEvents[0].shiftKey, undefined);
  assert.equal(dispatchedEvents[0].keyCode, 13);
});

test("m365.cloud.microsoft の /chat 以外では Lexical エディタを対象外にする", () => {
  const context = loadHandler("https://m365.cloud.microsoft/word", createButton());
  const { target, dispatchedEvents } = createLexicalEditorTarget();
  const event = createKeydownEvent(target);

  context.handleCtrlEnter(event);

  assert.equal(event.preventDefaultCount, 0);
  assert.equal(dispatchedEvents.length, 0);
});

test("copilot.cloud.microsoft はエディタ以外の要素を対象外にする", () => {
  const context = loadHandler("https://copilot.cloud.microsoft/home", createButton());
  const { target, dispatchedEvents } = createM365EditorTarget();
  target.id = "other";
  const event = createKeydownEvent(target);

  context.handleCtrlEnter(event);

  assert.equal(event.preventDefaultCount, 0);
  assert.equal(dispatchedEvents.length, 0);
});

// ── Muse tests ───────────────────────────────────────────────────────────────

function createMuseTextareaTarget({ value = "text" } = {}) {
  const { target, dispatchedEvents } = createTextareaTarget({ value });

  return {
    target: {
      ...target,
      closest: (selector) => (selector === "[data-hatch-composer-root]" ? true : null),
    },
    dispatchedEvents
  };
}

test("Muse の Enter はカーソル位置に改行を挿入する", () => {
  const context = loadHandler("https://muse.ai/", createButton());
  const { target, dispatchedEvents } = createMuseTextareaTarget({ value: "ab" });
  target.selectionStart = target.selectionEnd = 1;
  const event = createKeydownEvent(target);

  context.handleCtrlEnter(event);

  assert.equal(target.value, "a\nb");
  assert.equal(target.selectionStart, 2);
  assert.equal(dispatchedEvents.length, 1);
  assert.equal(dispatchedEvents[0].type, "input");
  assert.equal(event.preventDefaultCount, 1);
  assert.equal(event.stopImmediatePropagationCount, 1);
});

test("Muse の Ctrl+Enter は通常 Enter にマッピングする", () => {
  const context = loadHandler("https://muse.ai/", createButton());
  const { target, dispatchedEvents } = createMuseTextareaTarget();
  const event = createKeydownEvent(target, { ctrlKey: true });

  context.handleCtrlEnter(event);

  assert.equal(event.preventDefaultCount, 1);
  assert.equal(event.stopImmediatePropagationCount, 1);
  assert.equal(dispatchedEvents.length, 1);
  assert.equal(dispatchedEvents[0].shiftKey, undefined);
});

// ── General behavior tests ───────────────────────────────────────────────────

test("isComposing な場合はハンドリングしない", () => {
  const context = loadHandler("https://chatgpt.com/", createButton());
  const { target, dispatchedEvents } = createLexicalTarget();
  const event = createKeydownEvent(target);
  event.isComposing = true;
  event.target = { id: "prompt-textarea", tagName: "DIV" };

  context.handleCtrlEnter(event);

  assert.equal(event.preventDefaultCount, 0);
  assert.equal(dispatchedEvents.length, 0);
});

test("isTrusted=false な場合はハンドリングしない", () => {
  const context = loadHandler("https://chatgpt.com/", createButton());
  const event = createKeydownEvent({ id: "prompt-textarea", tagName: "DIV" });
  event.isTrusted = false;

  context.handleCtrlEnter(event);

  assert.equal(event.preventDefaultCount, 0);
});

test("対象外ホストではハンドリングしない", () => {
  const context = loadHandler("https://example.com/", createButton());
  const event = createKeydownEvent({ tagName: "TEXTAREA" });

  context.handleCtrlEnter(event);

  assert.equal(event.preventDefaultCount, 0);
  assert.equal(event.stopImmediatePropagationCount, 0);
  assert.equal(event.stopPropagationCount, 0);
});

// ── Textarea strategy tests (Poe/v0/Copilot) ────────────────────────────────

test("Poe の TEXTAREA で Enter は stopPropagation のみ", () => {
  const context = loadHandler("https://poe.com/", createButton());
  const event = createKeydownEvent({ tagName: "TEXTAREA" });

  context.handleCtrlEnter(event);

  assert.equal(event.stopPropagationCount, 1);
  assert.equal(event.preventDefaultCount, 0);
  assert.equal(event.stopImmediatePropagationCount, 0);
});

test("Poe の TEXTAREA で Ctrl+Enter はパススルー", () => {
  const context = loadHandler("https://poe.com/", createButton());
  const event = createKeydownEvent({ tagName: "TEXTAREA" }, { ctrlKey: true });

  context.handleCtrlEnter(event);

  assert.equal(event.stopPropagationCount, 0);
  assert.equal(event.preventDefaultCount, 0);
});

test("Copilot の TEXTAREA で Enter は stopImmediatePropagation のみ", () => {
  const context = loadHandler("https://copilot.microsoft.com/", createButton());
  const event = createKeydownEvent({ tagName: "TEXTAREA" });

  context.handleCtrlEnter(event);

  assert.equal(event.stopImmediatePropagationCount, 1);
  assert.equal(event.stopPropagationCount, 0);
  assert.equal(event.preventDefaultCount, 0);
});

test("Copilot の TEXTAREA で Ctrl+Enter はパススルー", () => {
  const context = loadHandler("https://copilot.microsoft.com/", createButton());
  const event = createKeydownEvent({ tagName: "TEXTAREA" }, { ctrlKey: true });

  context.handleCtrlEnter(event);

  assert.equal(event.stopImmediatePropagationCount, 0);
  assert.equal(event.stopPropagationCount, 0);
  assert.equal(event.preventDefaultCount, 0);
});

// ── ChatGPT tests ────────────────────────────────────────────────────────────

test("ChatGPT の prompt-textarea で Enter は Shift+Enter にマッピング", () => {
  const dispatchedEvents = [];
  const target = {
    id: "prompt-textarea",
    tagName: "DIV",
    dispatchEvent: (e) => { dispatchedEvents.push(e); return true; }
  };
  const context = loadHandler("https://chatgpt.com/", createButton());
  const event = createKeydownEvent(target);

  context.handleCtrlEnter(event);

  assert.equal(event.preventDefaultCount, 1);
  assert.equal(dispatchedEvents.length, 1);
  assert.equal(dispatchedEvents[0].shiftKey, true);
});

function createChatGPTMarkdownComposer({ formSubmitButton = null, supportRequestSubmit = true } = {}) {
  const dispatchedEvents = [];
  const requestedSubmitters = [];
  const form = {
    querySelector: (selector) => (selector === submitSelector ? formSubmitButton : null),
    ...(supportRequestSubmit
      ? { requestSubmit: (submitter) => { requestedSubmitters.push(submitter); } }
      : {}),
  };
  const target = {
    id: "",
    tagName: "DIV",
    hasAttribute: (name) => name === "data-composer-markdown",
    closest: (selector) => (selector === "form" ? form : null),
    dispatchEvent: (e) => { dispatchedEvents.push(e); return true; }
  };
  return { target, dispatchedEvents, requestedSubmitters };
}

test("ChatGPT の id なし新入力欄で Enter は Shift+Enter にマッピング", () => {
  const { target, dispatchedEvents } = createChatGPTMarkdownComposer();
  const context = loadHandler("https://chatgpt.com/", createButton());
  const event = createKeydownEvent(target);

  context.handleCtrlEnter(event);

  assert.equal(event.preventDefaultCount, 1);
  assert.equal(dispatchedEvents.length, 1);
  assert.equal(dispatchedEvents[0].shiftKey, true);
});

for (const modifier of ["ctrlKey", "metaKey"]) {
  test(`ChatGPT の新入力欄で ${modifier} + Enter はフォームを requestSubmit で送信する`, () => {
    const sendButton = createButton();
    const { target, dispatchedEvents, requestedSubmitters } = createChatGPTMarkdownComposer({ formSubmitButton: sendButton });
    const context = loadHandler("https://chatgpt.com/", null);
    const event = createKeydownEvent(target, { [modifier]: true });

    context.handleCtrlEnter(event);

    assert.deepEqual(requestedSubmitters, [sendButton]);
    assert.equal(sendButton.clickCount, 0);
    assert.equal(dispatchedEvents.length, 0);
    assert.equal(event.preventDefaultCount, 1);
    assert.equal(event.stopImmediatePropagationCount, 1);
  });
}

test("ChatGPT の新入力欄で requestSubmit 非対応時は送信ボタンをクリックする", () => {
  const sendButton = createButton();
  const { target, dispatchedEvents } = createChatGPTMarkdownComposer({
    formSubmitButton: sendButton,
    supportRequestSubmit: false,
  });
  const context = loadHandler("https://chatgpt.com/", null);
  const event = createKeydownEvent(target, { ctrlKey: true });

  context.handleCtrlEnter(event);

  assert.equal(sendButton.clickCount, 1);
  assert.equal(dispatchedEvents.length, 0);
  assert.equal(event.preventDefaultCount, 1);
  assert.equal(event.stopImmediatePropagationCount, 1);
});

test("ChatGPT の新入力欄で送信ボタンがない場合（生成中・入力欄が空）はパススルー", () => {
  const { target, dispatchedEvents, requestedSubmitters } = createChatGPTMarkdownComposer();
  const context = loadHandler("https://chatgpt.com/", null);
  const event = createKeydownEvent(target, { ctrlKey: true });

  context.handleCtrlEnter(event);

  assert.equal(requestedSubmitters.length, 0);
  assert.equal(dispatchedEvents.length, 0);
  assert.equal(event.preventDefaultCount, 0);
  assert.equal(event.stopImmediatePropagationCount, 0);
});

test("ChatGPT の新入力欄で ChatGPT が処理済みの Ctrl+Enter は送信しない", () => {
  const sendButton = createButton();
  const { target, requestedSubmitters } = createChatGPTMarkdownComposer({ formSubmitButton: sendButton });
  const context = loadHandler("https://chatgpt.com/", null);
  const event = createKeydownEvent(target, { ctrlKey: true });
  event.defaultPrevented = true;

  context.handleCtrlEnter(event);

  assert.equal(requestedSubmitters.length, 0);
  assert.equal(sendButton.clickCount, 0);
  assert.equal(event.preventDefaultCount, 0);
});

test("ChatGPT の id なし textarea（編集欄など）の Enter はパススルー", () => {
  const { target, dispatchedEvents } = createTextareaTarget();
  const context = loadHandler("https://chatgpt.com/", createButton());
  const event = createKeydownEvent(target);

  context.handleCtrlEnter(event);

  assert.equal(event.preventDefaultCount, 0);
  assert.equal(dispatchedEvents.length, 0);
});

test("ChatGPT の未ログイン用 textarea で Enter は改行コマンドを実行する", () => {
  const context = loadHandler("https://chatgpt.com/uc/conversation-id", createButton());
  const commands = [];
  context.document.execCommand = (command) => {
    commands.push(command);
    return true;
  };
  const target = { id: "mobile-composer-prompt", tagName: "TEXTAREA" };
  const event = createKeydownEvent(target);

  context.handleCtrlEnter(event);

  assert.deepEqual(commands, ["insertLineBreak"]);
  assert.equal(event.preventDefaultCount, 1);
  assert.equal(event.stopImmediatePropagationCount, 1);
});

test("ChatGPT の未ログイン用 textarea で Shift+Enter はパススルー", () => {
  const context = loadHandler("https://chatgpt.com/uc/conversation-id", createButton());
  const commands = [];
  context.document.execCommand = (command) => {
    commands.push(command);
    return true;
  };
  const target = { id: "mobile-composer-prompt", tagName: "TEXTAREA" };
  const event = createKeydownEvent(target, { shiftKey: true });

  context.handleCtrlEnter(event);

  assert.deepEqual(commands, []);
  assert.equal(event.preventDefaultCount, 0);
  assert.equal(event.stopImmediatePropagationCount, 0);
});

test("ChatGPT の prompt-textarea で Ctrl+Enter は Meta+Enter にマッピング", () => {
  const dispatchedEvents = [];
  const target = {
    id: "prompt-textarea",
    tagName: "DIV",
    dispatchEvent: (e) => { dispatchedEvents.push(e); return true; }
  };
  const context = loadHandler("https://chatgpt.com/", createButton());
  const event = createKeydownEvent(target, { ctrlKey: true });

  context.handleCtrlEnter(event);

  assert.equal(event.preventDefaultCount, 1);
  assert.equal(dispatchedEvents.length, 1);
  assert.equal(dispatchedEvents[0].metaKey, true);
});

test("ChatGPT の Meta+Enter はパススルー（Mac ネイティブ送信）", () => {
  const dispatchedEvents = [];
  const target = {
    id: "prompt-textarea",
    tagName: "DIV",
    dispatchEvent: (e) => { dispatchedEvents.push(e); return true; }
  };
  const context = loadHandler("https://chatgpt.com/", createButton());
  const event = createKeydownEvent(target, { metaKey: true });

  context.handleCtrlEnter(event);

  // onCtrlEnter checks event.ctrlKey specifically, so metaKey-only is a no-op
  assert.equal(event.preventDefaultCount, 0);
  assert.equal(dispatchedEvents.length, 0);
});
