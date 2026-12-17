// The page's first script. It holds only the site's styles: the app itself (src/AppStart.tsx) is
// a separate file that downloads from the start (scripts/appPreload.ts) but runs only once the
// server's copy of the page is on view, so its start does not hold back the page's main content
// (src/lib/firstScreen.ts). Pages without a server copy start the app at once.
//
// Keep the name AppStart.tsx: the build orders a later-loaded file's styles by file path, and a
// capital "A" sorts it before src/components and src/pages. Under a later-sorting name, styles
// the pages share (marketing.css and others) moved ahead of the app's own, and rules that used
// to win lost: the Contact form's text box changed height.
import './styles/fonts.css'
import './index.css'
import './styles/toast.css'
import { whenFirstScreenShown } from './lib/firstScreen'

const rootElement = document.getElementById('root')!
const serverContent = rootElement.querySelector<HTMLElement>('#page-summary[data-ssr]')

const ready = serverContent ? whenFirstScreenShown(serverContent) : Promise.resolve()
void ready.then(() => import('./AppStart.tsx')).then(({ startApp }) => startApp(rootElement))
