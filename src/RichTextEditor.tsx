import { EditorContent, useEditor, useEditorState } from '@tiptap/react';
import type { JSONContent } from '@tiptap/core';
import { Bold, Italic, Link2, List, ListOrdered } from 'lucide-react';
import { useState } from 'react';
import type { MouseEvent, ReactNode } from 'react';
import { descriptionExtensions, isWebLink } from '../shared/rich-text';

type Props = {
  value: JSONContent | null;
  onChange: (value: JSONContent | null) => void;
};

function FormatButton({ label, pressed, onClick, children }: {
  label: string;
  pressed: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  function preserveSelection(event: MouseEvent) {
    event.preventDefault();
  }

  return (
    <button
      type="button"
      className="icon-button format-button"
      aria-label={label}
      aria-pressed={pressed}
      title={label}
      onMouseDown={preserveSelection}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

export default function RichTextEditor({ value, onChange }: Props) {
  const [linkValue, setLinkValue] = useState<string | null>(null);
  const [linkError, setLinkError] = useState('');
  const editor = useEditor({
    extensions: descriptionExtensions,
    content: value,
    injectCSS: false,
    editorProps: {
      attributes: {
        role: 'textbox',
        'aria-multiline': 'true',
        'aria-labelledby': 'description-label',
        'data-placeholder': 'Add a note, links, or a few steps…',
      },
    },
    onUpdate: ({ editor: updated }) => onChange(updated.isEmpty ? null : updated.getJSON()),
  });

  const active = useEditorState({
    editor,
    selector: ({ editor: current }) => ({
      bold: current?.isActive('bold') ?? false,
      italic: current?.isActive('italic') ?? false,
      bulletList: current?.isActive('bulletList') ?? false,
      orderedList: current?.isActive('orderedList') ?? false,
      link: current?.isActive('link') ?? false,
      linkHref: current?.getAttributes('link').href as unknown,
    }),
  });

  if (!editor || !active) return null;
  const richEditor = editor;

  function saveLink() {
    const text = linkValue?.trim() ?? '';
    const url = text && !/^[a-z][a-z0-9+.-]*:/i.test(text) ? 'https://' + text : text;
    if (!isWebLink(url)) {
      setLinkError('Enter an HTTP or HTTPS link.');
      return;
    }

    if (richEditor.state.selection.empty && !richEditor.isActive('link')) {
      richEditor.chain().focus().insertContent({
        type: 'text',
        text: url,
        marks: [{ type: 'link', attrs: { href: url } }],
      }).run();
    } else {
      richEditor.chain().focus().extendMarkRange('link').setLink({ href: url }).run();
    }
    setLinkValue(null);
  }

  return (
    <div className="rich-editor">
      <div className="format-bar" role="group" aria-label="Description formatting">
        <FormatButton label="Bold" pressed={active.bold} onClick={() => editor.chain().focus().toggleBold().run()}>
          <Bold size={16} />
        </FormatButton>
        <FormatButton label="Italic" pressed={active.italic} onClick={() => editor.chain().focus().toggleItalic().run()}>
          <Italic size={16} />
        </FormatButton>
        <span className="format-divider" />
        <FormatButton label="Bulleted list" pressed={active.bulletList} onClick={() => editor.chain().focus().toggleBulletList().run()}>
          <List size={17} />
        </FormatButton>
        <FormatButton label="Numbered list" pressed={active.orderedList} onClick={() => editor.chain().focus().toggleOrderedList().run()}>
          <ListOrdered size={17} />
        </FormatButton>
        <span className="format-divider" />
        <FormatButton label="Link" pressed={linkValue !== null || active.link} onClick={() => {
          setLinkError('');
          setLinkValue(linkValue === null ? String(active.linkHref ?? '') : null);
        }}>
          <Link2 size={17} />
        </FormatButton>
      </div>
      {linkValue !== null && (
        <div className="link-fields">
          <input
            type="text"
            inputMode="url"
            aria-label="Link URL"
            value={linkValue}
            placeholder="https://example.com"
            autoFocus
            onChange={(event) => {
              setLinkError('');
              setLinkValue(event.target.value);
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                saveLink();
              }
              if (event.key === 'Escape') {
                event.preventDefault();
                event.stopPropagation();
                setLinkValue(null);
                editor.commands.focus();
              }
            }}
          />
          <button type="button" className="button secondary" onClick={saveLink}>Apply</button>
          {active.link && (
            <button type="button" className="button secondary" onClick={() => {
              editor.chain().focus().extendMarkRange('link').unsetLink().run();
              setLinkValue(null);
            }}>Remove</button>
          )}
          {isWebLink(active.linkHref) && (
            <a className="button secondary" href={active.linkHref} target="_blank" rel="noopener noreferrer">Open link</a>
          )}
          {linkError && <span className="field-error" role="alert">{linkError}</span>}
        </div>
      )}
      <EditorContent editor={editor} />
    </div>
  );
}
