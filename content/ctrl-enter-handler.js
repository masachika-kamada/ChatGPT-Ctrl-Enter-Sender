// ── Helper functions ─────────────────────────────────────────────────────────

function isEnterKey(event) {
  return event.code === "Enter" || event.code === "NumpadEnter";
}

function dispatchEnter(target, options) {
  target.dispatchEvent(new KeyboardEvent("keydown", {
    key: "Enter",
    code: "Enter",
    bubbles: true,
    cancelable: true,
    ...options,
  }));
}

function findFormButton(target, selector) {
  const form = target.closest("form");
  if (form) {
    return form.querySelector(selector);
  }
  return null;
}

function insertTextareaNewline(textarea) {
  const start = textarea.selectionStart;
  const end = textarea.selectionEnd;
  const value = textarea.value;
  textarea.value = value.substring(0, start) + "\n" + value.substring(end);
  textarea.selectionStart = textarea.selectionEnd = start + 1;
  textarea.dispatchEvent(new Event("input", { bubbles: true }));
}

// The composer rolled out to some accounts in 2026-09 has no id
function isChatGPTComposer(target) {
  return target.id === "prompt-textarea" || !!target.hasAttribute?.("data-composer-markdown");
}

function isLexicalEditor(target) {
  return target.getAttribute?.("role") === "textbox" &&
    target.getAttribute("contenteditable") === "true" &&
    target.hasAttribute("data-lexical-editor");
}

// copilot.com and copilot.cloud.microsoft serve the same chat editor as Microsoft 365 Copilot.
// The editor is either the one with a fixed id or a Lexical editor without it.
function isM365ChatEditor(target) {
  return target.id === "m365-chat-editor-target-element" || isLexicalEditor(target);
}

// Without chatUrl, every page on the host is handled (home, chat and code share the editor)
function m365ChatBehavior(chatUrl) {
  return {
    shouldHandle(event) {
      return (!chatUrl || window.location.href.startsWith(chatUrl)) &&
        isM365ChatEditor(event.target);
    },
    onEnter(event) {
      event.preventDefault();
      event.stopImmediatePropagation();
      dispatchEnter(event.target, { shiftKey: true });
    },
    onCtrlEnter(event) {
      event.stopImmediatePropagation();
      dispatchEnter(event.target, { keyCode: 13 });
    },
  };
}

function isCursorAgentsPath(url) {
  try {
    const { pathname } = new URL(url);
    return /^\/(?:[a-z]{2}(?:-[A-Za-z]{2})?\/)?agents(?:\/|$)/.test(pathname);
  } catch (e) {
    return false;
  }
}

// ── Site behavior definitions ────────────────────────────────────────────────
// Ordered by tier (see CONTRIBUTING.md):
//   Tier 1: ChatGPT, Claude, Gemini, Copilot, M365
//   Tier 2: DeepSeek, Grok, Perplexity, Mistral, NotebookLM, GitHub, Kimi, Muse
//   Tier 3: Poe, v0, Cursor, Genspark, duck.ai, Manus

