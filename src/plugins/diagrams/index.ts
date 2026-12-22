import type { Plugin, PluginCommand } from '../../core/plugin'

const examples: Record<string, string> = {
  flow: 'flowchart LR\n  A[Idea] --> B[Draft] --> C[Publish]',
  sequence: 'sequenceDiagram\n  Alice->>Bob: Question\n  Bob-->>Alice: Answer',
  state: 'stateDiagram-v2\n  [*] --> Draft\n  Draft --> Published\n  Published --> [*]',
  class: 'classDiagram\n  Document <|-- Note\n  Note : +String title',
  er: 'erDiagram\n  NOTEBOOK ||--o{ NOTE : contains',
  xy: 'xychart-beta\n  x-axis [Mon, Tue, Wed]\n  y-axis "Pages" 0 --> 10\n  bar [3, 8, 5]',
}

function insert(label: string, phrases: string, kind = 'flow'): PluginCommand {
  return {
    label,
    phrases,
    // The palette picks a kind. Vim can also name one, as in :diagram state
    run(editor, argument = kind) {
      if (!Object.hasOwn(examples, argument))
        return editor.notify('Choose flow, sequence, state, class, er or xy.')
      editor.insertBlock('```mermaid\n' + examples[argument] + '\n```')
    },
  }
}

export const diagrams: Plugin = {
  id: 'diagrams',
  label: 'Diagram examples',
  description: 'Inserts a Mermaid diagram to start from. Existing diagrams always render.',
  commands: {
    diagram: insert(
      'Insert Mermaid diagram',
      'draw diagram, create flowchart, flow chart, insert graph, mermaid chart, add diagram',
    ),
    'diagram sequence': insert(
      'Insert sequence diagram',
      'sequence chart, message sequence, interaction diagram',
      'sequence',
    ),
    'diagram state': insert('Insert state diagram', 'state machine, state transition diagram', 'state'),
    'diagram class': insert('Insert class diagram', 'uml class diagram, class relationships', 'class'),
    'diagram er': insert(
      'Insert entity relationship diagram',
      'er diagram, erd, database diagram, database schema',
      'er',
    ),
    'diagram xy': insert('Insert bar chart', 'bar graph, plot data, xy chart, column chart', 'xy'),
  },
}
