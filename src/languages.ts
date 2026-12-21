import { LanguageDescription, LanguageSupport, StreamLanguage } from '@codemirror/language'
import { classHighlighter, highlightTree } from '@lezer/highlight'

function language(names: string, load: () => Promise<LanguageSupport>) {
  const [name, ...alias] = names.split(' ')
  return LanguageDescription.of({ name, alias, load })
}
// The same parsers color editable code and rendered fences. Only load the
// grammars a notebook uses.
export const languages = [
  language('javascript js jsx', async () =>
    (await import('@codemirror/lang-javascript')).javascript({ jsx: true }),
  ),
  language('typescript ts tsx', async () =>
    (await import('@codemirror/lang-javascript')).javascript({ typescript: true, jsx: true }),
  ),
  language('python py', async () => (await import('@codemirror/lang-python')).python()),
  language('json', async () => (await import('@codemirror/lang-json')).json()),
  language('css', async () => (await import('@codemirror/lang-css')).css()),
  language('html', async () => (await import('@codemirror/lang-html')).html()),
  language('rust rs', async () => (await import('@codemirror/lang-rust')).rust()),
  language('cpp c++ c', async () => (await import('@codemirror/lang-cpp')).cpp()),
  language('java', async () => (await import('@codemirror/lang-java')).java()),
  language('sql', async () => (await import('@codemirror/lang-sql')).sql()),
  language('yaml yml', async () => (await import('@codemirror/lang-yaml')).yaml()),
  language(
    'shell bash sh zsh',
    async () =>
      new LanguageSupport(
        StreamLanguage.define((await import('@codemirror/legacy-modes/mode/shell')).shell),
      ),
  ),
]

function escape(text: string) {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
}
export async function highlight(name: string, text: string) {
  const lang = LanguageDescription.matchLanguageName(languages, name)
  if (!lang) return
  const { language } = await lang.load()
  const tree = language.parser.parse(text)
  let result = '',
    end = 0
  highlightTree(tree, classHighlighter, (from, to, cls) => {
    result +=
      escape(text.slice(end, from)) +
      '<span class="' +
      cls +
      '">' +
      escape(text.slice(from, to)) +
      '</span>'
    end = to
  })
  return (
    '<pre><code class="language-' + lang.name + '">' + result + escape(text.slice(end)) + '</code></pre>'
  )
}
