"""Small offline example for the first visit."""

from .graph import build_graph

DEMO = build_graph(
    "Demo / orbit",
    {
        "src/main.ts": "import {login} from './auth'\nimport {render} from './ui/view'\nrender(login())",
        "src/auth.ts": "import {read} from './store'\nexport const login = () => read('session')",
        "src/store.ts": "export const read = (key:string) => localStorage.getItem(key)",
        "src/ui/view.ts": "import './theme.css'\nexport const render = (value:string|null) => document.body.textContent=value",
        "src/ui/theme.css": "body {color: navy}",
        "tests/auth.test.ts": "import {login} from '../src/auth'\nconsole.assert(login() === null)",
        "README.md": "Orbit session viewer",
        "package.json": '{"name":"orbit"}',
    },
)