const SITE_BEHAVIORS = {

  // ── Tier 1 — Fully Supported ───────────────────────────────────────────────

  "chatgpt.com": {
    shouldHandle(event) {
      return isChatGPTComposer(event.target) || event.target.tagName === "TEXTAREA";
    },
    onEnter(event) {
      // Only handle known composer fields; other TEXTAREAs (edit mode) pass through
      if (isChatGPTComposer(event.target)) {
        event.preventDefault();
        dispatchEnter(event.target, { shiftKey: true });
      } else if (event.target.id === "mobile-composer-prompt" && !event.shiftKey) {
        event.preventDefault();
        event.stopImmediatePropagation();
        document.execCommand("insertLineBreak");
      }
    },
    onCtrlEnter(event) {
      // The new composer's shortcuts are user-configurable, so submit the form instead of remapping keys
      if (event.target.hasAttribute?.("data-composer-markdown")) {
        if (event.defaultPrevented) return;
        const form = event.target.closest?.("form");
        // Stop and voice buttons are type="button", so this only matches an available Send
        const sendButton = form?.querySelector('button[type="submit"]:not([disabled])');
        if (!sendButton) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        // requestSubmit fires only form submit (with sendButton as submitter); sendButton.click()
        // also runs the button's onClick and double-submits on Home, leaving the draft persisted
        if (typeof form.requestSubmit === "function") {
          form.requestSubmit(sendButton);
        } else {
          sendButton.click();
        }
        return;
      }
      // Only intercept Ctrl (not Meta); Mac Cmd+Enter works natively on ChatGPT
      if (!event.ctrlKey) return;
      event.preventDefault();
      dispatchEnter(event.target, { metaKey: true });
    },
  },

  "claude.ai": {
    shouldHandle(event) {
      return (event.target.tagName === "DIV" && event.target.contentEditable === "true") ||
        event.target.tagName === "TEXTAREA";
    },
    onEnter(event) {
      event.preventDefault();
      event.stopImmediatePropagation();
      dispatchEnter(event.target, { shiftKey: true });
      // Claude edit mode: TEXTAREA needs manual newline insertion
      if (event.target.tagName === "TEXTAREA") {
        insertTextareaNewline(event.target);
      }
    },
    onCtrlEnter(event) {
      event.preventDefault();
      event.stopImmediatePropagation();
      if (event.target.tagName === "TEXTAREA") {
        // Edit mode: no form, and the save button label is localized, so it is
        // matched by the design system's primary fill
        const message = event.target.closest('[data-cds="UserMessage"]');
        const saveButton = message &&
          message.querySelector('button:not([disabled]):has(> span.bg-fill-primary)');
        if (saveButton) {
          saveButton.click();
        } else {
          dispatchEnter(event.target, {});
        }
      } else {
        // Narrow layouts treat plain Enter as newline; click the send button instead
        const sendButton = document.querySelector('button[data-testid="chat-input-send"]:not([disabled])');
        if (sendButton) {
          sendButton.click();
        } else {
          dispatchEnter(event.target, {});
        }
      }
    },
  },

  "gemini.google.com": {
    shouldHandle(event) {
      const isQlEditor = event.target.tagName === "DIV" &&
        event.target.classList.contains("ql-editor") &&
        event.target.contentEditable === "true";
      const isTextarea = event.target.tagName === "TEXTAREA";
      // Let Shift+Enter pass through to site default
      const isShiftEnter = event.shiftKey && isEnterKey(event);
      // Gemini replaced the Quill editor with a Lexical one in 2026-12
      return (isQlEditor || isLexicalEditor(event.target) || isTextarea) && !isShiftEnter;
    },
    onEnter(event) {
      // Lexical also inserts a paragraph on the native Enter unless it is prevented
      if (isLexicalEditor(event.target)) event.preventDefault();
      event.stopImmediatePropagation();
      dispatchEnter(event.target, { shiftKey: true });
    },
    onCtrlEnter(event) {
      if (isLexicalEditor(event.target)) event.preventDefault();
      event.stopImmediatePropagation();
      dispatchEnter(event.target, {});
    },
  },

  "copilot.microsoft.com": {
    shouldHandle(event) {
      return event.target.tagName === "TEXTAREA";
    },
    onEnter(event) {
      event.stopImmediatePropagation();
    },
  },

  "copilot.com": m365ChatBehavior("https://copilot.com/chat"),

  "m365.cloud.microsoft": m365ChatBehavior("https://m365.cloud.microsoft/chat"),

  "copilot.cloud.microsoft": m365ChatBehavior(),

  // ── Tier 2 — Community Supported ───────────────────────────────────────────

  "chat.deepseek.com": {
    shouldHandle(event) {
      return event.target.tagName === "TEXTAREA";
    },
    onEnter(event) {
      event.stopImmediatePropagation();
      dispatchEnter(event.target, { shiftKey: true, keyCode: 13, composed: true });
    },
    onCtrlEnter(event) {
      event.stopImmediatePropagation();
      dispatchEnter(event.target, { keyCode: 13, composed: true });
    },
  },

  "grok.com": {
    shouldHandle(event) {
      return event.target.tagName === "TEXTAREA" ||
        (event.target.tagName === "DIV" && event.target.contentEditable === "true");
    },
    onEnter(event) {
      event.stopImmediatePropagation();
      dispatchEnter(event.target, { shiftKey: true });
    },
    onCtrlEnter(event) {
      event.stopImmediatePropagation();
      dispatchEnter(event.target, {});
    },
  },

  "www.perplexity.ai": {
    shouldHandle(event) {
      return event.target.tagName === "DIV" && event.target.contentEditable === "true";
    },
    onEnter(event) {
      event.preventDefault();
      event.stopImmediatePropagation();
      dispatchEnter(event.target, { shiftKey: true });
    },
    onCtrlEnter(event) {
      event.preventDefault();
      event.stopImmediatePropagation();
      dispatchEnter(event.target, {});
    },
  },

  "chat.mistral.ai": {
    shouldHandle(event) {
      return (event.target.tagName === "DIV" &&
        event.target.classList.contains("ProseMirror") &&
        event.target.contentEditable === "true") ||
        event.target.tagName === "TEXTAREA";
    },
    onEnter(event) {
      event.preventDefault();
      event.stopImmediatePropagation();
      dispatchEnter(event.target, { shiftKey: true });
    },
    onCtrlEnter(event) {
      event.preventDefault();
      event.stopImmediatePropagation();
      dispatchEnter(event.target, {});
    },
  },

  "notebook.google.com": {
    shouldHandle(event) {
      return event.target.tagName === "TEXTAREA" && event.target.classList.contains("query-box-input");
    },
    onEnter(event) {
      event.stopImmediatePropagation();
      dispatchEnter(event.target, { shiftKey: true });
    },
    onCtrlEnter(event) {
      event.preventDefault();
      event.stopImmediatePropagation();
      const submitButton = document.querySelector('query-box form button[type="submit"]');
      if (submitButton) {
        submitButton.click();
      } else {
        dispatchEnter(event.target, {});
      }
    },
  },

  "github.com": {
    shouldHandle(event) {
      const url = window.location.href;
      return (url.startsWith("https://github.com/copilot") || url.startsWith("https://github.com/spark")) &&
        event.target.tagName === "TEXTAREA";
    },
    onEnter(event) {
      event.stopImmediatePropagation();
      dispatchEnter(event.target, { shiftKey: true });
    },
    onCtrlEnter(event) {
      event.stopImmediatePropagation();
      dispatchEnter(event.target, {});
    },
  },

  "www.kimi.com": {
    shouldHandle(event) {
      return event.target.tagName === "DIV" &&
        event.target.contentEditable === "true" &&
        event.target.getAttribute("data-lexical-editor") === "true" &&
        event.target.getAttribute("role") === "textbox";
    },
    onEnter(event) {
      event.preventDefault();
      event.stopImmediatePropagation();
      dispatchEnter(event.target, { shiftKey: true });
    },
    onCtrlEnter(event) {
      // Kimi maps Ctrl+Enter to a line break, so the native handler must be
      // stopped before dispatching the plain Enter that submits
      event.preventDefault();
      event.stopImmediatePropagation();
      dispatchEnter(event.target, {});
    },
  },

  "muse.ai": {
    shouldHandle(event) {
      const target = event.target;
      return target.tagName === "TEXTAREA" &&
        !!target.closest?.("[data-hatch-composer-root]");
    },
    onEnter(event) {
      event.preventDefault();
      event.stopImmediatePropagation();
      insertTextareaNewline(event.target);
    },
    onCtrlEnter(event) {
      event.preventDefault();
      event.stopImmediatePropagation();
      dispatchEnter(event.target, {});
    },
  },

  // ── Tier 3 — Minimal Support ───────────────────────────────────────────────

  "poe.com": {
    shouldHandle(event) {
      return event.target.tagName === "TEXTAREA";
    },
    onEnter(event) {
      event.stopPropagation();
    },
  },

  "v0.app": {
    shouldHandle(event) {
      return event.target.tagName === "TEXTAREA" ||
        (event.target.tagName === "DIV" &&
          event.target.classList.contains("ProseMirror") &&
          event.target.contentEditable === "true");
    },
    onEnter(event) {
      if (event.target.tagName === "TEXTAREA") {
        event.stopPropagation();
      } else {
        // ProseMirror follow-up input
        event.preventDefault();
        event.stopImmediatePropagation();
        dispatchEnter(event.target, { shiftKey: true });
      }
    },
    onCtrlEnter(event) {
      if (event.target.tagName === "DIV") {
        event.preventDefault();
        event.stopImmediatePropagation();
        dispatchEnter(event.target, {});
      }
    },
  },

  "cursor.com": {
    shouldHandle(event) {
      const url = window.location.href;
      return isCursorAgentsPath(url) &&
        event.target.tagName === "DIV" &&
        event.target.contentEditable === "true" &&
        event.target.getAttribute("data-lexical-editor") === "true" &&
        event.target.getAttribute("role") === "textbox";
    },
    onEnter(event) {
      event.preventDefault();
      event.stopImmediatePropagation();
      dispatchEnter(event.target, { shiftKey: true });
    },
    onCtrlEnter(event) {
      const button = findFormButton(event.target, 'button[type="submit"]:not([disabled])');
      if (button) {
        event.preventDefault();
        event.stopImmediatePropagation();
        button.click();
      }
    },
  },

  "www.genspark.ai": {
    shouldHandle(event) {
      return event.target.tagName === "TEXTAREA" ||
        (event.target.tagName === "DIV" && event.target.contentEditable === "true");
    },
    onEnter(event) {
      event.preventDefault();
      event.stopImmediatePropagation();
      if (event.target.tagName === "TEXTAREA") {
        insertTextareaNewline(event.target);
      } else {
        // Edit mode: contentEditable div — insert line break directly
        document.execCommand("insertLineBreak");
      }
    },
    onCtrlEnter(event) {
      event.preventDefault();
      event.stopImmediatePropagation();
      if (event.target.tagName === "TEXTAREA") {
        const button = document.querySelector(".enter-icon-wrapper");
        if (button) button.click();
      } else {
        // Edit mode: dispatch plain Enter to save
        dispatchEnter(event.target, {});
      }
    },
  },

  "duck.ai": {
    shouldHandle(event) {
      return event.target.tagName === "TEXTAREA";
    },
    onEnter(event) {
      event.preventDefault();
      event.stopImmediatePropagation();
      insertTextareaNewline(event.target);
    },
    onCtrlEnter(event) {
      event.preventDefault();
      event.stopImmediatePropagation();
      const button = findFormButton(event.target, 'button[type="submit"]:not([disabled])');
      if (button) {
        button.click();
      } else {
        // Edit mode: no form/submit button; dispatch plain Enter for duck.ai to handle
        // (isTrusted will be false, so the extension won't re-intercept it)
        dispatchEnter(event.target, {});
      }
    },
  },

  "manus.im": {
    shouldHandle(event) {
      return event.target.tagName === "DIV" &&
        event.target.classList.contains("ProseMirror") &&
        event.target.contentEditable === "true";
    },
    onEnter(event) {
      event.preventDefault();
      event.stopImmediatePropagation();
      dispatchEnter(event.target, { shiftKey: true });
    },
    onCtrlEnter(event) {
      event.preventDefault();
      event.stopImmediatePropagation();
      dispatchEnter(event.target, {});
    },
  },
};

// ── Unified handler ──────────────────────────────────────────────────────────

function handleCtrlEnter(event) {
  if (event.isComposing || !event.isTrusted) return;
  if (!isEnterKey(event)) return;

  const hostname = window.location.hostname;
  const behavior = SITE_BEHAVIORS[hostname];
  if (!behavior || !behavior.shouldHandle(event)) return;

  const isOnlyEnter = !event.ctrlKey && !event.metaKey;
  const isCtrlEnter = event.ctrlKey || event.metaKey;

  if (isOnlyEnter && behavior.onEnter) {
    behavior.onEnter(event);
  } else if (isCtrlEnter && behavior.onCtrlEnter) {
    behavior.onCtrlEnter(event);
  }
}

// ── Initialization ───────────────────────────────────────────────────────────

// Lets shared/site-sync.js skip tabs that already run the handler
window.__ctrlEnterSenderLoaded = true;

// Apply the setting based on the current site on initial load
applySiteSetting();

// Listen for changes to the site settings and apply them dynamically
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "sync" && changes.siteSettings) {
    applySiteSetting();
  }
});
