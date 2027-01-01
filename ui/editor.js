import { addCompletedSession } from './treatment-plan.js';

const allowed = new Set(['p', 'div', 'br', 'b', 'strong', 'i', 'em', 'u', 'mark', 'h3', 'ul', 'ol', 'li']);
const discard = new Set(['script', 'style', 'iframe', 'template']);
const inlineFormats = {
  bold: ['b', 'strong'],
  highlight: ['mark']
};
const templates = {
  SOAP: ['Subjective', 'Objective', 'Assessment', 'Plan'],
  DAP: ['Data', 'Assessment', 'Plan']
};

const planTags = new Set(['h2','h4','table','tbody','tr','td','label']);
const planClasses = { h4: 'completed-sessions', div: 'ipm-model', table: 'ipm-grid', p: 'plan-question' };

export function cleanNote(html, structured = false) {
  const source = document.createElement('template');
  const output = document.createElement('template');
  source.innerHTML = html;
  function copy(nodes, target) {
    for (const node of nodes) {
      if (node.nodeType === Node.TEXT_NODE) {
        target.append(document.createTextNode(node.data));
        continue;
      }
      if (node.nodeType !== Node.ELEMENT_NODE || discard.has(node.localName)) continue;
      if (structured && node.localName === 'button') continue;
      let destination = target;
      if (structured && node.localName === 'input' && node.type === 'checkbox') {
        const checkbox = document.createElement('input');
        checkbox.type = 'checkbox';
        checkbox.toggleAttribute('checked', node.hasAttribute('checked'));
        target.append(checkbox);
        continue;
      }
      const tags = allowed.has(node.localName) || (structured && planTags.has(node.localName)) ? [node.localName] : [];
      if (node.localName === 'span') {
        const { backgroundColor, fontWeight, fontStyle, textDecorationLine } = node.style;
        if (backgroundColor && backgroundColor !== 'transparent') tags.push('mark');
        if (fontWeight === 'bold' || Number(fontWeight) >= 600) tags.push('b');
        if (fontStyle === 'italic') tags.push('i');
        if (textDecorationLine.includes('underline')) tags.push('u');
      }
      for (const tag of tags) {
        const element = document.createElement(tag);
        if (structured && node.className === planClasses[tag]) element.className = node.className;
        if (tag === 'label') element.contentEditable = 'false';
        if (tag === 'td' && node.colSpan > 1) element.colSpan = Math.min(node.colSpan, 12);
        destination.append(element);
        destination = element;
      }
      copy(node.childNodes, destination);
    }
  }
  copy(source.content.childNodes, output.content);
  return output.innerHTML;
}

function editorRange(editor) {
  const selection = getSelection();
  if (!selection.rangeCount) return null;
  const range = selection.getRangeAt(0);
  return editor.contains(range.commonAncestorContainer) ? range : null;
}

function selectedText(editor, range) {
  const prefix = document.createRange();
  prefix.selectNodeContents(editor);
  prefix.setEnd(range.startContainer, range.startOffset);
  const start = prefix.toString().length;
  const end = start + range.toString().length;
  const walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT);
  const runs = [];
  let offset = 0;
  while (offset < end && walker.nextNode()) {
    const text = walker.currentNode;
    if (offset + text.length > start && text.length) {
      runs.push({ text, from: Math.max(0, start - offset), to: Math.min(text.length, end - offset) });
    }
    offset += text.length;
  }
  return runs;
}

function splitAround(child, parent) {
  const before = parent.cloneNode(false);
  const after = parent.cloneNode(false);
  while (parent.firstChild !== child) before.append(parent.firstChild);
  while (child.nextSibling) after.append(child.nextSibling);
  if (before.hasChildNodes()) parent.before(before);
  if (after.hasChildNodes()) parent.after(after);
}

function removeFormat(text, selector) {
  let branch = text;
  while (branch.parentElement.closest(selector)) {
    const parent = branch.parentElement;
    splitAround(branch, parent);
    if (parent.matches(selector)) parent.replaceWith(branch);
    else branch = parent;
  }
}

