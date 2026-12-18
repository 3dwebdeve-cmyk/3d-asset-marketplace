import { useRef, useState } from 'react'

import { blogSections, parseBlogBody } from '../../lib/blogBody'
import { BlogBlocks } from '../Blog/BlogBody'
import { BlogText } from '../Blog/BlogText'
import { SeoLibraryPicker } from './SeoLibraryPicker'
import '../../styles/blog.css'

type Edit = (text: string, start: number, end: number) => { text: string; start: number; end: number }

/** Wraps the selection (or a placeholder word) in ``before``/``after``. */
function wrap(before: string, after: string, placeholder: string): Edit {
  return (text, start, end) => {
    const chosen = text.slice(start, end) || placeholder
    const next = text.slice(0, start) + before + chosen + after + text.slice(end)
    return { text: next, start: start + before.length, end: start + before.length + chosen.length }
  }
}

/** Puts ``prefix`` at the start of every selected line, on lines of their own. */
function prefixLines(prefix: (index: number) => string, placeholder: string): Edit {
  return (text, start, end) => {
    const lineStart = text.lastIndexOf('\n', start - 1) + 1
    const chosen = text.slice(lineStart, end) || placeholder
    const lines = chosen.split('\n').map((line, index) => `${prefix(index)}${line.replace(/^(#{2,3} |- |\d+\. )/, '')}`)
    const before = text.slice(0, lineStart)
    const lead = before && !before.endsWith('\n\n') ? (before.endsWith('\n') ? '\n' : '\n\n') : ''
    const inserted = lead + lines.join('\n')
    const rest = text.slice(end)
    const tail = rest && !rest.startsWith('\n\n') ? (rest.startsWith('\n') ? '\n' : '\n\n') : ''
    return { text: before + inserted + tail + rest, start: before.length + lead.length, end: before.length + inserted.length }
  }
}

function insertBlock(block: string): Edit {
  return (text, start) => {
    const before = text.slice(0, start)
    const lead = before && !before.endsWith('\n\n') ? (before.endsWith('\n') ? '\n' : '\n\n') : ''
    const rest = text.slice(start)
    const tail = rest && !rest.startsWith('\n\n') ? (rest.startsWith('\n') ? '\n' : '\n\n') : ''
    const next = before + lead + block + tail + rest
    const caret = before.length + lead.length + block.length
    return { text: next, start: caret, end: caret }
  }
}

const TOOLS: { label: string; title: string; edit: Edit }[] = [
  { label: 'H2', title: 'Heading', edit: prefixLines(() => '## ', 'Heading') },
  { label: 'H3', title: 'Smaller heading', edit: prefixLines(() => '### ', 'Smaller heading') },
  { label: 'B', title: 'Bold', edit: wrap('**', '**', 'bold words') },
  { label: 'Link', title: 'Link (to a page such as /3d-models, or a full https:// address)', edit: wrap('[', '](/3d-models)', 'link text') },
  { label: '• List', title: 'Bulleted list', edit: prefixLines(() => '- ', 'A point') },
  { label: '1. List', title: 'Numbered steps', edit: prefixLines((index) => `${index + 1}. `, 'A step') },
]

/** The post's text: a box with buttons for headings, bold, links, lists and pictures, and a live
 * preview drawn with the blog's own components. */
export function SeoBlogTextEditor({ value, error, onChange }: { value: string; error?: string; onChange: (value: string) => void }) {
  const box = useRef<HTMLTextAreaElement>(null)
  const [preview, setPreview] = useState(true)

  const apply = (edit: Edit) => {
    const element = box.current
    const start = element?.selectionStart ?? value.length
    const end = element?.selectionEnd ?? value.length
    const next = edit(value, start, end)
    onChange(next.text)
    requestAnimationFrame(() => {
      element?.focus()
      element?.setSelectionRange(next.start, next.end)
    })
  }

  const { intro, sections } = blogSections(parseBlogBody(value))
  return (
    <div className="seo-field">
      <div className="seo-field__head">
        <label htmlFor="seo-blog-body" className="form-field__label">Text</label>
        <button type="button" className="seo-field__reset" onClick={() => setPreview((shown) => !shown)}>
          {preview ? 'Hide preview' : 'Show preview'}
        </button>
      </div>
      <div className="seo-blog__toolbar" role="toolbar" aria-label="Text formatting">
        {TOOLS.map((tool) => (
          <button key={tool.label} type="button" className="seo-blog__tool" title={tool.title} aria-label={tool.title}
            onClick={() => apply(tool.edit)}>{tool.label}</button>
        ))}
      </div>
      <SeoLibraryPicker onPick={(image) => apply(insertBlock(`![${image.alt_text || 'Describe the picture'}](${image.file_url})`))} />
      <div className={`seo-blog__writer${preview ? ' seo-blog__writer--preview' : ''}`}>
        <textarea id="seo-blog-body" ref={box} className={`ui-input seo-blog__text${error ? ' ui-input--error' : ''}`} rows={24}
          value={value} aria-describedby="seo-blog-body-hint" aria-invalid={Boolean(error)} onChange={(event) => onChange(event.target.value)} />
        {preview ? (
          <div className="seo-blog__live blog-post__body" aria-label="Text preview">
            <BlogBlocks blocks={intro} intro />
            {sections.map((section) => (
              <section key={section.id}>
                <h2><BlogText text={section.heading} /></h2>
                <BlogBlocks blocks={section.blocks} />
              </section>
            ))}
          </div>
        ) : null}
      </div>
      <p id="seo-blog-body-hint" className="seo-field__hint">
        Leave an empty line between paragraphs. ## starts a heading, ### a smaller one, - a point and 1. a step.
        **Two stars** make words bold, and [words](/page) make a link. A picture sits on a line of its own as
        ![what it shows](address); the alt text in the brackets is required. The first paragraphs, before any heading,
        open the post.
      </p>
      {error ? <p className="form-field__error" role="alert">{error}</p> : null}
    </div>
  )
}