function toggleSelection(editor, range, tags) {
  const runs = selectedText(editor, range);
  const selector = tags.join(',');
  const words = runs.filter(({ text, from, to }) => text.data.slice(from, to).trim());
  if (!words.length) return;
  const remove = words.every(({ text }) => text.parentElement.closest(selector));
  const selected = [];
  for (let { text, from, to } of runs) {
    if (to < text.length) text.splitText(to);
    if (from > 0) text = text.splitText(from);
    const active = text.parentElement.closest(selector);
    if (remove && active) removeFormat(text, selector);
    if (!remove && !active) {
      const wrapper = document.createElement(tags[0]);
      text.replaceWith(wrapper);
      wrapper.append(text);
    }
    selected.push(text);
  }
  const first = selected[0];
  const last = selected.at(-1);
  getSelection().setBaseAndExtent(first, 0, last, last.length);
}

export function createNoteEditor(editor, onChange) {
  const undo = [];
  const redo = [];
  let current;
  let beforeInput;
  let editing = false;
  let lastTyping = 0;
  let lastInputType;

  function point(node, offset) {
    const path = [];
    while (node !== editor) {
      const parent = node.parentNode;
      path.unshift(Array.from(parent.childNodes).indexOf(node));
      node = parent;
    }
    return { path, offset };
  }

  function snapshot() {
    const selection = getSelection();
    const points = editorRange(editor)
      ? [point(selection.anchorNode, selection.anchorOffset), point(selection.focusNode, selection.focusOffset)]
      : [];
    return { html: editor.innerHTML, points };
  }

  function remember(previous, inputType) {
    current = snapshot();
    if (previous.html === current.html) return;
    const now = performance.now();
    const typing = ['insertText', 'deleteContentBackward', 'deleteContentForward'].includes(inputType);
    if (!typing || inputType !== lastInputType || now - lastTyping > 700) {
      undo.push(previous);
      if (undo.length > 50) undo.shift();
    }
    lastTyping = now;
    lastInputType = typing ? inputType : undefined;
    redo.length = 0;
    onChange();
  }

  function edit(operation) {
    const previous = snapshot();
    editing = true;
    try {
      operation();
    } finally {
      editing = false;
      remember(previous);
    }
  }

  function restore(from, to) {
    const entry = from.pop();
    if (!entry) return;
    to.push(snapshot());
    editor.innerHTML = entry.html;
    editor.focus();
    const points = entry.points.flatMap(({ path, offset }) => {
      const node = path.reduce((currentNode, index) => currentNode?.childNodes[index], editor);
      const size = node?.nodeType === Node.TEXT_NODE ? node.length : node?.childNodes.length;
      return node && offset <= size ? [node, offset] : [];
    });
    if (points.length === 4) getSelection().setBaseAndExtent(...points);
    else getSelection().collapse(editor, editor.childNodes.length);
    current = snapshot();
    lastInputType = undefined;
    onChange();
  }

  function listShortcut(event) {
    if (event.inputType !== 'insertText' || event.data !== ' ' || event.isComposing) return false;
    const range = editorRange(editor);
    if (!range?.collapsed) return false;
    const node = range.startContainer;
    const element = node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement;
    const block = element.closest('li, p, div, h3') ?? editor;
    if (!editor.contains(block) || block.matches('li')) return false;
    const prefix = range.cloneRange();
    prefix.setStart(block, 0);
    const marker = prefix.toString();
    if (marker !== '1.' && marker !== '-') return false;
    event.preventDefault();
    edit(() => {
      prefix.deleteContents();
      getSelection().collapse(prefix.startContainer, prefix.startOffset);
      document.execCommand(marker === '1.' ? 'insertOrderedList' : 'insertUnorderedList');
    });
    return true;
  }

  current = snapshot();
  editor.addEventListener('click', event => {
    if (!event.target.matches('.add-completed-session')) return;
    const heading = event.target.closest('.completed-sessions');
    editor.focus();
    edit(() => addCompletedSession(heading));
  });
  editor.addEventListener('change', event => {
    const box = event.target;
    if (box.matches('input[type="checkbox"]')) edit(() => box.toggleAttribute('checked', box.checked));
  });
  editor.addEventListener('beforeinput', event => {
    if (editing) return;
    const range = editorRange(editor);
    if (event.inputType === 'historyUndo' || event.inputType === 'historyRedo') {
      event.preventDefault();
      if (event.inputType === 'historyUndo') restore(undo, redo);
      else restore(redo, undo);
    } else if (range && !range.collapsed && event.inputType.startsWith('delete') &&
        range.toString() === editor.textContent) {
      event.preventDefault();
      edit(() => {
        editor.replaceChildren();
        getSelection().collapse(editor, 0);
      });
    } else if (!listShortcut(event)) {
      beforeInput = snapshot();
    }
  });
  editor.addEventListener('input', event => {
    if (!editing) remember(beforeInput ?? current, event.inputType);
    beforeInput = undefined;
  });
  editor.addEventListener('dragover', event => event.preventDefault());
  editor.addEventListener('drop', event => event.preventDefault());
  editor.addEventListener('paste', event => {
    event.preventDefault();
    edit(() => document.execCommand('insertText', false, event.clipboardData.getData('text/plain')));
  });

  function format(command) {
    if (!editor.isContentEditable) return;
    editor.focus();
    const range = editorRange(editor);
    if (command === 'undo') return restore(undo, redo);
    if (command === 'redo') return restore(redo, undo);
    edit(() => {
      if (inlineFormats[command] && range && !range.collapsed) {
        toggleSelection(editor, range, inlineFormats[command]);
      } else if (command === 'heading') {
        const heading = document.queryCommandValue('formatBlock') === 'h3';
        document.execCommand('formatBlock', false, heading ? 'p' : 'h3');
      } else if (command !== 'highlight') {
        document.execCommand(command);
      }
    });
  }

  editor.addEventListener('keydown', event => {
    if ((!event.ctrlKey && !event.metaKey) || event.altKey) return;
    const key = event.key.toLowerCase();
    if (!['b', 'z', 'y'].includes(key)) return;
    event.preventDefault();
    format(key === 'b' ? 'bold' : key === 'y' || event.shiftKey ? 'redo' : 'undo');
  });

  return {
    setContent(html, structured = false) {
      editor.classList.toggle('treatment-plan', structured);
      editor.innerHTML = cleanNote(html, structured);
      const heading = editor.querySelector('.completed-sessions');
      if (heading) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'quiet compact add-completed-session';
        button.contentEditable = 'false';
        button.textContent = '+ Add session';
        heading.append(button);
      }
      undo.length = 0;
      redo.length = 0;
      beforeInput = undefined;
      lastInputType = undefined;
      current = snapshot();
    },
    format,
    isActive(command) {
      const range = editorRange(editor);
      if (!range) return false;
      const tags = inlineFormats[command];
      if (tags && !range.collapsed) {
        const runs = selectedText(editor, range).filter(({ text, from, to }) => text.data.slice(from, to).trim());
        return runs.length > 0 && runs.every(({ text }) => text.parentElement.closest(tags.join(',')));
      }
      if (command === 'highlight') {
        const node = range.startContainer;
        return Boolean((node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement).closest('mark'));
      }
      return document.queryCommandState(command);
    },
    insertTemplate(name,body) {
      edit(() => {
        if (!editor.textContent.trim()) editor.replaceChildren();
        let first;
        if (body) {
          for (const line of body.split('\n')) {
            const block=document.createElement(line.startsWith('# ')?'h3':'p');
            block.textContent=line.replace(/^# /,'');
            if (!block.textContent) block.append(document.createElement('br'));
            editor.append(block);
            first??=block;
          }
        } else for (const title of templates[name]) {
          const heading = document.createElement('h3');
          heading.textContent = title;
          const paragraph = document.createElement('p');
          paragraph.append(document.createElement('br'));
          editor.append(heading, paragraph);
          first ??= paragraph;
        }
        editor.focus();
        getSelection().collapse(first, 0);
      });
    }
  };
}
